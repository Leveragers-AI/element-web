/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { fireEvent, render } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComposerRow } from "./ComposerRow";

const LINE = 22;

describe("ComposerRow", () => {
    let rowWidth: number;
    let text: { width: number; height: number };

    const renderRow = (extra?: React.ReactNode, lines = 1): HTMLElement => {
        const { container } = render(
            <ComposerRow>
                {extra}
                <div data-beside-text>+</div>
                <div
                    className="mx_BasicMessageComposer_input"
                    role="textbox"
                    style={{ lineHeight: `${LINE}px` }}
                    tabIndex={0}
                >
                    {Array.from({ length: lines }, (_, i) => (
                        <div key={i}>Hello</div>
                    ))}
                </div>
                <div data-beside-text>
                    <button className="mx_MessageComposer_sendMessage">Send</button>
                </div>
            </ComposerRow>,
        );
        return container.querySelector<HTMLElement>(".mx_ComposerRow")!;
    };

    beforeEach(() => {
        rowWidth = 600;
        text = { width: 100, height: LINE };
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => rowWidth);
        vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
        vi.spyOn(Range.prototype, "getClientRects").mockImplementation(
            () => [new DOMRect(0, 0, text.width, text.height)] as unknown as DOMRectList,
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("keeps a short text beside the buttons", () => {
        expect(renderRow()).not.toHaveAttribute("data-two-rows");
    });

    it.each([
        ["wraps", { width: 300, height: 2 * LINE }],
        ["is wider than what the buttons leave", { width: 395, height: LINE }],
    ])("puts above the buttons a text that %s", (_, size) => {
        text = size;
        expect(renderRow()).toHaveAttribute("data-two-rows");
    });

    it("puts above the buttons a text of several lines, and one that answers a message", () => {
        expect(renderRow(undefined, 2)).toHaveAttribute("data-two-rows");
        expect(renderRow(<div className="mx_ReplyPreview" />)).toHaveAttribute("data-two-rows");
    });

    it("gives the text its own line when the buttons leave too little room", () => {
        rowWidth = 340;
        expect(renderRow()).toHaveAttribute("data-two-rows");
    });

    it("writes where the box is empty, not on its buttons", () => {
        const row = renderRow();
        const editor = row.querySelector(".mx_BasicMessageComposer_input");
        fireEvent.click(row.querySelector("button")!);
        expect(editor).not.toHaveFocus();
        fireEvent.click(row);
        expect(editor).toHaveFocus();
    });
});
