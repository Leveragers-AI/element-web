/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useMemo, useRef, useState } from "react";
import CopyIcon from "@vector-im/compound-design-tokens/assets/web/icons/copy";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";

import { _t } from "../../../languageHandler";
import { copyRichText } from "../../../utils/leveragers/messageCopy";
import {
    type CopyPayload,
    linesPayload,
    splitHighlightedLines,
    splitLines,
} from "../../../utils/leveragers/documentCopy";

/** How long « Copied » stays on a button after a copy. */
const COPIED_MS = 2000;
/** Above this many lines, code is shown as one block, without line numbers to pick from. */
export const MAX_SELECTABLE_LINES = 20_000;

/** Part of a document picked by the reader (lines of code, rows of a table), with what copying it gives. */
export interface CopySelection {
    label: string;
    copy: () => CopyPayload;
    clear: () => void;
}

/** What « Copy all » gives in the current view, and how the button says it. */
export interface CopyAll {
    label: string;
    copy: () => CopyPayload;
}

export async function writeToClipboard(payload: CopyPayload): Promise<boolean> {
    return copyRichText({ text: payload.text, html: payload.html ?? "" });
}

/** « Copied » for a moment after a copy that went through, on whichever control did it. */
export function useCopiedFlag(): [string | null, (key: string, payload: CopyPayload) => void] {
    const [done, setDone] = useState<string | null>(null);
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), []);
    const copy = (key: string, payload: CopyPayload): void => {
        void writeToClipboard(payload).then((ok) => {
            if (!ok) return;
            setDone(key);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setDone(null), COPIED_MS);
        });
    };
    return [done, copy];
}

/** A quiet button with the copy icon and a word, which says « Copied » for a moment once it has copied. */
export function CopyTextButton({
    label,
    done,
    onClick,
    title,
}: {
    label: string;
    done: boolean;
    onClick: () => void;
    title?: string;
}): JSX.Element {
    return (
        <button
            type="button"
            className="mx_LeveragersDocumentCopy_button"
            data-done={done || undefined}
            onClick={onClick}
            title={title}
        >
            {done ? <CheckIcon width="16" height="16" aria-hidden /> : <CopyIcon width="16" height="16" aria-hidden />}
            <span aria-live="polite">{done ? _t("leveragers_document_viewer|copied") : label}</span>
        </button>
    );
}

/**
 * Right end of the viewer's toolbar: « Copy all » (or « Copy the table », « Copy 3 rows »), or, once the reader has
 * picked lines or rows, what is picked, « Copy » and « Deselect ». Always at the same place, never over the document.
 */
export function CopyBar({
    all,
    selection,
}: {
    all: CopyAll | null;
    selection: CopySelection | null;
}): JSX.Element | null {
    const [done, copy] = useCopiedFlag();
    const barRef = useRef<HTMLDivElement>(null);

    // Ctrl/Cmd + C copies the picked lines or rows, unless some text is selected the usual way; Escape lets go.
    useEffect(() => {
        if (!selection) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            // The viewer this bar belongs to: keys pressed elsewhere in the app are left alone.
            const viewer = barRef.current?.closest("[data-testid='document-viewer'], .mx_LeveragersMarkdownViewer");
            const inViewer = event.target instanceof Node && !!viewer?.contains(event.target);
            if (!inViewer && event.target !== document.body) return;
            if (event.key === "Escape") {
                // Escape lets go of the lines first; the next one does what it does elsewhere in the app.
                event.stopPropagation();
                selection.clear();
                return;
            }
            const textSelected = !!window.getSelection()?.toString();
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && !textSelected) {
                event.preventDefault();
                copy("selection", selection.copy());
            }
        };
        // Capture phase: the app handles Escape and shortcuts before they would bubble up to here.
        document.addEventListener("keydown", onKeyDown, true);
        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, [selection, copy]);

    if (selection) {
        return (
            <div className="mx_LeveragersDocumentCopy_bar" ref={barRef}>
                <span className="mx_LeveragersDocumentCopy_picked">{selection.label}</span>
                <CopyTextButton
                    label={_t("action|copy")}
                    done={done === "selection"}
                    onClick={() => copy("selection", selection.copy())}
                    title={_t("leveragers_document_viewer|copy_shortcut")}
                />
                <button type="button" className="mx_LeveragersDocumentCopy_deselect" onClick={selection.clear}>
                    {_t("leveragers_document_viewer|deselect")}
                </button>
            </div>
        );
    }
    if (!all) return null;
    return (
        <div className="mx_LeveragersDocumentCopy_bar">
            <CopyTextButton label={all.label} done={done === "all"} onClick={() => copy("all", all.copy())} />
        </div>
    );
}

/**
 * Code or text with line numbers to pick from: a click on a number picks its line, Shift + click or a drag picks
 * a range. Colours come from highlight.js when it has the language (`html`, one string per line).
 */
export function CodeLines({
    text,
    highlighted,
    onSelection,
}: {
    text: string;
    highlighted: string | null;
    onSelection: (selection: CopySelection | null) => void;
}): JSX.Element {
    const lines = useMemo(() => splitLines(text), [text]);
    const htmlLines = useMemo(() => {
        if (highlighted === null) return null;
        const split = splitHighlightedLines(highlighted);
        // Should always match; if highlight.js ever changed the line breaks, show the text without colours.
        return split.length === lines.length ? split : null;
    }, [highlighted, lines.length]);
    const [range, setRange] = useState<{ anchor: number; from: number; to: number } | null>(null);
    const dragging = useRef(false);

    useEffect(() => setRange(null), [text]);

    useEffect(() => {
        const stop = (): void => {
            dragging.current = false;
        };
        window.addEventListener("pointerup", stop);
        return () => window.removeEventListener("pointerup", stop);
    }, []);

    useEffect(() => {
        if (!range) {
            onSelection(null);
            return;
        }
        const { from, to } = range;
        onSelection({
            label:
                from === to
                    ? _t("leveragers_document_viewer|picked_line", { line: from + 1 })
                    : _t("leveragers_document_viewer|picked_lines", { from: from + 1, to: to + 1 }),
            copy: () => linesPayload(lines, from, to),
            clear: () => setRange(null),
        });
    }, [range, lines, onSelection]);
    useEffect(() => () => onSelection(null), [onSelection]);

    const pick = (line: number, extend: boolean): void =>
        setRange((current) =>
            extend && current
                ? { anchor: current.anchor, from: Math.min(current.anchor, line), to: Math.max(current.anchor, line) }
                : { anchor: line, from: line, to: line },
        );

    const digits = String(lines.length).length;

    return (
        <div
            className="mx_LeveragersDocumentCopy_lines"
            style={{ "--lvg-gutter-digits": digits } as React.CSSProperties}
        >
            {lines.map((line, index) => {
                const picked = !!range && index >= range.from && index <= range.to;
                return (
                    <div
                        // Lines have no identity of their own: their position is it.
                        key={index}
                        className="mx_LeveragersDocumentCopy_line"
                        data-picked={picked || undefined}
                    >
                        <button
                            type="button"
                            className="mx_LeveragersDocumentCopy_number"
                            aria-pressed={picked}
                            aria-label={_t("leveragers_document_viewer|pick_line", { line: index + 1 })}
                            title={_t("leveragers_document_viewer|pick_line_hint")}
                            onPointerDown={(event) => {
                                if (event.button !== 0) return;
                                // No text selection while dragging over the numbers; the number still takes the focus,
                                // so Ctrl/Cmd + C and Escape reach the viewer.
                                event.preventDefault();
                                event.currentTarget.focus({ focusVisible: false });
                                dragging.current = true;
                                pick(index, event.shiftKey);
                            }}
                            onPointerEnter={() => {
                                if (dragging.current) pick(index, true);
                            }}
                            onClick={(event) => {
                                // Keyboard (Enter, Space): the pointer already picked on a mouse click.
                                if (event.detail === 0) pick(index, event.shiftKey);
                            }}
                        >
                            {index + 1}
                        </button>
                        {htmlLines ? (
                            <code dangerouslySetInnerHTML={{ __html: htmlLines[index] || "​" }} />
                        ) : (
                            <code>{line || "​"}</code>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
