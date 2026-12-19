/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { composeStories } from "@storybook/react-vite";
import { render } from "@test-utils";
import { describe, it, expect } from "vitest";
import React from "react";

import * as stories from "./RoomListHeaderView.stories";

const { Default, NoSpaceMenu, CollapseSections, ExpandSections, NoComposeMenu } = composeStories(stories);

describe("RoomListHeaderView", () => {
    it("renders the default state", () => {
        const { container } = render(<Default />);
        expect(container).toMatchSnapshot();
    });

    // Leveragers: no "+" at all when the app asks for it (outside a space)
    it("renders no compose button when hideComposeMenu is set", () => {
        const { queryByRole, unmount } = render(<Default />);
        expect(queryByRole("button", { name: "New" })).toBeInTheDocument();
        unmount();
        const hidden = render(<Default hideComposeMenu={true} />);
        expect(hidden.queryByRole("button", { name: "New" })).not.toBeInTheDocument();
        expect(hidden.queryByRole("button", { name: "Start chat" })).not.toBeInTheDocument();
    });

    it("renders without space menu", () => {
        const { container } = render(<NoSpaceMenu />);
        expect(container).toMatchSnapshot();
    });

    it("renders collapse button", () => {
        const { container } = render(<CollapseSections />);
        expect(container).toMatchSnapshot();
    });

    it("renders expand button", () => {
        const { container } = render(<ExpandSections />);
        expect(container).toMatchSnapshot();
    });

    it("renders the start chat button only when the user can start a chat", () => {
        const { getByRole, queryByRole, rerender } = render(<NoComposeMenu />);
        expect(getByRole("button", { name: "Start chat" })).toBeInTheDocument();

        rerender(<NoComposeMenu canStartChat={false} />);
        expect(queryByRole("button", { name: "Start chat" })).not.toBeInTheDocument();
        // Nothing can be created, so the compose menu is not rendered either
        expect(queryByRole("button", { name: "New" })).not.toBeInTheDocument();
    });

    it("should bind the collapse all sections action", () => {
        const { getByRole } = render(<CollapseSections />);
        const collapseButton = getByRole("button", { name: "Collapse all sections" });
        collapseButton.click();
        expect(CollapseSections.args?.collapseOrExpandSections).toHaveBeenCalled();
    });

    it("renders no New session button outside a Dev Space", () => {
        const { queryByRole } = render(<Default />);
        expect(queryByRole("button", { name: "New session" })).not.toBeInTheDocument();
    });

    it("renders the New session button in a Dev Space and binds it", () => {
        const { getByRole } = render(<Default canCreateDevSession={true} />);
        const button = getByRole("button", { name: "New session" });
        expect(button).toBeEnabled();
        button.click();
        expect(Default.args?.createDevSession).toHaveBeenCalled();
    });

    it("disables the New session button while a session opens", () => {
        const { getByRole } = render(<Default canCreateDevSession={true} isCreatingDevSession={true} />);
        expect(getByRole("button", { name: "New session" })).toBeDisabled();
    });
});
