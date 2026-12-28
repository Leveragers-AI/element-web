/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    ClientEvent,
    decodeBase64,
    encodeBase64,
    EventType,
    type IRoomTimelineData,
    type MatrixClient,
    type MatrixEvent,
    type ReceivedToDeviceMessage,
    RelationType,
    type Room,
    RoomEvent,
    RoomStateEvent,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { areAgentsOfOnePerson, FEATURES_EVENT, holdsOldMessages, switchedOnBy } from "../../utils/leveragers/features";
import {
    STEP_LINE_EVENT,
    STEP_LINE_TIMING,
    STEP_WATCH_EVENT,
    type StepLineContent,
    type StepLineUpdate,
    type StepWatchContent,
} from "./contract";

/** Off the screen, the agent is still followed for that long: who comes back finds the sentence of the moment. */
const AWAY_MS = 300_000;

/**
 * What the agent of one room is doing, as our server says it to the devices that look at that room. All in memory: the
 * key lives as long as the page, the sentence as long as the agent works.
 */
export class StepLines {
    private readonly client: MatrixClient;
    private readonly key = crypto.getRandomValues(new Uint8Array(32));
    private readonly listeners = new Set<() => void>();

    /** The agent we told that this device looks; none when it does not. */
    private agent?: string;
    private text?: string;
    /** The last `n` received. */
    private n = -1;
    /** The last `n` the agent's own message has replaced: only a later step comes back below it. */
    private answered = -1;

    private renewTimer?: number;
    private leaseTimer?: number;
    private awayTimer?: number;
    /** One at a time, in order: "no longer looks" must not overtake "looks", nor a sentence the message after it. */
    private sending: Promise<void> = Promise.resolve();
    private receiving: Promise<void> = Promise.resolve();

    public constructor(private readonly room: Room) {
        this.client = room.client;
    }

    /** The sentence to show now. */
    public getText = (): string | undefined => this.text;

    /** The agent the sentence is about, or will be: it is known before the first one. */
    public getAgent = (): string | undefined => this.agent ?? this.findAgent();

    /** Nobody else than the person and the agent is there. */
    public isAlone(): boolean {
        const silent = this.room.getJoinedMembers().filter(({ userId }) => holdsOldMessages(userId));
        return this.room.getInvitedAndJoinedMemberCount() - silent.length <= 2;
    }

    /** The room is on screen until the returned function is called; `listener` hears each change of the sentence. */
    public watch = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        if (this.listeners.size === 1) {
            document.addEventListener("visibilitychange", this.onScreen);
            this.onScreen();
        }
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size > 0) return;
            document.removeEventListener("visibilitychange", this.onScreen);
            this.onScreen();
        };
    };

    /** The room came on screen, or left it, with the page or not. */
    private onScreen = (): void => {
        const looking = this.listeners.size > 0 && document.visibilityState === "visible";
        window.clearTimeout(this.awayTimer);
        if (!looking) {
            if (this.renewTimer) this.awayTimer = window.setTimeout(this.stop, AWAY_MS);
        } else if (this.renewTimer) {
            // A page left aside may have renewed too late.
            this.renew();
        } else this.start();
    };

    private start(): void {
        this.client.on(ClientEvent.ReceivedToDeviceMessage, this.onToDevice);
        this.client.on(RoomStateEvent.Events, this.onState);
        this.room.on(RoomEvent.Timeline, this.onTimeline);
        this.renewTimer = window.setInterval(this.renew, STEP_LINE_TIMING.renewMs);
        this.follow();
        // The agent may be among the members the first sync left out.
        if (switchedOnBy(this.client, "steps")) this.room.loadMembersIfNeeded().then(this.follow, () => {});
    }

    private stop = (): void => {
        this.client.off(ClientEvent.ReceivedToDeviceMessage, this.onToDevice);
        this.client.off(RoomStateEvent.Events, this.onState);
        this.room.off(RoomEvent.Timeline, this.onTimeline);
        window.clearInterval(this.renewTimer);
        this.renewTimer = undefined;
        this.follow();
    };

    /**
     * The account to talk to, if it is on for this person: the only member of the room named as an agent of hers. An
     * agent leaves a room it no longer answers in; with two of them there we could not tell which one answers.
     */
    private findAgent(): string | undefined {
        const main = switchedOnBy(this.client, "steps");
        if (!main || !this.room.hasEncryptionStateEvent()) return;
        const me = this.client.getSafeUserId();
        const agents = this.room
            .getJoinedMembers()
            .filter(({ userId }) => userId !== me && !holdsOldMessages(userId) && areAgentsOfOnePerson(userId, main));
        return agents.length === 1 ? agents[0].userId : undefined;
    }

    /** Tell the agent when this device starts or stops following it. */
    private follow = (): void => {
        const agent = this.renewTimer ? this.findAgent() : undefined;
        if (agent === this.agent) return;
        if (this.agent) this.tell(this.agent, false);
        this.show(undefined);
        this.agent = agent;
        if (agent) this.tell(agent, true);
    };

    private renew = (): void => {
        this.follow();
        if (this.agent) this.tell(this.agent, true);
    };

    private tell(agent: string, on: boolean): void {
        this.sending = this.sending
            .then(() => this.send(agent, on))
            // The next renewal tries again.
            .catch((error) => logger.warn(`Could not tell ${agent} whether this device looks at the room`, error));
    }

    private async send(agent: string, on: boolean): Promise<void> {
        const encryption = this.client.getCrypto();
        const deviceId = this.client.getDeviceId();
        if (!encryption || !deviceId) return;
        const devices = (await encryption.getUserDeviceInfo([agent], true)).get(agent);
        if (!devices?.size) return;
        const content: StepWatchContent = {
            v: 1,
            room_id: this.room.roomId,
            device_id: deviceId,
            on,
            key: encodeBase64(this.key),
        };
        const { eventType, batch } = await encryption.encryptToDeviceMessages(
            STEP_WATCH_EVENT,
            [...devices.keys()].map((id) => ({ userId: agent, deviceId: id })),
            content,
        );
        // Not `queueToDevice`: it keeps the message on disk, and would send it once it is no longer true.
        await this.client.sendToDevice(
            eventType,
            new Map([[agent, new Map(batch.map((message) => [message.deviceId, message.payload]))]]),
        );
    }

    private onState = (event: MatrixEvent): void => {
        if (event.getType() === FEATURES_EVENT || event.getRoomId() === this.room.roomId) this.follow();
    };

    private onToDevice = ({ message }: ReceivedToDeviceMessage): void => {
        if (message.type !== STEP_LINE_EVENT || !this.agent || message.sender !== this.agent) return;
        const content = message.content as StepLineContent;
        if (content.v !== 1 || content.room_id !== this.room.roomId) return;
        this.receiving = this.receiving
            .then(() => this.receive(content))
            // Written for the key of the page before this one, or by nobody we know: not for us.
            .catch(() => {});
    };

    private async receive({ iv, data }: StepLineContent): Promise<void> {
        const key = await crypto.subtle.importKey("raw", this.key, "AES-GCM", false, ["decrypt"]);
        const additionalData = new TextEncoder().encode(this.room.roomId);
        const clear = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: decodeBase64(iv), additionalData },
            key,
            decodeBase64(data),
        );
        const { n, text }: StepLineUpdate = JSON.parse(new TextDecoder().decode(clear));
        // This device may have stopped looking in the meantime.
        if (!this.agent || !Number.isInteger(n) || (text !== undefined && typeof text !== "string")) return;
        if (n < this.n) return;
        this.n = n;
        this.show(n > this.answered ? text : undefined);
    }

    private onTimeline = (
        event: MatrixEvent,
        _room: Room | undefined,
        _toStartOfTimeline: boolean | undefined,
        _removed: boolean,
        data: IRoomTimelineData,
    ): void => {
        if (!data.liveEvent || !this.agent || event.getSender() !== this.agent) return;
        const type = event.getType();
        if (type !== EventType.RoomMessage && type !== EventType.RoomMessageEncrypted) return;
        if (event.isRelation(RelationType.Replace)) return;
        this.show(undefined);
        // A sentence sent before this message may still be being decrypted.
        this.receiving = this.receiving.then(() => {
            this.answered = this.n;
            this.show(undefined);
        });
    };

    private show(text: string | undefined): void {
        window.clearTimeout(this.leaseTimer);
        if (text) this.leaseTimer = window.setTimeout(() => this.show(undefined), STEP_LINE_TIMING.leaseMs);
        if (text === this.text) return;
        this.text = text;
        for (const listener of this.listeners) listener();
    }
}

const byRoom = new WeakMap<Room, StepLines>();

/** The one `StepLines` of this room, for as long as the page keeps the room. */
export function stepLinesOf(room: Room): StepLines {
    let lines = byRoom.get(room);
    if (!lines) byRoom.set(room, (lines = new StepLines(room)));
    return lines;
}
