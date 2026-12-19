/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi } from "vitest";
import { KnownMembership, type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { mkEvent, mkStubRoom, mockStateEventImplementation } from "test-utils";

import { DevSessionFilter } from "./DevSessionFilter";
import { DefaultTagID } from "../tag";
import {
    DEV_DONE_TAG,
    DEV_SESSION_STATE_EVENT,
    DEV_SETTLED_TAG,
    DEV_WORKING_TAG,
} from "../../../../leveragers/devSessions";

/** A room whose state holds a session event with the given status, or no session event at all. */
function mkRoom(sessionStatus?: string): Room {
    const roomId = "!room:example.org";
    const room = mkStubRoom(roomId, "Room");
    const events: MatrixEvent[] = [];
    if (sessionStatus !== undefined) {
        const content = { status: sessionStatus, at: "2026-12-19T12:00:00Z" };
        events.push(
            mkEvent({ event: true, type: DEV_SESSION_STATE_EVENT, content, skey: "", room: roomId, user: "@dev:a.b" }),
        );
    }
    room.currentState.getStateEvents = mockStateEventImplementation(events) as Room["currentState"]["getStateEvents"];
    return room;
}

describe("DevSessionFilter", () => {
    const filter = new DevSessionFilter();

    it.each([
        { status: "done", tag: DEV_DONE_TAG },
        { status: "working", tag: DEV_WORKING_TAG },
        { status: "settled", tag: DEV_SETTLED_TAG },
        { status: "weird", tag: DEV_DONE_TAG },
    ])("gives a session whose status is $status the key $tag", ({ status, tag }) => {
        expect(filter.keyFor(mkRoom(status))).toBe(tag);
    });

    it("gives a session its status key even when the person tagged it", () => {
        const room = mkRoom("working");
        room.tags[DefaultTagID.Favourite] = {};
        expect(filter.keyFor(room)).toBe(DEV_WORKING_TAG);
    });

    it("gives no key to a pending invitation to a session", () => {
        const room = mkRoom("done");
        vi.mocked(room.getMyMembership).mockReturnValue(KnownMembership.Invite);
        expect(filter.keyFor(room)).toBeUndefined();
    });

    it("gives no key to a room that is not a session", () => {
        expect(filter.keyFor(mkRoom())).toBeUndefined();
    });
});
