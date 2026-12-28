/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    Direction,
    EventType,
    HTTPError,
    type MatrixClient,
    type MatrixEvent,
    MatrixEventEvent,
    MsgType,
    RelationType,
    type Room,
    RoomEvent,
} from "matrix-js-sdk/src/matrix";

import { stripPlainReply } from "../Reply";
import { clearSearchHighlight } from "./searchHighlight";

/**
 * Leveragers: searching the messages of a room (Arnaud's request, 2026-12-27).
 *
 * All our rooms are encrypted: the server cannot read them, so its search answers "no result" whatever was typed.
 * Here the app reads the conversation itself, from the latest message to the oldest, decrypts it as the timeline does,
 * and keeps the text in memory only, for as long as the room is on screen. Nothing is written on the computer.
 */

/** Events asked for at a time. */
const PAGE = 250;
/** Events read before asking whether to look further. */
export const READ_BEFORE_PAUSE = 5000;
/** Results shown before asking whether to look further. */
export const RESULTS_BEFORE_PAUSE = 50;
/** Messages compared between two breaths of the page. */
const SLICE = 500;
/** While typing, the server is only asked once the word has settled. */
const SETTLE_MS = 300;
const REQUEST_TIMEOUT_MS = 30_000;
/** However long the server asks to wait, a search goes on or says it is cut. */
const MAX_RETRY_MS = 30_000;
/** On a new computer the keys arrive after the messages: wait while they keep coming. */
const KEYS_QUIET_MS = 3000;
const KEYS_MAX_MS = 20_000;

export interface FoundMessage {
    id: string;
    sender: string;
    ts: number;
    /** What the message says; empty for a file sent without a caption. */
    text: string;
    /** The name of the file it carries. */
    file?: string;
}

/**
 * - `reading`: messages are still being read;
 * - `paused`: it stopped by itself, there is more to read;
 * - `cut`: the server did not answer;
 * - `done`: the whole conversation was read.
 */
export type RoomSearchStatus = "idle" | "reading" | "paused" | "cut" | "done";

export interface RoomSearchState {
    term: string;
    status: RoomSearchStatus;
    /** Latest first. */
    results: FoundMessage[];
    /** Date of the oldest message compared so far. */
    readBackTo?: number;
    /** Messages this computer has no key for, once everything was tried. */
    unreadable: number;
    /** The result shown in the conversation. */
    selected?: string;
}

interface Card extends FoundMessage {
    /** Order in the conversation: the higher, the more recent. */
    position: number;
    /** The words it was compared with last. */
    comparedWith?: string[];
    pending?: boolean;
}

const IDLE: RoomSearchState = { term: "", status: "idle", results: [], unreadable: 0 };

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The message a deletion is about; where it says it depends on the version of the room. */
const redactedId = (ev: MatrixEvent): string => (ev.event as any).redacts ?? ev.getContent().redacts ?? "";

const LIGATURES: Record<string, string> = { "œ": "oe", "æ": "ae", "’": "'" };

/** The text as it is compared: no accents, no capitals, one space for any run of spaces. */
export function fold(text: string): string {
    return text
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .toLowerCase()
        .replace(/[œæ’]/g, (c) => LIGATURES[c])
        .replace(/\s+/g, " ");
}

/** Where the searched words are in `text`: pairs of start and end. The words as typed first, else each of them. */
export function findWords(text: string, term: string): Array<[number, number]> {
    let folded = "";
    const origin: number[] = [];
    let index = 0;
    for (const char of text) {
        let f = fold(char);
        if (f === " " && folded.endsWith(" ")) f = "";
        for (let i = 0; i < f.length; i++) origin.push(index);
        folded += f;
        index += char.length;
    }
    origin.push(text.length);

    const phrase = fold(term).trim();
    if (!phrase) return [];
    const words = folded.includes(phrase) ? [phrase] : phrase.split(" ");
    const found: Array<[number, number]> = [];
    for (const word of words) {
        for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
            found.push([origin[at], origin[at + word.length]]);
        }
    }
    found.sort((a, b) => a[0] - b[0]);
    // Two words may overlap ("fact", "facture"): never mark the same letters twice.
    return found.filter(([start], i) => i === 0 || start >= found[i - 1][1]);
}

/** The text a person reads in a formatted message: no tags, no quoted message, a space where a line ends. */
function htmlToText(html: string): string {
    const spaced = html
        .replace(/<mx-reply>[\s\S]*?<\/mx-reply>/gi, "")
        .replace(/<br\s*\/?>|<hr\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|th|pre|blockquote|table)>/gi, "$& ");
    // Parsing this way runs and loads nothing.
    return new DOMParser().parseFromString(spaced, "text/html").body.textContent ?? "";
}

const TEXT_TYPES: string[] = [MsgType.Text, MsgType.Notice, MsgType.Emote];
const FILE_TYPES: string[] = [MsgType.File, MsgType.Image, MsgType.Video, MsgType.Audio];

/** What can be searched in a message; undefined when it has nothing to read (voice message, deleted message…). */
export function readContent(content: Record<string, any>): Pick<FoundMessage, "text" | "file"> | undefined {
    const { msgtype, body, filename, format, formatted_body: html } = content;
    if (typeof body !== "string") return undefined;
    const isFile = FILE_TYPES.includes(msgtype);
    if (!isFile && !TEXT_TYPES.includes(msgtype)) return undefined;
    if (content["org.matrix.msc3245.voice"]) return undefined;

    const text =
        format === "org.matrix.custom.html" && typeof html === "string"
            ? htmlToText(html)
            : content["m.relates_to"]?.["m.in_reply_to"]
              ? stripPlainReply(body)
              : body;
    if (!isFile) return { text: text.trim() };
    if (typeof filename === "string" && filename !== body) return { text: text.trim(), file: filename };
    return { text: "", file: body };
}

/** The search of one room. Lives as long as the room is on screen. */
export class RoomSearch {
    private state = IDLE;
    private readonly listeners = new Set<() => void>();
    /** Everything read so far, latest first. */
    private readonly cards: Card[] = [];
    private readonly byId = new Map<string, Card>();
    private readonly unread = new Map<MatrixEvent, () => void>();
    /** The latest edit of a message, by the message: going back, our server gives it on its own, before the message. */
    private readonly edits = new Map<string, MatrixEvent>();
    private results: Card[] = [];
    private run = 0;
    private term = "";
    private words: string[] = [];
    /** Index of the next card to compare. */
    private next = 0;
    private maxResults = RESULTS_BEFORE_PAUSE;
    private budget = READ_BEFORE_PAUSE;
    private selected?: string;

    private headId?: string;
    private from: string | null = null;
    private atStart = false;
    private oldest?: number;
    private lastKeyAt = 0;
    /** Messages without a key were read since the last wait. */
    private keysExpected = false;
    private older?: Promise<void>;
    private newer?: Promise<void>;

    public constructor(
        public readonly client: MatrixClient,
        public readonly room: Room,
    ) {
        room.on(RoomEvent.Redaction, this.onRedaction);
    }

    /** A message deleted while the results are shown leaves them at once. */
    private readonly onRedaction = (ev: MatrixEvent): void => {
        const card = this.byId.get(redactedId(ev));
        if (!card) return;
        this.fill(card, {});
        if (this.state.status !== "idle") this.emit(this.state.status);
    };

    public readonly getState = (): RoomSearchState => this.state;

    public readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** Searches `term`; an empty one ends the search. What was read is kept, so another word is found at once. */
    public search(term: string): void {
        if (this.term && term.trim() === this.term.trim()) {
            // Only a space was typed: the field follows, the results stay.
            this.term = term;
            return this.emit(this.state.status);
        }
        this.run++;
        clearSearchHighlight();
        this.term = term;
        this.words = fold(term).trim().split(" ").filter(Boolean);
        this.results = [];
        this.next = 0;
        this.selected = undefined;
        this.maxResults = RESULTS_BEFORE_PAUSE;
        if (!this.words.length) {
            this.term = "";
            this.state = IDLE;
            this.listeners.forEach((listener) => listener());
            return;
        }
        void this.work(this.run, true);
    }

    /** Goes on after a pause or a cut. */
    public more(): void {
        if (this.state.status !== "paused" && this.state.status !== "cut") return;
        this.run++;
        if (this.state.status === "paused") this.maxResults = this.results.length + RESULTS_BEFORE_PAUSE;
        void this.work(this.run, false);
    }

    public select(id: string | undefined): void {
        this.selected = id;
        this.emit(this.state.status);
    }

    public dispose(): void {
        this.run++;
        this.room.off(RoomEvent.Redaction, this.onRedaction);
        clearSearchHighlight();
        this.listeners.clear();
        this.unread.forEach((stop) => stop());
        this.unread.clear();
    }

    private emit(status: RoomSearchStatus): void {
        const compared = this.cards[this.next - 1];
        this.state = {
            term: this.term,
            status,
            results: [...this.results],
            readBackTo: this.next >= this.cards.length ? this.oldest : compared?.ts,
            unreadable: status === "reading" ? 0 : this.unread.size,
            selected: this.selected,
        };
        this.listeners.forEach((listener) => listener());
    }

    private async work(run: number, fresh: boolean): Promise<void> {
        const stale = (): boolean => run !== this.run;
        this.budget = READ_BEFORE_PAUSE;
        this.emit("reading");
        try {
            await this.compareRead(run);
            if (stale()) return;
            if (fresh) await wait(SETTLE_MS);
            if (stale()) return;
            await this.readNewer();
            while (!stale()) {
                await this.compareRead(run);
                if (stale()) return;
                const allCompared = this.next >= this.cards.length;
                if (allCompared && this.atStart) break;
                if (this.results.length >= this.maxResults || this.budget <= 0) {
                    await this.waitForKeys(stale);
                    if (!stale()) this.emit("paused");
                    return;
                }
                this.emit("reading");
                await this.readOlder();
            }
            if (stale()) return;
            this.emit("reading");
            await this.waitForKeys(stale);
            if (!stale()) this.emit("done");
        } catch {
            if (!stale()) this.emit("cut");
        }
    }

    /** Compares what is already in memory, letting the page breathe between slices. */
    private async compareRead(run: number): Promise<void> {
        while (run === this.run && this.next < this.cards.length && this.results.length < this.maxResults) {
            const end = Math.min(this.next + SLICE, this.cards.length);
            while (this.next < end && this.results.length < this.maxResults) this.compare(this.cards[this.next++]);
            if (this.next < this.cards.length) {
                this.emit("reading");
                await wait(0);
            }
        }
    }

    private compare(card: Card): void {
        card.comparedWith = this.words;
        const at = this.results.indexOf(card);
        const text = card.pending ? "" : fold(`${card.file ?? ""} ${card.text}`);
        const matches = this.words.length > 0 && this.words.every((word) => text.includes(word));
        if (matches && at < 0) {
            // Nearly always the last one; a message read late (new message, late key) takes its place.
            this.results.push(card);
            if (this.results.length > 1 && card.position > this.results[this.results.length - 2].position) {
                this.results.sort((a, b) => b.position - a.position);
            }
        } else if (!matches && at >= 0) {
            this.results.splice(at, 1);
        }
    }

    private async request(from: string | null): Promise<{ events: MatrixEvent[]; end?: string }> {
        for (let attempt = 0; ; attempt++) {
            try {
                let timer: ReturnType<typeof setTimeout>;
                const page = await Promise.race([
                    this.client.createMessagesRequest(this.room.roomId, from, PAGE, Direction.Backward),
                    new Promise<never>((_resolve, reject) => {
                        timer = setTimeout(() => reject(new Error("No answer")), REQUEST_TIMEOUT_MS);
                    }),
                ]).finally(() => clearTimeout(timer));
                const map = this.client.getEventMapper({ decrypt: false, preventReEmit: true });
                const events = page.chunk.map(map);
                await Promise.all(events.map((ev) => this.decrypt(ev)));
                return { events, end: page.chunk.length ? page.end : undefined };
            } catch (e) {
                const busy = e instanceof HTTPError && e.isRateLimitError();
                if (attempt >= (busy ? 10 : 1)) throw e;
                await wait(Math.min((busy && e.getRetryAfterMs()) || 1000, MAX_RETRY_MS));
            }
        }
    }

    private async decrypt(ev: MatrixEvent): Promise<void> {
        // The latest version of an edited message comes with it, encrypted on its own.
        const edit = ev.replacingEvent();
        await Promise.all([
            this.client.decryptEventIfNeeded(ev),
            edit ? this.client.decryptEventIfNeeded(edit) : undefined,
        ]);
    }

    /** One more page towards the beginning. Shared by a search and the one that replaces it. */
    private readOlder(): Promise<void> {
        this.older ??= this.request(this.from)
            .then(({ events, end }) => {
                this.headId ??= events[0]?.getId();
                let position = this.cards[this.cards.length - 1]?.position ?? 0;
                for (const ev of events) {
                    this.keepEdit(ev, false);
                    const card = this.toCard(ev, --position);
                    if (card) this.cards.push(card);
                    this.oldest = ev.getTs();
                }
                this.budget -= events.length;
                this.from = end ?? null;
                this.atStart = !end;
            })
            .finally(() => (this.older = undefined));
        return this.older;
    }

    /** What was said, changed or deleted since the last reading. */
    private readNewer(): Promise<void> {
        const latest = this.room.getLiveTimeline().getEvents().at(-1)?.getId();
        if (!this.headId || latest === this.headId) return Promise.resolve();
        this.newer ??= this.readNewerPages().finally(() => (this.newer = undefined));
        return this.newer;
    }

    private async readNewerPages(): Promise<void> {
        const events: MatrixEvent[] = [];
        for (let from: string | null = null; ;) {
            const page = await this.request(from);
            const known = page.events.findIndex((ev) => ev.getId() === this.headId);
            events.push(...(known < 0 ? page.events : page.events.slice(0, known)));
            if (known >= 0 || !page.end) break;
            from = page.end;
        }
        if (!events.length) return;
        this.headId = events[0].getId();

        for (const ev of [...events].reverse()) this.keepEdit(ev, true);
        const changed = new Set<string>();
        for (const ev of events) {
            const target = this.byId.get(ev.getRelation()?.event_id ?? "");
            if (
                ev.isRelation(RelationType.Replace) &&
                target &&
                target.sender === ev.getSender() &&
                !ev.isDecryptionFailure()
            ) {
                if (!changed.has(target.id)) this.fill(target, ev.getContent()["m.new_content"] ?? {});
                changed.add(target.id);
            }
            const deleted = this.byId.get(redactedId(ev));
            if (ev.getType() === EventType.RoomRedaction && deleted) this.fill(deleted, {});
        }
        let position = this.cards[0]?.position ?? 0;
        const cards = events.reverse().flatMap((ev) => this.toCard(ev, ++position) ?? []);
        this.cards.unshift(...cards.reverse());
        this.next += cards.length;
        cards.forEach((card) => this.compare(card));
    }

    private keepEdit(ev: MatrixEvent, newer: boolean): void {
        const id = ev.isRelation(RelationType.Replace) ? ev.getRelation()?.event_id : undefined;
        if (id && (newer || !this.edits.has(id))) this.edits.set(id, ev);
    }

    /** The latest version of a message: the one that came with it, else the one read on its own. */
    private editOf(ev: MatrixEvent): MatrixEvent | undefined {
        const edit = ev.replacingEvent() ?? this.edits.get(ev.getId() ?? "");
        return edit?.getSender() === ev.getSender() ? edit : undefined;
    }

    private contentOf(ev: MatrixEvent): Record<string, any> {
        return this.editOf(ev)?.getContent()["m.new_content"] ?? ev.getContent();
    }

    private toCard(ev: MatrixEvent, position: number): Card | undefined {
        const id = ev.getId();
        const sender = ev.getSender();
        if (!id || !sender || this.byId.has(id) || ev.isRedacted() || ev.isRelation(RelationType.Replace)) return;
        const pending = ev.isDecryptionFailure() || !!this.editOf(ev)?.isDecryptionFailure();
        if (!pending && ev.getType() !== EventType.RoomMessage) return;
        const card: Card = { id, sender, ts: ev.getTs(), text: "", position, pending };
        if (pending) this.waitFor(ev, card);
        else {
            const content = readContent(this.contentOf(ev));
            if (!content) return;
            Object.assign(card, content);
        }
        this.byId.set(id, card);
        return card;
    }

    private fill(card: Card, content: Record<string, any>): void {
        const read = readContent(content);
        card.text = read?.text ?? "";
        card.file = read?.file;
        card.pending = false;
        if (card.comparedWith === this.words) this.compare(card);
    }

    /** The key may still come: the crypto keeps trying, and tells when it could read the message. */
    private waitFor(ev: MatrixEvent, card: Card): void {
        const parts = [ev, this.editOf(ev)].filter((part) => !!part);
        const onDecrypted = (): void => {
            if (parts.some((part) => part.isDecryptionFailure())) return;
            stop();
            this.unread.delete(ev);
            this.lastKeyAt = Date.now();
            const isMessage = ev.getType() === EventType.RoomMessage && !ev.isRelation(RelationType.Replace);
            this.fill(card, isMessage ? this.contentOf(ev) : {});
            if (this.state.status !== "reading" && this.state.status !== "idle") this.emit(this.state.status);
        };
        const stop = (): void => parts.forEach((part) => part.off(MatrixEventEvent.Decrypted, onDecrypted));
        parts.forEach((part) => part.on(MatrixEventEvent.Decrypted, onDecrypted));
        this.unread.set(ev, stop);
        this.keysExpected = true;
    }

    /** Before saying where the search stands: a key that is on its way is not a missing one. */
    private async waitForKeys(stale: () => boolean): Promise<void> {
        if (!this.keysExpected) return;
        const start = Date.now();
        this.lastKeyAt = start;
        let left = this.unread.size;
        while (
            this.unread.size &&
            !stale() &&
            Date.now() - this.lastKeyAt < KEYS_QUIET_MS &&
            Date.now() - start < KEYS_MAX_MS
        ) {
            await wait(200);
            if (this.unread.size !== left && !stale()) this.emit("reading");
            left = this.unread.size;
        }
        if (!stale()) this.keysExpected = false;
    }
}

let current: RoomSearch | undefined;

/** The search of this room; opening another room forgets the previous one. */
export function getRoomSearch(client: MatrixClient, room: Room): RoomSearch {
    if (current?.client !== client || current.room.roomId !== room.roomId) {
        current?.dispose();
        current = new RoomSearch(client, room);
    }
    return current;
}

/** Room info shows the room again, not the results of a search whose panel was closed. */
export function endRoomSearch(roomId: string): void {
    if (current?.room.roomId === roomId) current.search("");
}

/** Forgets what was read in this room, when it leaves the screen. */
export function forgetRoomSearch(roomId: string | undefined): void {
    if (current?.room.roomId !== roomId) return;
    current?.dispose();
    current = undefined;
}
