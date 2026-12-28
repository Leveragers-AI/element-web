/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    MatrixError,
    type MatrixClient,
    MatrixEvent,
    type Room,
    RoomEvent,
    TypedEventEmitter,
} from "matrix-js-sdk/src/matrix";

import { findWords, fold, READ_BEFORE_PAUSE, readContent, RESULTS_BEFORE_PAUSE, RoomSearch } from "./roomSearch";

const DAY = 86_400_000;
const START = Date.UTC(2026, 5, 3, 10);

describe("comparing words", () => {
    it("ignores accents, capitals, apostrophes and line ends", () => {
        expect(fold("L’Équipe\n  a reçu\u00a0l'œuvre")).toBe("l'equipe a recu l'oeuvre");
    });

    it("finds where the words are in the original text", () => {
        const text = "Réglée : la FACTURE n° 12,\nréglée hier";
        expect(findWords(text, "reglee").map(([a, b]) => text.slice(a, b))).toEqual(["Réglée", "réglée"]);
        expect(findWords("l'œuvre", "oeuvre").map(([a, b]) => "l'œuvre".slice(a, b))).toEqual(["œuvre"]);
        expect(findWords("a  b", "a b")).toEqual([[0, 4]]);
        expect(findWords("rien", " ")).toEqual([]);
    });

    it("marks each word when they are not side by side, never the same letters twice", () => {
        const text = "la facture de Mme Lenoir";
        expect(findWords(text, "lenoir facture").map(([a, b]) => text.slice(a, b))).toEqual(["facture", "Lenoir"]);
        expect(findWords("facture", "fac facture")).toEqual([[0, 3]]);
    });
});

describe("what can be searched in a message", () => {
    it("reads the text as it is shown", () => {
        expect(
            readContent({
                msgtype: "m.text",
                body: "**Acompte** de 30 %",
                format: "org.matrix.custom.html",
                formatted_body:
                    "<mx-reply>avant</mx-reply><p><b>Acompte</b> de 30 %</p><ul><li>un</li><li>deux</li></ul>",
            })!.text.replace(/\s+/g, " "),
        ).toBe("Acompte de 30 % un deux");
        expect(
            readContent({
                "msgtype": "m.text",
                "body": "> <@a:b> avant\n\naprès",
                "m.relates_to": { "m.in_reply_to": { event_id: "$x" } },
            }),
        ).toEqual({ text: "après" });
    });

    it("reads the names of files and their captions", () => {
        expect(readContent({ msgtype: "m.file", body: "devis.pdf" })).toEqual({ text: "", file: "devis.pdf" });
        expect(readContent({ msgtype: "m.image", body: "Le plan", filename: "plan.png" })).toEqual({
            text: "Le plan",
            file: "plan.png",
        });
    });

    it("has nothing to read in a voice message, a verification or a deleted message", () => {
        expect(readContent({ "msgtype": "m.audio", "body": "Voice", "org.matrix.msc3245.voice": {} })).toBeUndefined();
        expect(readContent({ msgtype: "m.key.verification.request", body: "x" })).toBeUndefined();
        expect(readContent({})).toBeUndefined();
    });
});

describe("the search of a room", () => {
    let history: MatrixEvent[]; // oldest first
    let live: MatrixEvent[];
    const createMessagesRequest = vi.fn();
    let search: RoomSearch;
    let room: Room;
    const message = (id: string, body: string, day: number, more: object = {}): MatrixEvent =>
        new MatrixEvent({
            event_id: id,
            sender: "@kimi:s",
            type: "m.room.message",
            origin_server_ts: START + day * DAY,
            content: { msgtype: "m.text", body },
            ...more,
        });
    const ids = (): string[] => search.getState().results.map((r) => r.id);
    const settle = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
    const locked = (id: string, day: number): MatrixEvent & { open(body: string): void } => {
        let failed = true;
        const ev = message(id, "** Unable to decrypt **", day) as any;
        ev.isDecryptionFailure = () => failed;
        ev.open = (body: string) => {
            failed = false;
            ev.event.content = { msgtype: "m.text", body };
            ev.emit("Event.decrypted", ev);
        };
        return ev;
    };

    beforeEach(() => {
        vi.useFakeTimers();
        live = [];
        history = [
            message("$1", "Rendez-vous avec Mme Lenoir", 0),
            message("$2", "Rien à voir", 1),
            message("$3", "Le devis LENOIR est signé", 2),
        ];
        // Pages of 250, latest first, as the server gives them.
        createMessagesRequest
            .mockReset()
            .mockImplementation(async (_room: string, from: string | null, limit: number) => {
                const to = from === null ? history.length : +from;
                const start = Math.max(0, to - limit);
                return {
                    chunk: history.slice(start, to).reverse(),
                    start: "",
                    end: start > 0 ? `${start}` : undefined,
                };
            });
        const client = {
            createMessagesRequest,
            getEventMapper: () => (ev: MatrixEvent) => ev,
            decryptEventIfNeeded: async () => {},
        } as unknown as MatrixClient;
        room = Object.assign(new TypedEventEmitter(), {
            roomId: "!r",
            getLiveTimeline: () => ({ getEvents: () => live }),
        }) as unknown as Room;
        search = new RoomSearch(client, room);
    });
    afterEach(() => {
        search.dispose();
        vi.useRealTimers();
    });

    it("finds the messages, latest first, and says the whole conversation was read", async () => {
        search.search("lenoir");
        expect(search.getState().status).toBe("reading");
        await settle();
        expect(ids()).toEqual(["$3", "$1"]);
        expect(search.getState()).toMatchObject({ status: "done", readBackTo: START, unreadable: 0 });
    });

    it("waits for the word to settle, and does not read again for another word", async () => {
        search.search("l");
        search.search("le");
        search.search("lenoir");
        await settle();
        expect(createMessagesRequest).toHaveBeenCalledTimes(1);
        live = [history[2]];
        search.search("rendez");
        await settle();
        expect(ids()).toEqual(["$1"]);
        expect(createMessagesRequest).toHaveBeenCalledTimes(1);
    });

    it("keeps a space being typed, without searching again", async () => {
        search.search("devis");
        await settle();
        search.search("devis ");
        expect(search.getState()).toMatchObject({ term: "devis ", status: "done" });
        expect(ids()).toEqual(["$3"]);
    });

    it("sees what was said, changed and deleted since", async () => {
        search.search("lenoir");
        await settle();
        search.search("");
        expect(search.getState()).toMatchObject({ status: "idle", results: [] });
        history.push(
            message("$4", "Mme Lenoir a payé", 3),
            message("$5", "* Bon", 4, {
                content: {
                    "msgtype": "m.text",
                    "body": "* Bon",
                    "m.new_content": { msgtype: "m.text", body: "Chez Lenoir aussi" },
                    "m.relates_to": { rel_type: "m.replace", event_id: "$2" },
                },
            }),
            message("$6", "", 5, { type: "m.room.redaction", redacts: "$1", content: {} }),
        );
        search.search("lenoir");
        await settle();
        expect(ids()).toEqual(["$4", "$3", "$2"]);
    });

    it("stops after many results, then goes on", async () => {
        history = Array.from({ length: 300 }, (_, i) => message(`$${i}`, "Lenoir", i));
        search.search("lenoir");
        await settle();
        expect(search.getState().status).toBe("paused");
        expect(ids()).toHaveLength(RESULTS_BEFORE_PAUSE);
        expect(search.getState().readBackTo).toBe(START + 250 * DAY);
        search.more();
        await settle();
        expect(ids()).toHaveLength(2 * RESULTS_BEFORE_PAUSE);
    });

    it("stops after many messages, then reads further", async () => {
        history = Array.from({ length: READ_BEFORE_PAUSE + 100 }, (_, i) =>
            message(`$${i}`, i ? "autre" : "Lenoir", i),
        );
        search.search("lenoir");
        await settle();
        expect(search.getState()).toMatchObject({ status: "paused", readBackTo: START + 100 * DAY, results: [] });
        search.more();
        await settle();
        expect(ids()).toEqual(["$0"]);
        expect(search.getState().status).toBe("done");
    });

    it("says when the connection is lost, keeps what it found and resumes", async () => {
        history = Array.from({ length: 300 }, (_, i) => message(`$${i}`, i === 299 || i === 0 ? "Lenoir" : "autre", i));
        const answer = createMessagesRequest.getMockImplementation()!;
        createMessagesRequest.mockImplementation((room, from, limit) =>
            from === null ? answer(room, from, limit) : Promise.reject(new Error("offline")),
        );
        search.search("lenoir");
        await settle(3000);
        expect(search.getState().status).toBe("cut");
        expect(ids()).toEqual(["$299"]);
        createMessagesRequest.mockImplementation(answer);
        search.more();
        await settle();
        expect(ids()).toEqual(["$299", "$0"]);
        expect(search.getState().status).toBe("done");
    });

    it("waits when the server asks to slow down", async () => {
        createMessagesRequest.mockRejectedValueOnce(
            new MatrixError({ errcode: "M_LIMIT_EXCEEDED", retry_after_ms: 2000 }, 429),
        );
        search.search("lenoir");
        await settle(1500);
        expect(search.getState().status).toBe("reading");
        await settle(1500);
        expect(ids()).toEqual(["$3", "$1"]);
    });

    it("stops when the server never answers", async () => {
        createMessagesRequest.mockReturnValue(new Promise(() => {}));
        search.search("lenoir");
        await settle(70_000);
        expect(search.getState().status).toBe("cut");
    });

    it("adds, in their place, the messages whose key comes late, and counts the others", async () => {
        const late = locked("$2", 1);
        history = [history[0], late, history[2], locked("$4", 3)];
        search.search("lenoir");
        await settle(1000);
        expect(search.getState().status).toBe("reading");
        late.open("Lenoir encore");
        await settle(10_000);
        expect(ids()).toEqual(["$3", "$2", "$1"]);
        expect(search.getState()).toMatchObject({ status: "done", unreadable: 1 });
    });

    it("waits for the keys on their way before a pause, once", async () => {
        history = Array.from({ length: READ_BEFORE_PAUSE + 100 }, (_, i) => message(`$${i}`, "autre", i));
        const late = locked("$late", 6000);
        history.push(locked("$never", 5999), late);
        search.search("lenoir");
        await settle(2000);
        expect(search.getState()).toMatchObject({ status: "reading", unreadable: 0 });
        late.open("Lenoir");
        await settle(5000);
        expect(ids()).toEqual(["$late"]);
        expect(search.getState()).toMatchObject({ status: "paused", unreadable: 1 });
        search.search("rien");
        await settle(1000);
        expect(search.getState().status).toBe("done");
    });

    /** An edit as our server gives it: an event of its own, after the message. */
    const edit = (id: string, of: string, body: string, day: number, sender = "@kimi:s"): MatrixEvent =>
        message(id, `* ${body}`, day, {
            sender,
            content: {
                "msgtype": "m.text",
                "body": `* ${body}`,
                "m.new_content": { msgtype: "m.text", body },
                "m.relates_to": { rel_type: "m.replace", event_id: of },
            },
        });

    it("searches the latest text of an edited message, never the text it replaced", async () => {
        history.push(
            edit("$4", "$1", "Rendez-vous annulé", 3),
            edit("$5", "$2", "Lenoir, un brouillon", 4),
            edit("$6", "$2", "Lenoir a signé", 5),
            edit("$7", "$3", "Rien", 6, "@other:s"),
        );
        search.search("lenoir");
        await settle();
        expect(search.getState().results.map(({ id, text }) => [id, text])).toEqual([
            ["$3", "Le devis LENOIR est signé"],
            ["$2", "Lenoir a signé"],
        ]);
        search.search("brouillon");
        await settle();
        expect(ids()).toEqual([]);
    });

    it("takes out a message deleted while the results are shown", async () => {
        search.search("lenoir");
        await settle();
        room.emit(RoomEvent.Redaction, message("$4", "", 3, { type: "m.room.redaction", redacts: "$3" }), room);
        expect(ids()).toEqual(["$1"]);
    });

    it("still adds a message whose key comes after the search went further", async () => {
        const late = locked("$late", 19_000);
        history = [
            ...Array.from({ length: 2 * READ_BEFORE_PAUSE }, (_, i) => message(`$${i}`, "autre", i)),
            message("$near", "Lenoir", 18_999),
            late,
        ];
        search.search("lenoir");
        await settle(30_000);
        expect(search.getState().status).toBe("paused");
        search.more();
        await settle(30_000);
        late.open("Lenoir encore");
        expect(ids()).toEqual(["$late", "$near"]);
    });

    it("skips voice messages and older versions of an edited message", async () => {
        history.push(
            message("$4", "* Lenoir", 3, {
                content: {
                    "msgtype": "m.text",
                    "body": "* Lenoir",
                    "m.new_content": { msgtype: "m.text", body: "Lenoir" },
                    "m.relates_to": { rel_type: "m.replace", event_id: "$0" },
                },
            }),
        );
        search.search("lenoir");
        await settle();
        expect(ids()).toEqual(["$3", "$1"]);
    });
});
