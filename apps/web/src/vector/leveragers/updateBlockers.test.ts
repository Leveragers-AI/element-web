/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubClient } from "test-utils";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";

import { PlaybackState } from "../../audio/Playback";
import { PlaybackManager } from "../../audio/PlaybackManager";
import ContentMessages from "../../ContentMessages";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import Modal from "../../Modal";
import { VoiceRecordingStore } from "../../stores/VoiceRecordingStore";
import { updateBlocker } from "./updateBlockers";

describe("updateBlocker", () => {
    let client: MatrixClient;

    beforeEach(() => {
        client = stubClient();
        vi.mocked(client.getRooms).mockReturnValue([]);
        document.body.innerHTML = `<div class="mx_MatrixChat_wrapper"></div>`;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = "";
    });

    it("lets the app reload when nothing is going on", () => {
        expect(updateBlocker()).toBeUndefined();
    });

    it("waits on the screens before the app", () => {
        document.body.innerHTML = "";
        expect(updateBlocker()).toBe("not in the app");
    });

    it.each<[string, () => void]>([
        [
            "call",
            () =>
                vi.spyOn(SDKContextClass.instance.legacyCallHandler, "getAllActiveCalls").mockReturnValue([{} as any]),
        ],
        ["dialog", () => vi.spyOn(Modal, "hasDialogs").mockReturnValue(true)],
        ["files", () => vi.spyOn(ContentMessages.sharedInstance(), "getCurrentUploads").mockReturnValue([{} as any])],
        ["voice recording", () => vi.spyOn(VoiceRecordingStore.instance, "hasRecordings", "get").mockReturnValue(true)],
        [
            "listening",
            () => {
                PlaybackManager.instance["instances"] = [{ currentState: PlaybackState.Playing } as any];
            },
        ],
        [
            "unsent message",
            () => vi.mocked(client.getRooms).mockReturnValue([{ getPendingEvents: () => [{}] } as unknown as Room]),
        ],
        [
            "document",
            () => document.body.insertAdjacentHTML("beforeend", `<div class="mx_LeveragersDocumentViewer"></div>`),
        ],
    ])("waits: %s", (reason, given) => {
        given();
        const result = updateBlocker();
        PlaybackManager.instance["instances"] = [];
        expect(result).toBe(reason);
    });

    it("does not wait for a document left open out of sight, nor for a voice message that is over", () => {
        document.body.insertAdjacentHTML("beforeend", `<div class="mx_LeveragersDocumentViewer"></div>`);
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        PlaybackManager.instance["instances"] = [{ currentState: PlaybackState.Stopped } as any];
        expect(updateBlocker()).toBeUndefined();
        PlaybackManager.instance["instances"] = [];
    });
});
