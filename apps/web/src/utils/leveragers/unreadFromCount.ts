/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type Room } from "matrix-js-sdk/src/matrix";

import { eventTriggersUnreadCount } from "../../Unread";
import { getUnreadFrom } from "./unreadFrom";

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
        .filter(
            (ev) => !ev.isState() && (!ev.threadRootId || ev.isThreadRoot) && eventTriggersUnreadCount(room.client, ev),
        ).length;
}
