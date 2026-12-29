/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { scrollToSent } from "./scrollToSent";
import { TimelineRenderingType } from "../../contexts/RoomContext";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import dis from "../../dispatcher/dispatcher";

describe("scrollToSent", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ["goes down in the conversation it was sent to", "!sent:example.com", 1],
        ["leaves another conversation, opened meanwhile, where it is", "!other:example.com", 0],
    ])("%s", (_name, openRoomId, times) => {
        vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(openRoomId);
        const dispatch = vi.spyOn(dis, "dispatch").mockImplementation(() => {});
        scrollToSent(TimelineRenderingType.Room, "!sent:example.com");
        expect(dispatch).toHaveBeenCalledTimes(times);
    });
});
