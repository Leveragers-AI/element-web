/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type PropsWithChildren, useEffect, useLayoutEffect, useRef } from "react";

/** Under this width, the text has its own line whatever it says. */
const MIN_TEXT_WIDTH = 150;
/** The send button and its gap: counted before it shows, so that the first letter does not move the text. */
const SEND_WIDTH = 38;

const EDITOR = ".mx_BasicMessageComposer_input";

/** The size of what is written, without the box around it. */
function textSize(line: Element): { width: number; height: number } {
    const range = document.createRange();
    range.selectNodeContents(line);
    const rects = Array.from(range.getClientRects?.() ?? []);
    if (!rects.length) return { width: 0, height: 0 };
    return {
        width: Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left)),
        height: Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)),
    };
}

/** Whether the text goes above the buttons: from its second line, for a reply, or without room beside them. */
export function needsTwoRows(row: HTMLElement): boolean {
    const editor = row.querySelector<HTMLElement>(EDITOR);
    // Nothing to measure while the box is not on screen
    if (!editor || !row.clientWidth) return false;
    if (row.querySelector(":scope > .mx_ReplyPreview") || editor.children.length > 1) return true;

    const style = getComputedStyle(row);
    const gap = parseFloat(style.columnGap) || 0;
    let room = row.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    for (const beside of row.querySelectorAll<HTMLElement>(":scope > [data-beside-text]")) {
        if (beside.offsetWidth) room -= beside.offsetWidth + gap;
    }
    if (!row.querySelector(".mx_MessageComposer_sendMessage")) room -= SEND_WIDTH;
    if (room < MIN_TEXT_WIDTH) return true;

    const { width, height } = textSize(editor.firstElementChild ?? editor);
    // A line of text is at most as high as the buttons beside it
    if (height > (parseFloat(getComputedStyle(editor).lineHeight) || Infinity) * 1.6) return true;
    return width > room - 12;
}

/**
 * The message box, the same as in our iPhone and Android apps: "+", the text, then the buttons, on one line. The text
 * goes above the buttons when it needs more room (`data-two-rows`, see _LeveragersComposer.pcss).
 */
export function ComposerRow({ children }: PropsWithChildren): JSX.Element {
    const ref = useRef<HTMLDivElement>(null);

    // The buttons come and go with what is written: measured again at each render
    useLayoutEffect(() => {
        ref.current?.toggleAttribute("data-two-rows", needsTwoRows(ref.current));
    });

    useEffect(() => {
        const row = ref.current;
        if (!row) return;
        const update = (): void => void row.toggleAttribute("data-two-rows", needsTwoRows(row));
        // The editor writes its text itself, and the buttons of the row change without it
        const mutations = new MutationObserver(update);
        mutations.observe(row, { childList: true, characterData: true, subtree: true });
        const resizes = new ResizeObserver(update);
        resizes.observe(row);
        // The empty parts of the box belong to the text
        const onClick = (ev: MouseEvent): void => {
            if (ev.target === row) row.querySelector<HTMLElement>(EDITOR)?.focus();
        };
        row.addEventListener("click", onClick);
        return () => {
            mutations.disconnect();
            resizes.disconnect();
            row.removeEventListener("click", onClick);
        };
    }, []);

    return (
        <div ref={ref} className="mx_MessageComposer_row mx_ComposerRow">
            {children}
        </div>
    );
}
