/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import { nextReplyStart, type ReplyStart, unreadReplyStart } from "./replyStart";

const ME = "@camille:x";
const AGENT = "@kimi:x";
const MINUTE = 60_000;

const event = (id: string, sender: string, ts = 0, extra: object = {}): MatrixEvent =>
    new MatrixEvent({
        event_id: id,
        sender,
        origin_server_ts: ts,
        type: "m.room.message",
        content: { msgtype: "m.text", body: id },
        ...extra,
    });
const edit = (id: string, sender: string): MatrixEvent =>
    event(id, sender, 0, {
        content: { "msgtype": "m.text", "body": id, "m.relates_to": { rel_type: "m.replace", event_id: "$a" } },
    });
const held: ReplyStart = { eventId: "$a", sender: AGENT, lastPartAt: 1000 };

describe("nextReplyStart", () => {
    it("starts at the message that arrives", () => {
        expect(nextReplyStart(null, event("$b", AGENT), ME, false, 5000)).toEqual({
            eventId: "$b",
            sender: AGENT,
            lastPartAt: 5000,
        });
    });

    it("keeps the first part of a reply cut in several messages, however many parts", () => {
        const second = nextReplyStart(held, event("$b", AGENT), ME, false, 11_000);
        expect(second?.eventId).toBe("$a");
        expect(nextReplyStart(second, event("$c", AGENT), ME, false, 21_000)?.eventId).toBe("$a");
    });

    it("moves on to a later message, or somebody else's, once the kept one is read or the reader is there", () => {
        expect(nextReplyStart(held, event("$b", AGENT), ME, false, MINUTE)?.eventId).toBe("$b");
        expect(nextReplyStart(held, event("$b", "@paul:x"), ME, false, 2000)?.eventId).toBe("$b");
    });

    it("keeps the first message missed by a reader who is away", () => {
        expect(nextReplyStart(held, event("$b", "@paul:x"), ME, true, MINUTE)?.eventId).toBe("$a");
    });

    it("ignores our own messages, edits and room changes", () => {
        for (const ev of [
            event("$b", ME),
            edit("$b", AGENT),
            event("$b", AGENT, 0, { type: "m.room.name", state_key: "" }),
        ]) {
            expect(nextReplyStart(held, ev, ME, false, MINUTE)).toBe(held);
        }
    });
});

describe("unreadReplyStart", () => {
    const start = (events: MatrixEvent[], read: string[] = []): string | undefined =>
        unreadReplyStart(events, ME, (id) => read.includes(id))?.eventId;

    it("finds the first unread message after our question", () => {
        expect(start([event("$q", ME), event("$a", AGENT, 1), event("$b", AGENT, 2)])).toBe("$a");
    });

    it("leaves out what was read, and what came long before", () => {
        expect(start([event("$a", AGENT, 1), event("$b", AGENT, 2)], ["$a"])).toBe("$b");
        expect(start([event("$a", AGENT, 0), event("$b", AGENT, 30 * MINUTE)])).toBe("$b");
    });

    it("is empty when everything is read or the last word is ours", () => {
        expect(start([event("$a", AGENT)], ["$a"])).toBeUndefined();
        expect(start([event("$a", AGENT), event("$q", ME)])).toBeUndefined();
        expect(start([])).toBeUndefined();
    });
});
