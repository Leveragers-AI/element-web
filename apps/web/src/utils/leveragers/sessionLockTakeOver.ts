/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Leveragers: "Reprendre ici" on the screen of a window that lost the session to another one. Element only lets
 * that window come back by reloading, then confirming again on the "already open elsewhere" screen. The button
 * leaves a note for this tab only (sessionStorage), reloads, and the next start skips that confirmation.
 */

const KEY = "lvg_take_session_lock";

/** Marks this tab as wanting the session back after the reload that follows. */
export function requestSessionLockTakeOver(): void {
    try {
        window.sessionStorage.setItem(KEY, "1");
    } catch {
        // No storage: the reload still shows Element's confirmation, one more click.
    }
}

/** True once if this tab asked to take the session back; the note is removed either way. */
export function consumeSessionLockTakeOver(): boolean {
    try {
        const asked = window.sessionStorage.getItem(KEY) === "1";
        window.sessionStorage.removeItem(KEY);
        return asked;
    } catch {
        return false;
    }
}
