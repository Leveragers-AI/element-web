/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";

import { _t } from "../../../languageHandler";

/** The document being shown on this device, kept until it is closed or the page is left normally. */
export const SHOWING_KEY = "lvg_doc_showing";

function readShowing(): string | null {
    try {
        return localStorage.getItem(SHOWING_KEY);
    } catch {
        return null;
    }
}

function writeShowing(id: string | null): void {
    try {
        if (id === null) localStorage.removeItem(SHOWING_KEY);
        else localStorage.setItem(SHOWING_KEY, id);
    } catch {
        // Private browsing or blocked storage: no guard, the document just opens.
    }
}

/**
 * Leveragers: the right panel reopens a room's last document after a reload. If showing that document
 * hung or crashed the tab, reopening it would do the same on every reload, and the room could not be
 * reached any more. While a document is shown, its id is kept on the device; closing it, or leaving the
 * page normally (`pagehide`), clears it. Found again when the same document opens, it means the last
 * showing never ended normally: the document then waits for a click (`held`) instead of opening.
 *
 * `id` is the document's MXC URI. A file without one does not come from an event and is never reopened
 * after a reload, so it is never held.
 */
export function useReopenGuard(id: string | undefined): { held: boolean; release: () => void } {
    const [held, setHeld] = useState(() => id !== undefined && readShowing() === id);
    // The card can be handed another document: check that one in turn.
    const [checkedId, setCheckedId] = useState(id);
    if (checkedId !== id) {
        setCheckedId(id);
        setHeld(id !== undefined && readShowing() === id);
    }

    useEffect(() => {
        if (id === undefined || held) return;
        writeShowing(id);
        const clear = (): void => {
            if (readShowing() === id) writeShowing(null);
        };
        window.addEventListener("pagehide", clear);
        return () => {
            window.removeEventListener("pagehide", clear);
            clear();
        };
    }, [id, held]);

    return { held, release: () => setHeld(false) };
}

/** Shown instead of a held document: say why, and let the reader open it again. */
export function ReopenGuardNotice({ onOpen }: { onOpen: () => void }): JSX.Element {
    return (
        <div className="mx_LeveragersTextViewer_blocked" role="status">
            <InfoIcon width="24" height="24" aria-hidden />
            <p>{_t("leveragers_document_viewer|reopen_held")}</p>
            <Button kind="primary" size="md" onClick={onOpen}>
                {_t("leveragers_document_viewer|open_anyway")}
            </Button>
        </div>
    );
}
