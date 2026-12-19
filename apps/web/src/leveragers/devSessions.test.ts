/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect } from "vitest";
import { type IContent, type Room } from "matrix-js-sdk/src/matrix";
import { mkEvent, mkStubRoom, mockStateEventImplementation } from "test-utils";

import {
    DEV_DONE_TAG,
    DEV_LAUNCHER_STATE_EVENT,
    DEV_SECTION_TAGS,
    DEV_SESSION_STATE_EVENT,
    DEV_SETTLED_TAG,
    DEV_SPACE_STATE_EVENT,
    DEV_WORKING_TAG,
    devSectionTag,
    devSessionStatus,
    isDevLauncher,
    isDevSpace,
} from "./devSessions";

/** A room whose state holds one state event of each given type, with an empty state key. */
function mkRoomWithState(state: Record<string, IContent> = {}): Room {
    const roomId = "!room:example.org";
    const room = mkStubRoom(roomId, "Room");
    const events = Object.entries(state).map(([type, content]) =>
        mkEvent({ event: true, type, content, skey: "", user: "@dev:example.org", room: roomId }),
    );
    room.currentState.getStateEvents = mockStateEventImplementation(events) as Room["currentState"]["getStateEvents"];
    return room;
}

describe("devSessions", () => {
    describe("devSessionStatus", () => {
        it.each(["working", "done", "settled"])("reads the status %s", (status) => {
            const room = mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: { status, at: "2026-12-19T12:00:00Z" } });
            expect(devSessionStatus(room)).toBe(status);
        });

        it("is undefined for a room without a session event", () => {
            expect(devSessionStatus(mkRoomWithState())).toBeUndefined();
        });

        it.each([
            { description: "an unknown status", content: { status: "weird" } },
            { description: "no status", content: {} },
            { description: "a status that is not a string", content: { status: 3 } },
            { description: "a status named after an object property", content: { status: "toString" } },
        ])("counts a session event with $description as done", ({ content }) => {
            expect(devSessionStatus(mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: content }))).toBe("done");
        });
    });

    describe("devSectionTag", () => {
        it("gives each status its section tag", () => {
            expect(devSectionTag("done")).toBe(DEV_DONE_TAG);
            expect(devSectionTag("working")).toBe(DEV_WORKING_TAG);
            expect(devSectionTag("settled")).toBe(DEV_SETTLED_TAG);
        });

        it("orders the sections Done, Working, Settled", () => {
            expect(DEV_SECTION_TAGS).toEqual([
                "leveragers.dev.done",
                "leveragers.dev.working",
                "leveragers.dev.settled",
            ]);
        });
    });

    describe("isDevSpace", () => {
        it("is true for a space carrying the Dev Space event", () => {
            expect(isDevSpace(mkRoomWithState({ [DEV_SPACE_STATE_EVENT]: {} }))).toBe(true);
        });

        it("is false for an ordinary space, and without a space", () => {
            expect(isDevSpace(mkRoomWithState())).toBe(false);
            expect(isDevSpace(null)).toBe(false);
            expect(isDevSpace(undefined)).toBe(false);
        });
    });

    describe("isDevLauncher", () => {
        it("is true for a room carrying the launcher event", () => {
            expect(isDevLauncher(mkRoomWithState({ [DEV_LAUNCHER_STATE_EVENT]: {} }))).toBe(true);
        });

        it("is false for a session room and an ordinary room", () => {
            expect(isDevLauncher(mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: { status: "done" } }))).toBe(false);
            expect(isDevLauncher(mkRoomWithState())).toBe(false);
        });
    });
});
