/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { composeStories } from "@storybook/react-vite";
import { act, fireEvent, render, screen } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MockViewModel } from "../../../core/viewmodel";
import { AVATAR_RETRY_DELAYS_MS } from "../../../core/hooks/useAvatarImage";
import {
    RoomAvatarView,
    type RoomAvatarViewActions,
    type RoomAvatarViewModel,
    type RoomAvatarViewSnapshot,
} from "./RoomAvatarView";
import * as stories from "./RoomAvatar.stories";

const { Default, SpaceRoom, Clickable } = composeStories(stories);

describe("RoomAvatarView", () => {
    it("renders a round avatar with initial letter", () => {
        const { container } = render(<Default />);
        expect(container).toMatchSnapshot();
    });

    it("renders a square avatar for a space", () => {
        const { container } = render(<SpaceRoom />);
        expect(container).toMatchSnapshot();
    });

    it("renders a clickable avatar", () => {
        const { container } = render(<Clickable />);
        expect(container).toMatchSnapshot();
    });

    it("invokes the click action when the avatar is clicked", async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();

        class TestRoomAvatarViewModel extends MockViewModel<RoomAvatarViewSnapshot> implements RoomAvatarViewActions {
            public onClick: () => void;

            public constructor(snapshot: RoomAvatarViewSnapshot, actions: RoomAvatarViewActions) {
                super(snapshot);
                this.onClick = actions.onClick;
            }
        }

        const vm = new TestRoomAvatarViewModel(
            {
                size: "36px",
                name: "Test Room",
                idName: "!room:example.com",
                urls: ["https://example.com/avatar.png"],
                type: "round",
                isClickable: true,
            },
            { onClick },
        ) as RoomAvatarViewModel;

        render(<RoomAvatarView vm={vm} />);

        await user.click(screen.getByTestId("avatar-img"));

        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("cycles to the next URL on image load error", () => {
        const vm = new MockViewModel<RoomAvatarViewSnapshot>({
            size: "36px",
            name: "Test Room",
            idName: "!room:example.com",
            urls: ["https://example.com/first.png", "https://example.com/fallback.png"],
            type: "round",
            isClickable: false,
        }) as unknown as RoomAvatarViewModel;

        render(<RoomAvatarView vm={vm} />);

        // The image lives inside the avatar root rendered with data-testid="avatar-img".
        const getImg = (): HTMLImageElement => screen.getByTestId("avatar-img").querySelector("img")!;

        // Verify initial URL is the first one.
        expect(getImg()).toHaveAttribute("src", "https://example.com/first.png");

        // Trigger image error on the <img> itself to cycle to the fallback URL.
        fireEvent.error(getImg());

        expect(getImg()).toHaveAttribute("src", "https://example.com/fallback.png");
    });

    it("reloads the last URL after a failure before showing the initial letter for good", () => {
        vi.useFakeTimers();
        try {
            const vm = new MockViewModel<RoomAvatarViewSnapshot>({
                size: "40px",
                name: "Général",
                idName: "!room:example.com",
                urls: ["https://example.com/avatar.png"],
                type: "round",
                isClickable: false,
            }) as unknown as RoomAvatarViewModel;

            render(<RoomAvatarView vm={vm} />);
            const getImg = (): HTMLImageElement | null => screen.getByTestId("avatar-img").querySelector("img");

            // Each failure shows the letter, then the image is requested again after the delay.
            for (const delay of AVATAR_RETRY_DELAYS_MS) {
                fireEvent.error(getImg()!);
                expect(getImg()).toBeNull();
                expect(screen.getByTestId("avatar-img")).toHaveTextContent("G");
                act(() => {
                    vi.advanceTimersByTime(delay);
                });
                expect(getImg()).toHaveAttribute("src", "https://example.com/avatar.png");
            }

            // Out of retries: the letter stays.
            fireEvent.error(getImg()!);
            act(() => {
                vi.advanceTimersByTime(60_000);
            });
            expect(getImg()).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("asks for a failed image again as soon as a service worker takes control of the page", () => {
        const vm = new MockViewModel<RoomAvatarViewSnapshot>({
            size: "40px",
            name: "Général",
            idName: "!room:example.com",
            urls: ["https://example.com/avatar.png"],
            type: "round",
            isClickable: false,
        }) as unknown as RoomAvatarViewModel;

        render(<RoomAvatarView vm={vm} />);
        const getImg = (): HTMLImageElement | null => screen.getByTestId("avatar-img").querySelector("img");

        // The image fails: the letter shows while waiting for the first retry.
        fireEvent.error(getImg()!);
        expect(getImg()).toBeNull();

        // The service worker that authenticates media takes control: the image is asked for again at once.
        act(() => {
            navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
        });
        expect(getImg()).toHaveAttribute("src", "https://example.com/avatar.png");
    });
});
