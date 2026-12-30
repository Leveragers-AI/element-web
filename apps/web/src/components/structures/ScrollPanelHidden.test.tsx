/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { expect, it } from "vitest";
import React, { createRef } from "react";
import { act, fireEvent, render } from "test-utils-rtl";

import ScrollPanel from "./ScrollPanel";

/** A document in full screen hides the conversation: nothing in it has a size any more. */
it("keeps the reader's place while the conversation is hidden", async () => {
    let hidden = false;
    const measure = (el: HTMLElement, name: string, value: () => number): void => {
        Object.defineProperty(el, name, { configurable: true, get: () => (hidden ? 0 : value()), set: () => {} });
    };
    const panel = createRef<ScrollPanel>();
    const ui = (count: number): React.ReactElement => (
        <ScrollPanel ref={panel}>
            {Array.from({ length: count }, (_, i) => (
                <li key={i} data-scroll-tokens={`$${i}`} />
            ))}
        </ScrollPanel>
    );
    const { rerender } = render(ui(10));
    const scroller = document.querySelector<HTMLElement>(".mx_ScrollPanel")!;
    scroller.checkVisibility = () => !hidden;
    measure(scroller, "clientHeight", () => 500);
    measure(scroller, "scrollHeight", () => 2000);
    measure(scroller, "scrollTop", () => 600);
    document.querySelectorAll("li").forEach((tile, i) => {
        measure(tile, "offsetTop", () => i * 200);
        measure(tile, "clientHeight", () => 200);
    });

    // The reader is in the middle of the conversation.
    fireEvent.scroll(scroller);
    const place = { ...panel.current!.getScrollState() };
    expect(place).toMatchObject({ stuckAtBottom: false, trackedScrollToken: expect.any(String) });

    const list = document.querySelector("ol")!;
    const height = list.style.height;
    hidden = true;
    fireEvent.scroll(scroller);
    rerender(ui(11));
    act(() => panel.current!.checkScroll());
    await act(() => new Promise((resolve) => window.setTimeout(resolve, 300)));

    expect(panel.current!.getScrollState()).toEqual(place);
    expect(list.style.height).toBe(height);
});
