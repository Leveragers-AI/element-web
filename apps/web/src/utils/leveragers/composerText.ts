/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { throttle, type DebouncedFunc } from "lodash";
import { logger } from "matrix-js-sdk/src/logger";

import { setSelection } from "../../editor/caret";
import { getCaretOffsetAndText } from "../../editor/dom";
import type EditorModel from "../../editor/model";
import { type PartCreator, type SerializedPart } from "../../editor/parts";

/** A message composer on screen. */
export interface OpenComposer {
    /** Where the draft of its conversation is stored. */
    getKey(): string;
    getModel(): EditorModel;
    /** The field the user types in. */
    getEditor(): HTMLDivElement | null | undefined;
}

const openComposers = new Set<OpenComposer>();

/** Lets `putTextBack` reach a composer. The returned function forgets it: call it when the composer goes away. */
export function registerComposer(composer: OpenComposer): () => void {
    openComposers.add(composer);
    return () => openComposers.delete(composer);
}

/** `text`, then what is already written, on a new line. */
function textFirst(text: string, written: SerializedPart[], pc: PartCreator): SerializedPart[] {
    const parts = text
        .split(/\r\n|\r|\n/)
        .flatMap((line, i) => [...(i > 0 ? [pc.newline()] : []), ...pc.plainWithEmoji(line)]);
    if (written.some((part) => part.text)) parts.push(pc.newline());
    return [...parts.map((part) => part.serialize()), ...written];
}

/**
 * The upload dialogs give focus back to the composer when they close, and the browser then puts the caret before
 * the text: put it after, to go on typing. Never when the user clicked somewhere in the text.
 */
function caretAfterText(editor: HTMLDivElement, model: EditorModel): void {
    const onFocus = (): void => {
        setTimeout(() => {
            const selection = document.getSelection();
            if (!editor.isConnected || !selection || editor.matches(":active")) return;
            if (getCaretOffsetAndText(editor, selection).caret.offset > 0) return;
            setSelection(editor, model, model.getPositionAtEnd());
        });
    };
    editor.addEventListener("focus", onFocus, { once: true });
}

/**
 * Gives a text that was not sent back to its conversation: into the composer when it is on screen, else into the
 * stored draft that the composer reads when it opens. Whatever was written there since stays, below the text.
 */
export function putTextBack(key: string, text: string, pc: PartCreator): void {
    let open: OpenComposer | undefined;
    for (const composer of openComposers) {
        if (composer.getKey() === key) open = composer; // the last one opened
    }
    if (open) {
        const model = open.getModel();
        const editor = open.getEditor();
        model.reset(textFirst(text, model.serializeParts(), pc));
        if (editor) caretAfterText(editor, model);
        return;
    }
    let draft: { parts?: SerializedPart[] } = {};
    try {
        draft = JSON.parse(localStorage.getItem(key) ?? "{}");
    } catch (e) {
        logger.error("Unreadable draft, replaced", e);
    }
    localStorage.setItem(key, JSON.stringify({ ...draft, parts: textFirst(text, draft.parts ?? [], pc) }));
}

/** How long a typed text can stay unsaved. */
const SAVE_EVERY_MS = 1000;

/**
 * Saves a draft while it is being typed, and as soon as the page is hidden or closed. Safari on iPad can reload a
 * page, or drop it from memory, without the `beforeunload` event Element relies on.
 */
export class DraftSaver {
    /** Call on every change: saves within a second. */
    public readonly saveSoon: DebouncedFunc<() => void>;

    public constructor(save: () => void) {
        this.saveSoon = throttle(
            () => {
                try {
                    save();
                } catch (e) {
                    logger.error("Failed to save the draft", e); // storage full
                }
            },
            SAVE_EVERY_MS,
            { leading: false },
        );
    }

    public start(): void {
        document.addEventListener("visibilitychange", this.saveNow);
        window.addEventListener("pagehide", this.saveNow);
    }

    public stop(): void {
        document.removeEventListener("visibilitychange", this.saveNow);
        window.removeEventListener("pagehide", this.saveNow);
        this.saveSoon.cancel();
    }

    /** Only what has just been typed: nothing to do when it is already saved. */
    private readonly saveNow = (): void => {
        this.saveSoon.flush();
    };
}
