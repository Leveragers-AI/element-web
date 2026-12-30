/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useSyncExternalStore } from "react";

/**
 * Leveragers: on a narrow window (an iPad in portrait, a small window), the room list no longer takes a column.
 * It opens over the conversation and closes once a room is chosen. This file holds that state, shared by the
 * drawer (RoomListDrawer.tsx) and the space bar (SpaceTreeLevel.tsx). Element's own collapse (768px and below)
 * and the column width chosen by the person are left alone: the column is only hidden.
 */

/** iPads in portrait are 744 to 834px wide, the 13 inch one 1024. */
const NARROW = "(max-width: 899.98px)";
/** Same width as in _LeveragersDrawer.pcss. Room for the list and the conversation, not for a panel on the right too. */
const NARROW_WITH_PANEL = "(max-width: 1099.98px)";

const listeners = new Set<() => void>();
let open = false;
let sidePanels = 0;

/** Called when a panel opens on the right of the conversation; returns what to call when it closes. */
export function sidePanelOpened(): () => void {
    sidePanels++;
    listeners.forEach((listener) => listener());
    return () => {
        sidePanels--;
        listeners.forEach((listener) => listener());
    };
}

function setOpen(value: boolean): void {
    if (open === value) return;
    open = value;
    listeners.forEach((listener) => listener());
}

function isNarrow(): boolean {
    const query = sidePanels > 0 ? NARROW_WITH_PANEL : NARROW;
    return window.matchMedia?.(query).matches ?? false;
}

function subscribeOpen(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function subscribeNarrow(listener: () => void): () => void {
    const queries = [NARROW, NARROW_WITH_PANEL].map((query) => window.matchMedia?.(query));
    queries.forEach((query) => query?.addEventListener("change", listener));
    const unsubscribe = subscribeOpen(listener);
    return () => {
        queries.forEach((query) => query?.removeEventListener("change", listener));
        unsubscribe();
    };
}

/** Whether the window is too narrow for a room list column, beside the conversation and the panel open on its right. */
export function useNarrowWindow(): boolean {
    return useSyncExternalStore(subscribeNarrow, isNarrow);
}

/** Whether the room list is open over the conversation. */
export function useRoomListOpen(): boolean {
    return useSyncExternalStore(subscribeOpen, () => open);
}

/** Whether the room list covers the conversation right now. */
export function isRoomListOver(): boolean {
    return open && isNarrow();
}

export function toggleRoomList(): void {
    setOpen(!open);
}

export function closeRoomList(): void {
    setOpen(false);
}

/**
 * What a click on a space of the bar does. On a narrow window it shows the rooms of that space: the selected space
 * opens or closes the list instead of leaving the conversation, another space is activated with its list open.
 */
export function withRoomList(selected: boolean | undefined, activate: () => void): () => void {
    return () => {
        if (!isNarrow()) return activate();
        if (selected) return toggleRoomList();
        activate();
        setOpen(true);
    };
}
