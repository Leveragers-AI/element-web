/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type IMarkedUnreadEvent, type MatrixClient, type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";

import { eventTriggersUnreadCount } from "../../Unread";
import { getMarkedUnreadState, MARKED_UNREAD_TYPE_STABLE } from "../notifications";

/**
 * "Mark as unread from here". The server ignores a read receipt that goes backwards, so the chosen message
 * travels in the room's own "marked unread" flag: apps that do not know the field still show the room as unread.
 */
const FROM_FIELD = "com.leveragers.from";

type MarkedUnreadFrom = IMarkedUnreadEvent & { [FROM_FIELD]?: unknown };

/** The message the room was marked unread from, if any. */
export function getUnreadFrom(room: Room | null | undefined): string | null {
    if (!room || !getMarkedUnreadState(room)) return null;
    const from = room.getAccountData(MARKED_UNREAD_TYPE_STABLE)?.getContent<MarkedUnreadFrom>()[FROM_FIELD];
    return typeof from === "string" && from.startsWith("$") ? from : null;
}

export async function markUnreadFrom(client: MatrixClient, roomId: string, eventId: string): Promise<void> {
    const content: MarkedUnreadFrom = { unread: true, [FROM_FIELD]: eventId };
    await client.setRoomAccountData(roomId, MARKED_UNREAD_TYPE_STABLE, content);
}

/**
 * How many messages from other people there are from the chosen message to the end. 0 when the room is not marked, or
 * when that message is not loaded: the room then shows as unread without a number.
 */
export function countUnreadFrom(room: Room): number {
    const from = getUnreadFrom(room);
    if (!from) return 0;
    const events = room.getLiveTimeline().getEvents();
    const start = events.findIndex((ev) => ev.getId() === from);
    if (start < 0) return 0;
    return events
        .slice(start)
        .filter((ev) => (!ev.threadRootId || ev.isThreadRoot) && eventTriggersUnreadCount(room.client, ev)).length;
}

// Opening a room clears its flag, so the message is kept here for as long as the room stays open.
let visit: { roomId: string; from: string } | null = null;

/** Called when switching to a room, before its flag is cleared. */
export function startVisit(room: Room | null | undefined): string | null {
    const from = getUnreadFrom(room);
    visit = room && from ? { roomId: room.roomId, from } : null;
    return from;
}

export function getVisitUnreadFrom(roomId: string | undefined): string | null {
    return visit && visit.roomId === roomId ? visit.from : null;
}

export function endVisit(): void {
    visit = null;
}

/** The event the "New messages" line is drawn under: the one just before the chosen message. */
export function unreadLineEventId(events: MatrixEvent[], from: string | null): string | null {
    if (!from) return null;
    const index = events.findIndex((ev) => ev.getId() === from);
    return index > 0 ? (events[index - 1].getId() ?? null) : null;
}
