/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { findWords } from "./roomSearch";

/**
 * Leveragers: the searched words, marked in the message a search result leads to.
 *
 * The browser paints them (CSS Custom Highlight API, `::highlight()` in _LeveragersRoomSearch.pcss): the message itself
 * is not touched. A browser without it only misses the marks, the message is still outlined.
 */
const NAME = "leveragers-room-search";
/** The conversation loads around the message, then draws it again as images and receipts come in. */
const FOLLOW_MS = 10_000;

let timer: ReturnType<typeof setInterval> | undefined;

function mark(eventId: string, term: string): void {
    const body = document.querySelector(`.mx_RoomView_MessageList [data-event-id="${CSS.escape(eventId)}"]`);
    if (!body) return;
    const ranges: Range[] = [];
    // A folded copy of the text sits in screen reader parts and buttons: the marks only show where it is drawn.
    const nodes = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
        const node = nodes.currentNode as Text;
        if (!node.parentElement?.closest(".mx_EventTile_body, .mx_MPreviewTile, [class*='_tile_']")) continue;
        for (const [start, end] of findWords(node.data, term)) {
            const range = document.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            ranges.push(range);
        }
    }
    CSS.highlights.set(NAME, new Highlight(...ranges));
}

export function clearSearchHighlight(): void {
    clearInterval(timer);
    if (typeof CSS !== "undefined" && "highlights" in CSS) CSS.highlights.delete(NAME);
}

export function highlightInConversation(eventId: string, term: string): void {
    clearSearchHighlight();
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const until = Date.now() + FOLLOW_MS;
    timer = setInterval(() => {
        mark(eventId, term);
        if (Date.now() > until) clearInterval(timer);
    }, 250);
}
