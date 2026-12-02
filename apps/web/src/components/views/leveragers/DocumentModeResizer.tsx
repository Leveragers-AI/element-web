/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useCallback, useEffect, useRef } from "react";

import { _t } from "../../../languageHandler";

/** CSS variable read by the document mode layout (res/css/views/leveragers). */
export const CHAT_WIDTH_VAR = "--lvg-doc-chat-width";
/** Where the chosen width is kept: a per-device convenience, lost with the local storage. */
export const CHAT_WIDTH_KEY = "lvg_doc_chat_width";
/** The conversation column never goes below this. */
export const MIN_CHAT_WIDTH = 280;
/** The document never goes below this. */
export const MIN_DOCUMENT_WIDTH = 400;
const KEY_STEP = 24;

/** Clamps a conversation width so that both columns stay usable in a room this wide. */
export function clampChatWidth(width: number, roomWidth: number): number {
    const max = Math.max(MIN_CHAT_WIDTH, roomWidth - MIN_DOCUMENT_WIDTH);
    return Math.round(Math.min(Math.max(width, MIN_CHAT_WIDTH), max));
}

function readSaved(): number | null {
    try {
        const value = Number(localStorage.getItem(CHAT_WIDTH_KEY));
        return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
        return null;
    }
}

function save(width: number | null): void {
    try {
        if (width === null) localStorage.removeItem(CHAT_WIDTH_KEY);
        else localStorage.setItem(CHAT_WIDTH_KEY, String(width));
    } catch {
        // Private browsing or blocked storage: the width just isn't remembered.
    }
}

/**
 * Handle between the conversation and the document, in document mode (Leveragers). Dragging it, or
 * the arrow keys, set the conversation width; a double click goes back to the default width.
 * The width goes in a CSS variable on `.mx_MainSplit`, so Element's own right panel width (used by
 * the other cards) is left alone.
 */
export function DocumentModeResizer(): JSX.Element {
    const handle = useRef<HTMLDivElement>(null);

    const split = (): HTMLElement | null => handle.current?.closest<HTMLElement>(".mx_MainSplit") ?? null;

    const apply = useCallback((width: number | null): void => {
        const el = split();
        if (!el) return;
        if (width === null) el.style.removeProperty(CHAT_WIDTH_VAR);
        else el.style.setProperty(CHAT_WIDTH_VAR, `${clampChatWidth(width, el.clientWidth)}px`);
    }, []);

    useEffect(() => {
        const saved = readSaved();
        if (saved !== null) apply(saved);
    }, [apply]);

    const currentWidth = (): number => {
        const chat = split()?.querySelector<HTMLElement>(":scope > .mx_RoomView_body");
        return chat?.getBoundingClientRect().width ?? MIN_CHAT_WIDTH;
    };

    const setWidth = (width: number): void => {
        const el = split();
        if (!el) return;
        const clamped = clampChatWidth(width, el.clientWidth);
        apply(clamped);
        save(clamped);
    };

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
        const el = split();
        if (!el || e.button !== 0) return;
        e.preventDefault();
        const left = el.getBoundingClientRect().left;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        // The document's frame would otherwise swallow the pointer while it crosses it.
        document.body.classList.add("mx_LeveragersDocumentViewer_resizing");
        const onMove = (ev: PointerEvent): void => apply(ev.clientX - left);
        const onUp = (ev: PointerEvent): void => {
            target.removeEventListener("pointermove", onMove);
            target.removeEventListener("pointerup", onUp);
            target.removeEventListener("pointercancel", onUp);
            document.body.classList.remove("mx_LeveragersDocumentViewer_resizing");
            setWidth(ev.clientX - left);
        };
        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onUp);
        target.addEventListener("pointercancel", onUp);
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setWidth(currentWidth() + (e.key === "ArrowRight" ? KEY_STEP : -KEY_STEP));
    };

    const onDoubleClick = (): void => {
        save(null);
        apply(null);
    };

    return (
        <div
            ref={handle}
            className="mx_LeveragersDocumentViewer_resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label={_t("leveragers_document_viewer|resize")}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onKeyDown={onKeyDown}
            onDoubleClick={onDoubleClick}
        />
    );
}
