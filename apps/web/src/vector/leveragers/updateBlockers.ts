/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { PlaybackState } from "../../audio/Playback";
import { PlaybackManager } from "../../audio/PlaybackManager";
import ContentMessages from "../../ContentMessages";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import Modal from "../../Modal";
import { CallStore } from "../../stores/CallStore";
import { VoiceRecordingStore } from "../../stores/VoiceRecordingStore";

/**
 * Leveragers: why the app must not reload by itself now, or undefined when nothing would be lost. What Element or we
 * keep across a reload (the text of a message box, an edit, the open room) is not a reason.
 */
export function updateBlocker(): string | undefined {
    // Signing in, confirming the identity, session paused by another window: none of these screens survives a reload
    if (!document.querySelector(".mx_MatrixChat_wrapper")) return "not in the app";
    const client = MatrixClientPeg.get();
    if (!client) return "not in the app";

    const calls = SDKContextClass.instance.legacyCallHandler.getAllActiveCalls();
    if (calls.length || CallStore.instance.connectedCalls.size) return "call";
    if (Modal.hasDialogs()) return "dialog";
    if (ContentMessages.sharedInstance().getCurrentUploads().length) return "files";
    // Being recorded, being sent, or recorded and not sent yet
    if (VoiceRecordingStore.instance.hasRecordings) return "voice recording";
    if (PlaybackManager.instance["instances"].some((p) => p.currentState === PlaybackState.Playing)) return "listening";
    if ([...document.querySelectorAll<HTMLMediaElement>("audio, video")].some((m) => !m.paused && !m.muted)) {
        return "listening";
    }
    // Being sent, or failed: the client does not keep an unsent message of an encrypted room
    if (client.getRooms().some((room) => room.getPendingEvents().length)) return "unsent message";
    if (client.getCrypto()?.getVerificationRequestsToDeviceInProgress(client.getSafeUserId()).length) {
        return "verification";
    }
    // A document that can be seen may be read without touching anything
    if (document.visibilityState === "visible" && document.querySelector(".mx_LeveragersDocumentViewer")) {
        return "document";
    }
    return undefined;
}
