/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    type IMarkedUnreadEvent,
    type MatrixClient,
    type MatrixEvent,
    type Room,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

// `utils/notifications` is not imported here: it brings in every kind of message, and the menu of a message, which one
// of them loads, uses this file.

/**
 * "Mark as unread from here". The server ignores a read receipt that goes backwards, so the chosen message
 * travels in the room's own "marked unread" flag: apps that do not know the field still show the room as unread.
 */
const FROM_FIELD = "com.leveragers.from";

type MarkedUnreadFrom = IMarkedUnreadEvent & { [FROM_FIELD]?: unknown };

/** The message the room was marked unread from, if any. */
export function getUnreadFrom(room: Room | null | undefined): string | null {
    const mark = room?.getAccountData(EventType.MarkedUnread)?.getContent<MarkedUnreadFrom>();
    const from = mark?.unread ? mark[FROM_FIELD] : undefined;
    return typeof from === "string" && from.startsWith("$") ? from : null;
}

export async function markUnreadFrom(client: MatrixClient, roomId: string, eventId: string): Promise<void> {
    const content: MarkedUnreadFrom = { unread: true, [FROM_FIELD]: eventId };
    await client.setRoomAccountData(roomId, EventType.MarkedUnread, content);
}

/**
 * The person is done with that mark: they answered, or dismissed the line. Without this, the open room would keep
 * counting every reply they have already read.
 */
export async function clearUnreadFrom(client: MatrixClient, room: Room | null | undefined): Promise<void> {
    if (!room || !getUnreadFrom(room)) return;
    try {
        await client.setRoomAccountData(room.roomId, EventType.MarkedUnread, { unread: false });
    } catch (e) {
        logger.warn("Could not clear the unread mark", e);
    }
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
