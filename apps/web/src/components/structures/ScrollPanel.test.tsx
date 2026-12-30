/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { createRef, type RefObject } from "react";
import { act, fireEvent, render } from "test-utils-rtl";

import ScrollPanel from "./ScrollPanel";

/** [token, height]: a message, or the « new messages » line when it carries the token of the message above it. */
type Tile = [token: string, height: number];

const PANEL_HEIGHT = 750;

/** There is no layout here: tiles are piled up at the bottom of the list, as the theme does. */
describe("ScrollPanel, start of a long reply", () => {
    let panel: RefObject<ScrollPanel | null>;
    let rerender: (tiles: Tile[]) => Promise<void>;
    let width: number;
    let scrollTop: number;
    let hidden: boolean;
    let height: number;

    const isPanel = (el: HTMLElement): boolean => el.classList.contains("mx_ScrollPanel");
    const list = (): HTMLElement => document.querySelector("ol")!;
    const below = (el: HTMLElement): number =>
        Array.from(list().children)
            .slice(Array.from(list().children).indexOf(el))
            .reduce((sum, child) => sum + Number((child as HTMLElement).dataset.height), 0);
    const listHeight = (): number =>
        Math.max(
            parseInt(list().style.height || "0"),
            list().firstElementChild ? below(list().firstElementChild as HTMLElement) : 0,
        );
    const max = (): number => Math.max(0, listHeight() - height);
    const topOf = (index: number): number => (list().children[index] as HTMLElement).offsetTop - scrollTop;

    beforeEach(async () => {
        width = 800;
        scrollTop = 0;
        hidden = false;
        height = PANEL_HEIGHT;
        const define = (name: string, get: (this: HTMLElement) => number, set?: (value: number) => void): void => {
            vi.spyOn(HTMLElement.prototype, name as "scrollTop", "get").mockImplementation(get as () => number);
            if (set) vi.spyOn(HTMLElement.prototype, name as "scrollTop", "set").mockImplementation(set);
        };
        for (const name of ["scrollTop", "scrollHeight", "clientHeight", "offsetHeight", "offsetWidth", "offsetTop"]) {
            Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 0, set: () => {} });
        }
        define(
            "scrollTop",
            () => scrollTop,
            (value) => (scrollTop = Math.min(max(), Math.max(0, value))),
        );
        define("scrollHeight", () => Math.max(height, listHeight()));
        define("clientHeight", function () {
            if (hidden) return 0;
            if (isPanel(this)) return height;
            return this === list() ? listHeight() : Number(this.dataset.height ?? 0);
        });
        define("offsetHeight", () => (hidden ? 0 : height));
        define("offsetWidth", () => (hidden ? 0 : width));
        define("offsetTop", function () {
            return this.parentElement === list() ? listHeight() - below(this) : 0;
        });
        HTMLElement.prototype.scrollBy = function (_x?: unknown, y?: number): void {
            this.scrollTop += y ?? 0;
        };

        panel = createRef();
        const ui = (tiles: Tile[]): React.ReactElement => (
            <ScrollPanel ref={panel}>
                {tiles.map(([token, height], i) => (
                    <li key={i} data-scroll-tokens={token || undefined} data-height={height} />
                ))}
            </ScrollPanel>
        );
        const view = render(ui([]));
        rerender = async (tiles) => {
            view.rerender(ui(tiles));
            await act(async () => {});
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
        for (const name of ["scrollTop", "scrollHeight", "clientHeight", "offsetHeight", "offsetWidth", "offsetTop"]) {
            delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
        }
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollBy;
    });

    const hold = (eventId: string): void =>
        act(() => panel.current!.setReplyStart({ eventId, sender: "@kimi:s", lastPartAt: 0 }));

    it("stops at the first line of a reply taller than the panel", async () => {
        await rerender([["$old", 900]]);
        hold("$reply");
        await rerender([
            ["$old", 900],
            ["$reply", 1500],
        ]);
        expect(topOf(1)).toBeGreaterThanOrEqual(0);
        expect(topOf(1)).toBeLessThan(PANEL_HEIGHT / 4);
        expect(panel.current!.isAtBottom()).toBe(false);
    });

    it("follows the bottom under a reply that fits, whatever shows below it for a moment", async () => {
        await rerender([["$old", 900]]);
        hold("$reply");
        await rerender([
            ["$old", 900],
            ["$reply", 690],
            ["", 100],
        ]);
        expect(panel.current!.isAtBottom()).toBe(true);
    });

    it("follows the bottom when the panel changes size after a reply that fitted", async () => {
        await rerender([["$old", 900]]);
        hold("$reply");
        await rerender([
            ["$old", 900],
            ["$reply", 600],
        ]);
        width = 420;
        await rerender([
            ["$old", 900],
            ["$reply", 1200],
        ]);
        expect(panel.current!.getReplyStart()).toBeNull();
        expect(panel.current!.isAtBottom()).toBe(true);
    });

    it("stops at the first line of a reply that came while the panel was hidden", async () => {
        await rerender([["$old", 900]]);
        hidden = true;
        hold("$reply");
        await rerender([
            ["$old", 900],
            ["$reply", 1500],
        ]);
        hidden = false;
        act(() => panel.current!.checkScroll());
        expect(topOf(1)).toBeGreaterThanOrEqual(0);
        expect(topOf(1)).toBeLessThan(PANEL_HEIGHT / 4);
    });

    it("keeps following the bottom when the panel gets shorter while going there, until the reader scrolls up", async () => {
        const scrolled = (): boolean => fireEvent.scroll(document.querySelector(".mx_ScrollPanel")!);
        const tiles: Tile[] = [
            ["$old", 900],
            ["$reply", 1500],
        ];
        await rerender(tiles);
        act(() => panel.current!.scrollToBottom());
        // The bar shown while a file uploads slides in before the browser reports the scroll
        height = PANEL_HEIGHT - 50;
        scrolled();
        expect(panel.current!.isAtBottom()).toBe(true);
        await rerender([...tiles, ["~file", 100]]);
        expect(panel.current!.isAtBottom()).toBe(true);

        scrollTop -= 30;
        scrolled();
        await rerender([...tiles, ["~file", 100], ["$next", 100]]);
        expect(panel.current!.isAtBottom()).toBe(false);
    });

    it("jumps to the « new messages » line, not to the long message above it", async () => {
        await rerender([
            ["$old", 900],
            ["$read", 1500],
            ["$read", 20],
            ["$new", 1500],
        ]);
        act(() => panel.current!.scrollToToken("$read", 0, 1 / 3));
        expect(topOf(2)).toBe(PANEL_HEIGHT / 3);
        // Coming back to a room: the message itself, where the reader left it
        act(() => panel.current!.scrollToToken("$read", 200, 1));
        expect(topOf(1)).toBe(PANEL_HEIGHT - 200);
    });
});
