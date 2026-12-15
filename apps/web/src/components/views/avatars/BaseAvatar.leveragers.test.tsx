/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { act, fireEvent, render } from "test-utils-rtl";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AVATAR_RETRY_DELAYS_MS } from "@element-hq/web-shared-components";
import { stubClient } from "test-utils/test-utils";

import BaseAvatar from "./BaseAvatar";

describe("BaseAvatar (Leveragers)", () => {
    beforeEach(() => {
        stubClient();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("asks for a failed image again before the initial letter stays", () => {
        const { container } = render(<BaseAvatar name="Nagomi" url="https://example.com/nagomi.png" size="32px" />);
        const img = (): HTMLImageElement | null => container.querySelector("img");

        for (const delay of AVATAR_RETRY_DELAYS_MS) {
            fireEvent.error(img()!);
            expect(img()).toBeNull();
            expect(container).toHaveTextContent("N");
            act(() => {
                vi.advanceTimersByTime(delay);
            });
            expect(img()).toHaveAttribute("src", "https://example.com/nagomi.png");
        }

        fireEvent.error(img()!);
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(img()).toBeNull();
    });

    it("still tries the next URL at once", () => {
        const { container } = render(
            <BaseAvatar name="Nagomi" urls={["https://example.com/a.png", "https://example.com/b.png"]} size="32px" />,
        );
        fireEvent.error(container.querySelector("img")!);
        expect(container.querySelector("img")).toHaveAttribute("src", "https://example.com/b.png");
    });
});
