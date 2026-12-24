/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "test-utils-rtl";

import { CopyableInlineCode } from "./CopyableInlineCode";

const { copyPlainTextToClipboard } = vi.hoisted(() => ({ copyPlainTextToClipboard: vi.fn() }));
vi.mock("@element-hq/element-web-shared-utils", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    copyPlainTextToClipboard: (text: string) => copyPlainTextToClipboard(text),
}));

describe("CopyableInlineCode", () => {
    beforeEach(() => {
        copyPlainTextToClipboard.mockReset().mockResolvedValue(true);
    });

    it("is read by its text, once, then by what it does", () => {
        const { container } = render(<CopyableInlineCode text="Mot2Passe!">Mot2Passe!</CopyableInlineCode>);
        const button = screen.getByRole("button", { name: "Mot2Passe!" });
        expect(button).toHaveAccessibleDescription("Copy");
        // No attribute repeats it: a label is not seen when the text itself is hidden.
        const attributes = [...container.querySelectorAll("*")].flatMap((el) => [...el.attributes]);
        expect(attributes.filter(({ value }) => value.includes("Mot2Passe"))).toEqual([]);
    });

    it("copies its text on a click and says so", async () => {
        render(<CopyableInlineCode text="Mot2Passe!">Mot2Passe!</CopyableInlineCode>);
        fireEvent.click(screen.getByRole("button"));
        expect(copyPlainTextToClipboard).toHaveBeenCalledWith("Mot2Passe!");
        await waitFor(() => expect(screen.getByText("Copied!")).toBeInTheDocument());
    });

    it("copies on Enter, for the keyboard", () => {
        render(<CopyableInlineCode text="id-42">id-42</CopyableInlineCode>);
        fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
        expect(copyPlainTextToClipboard).toHaveBeenCalledWith("id-42");
    });

    it("copies nothing when the click ends a text selection", () => {
        const getSelection = window.getSelection;
        window.getSelection = () => ({ toString: () => "Mot2" }) as Selection;
        render(<CopyableInlineCode text="Mot2Passe!">Mot2Passe!</CopyableInlineCode>);
        fireEvent.click(screen.getByRole("button"));
        expect(copyPlainTextToClipboard).not.toHaveBeenCalled();
        window.getSelection = getSelection;
    });
});
