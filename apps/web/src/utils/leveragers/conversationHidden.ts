/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { isRoomListOver } from "./roomListDrawer";

/**
 * Leveragers: whether the conversation is open but cannot be read: a document takes the whole window
 * (_LeveragersDocumentViewer.pcss), or the room list is open over it (_LeveragersDrawer.pcss). What arrives
 * meanwhile stays unread and is notified, as in a conversation that is not open.
 *
 * @param conversation the part of the page that must be on screen, the open conversation by default
 */
export function isConversationHidden(
    conversation: Element | null = document.querySelector(".mx_RoomView_body"),
): boolean {
    return isRoomListOver() || conversation?.checkVisibility?.() === false;
}
