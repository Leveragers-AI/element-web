/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "test-utils-rtl";

import { CodeLines, type CopySelection } from "./DocumentCopy";

const TEXT = "un\ndeux\ntrois\nquatre\n";

function setup(): { last: () => CopySelection | null; numbers: HTMLElement[] } {
    const onSelection = vi.fn<(selection: CopySelection | null) => void>();
    render(<CodeLines text={TEXT} highlighted={null} onSelection={onSelection} />);
    return {
        last: () => onSelection.mock.lastCall?.[0] ?? null,
        numbers: screen.getAllByRole("button"),
    };
}

describe("CodeLines", () => {
    it("shows one number per line, without counting the final line break", () => {
        const { numbers } = setup();
        expect(numbers.map((number) => number.textContent)).toEqual(["1", "2", "3", "4"]);
    });

    it("puts a single number in the tab order", () => {
        const { numbers } = setup();
        expect(numbers.filter((number) => number.tabIndex === 0)).toHaveLength(1);
    });

    it("picks a line with Enter and extends the range with Shift + arrow", () => {
        const { last, numbers } = setup();
        fireEvent.click(numbers[1], { detail: 0 });
        expect(last()?.copy().text).toBe("deux");

        fireEvent.keyDown(numbers[1], { key: "ArrowDown", shiftKey: true });
        fireEvent.keyDown(screen.getAllByRole("button")[2], { key: "ArrowDown", shiftKey: true });
        expect(last()?.copy().text).toBe("deux\ntrois\nquatre");
        expect(document.activeElement).toBe(screen.getAllByRole("button")[3]);
    });

    it("moves between lines with the arrows without picking", () => {
        const { last, numbers } = setup();
        numbers[0].focus();
        fireEvent.keyDown(numbers[0], { key: "ArrowDown" });
        expect(document.activeElement).toBe(numbers[1]);
        expect(last()).toBeNull();
    });

    it("picks a range with Shift + click", () => {
        const { last, numbers } = setup();
        fireEvent.pointerDown(numbers[0], { button: 0 });
        fireEvent.pointerDown(numbers[2], { button: 0, shiftKey: true });
        expect(last()?.label).toMatch(/1.*3/);
        expect(last()?.copy().text).toBe("un\ndeux\ntrois");
    });
});
