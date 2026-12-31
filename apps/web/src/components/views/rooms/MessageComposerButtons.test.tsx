/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "test-utils-rtl";
import { createTestClient, getRoomContext, mkStubRoom } from "test-utils";

import MatrixClientContext from "../../../contexts/MatrixClientContext";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import MessageComposerButtons, { VoiceMessageButton } from "./MessageComposerButtons";
import { ScopedRoomContextProvider } from "../../../contexts/ScopedRoomContext.tsx";
import { type RoomContextType } from "../../../contexts/RoomContext.ts";
import { RoomUploadContextProvider } from "../../../viewmodels/room/RoomUploadViewModel.tsx";

describe("MessageComposerButtons", () => {
    // @ts-ignore - we're deliberately not implementing the whole interface here, but
    // can't use Partial<> for types because it'll annoy TS more than it helps.
    const mockProps: React.ComponentProps<typeof MessageComposerButtons> = {
        addEmoji: () => false,
        haveRecording: false,
        isStickerPickerOpen: false,
        menuPosition: undefined,
        setStickerPickerOpen: () => {},
        toggleButtonMenu: () => {},
    };

    const mockClient = createTestClient();
    vi.spyOn(MatrixClientPeg, "get").mockReturnValue(mockClient);

    function getButtonLabels() {
        const getLabels = (elements: HTMLElement[]): string[] =>
            elements
                .map((element) => element.getAttribute("aria-label"))
                .filter((label): label is string => label !== null);

        const mainLabels: Array<string | string[]> = getLabels(screen.queryAllByRole("button"));
        const menuLabels = getLabels(screen.queryAllByRole("menuitem"));

        if (menuLabels.length) {
            mainLabels.push(getLabels(screen.queryAllByRole("menuitem")));
        }

        return mainLabels;
    }

    function wrapAndRender(component: React.ReactElement) {
        const mockRoom = mkStubRoom("myfakeroom", "myfakeroom", mockClient) as any;
        const defaultRoomContext: RoomContextType = getRoomContext(mockRoom, {});

        return render(
            <MatrixClientContext.Provider value={mockClient}>
                <ScopedRoomContextProvider {...defaultRoomContext}>
                    <RoomUploadContextProvider>{component}</RoomUploadContextProvider>
                </ScopedRoomContextProvider>
            </MatrixClientContext.Provider>,
        );
    }

    const allOptions = { showLocationButton: true, showPollsButton: true, showStickersButton: true };

    it('shows only the "+" in the bar', () => {
        wrapAndRender(<MessageComposerButtons {...mockProps} {...allOptions} isMenuOpen={false} />);
        expect(getButtonLabels()).toEqual(["Add"]);
        expect(screen.getByRole("button", { name: "Add" })).toHaveAttribute("aria-expanded", "false");
    });

    it('has everything else in the menu of the "+"', async () => {
        wrapAndRender(<MessageComposerButtons {...mockProps} {...allOptions} isMenuOpen={true} />);
        // The location code is lazy loaded, so the button will take a little while
        // to appear, so we need to wait.
        await waitFor(() =>
            expect(getButtonLabels()).toEqual(["Add", ["Attachment", "Emoji", "Sticker", "Poll", "Location"]]),
        );
    });

    it("leaves out of the menu what the settings leave out", () => {
        wrapAndRender(
            <MessageComposerButtons
                {...mockProps}
                isMenuOpen={true}
                showLocationButton={false}
                showPollsButton={false}
                showStickersButton={false}
            />,
        );
        expect(getButtonLabels()).toEqual(["Add", ["Attachment", "Emoji"]]);
    });

    it("closes the menu once a file is asked", () => {
        const toggleButtonMenu = vi.fn();
        wrapAndRender(
            <MessageComposerButtons
                {...mockProps}
                {...allOptions}
                isMenuOpen={true}
                toggleButtonMenu={toggleButtonMenu}
            />,
        );
        fireEvent.click(screen.getByRole("menuitem", { name: "Attachment" }));
        expect(toggleButtonMenu).toHaveBeenCalledOnce();
    });

    it("does not record a voice message on the second click of a double click", () => {
        const onClick = vi.fn();
        render(<VoiceMessageButton onClick={onClick} />);
        const button = screen.getByRole("button", { name: "Voice Message" });
        fireEvent.click(button, { detail: 2 });
        expect(onClick).not.toHaveBeenCalled();
        fireEvent.click(button, { detail: 1 });
        expect(onClick).toHaveBeenCalledOnce();
    });
});
