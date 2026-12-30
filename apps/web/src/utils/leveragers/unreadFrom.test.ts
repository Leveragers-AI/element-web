/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { MatrixEvent, PendingEventOrdering, Room, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import { determineUnreadState } from "../../RoomNotifs";
import { NotificationLevel } from "../../stores/notifications/NotificationLevel";
import {
    clearUnreadFrom,
    endVisit,
    getUnreadFrom,
    getVisitUnreadFrom,
    markUnreadFrom,
    startVisit,
    unreadLineEventId,
} from "./unreadFrom";
import { countUnreadFrom } from "./unreadFromCount";

const AGENT = "@kimi:example.org";
let client: MatrixClient;
let room: Room;

function message(id: string, sender = AGENT, content: object = {}): MatrixEvent {
    return new MatrixEvent({
        type: "m.room.message",
        room_id: room.roomId,
        event_id: id,
        sender,
        origin_server_ts: 1,
        content: { msgtype: "m.text", body: id, ...content },
    });
}

function setFlag(content: object): void {
    room.addAccountData([new MatrixEvent({ type: "m.marked_unread", content })]);
}

describe("unreadFrom", () => {
    beforeEach(async () => {
        client = stubClient();
        room = new Room("!room:example.org", client, client.getSafeUserId(), {
            pendingEventOrdering: PendingEventOrdering.Detached,
        });
        await room.addLiveEvents(
            [
                message("$1"),
                message("$2"),
                message("$mine", client.getSafeUserId()),
                message("$3"),
                message("$edit", AGENT, {
                    "m.relates_to": { rel_type: "m.replace", event_id: "$3" },
                    "m.new_content": { msgtype: "m.text", body: "edited" },
                }),
                message("$4"),
            ],
            { addToState: false },
        );
        endVisit();
    });

    it("writes the chosen message in the room's marked-unread flag", async () => {
        await markUnreadFrom(client, room.roomId, "$2");
        expect(client.setRoomAccountData).toHaveBeenCalledWith(room.roomId, "m.marked_unread", {
            "unread": true,
            "com.leveragers.from": "$2",
        });
    });

    it("clears a mark set from a message, and leaves Element's own mark alone", async () => {
        setFlag({ unread: true });
        await clearUnreadFrom(client, room);
        expect(client.setRoomAccountData).not.toHaveBeenCalled();
        setFlag({ "unread": true, "com.leveragers.from": "$2" });
        vi.mocked(client.setRoomAccountData).mockRejectedValueOnce(new Error("offline"));
        await clearUnreadFrom(client, room);
        expect(client.setRoomAccountData).toHaveBeenCalledWith(room.roomId, "m.marked_unread", { unread: false });
    });

    it.each([
        ["no flag", undefined, null],
        ["a room marked as a whole", { unread: true }, null],
        ["a cleared flag", { "unread": false, "com.leveragers.from": "$2" }, null],
        ["something that is not an event", { "unread": true, "com.leveragers.from": 12 }, null],
        ["a chosen message", { "unread": true, "com.leveragers.from": "$2" }, "$2"],
    ])("reads the chosen message: %s", (_name, content, expected) => {
        if (content) setFlag(content);
        expect(getUnreadFrom(room)).toBe(expected);
    });

    it("counts other people's messages from there, without our own or edits", () => {
        setFlag({ "unread": true, "com.leveragers.from": "$2" });
        expect(countUnreadFrom(room)).toBe(3);
        expect(determineUnreadState(room)).toMatchObject({ count: 3, level: NotificationLevel.Notification });
    });

    it("does not count room changes as messages", async () => {
        const rename = new MatrixEvent({
            type: "m.room.name",
            state_key: "",
            room_id: room.roomId,
            event_id: "$name",
            sender: AGENT,
            origin_server_ts: 2,
            content: { name: "New name" },
        });
        await room.addLiveEvents([rename], { addToState: true });
        setFlag({ "unread": true, "com.leveragers.from": "$2" });
        expect(countUnreadFrom(room)).toBe(3);
    });

    it("shows the room as unread without a number when the message is not loaded", () => {
        setFlag({ "unread": true, "com.leveragers.from": "$long-ago" });
        expect(determineUnreadState(room)).toMatchObject({ count: 0, level: NotificationLevel.Notification });
    });

    it("keeps the message while the room is open, once the flag is cleared", () => {
        setFlag({ "unread": true, "com.leveragers.from": "$2" });
        expect(startVisit(room)).toBe("$2");
        setFlag({ unread: false });
        expect(getVisitUnreadFrom(room.roomId)).toBe("$2");
        expect(getVisitUnreadFrom("!other:example.org")).toBeNull();

        // Coming back later: nothing is marked any more
        expect(startVisit(room)).toBeNull();
        expect(getVisitUnreadFrom(room.roomId)).toBeNull();
    });

    it("draws the line under the event before the chosen message", () => {
        const events = room.getLiveTimeline().getEvents();
        expect(unreadLineEventId(events, "$2")).toBe("$1");
        expect(unreadLineEventId(events, "$1")).toBeNull();
        expect(unreadLineEventId(events, "$long-ago")).toBeNull();
        expect(unreadLineEventId(events, null)).toBeNull();
    });
});
