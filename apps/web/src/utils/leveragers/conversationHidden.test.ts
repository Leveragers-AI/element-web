/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isConversationHidden } from "./conversationHidden";
import { closeRoomList, toggleRoomList } from "./roomListDrawer";

describe("isConversationHidden", () => {
    let narrow: boolean;

    beforeEach(() => {
        narrow = false;
        vi.spyOn(window, "matchMedia").mockImplementation(() => ({ matches: narrow }) as MediaQueryList);
        document.body.innerHTML = `<main><div class="mx_RoomView_body"><p>Hello</p></div></main>`;
    });

    afterEach(() => {
        closeRoomList();
        vi.restoreAllMocks();
        document.body.innerHTML = "";
    });

    it("is false for a conversation on screen, and when there is none", () => {
        expect(isConversationHidden()).toBe(false);
        document.body.innerHTML = "";
        expect(isConversationHidden()).toBe(false);
    });

    it("is true while something takes its place (a document in full screen)", () => {
        const body = document.querySelector<HTMLElement>(".mx_RoomView_body")!;
        body.style.display = "none";
        expect(isConversationHidden()).toBe(true);
        expect(isConversationHidden(document.querySelector("p"))).toBe(true);
        body.style.display = "";
        expect(isConversationHidden()).toBe(false);
    });

    it("is true while the room list is open over it, on a narrow window only", () => {
        toggleRoomList();
        expect(isConversationHidden()).toBe(false);
        narrow = true;
        expect(isConversationHidden()).toBe(true);
        closeRoomList();
        expect(isConversationHidden()).toBe(false);
    });
});
