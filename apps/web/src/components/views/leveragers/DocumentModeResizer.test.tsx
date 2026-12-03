/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";

import {
    CHAT_WIDTH_KEY,
    CHAT_WIDTH_VAR,
    clampChatWidth,
    DocumentModeResizer,
    MIN_CHAT_WIDTH,
    MIN_DOCUMENT_WIDTH,
} from "./DocumentModeResizer";

describe("clampChatWidth", () => {
    it("keeps the conversation and the document usable", () => {
        expect(clampChatWidth(100, 1400)).toBe(MIN_CHAT_WIDTH);
        expect(clampChatWidth(600, 1400)).toBe(600);
        expect(clampChatWidth(1300, 1400)).toBe(1400 - MIN_DOCUMENT_WIDTH);
    });

    it("never goes below the conversation minimum, even in a narrow room", () => {
        expect(clampChatWidth(500, 600)).toBe(MIN_CHAT_WIDTH);
    });
});

describe("DocumentModeResizer", () => {
    function renderInSplit(): HTMLElement {
        const { container } = render(
            <div className="mx_MainSplit">
                <div className="mx_RoomView_body" />
                <DocumentModeResizer />
            </div>,
        );
        const split = container.querySelector<HTMLElement>(".mx_MainSplit")!;
        Object.defineProperty(split, "clientWidth", { value: 1400, configurable: true });
        const chat = container.querySelector<HTMLElement>(".mx_RoomView_body")!;
        chat.getBoundingClientRect = () => ({ width: 400 }) as DOMRect;
        return split;
    }

    beforeEach(() => localStorage.clear());

    it("applies the width remembered on this device", () => {
        localStorage.setItem(CHAT_WIDTH_KEY, "520");
        const { container } = render(
            <div className="mx_MainSplit">
                <DocumentModeResizer />
            </div>,
        );
        // jsdom has no layout: clientWidth is 0, so the width is clamped to the minimum.
        expect(container.querySelector<HTMLElement>(".mx_MainSplit")!.style.getPropertyValue(CHAT_WIDTH_VAR)).toBe(
            `${MIN_CHAT_WIDTH}px`,
        );
    });

    it("is a focusable separator moved with the arrow keys, and a double click resets it", () => {
        const split = renderInSplit();
        const handle = screen.getByRole("separator");
        expect(handle).toHaveAttribute("aria-orientation", "vertical");

        fireEvent.keyDown(handle, { key: "ArrowRight" });
        expect(split.style.getPropertyValue(CHAT_WIDTH_VAR)).toBe("424px");
        expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBe("424");

        fireEvent.doubleClick(handle);
        expect(split.style.getPropertyValue(CHAT_WIDTH_VAR)).toBe("");
        expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBeNull();
    });

    it("tells assistive technologies the conversation width and its range", () => {
        renderInSplit();
        const handle = screen.getByRole("separator");

        fireEvent.keyDown(handle, { key: "ArrowRight" });
        expect(handle).toHaveAttribute("aria-valuenow", "424");
        expect(handle).toHaveAttribute("aria-valuemin", String(MIN_CHAT_WIDTH));
        expect(handle).toHaveAttribute("aria-valuemax", String(1400 - MIN_DOCUMENT_WIDTH));
    });

    it("saves the width where a drag ends, and nothing when the drag is cancelled", () => {
        const split = renderInSplit();
        const handle = screen.getByRole("separator");
        handle.setPointerCapture = () => {};

        fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 400 });
        fireEvent.pointerMove(handle, { pointerId: 1, clientX: 600 });
        expect(split.style.getPropertyValue(CHAT_WIDTH_VAR)).toBe("600px");
        fireEvent.pointerUp(handle, { pointerId: 1, clientX: 640 });
        expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBe("640");

        fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 640 });
        fireEvent.pointerMove(handle, { pointerId: 2, clientX: 300 });
        fireEvent.pointerCancel(handle, { pointerId: 2, clientX: 0 });
        // Back to the saved width, which stays as it was.
        expect(split.style.getPropertyValue(CHAT_WIDTH_VAR)).toBe("640px");
        expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBe("640");
        expect(document.body).not.toHaveClass("mx_LeveragersDocumentViewer_resizing");
    });
});
