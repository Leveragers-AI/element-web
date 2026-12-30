/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useContext, useEffect, useLayoutEffect, useState } from "react";

import { SDKContext } from "../../../contexts/SDKContext";
import Modal from "../../../Modal";

/** Whether Escape belongs to what has the focus: an open menu or window, or a field with something typed in it. */
function hasOwnEscape(target: EventTarget | null): boolean {
    if (Modal.hasDialogs()) return true;
    if (!(target instanceof Element)) return false;
    if (target.closest("[role='menu'], [role='dialog'], [role='listbox']")) return true;
    return target instanceof HTMLInputElement && target.value !== "";
}

/** Whether lines or rows are picked in the document, and this key press reaches the bar that lets go of them. */
function picksLines(target: EventTarget | null): boolean {
    const viewer = document
        .querySelector(".mx_LeveragersDocumentCopy_picked")
        ?.closest("[data-testid='document-viewer'], .mx_LeveragersMarkdownViewer");
    return !!viewer && (target === document.body || (target instanceof Node && viewer.contains(target)));
}

interface DocumentFullScreen {
    fullScreen: boolean;
    toggle: () => void;
    /** Leaves full screen, when there is one to leave. */
    leave: () => void;
}

/** Leveragers: full screen of the document viewer. Escape leaves it, and the conversation is found where it was. */
export function useDocumentFullScreen(): DocumentFullScreen {
    const [fullScreen, setFullScreen] = useState(false);
    const resizeNotifier = useContext(SDKContext)?.resizeNotifier;

    useEffect(() => {
        if (!fullScreen) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key !== "Escape" || event.isComposing || hasOwnEscape(event.target)) return;
            // Lines picked in the document: Escape lets go of them first (see DocumentCopy).
            if (picksLines(event.target)) return;
            // The hidden conversation would take it to go back to its latest message.
            event.preventDefault();
            event.stopPropagation();
            setFullScreen(false);
        };
        // Capture phase: the conversation around the card handles Escape before it bubbles up to here.
        document.addEventListener("keydown", onKeyDown, true);
        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, [fullScreen]);

    // The conversation measures nothing while it is hidden: have it catch up when it is shown again.
    useLayoutEffect(() => {
        if (!fullScreen) return;
        return () => resizeNotifier?.notifyTimelineHeightChanged();
    }, [fullScreen, resizeNotifier]);

    return { fullScreen, toggle: () => setFullScreen((value) => !value), leave: () => setFullScreen(false) };
}
