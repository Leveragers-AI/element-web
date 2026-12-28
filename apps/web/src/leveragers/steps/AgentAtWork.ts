/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    type IRoomTimelineData,
    type MatrixEvent,
    RelationType,
    type Room,
    RoomEvent,
    type RoomMember,
    RoomMemberEvent,
} from "matrix-js-sdk/src/matrix";

import { stepLinesOf } from "./StepLines";

/** A short job shows nothing in the room list: its answer is already there. */
const LIST_AFTER_MS = 3000;

/**
 * After a message of the agent, how long before its dots come back. Our server stops the typing signal a few seconds
 * after the last message of a job (2.5 s most of the time): sooner, the dots would flash below each final answer.
 */
const BACK_AFTER_MS = 5000;

/** Whether this is a message that has just come, neither an edit, nor a reaction, nor the history being loaded. */
function isNewMessage(event: MatrixEvent, data?: IRoomTimelineData): boolean {
    const type = event.getType();
    return (
        !!data?.liveEvent &&
        (type === EventType.RoomMessage || type === EventType.RoomMessageEncrypted) &&
        !event.isRelation(RelationType.Replace)
    );
}

/**
 * Whether the agent of one room is working, and since when, from its typing signal alone: our server keeps it on from
 * the first message to the last. Nothing for a room whose agent does not say its steps (`StepLines`).
 */
export class AgentAtWork {
    private readonly listeners = new Set<() => void>();
    private agent?: RoomMember;
    private since?: number;
    private shown = false;
    /** It has written since it began: what it says next may be nothing. */
    private wrote = false;
    private timer?: number;

    public constructor(private readonly room: Room) {
        // For as long as the page keeps the room, seen or not: the start of a job is told once.
        room.client.on(RoomMemberEvent.Typing, this.onTyping);
        room.on(RoomEvent.Timeline, this.onTimeline);
        const id = stepLinesOf(room).getAgent();
        const agent = id && room.getMember(id);
        if (agent && agent.typing) this.begin(agent);
    }

    /** `listener` hears when the agent starts or stops being shown at work. */
    public watch = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** The agent to show at work in the room list. */
    public getShown = (): RoomMember | undefined => (this.shown ? this.agent : undefined);

    /** When the job of the moment began, as far as this page knows. */
    public getSince = (): number | undefined => this.since;

    /** Whether `userId` is the agent, and its last message may be the end of the job. */
    public mayBeDone = (userId: string): boolean => this.wrote && !this.shown && userId === this.agent?.userId;

    /** Whether this event of `userId` leaves its dots where they are: the agent has not said anything. */
    public isSilent = (event: MatrixEvent, data?: IRoomTimelineData): boolean =>
        event.getSender() === this.agent?.userId && !isNewMessage(event, data);

    private onTyping = (_event: MatrixEvent, member: RoomMember): void => {
        if (member.roomId !== this.room.roomId) return;
        if (!member.typing) {
            if (member.userId === this.agent?.userId) this.show(false);
        } else if (member.userId === stepLinesOf(this.room).getAgent()) this.begin(member);
    };

    private begin(agent: RoomMember): void {
        // The typing signal stops after ten minutes, the sentences do not: a message sent then is not a new job.
        if (!stepLinesOf(this.room).getText()) this.since = Date.now();
        this.agent = agent;
        this.wrote = false;
        this.showIn(LIST_AFTER_MS);
    }

    private onTimeline = (
        event: MatrixEvent,
        _room: Room | undefined,
        _toStartOfTimeline: boolean | undefined,
        _removed: boolean,
        data: IRoomTimelineData,
    ): void => {
        if (!this.agent || event.getSender() !== this.agent.userId || !isNewMessage(event, data)) return;
        this.wrote = true;
        this.show(false);
        if (this.agent.typing) this.showIn(BACK_AFTER_MS);
    };

    private showIn(ms: number): void {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.show(!!this.agent?.typing), ms);
    }

    private show(shown: boolean): void {
        window.clearTimeout(this.timer);
        if (shown === this.shown) return;
        this.shown = shown;
        for (const listener of this.listeners) listener();
    }
}

const byRoom = new WeakMap<Room, AgentAtWork>();

/** The one `AgentAtWork` of this room, for as long as the page keeps the room. */
export function agentAtWorkIn(room: Room): AgentAtWork {
    let work = byRoom.get(room);
    if (!work) byRoom.set(room, (work = new AgentAtWork(room)));
    return work;
}
