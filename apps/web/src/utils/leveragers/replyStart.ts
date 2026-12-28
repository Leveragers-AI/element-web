/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixEvent, RelationType } from "matrix-js-sdk/src/matrix";

/** Messages one sender posts this close together are one reply (a long answer cut in parts, a file after a text). */
const SAME_REPLY_MS = 15_000;
/** On opening a room, unread messages closer than this to each other are read from the first one. */
const SAME_EXCHANGE_MS = 10 * 60_000;

/** The message to keep in view while the timeline follows new messages. */
export interface ReplyStart {
    eventId: string;
    sender?: string;
    /** When its latest part arrived, on this device's clock. */
    lastPartAt: number;
}

/** A message somebody else wrote, as opposed to ours, an edit, a reaction or a room change. */
function isReply(ev: MatrixEvent, myUserId: string): boolean {
    return (
        ev.getSender() !== myUserId &&
        !ev.isState() &&
        !ev.isRedacted() &&
        !ev.isRelation(RelationType.Replace) &&
        [EventType.RoomMessage, EventType.RoomMessageEncrypted, EventType.Sticker].includes(ev.getType() as EventType)
    );
}

/**
 * Which message to keep in view when `ev` arrives at the bottom of the timeline.
 *
 * @param held the message kept so far, if the reader has not moved since
 * @param missed whether the message kept so far is still to be read, by somebody who is not in front of the app:
 *     the first message they missed then stays the start
 */
export function nextReplyStart(
    held: ReplyStart | null,
    ev: MatrixEvent,
    myUserId: string,
    missed: boolean,
    now = Date.now(),
): ReplyStart | null {
    if (!isReply(ev, myUserId)) return held;
    const sender = ev.getSender();
    const samePart = held && held.sender === sender && now - held.lastPartAt <= SAME_REPLY_MS;
    if (held && (samePart || missed)) return { ...held, lastPartAt: samePart ? now : held.lastPartAt };
    return { eventId: ev.getId()!, sender, lastPartAt: now };
}

/** Where to start reading when a room opens: the first message of the latest unread exchange, if any. */
export function unreadReplyStart(
    events: MatrixEvent[],
    myUserId: string,
    isRead: (eventId: string) => boolean,
): ReplyStart | null {
    let start: MatrixEvent | undefined;
    for (let i = events.length - 1; i >= 0; i--) {
        const ev = events[i];
        if (ev.getSender() === myUserId && !ev.isState()) break;
        if (!isReply(ev, myUserId)) continue;
        if (isRead(ev.getId()!)) break;
        if (start && start.getTs() - ev.getTs() > SAME_EXCHANGE_MS) break;
        start = ev;
    }
    return start ? { eventId: start.getId()!, sender: start.getSender(), lastPartAt: Date.now() } : null;
}
