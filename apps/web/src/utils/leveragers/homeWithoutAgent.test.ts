/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, afterEach } from "vitest";
import { type Room } from "matrix-js-sdk/src/matrix";

import Modal from "../../Modal";
import { hasNoSpace, homeEmptyState, showCreateRoomUnavailable } from "./homeWithoutAgent";

const space = { roomId: "!space:example.com" } as unknown as Room;

function store(joined: Room[], invited: Room[] = [], active: Room | null = null) {
    return { spacePanelSpaces: joined, invitedSpaces: invited, activeSpaceRoom: active };
}

describe("hasNoSpace", () => {
    it("is true only with no joined and no invited space", () => {
        expect(hasNoSpace(store([]))).toBe(true);
        expect(hasNoSpace(store([space]))).toBe(false);
        expect(hasNoSpace(store([], [space]))).toBe(false);
    });
});

describe("homeEmptyState", () => {
    it("says that nobody has given an agent yet, on the Home of someone with no space", () => {
        const state = homeEmptyState(store([]));
        expect(state.emptyStateTitle).toBe("No agent yet");
        expect(state.emptyStateDescription).toContain("someone on your team needs to give you access to an agent");
    });

    it("points to the spaces on the Home of someone who has one", () => {
        const state = homeEmptyState(store([space]));
        expect(state.emptyStateTitle).toBe("Nothing on Home");
        expect(state.emptyStateDescription).toBe("Your agents are in your spaces, in the left column.");
    });

    it("leaves Element's texts inside a space, with both fields present so a merge clears them", () => {
        const state = homeEmptyState(store([space], [], space));
        expect(state).toEqual({ emptyStateTitle: undefined, emptyStateDescription: undefined });
        expect(Object.keys(state)).toEqual(["emptyStateTitle", "emptyStateDescription"]);
    });
});

describe("showCreateRoomUnavailable", () => {
    afterEach(() => vi.restoreAllMocks());

    it("explains that an agent is needed first when the user has no space", () => {
        const createDialog = vi.spyOn(Modal, "createDialog").mockReturnValue({} as any);
        showCreateRoomUnavailable(store([]));
        expect(createDialog).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ title: "No agent yet" }),
        );
    });

    it("points to the spaces when the user has one", () => {
        const createDialog = vi.spyOn(Modal, "createDialog").mockReturnValue({} as any);
        showCreateRoomUnavailable(store([space]));
        expect(createDialog).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                title: "Rooms are created inside a space",
                description: "Your agents are in your spaces, in the left column.",
            }),
        );
    });
});
