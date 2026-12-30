/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    EventType,
    type MatrixClient,
    MatrixEvent,
    RelationType,
    Room,
    RoomEvent,
    RoomMember,
    RoomMemberEvent,
} from "matrix-js-sdk/src/matrix";
import { createTestClient } from "test-utils";

import { type AgentAtWork, agentAtWorkIn } from "./AgentAtWork";
import { stepLinesOf } from "./StepLines";

const ROOM = "!room:chat.example";
const AGENT = "@lea.nova:chat.example";
const ME = "@lea:chat.example";

describe("AgentAtWork", () => {
    let room: Room;
    let agent: RoomMember;
    let work: AgentAtWork;
    const heard = vi.fn();
    let client: MatrixClient;

    beforeEach(() => {
        vi.useFakeTimers();
        client = createTestClient();
        room = new Room(ROOM, client, ME);
        agent = new RoomMember(ROOM, AGENT);
        vi.spyOn(room, "getMember").mockReturnValue(agent);
        vi.spyOn(stepLinesOf(room), "getAgent").mockReturnValue(AGENT);
        work = agentAtWorkIn(room);
        work.watch(heard);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    const type = (typing: boolean, member = agent): void => {
        member.typing = typing;
        client.emit(RoomMemberEvent.Typing, new MatrixEvent({}), member);
    };
    const message = (over: object = {}, sender = AGENT): MatrixEvent =>
        new MatrixEvent({ type: EventType.RoomMessage, sender, room_id: ROOM, content: { body: "Voilà" }, ...over });
    const live = { liveEvent: true } as any;
    const receive = (event: MatrixEvent, data = live): boolean =>
        room.emit(RoomEvent.Timeline, event, room, false, false, data);

    it("shows the agent once it has worked for three seconds", () => {
        type(true);
        vi.advanceTimersByTime(2999);
        expect(work.getShown()).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(work.getShown()).toBe(agent);
        type(false);
        expect(work.getShown()).toBeUndefined();
        expect(heard).toHaveBeenCalledTimes(2);
    });

    it("shows nothing for a short job", () => {
        type(true);
        vi.advanceTimersByTime(2000);
        type(false);
        vi.advanceTimersByTime(10_000);
        expect(heard).not.toHaveBeenCalled();
    });

    it("comes back after a message only when the agent goes on", () => {
        type(true);
        vi.advanceTimersByTime(3000);
        receive(message());
        expect(work.getShown()).toBeUndefined();
        expect(work.mayBeDone(AGENT)).toBe(true);
        vi.advanceTimersByTime(4999);
        expect(work.getShown()).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(work.getShown()).toBe(agent);
        expect(work.mayBeDone(AGENT)).toBe(false);
        // Its last message: the typing signal stops a little later.
        receive(message());
        vi.advanceTimersByTime(2500);
        type(false);
        vi.advanceTimersByTime(10_000);
        expect(work.getShown()).toBeUndefined();
        expect(work.mayBeDone(AGENT)).toBe(true);
        type(true);
        expect(work.mayBeDone(AGENT)).toBe(false);
    });

    it("does not take a reaction, an edit, the history or someone else's message for an answer", () => {
        type(true);
        vi.advanceTimersByTime(3000);
        const edit = { "body": "", "m.relates_to": { rel_type: RelationType.Replace, event_id: "$a" } };
        for (const [event, data] of [
            [message({ type: EventType.Reaction }), live],
            [message({ content: edit }), live],
            [message(), { liveEvent: false }],
        ]) {
            expect(work.isSilent(event, data)).toBe(true);
            receive(event, data);
        }
        expect(work.isSilent(message(), live)).toBe(false);
        expect(work.isSilent(message({}, ME), live)).toBe(false);
        receive(message({}, ME));
        expect(work.getShown()).toBe(agent);
    });

    it("ignores other rooms and other people", () => {
        type(true, new RoomMember("!other:chat.example", AGENT));
        type(true, new RoomMember(ROOM, ME));
        vi.advanceTimersByTime(10_000);
        expect(work.getShown()).toBeUndefined();
    });

    it("leaves the dots to Element once the room has no agent that says its steps", () => {
        type(true);
        receive(message());
        type(false);
        expect(work.mayBeDone(AGENT)).toBe(true);
        // Switched off for this person, or a second agent came in.
        vi.mocked(stepLinesOf(room).getAgent).mockReturnValue(undefined);
        type(true);
        expect(work.mayBeDone(AGENT)).toBe(false);
        receive(message());
        expect(work.mayBeDone(AGENT)).toBe(false);
        vi.advanceTimersByTime(10_000);
        expect(work.getShown()).toBeUndefined();
        type(false);
        vi.mocked(stepLinesOf(room).getAgent).mockReturnValue(AGENT);
        type(true);
        vi.advanceTimersByTime(3000);
        expect(work.getShown()).toBe(agent);
    });
});
