/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import parse, { type Element as ParserElement } from "html-react-parser";
import { act, fireEvent, render, screen } from "test-utils-rtl";

import CodeBlock from "./CodeBlock";

describe("CodeBlock", () => {
    let measure: () => void;
    let height: number;

    beforeEach(() => {
        vi.stubGlobal(
            "ResizeObserver",
            class {
                public constructor(callback: () => void) {
                    measure = callback;
                }
                public observe(): void {}
                public unobserve(): void {}
                public disconnect(): void {}
            },
        );
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const renderCode = (html: string): void => {
        render(<>{parse(html, { replace: (node) => <CodeBlock preNode={node as ParserElement} /> })}</>);
    };

    it("offers to expand a block of a few long lines once they wrap past its height (Leveragers)", () => {
        height = 200;
        renderCode('<pre><code class="language-python">one = long_line</code></pre>');
        act(() => measure());
        expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();

        height = 420;
        act(() => measure());
        fireEvent.click(screen.getByRole("button", { name: "Expand" }));
        expect(document.querySelector("pre")).not.toHaveClass("mx_EventTile_collapsedCodeBlock");
        fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
        expect(document.querySelector("pre")).toHaveClass("mx_EventTile_collapsedCodeBlock");
    });
});
