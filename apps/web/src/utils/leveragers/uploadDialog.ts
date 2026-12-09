/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useEffect, useState } from "react";

/**
 * Grows the message field of the upload dialog with its text, from its `rows` up to the CSS `max-height`
 * (`_LeveragersUploadDialog.pcss`), after which it scrolls. A height the user set with the resize handle is
 * replaced on the next keystroke.
 */
export function fitCaptionHeight(field: HTMLTextAreaElement | null): void {
    if (!field) return;
    field.style.height = "auto";
    const border = field.offsetHeight - field.clientHeight;
    field.style.height = `${field.scrollHeight + border}px`;
}

/** Whether a drag carries files (and not text or a link dragged from the page). */
function carriesFiles(ev: DragEvent): boolean {
    return !!ev.dataTransfer && Array.from(ev.dataTransfer.types).includes("Files");
}

/**
 * Files dropped anywhere on the window go to `onFiles` (the upload dialog covers the page, so nothing else
 * should receive them). Returns whether files are being dragged over the window, to show a drop hint.
 * Without `onFiles`, does nothing.
 */
export function useFileDrop(onFiles?: (files: File[]) => void): boolean {
    const [dragging, setDragging] = useState(false);
    useEffect(() => {
        if (!onFiles) return;
        let depth = 0; // dragenter / dragleave fire for every element crossed
        const onEnter = (ev: DragEvent): void => {
            if (!carriesFiles(ev)) return;
            ev.preventDefault();
            ev.stopPropagation(); // the room behind does not show its own drop overlay
            depth++;
            setDragging(true);
        };
        const onOver = (ev: DragEvent): void => {
            if (!carriesFiles(ev)) return;
            ev.preventDefault(); // allows the drop
            ev.stopPropagation();
            if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
        };
        const onLeave = (ev: DragEvent): void => {
            if (!carriesFiles(ev)) return;
            ev.stopPropagation();
            depth = Math.max(0, depth - 1);
            if (depth === 0) setDragging(false);
        };
        const onDrop = (ev: DragEvent): void => {
            if (!carriesFiles(ev)) return;
            ev.preventDefault(); // the browser would open the file
            ev.stopPropagation();
            depth = 0;
            setDragging(false);
            const files = Array.from(ev.dataTransfer?.files ?? []);
            if (files.length) onFiles(files);
        };
        window.addEventListener("dragenter", onEnter, true);
        window.addEventListener("dragover", onOver, true);
        window.addEventListener("dragleave", onLeave, true);
        window.addEventListener("drop", onDrop, true);
        return () => {
            window.removeEventListener("dragenter", onEnter, true);
            window.removeEventListener("dragover", onOver, true);
            window.removeEventListener("dragleave", onLeave, true);
            window.removeEventListener("drop", onDrop, true);
        };
    }, [onFiles]);
    return dragging;
}
