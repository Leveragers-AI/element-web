/*
 * Copyright 2026 Leveragers.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
 * Please see LICENSE files in the repository root for full details.
 */

import { act, fireEvent, render, screen } from "@test-utils";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { MockViewModel } from "../viewmodel";
import { AVATAR_RETRY_DELAYS_MS } from "../hooks/useAvatarImage";
import { MemberAvatarView, type MemberAvatarViewSnapshot } from "./MemberAvatarView";

describe("MemberAvatarView (Leveragers)", () => {
    it("asks for a failed image again instead of staying blank", () => {
        vi.useFakeTimers();
        try {
            const vm = new MockViewModel<MemberAvatarViewSnapshot>({
                name: "Nagomi",
                id: "@nagomi:example.com",
                url: "https://example.com/nagomi.png",
                size: "24px",
            });
            const { container } = render(<MemberAvatarView vm={vm} />);
            const img = (): HTMLImageElement | null => container.querySelector("img");

            fireEvent.error(img()!);
            expect(img()).toBeNull();
            expect(screen.getByText("N")).toBeInTheDocument();
            act(() => {
                vi.advanceTimersByTime(AVATAR_RETRY_DELAYS_MS[0]);
            });
            expect(img()).toHaveAttribute("src", "https://example.com/nagomi.png");
        } finally {
            vi.useRealTimers();
        }
    });
});
