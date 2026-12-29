/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { GenericToast } from "@element-hq/web-shared-components";
import { type Room } from "matrix-js-sdk/src/matrix";

import { type VoiceMessageRecording } from "../../audio/VoiceMessageRecording";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { Action } from "../../dispatcher/actions";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { _t } from "../../languageHandler";
import ToastStore from "../../stores/ToastStore";

/*
 * A voice message keeps being sent when its conversation is closed, but Element only remembered that in the closed
 * composer: back in the conversation, it looked unsent (people sent it twice) and a failure was never shown.
 */

const sending = new WeakSet<VoiceMessageRecording>();
const failed = new WeakSet<VoiceMessageRecording>();
/** The voice messages whose composer is on screen, by the ID VoiceRecordingStore gives them. */
const onScreen = new Set<string>();

export const isVoiceSending = (recording: VoiceMessageRecording): boolean => sending.has(recording);
export const hasVoiceFailed = (recording: VoiceMessageRecording): boolean => failed.has(recording);

export function voiceSendingStarted(recording: VoiceMessageRecording): void {
    failed.delete(recording);
    sending.add(recording);
}

/** The recording is kept, to be sent again. Says so when its conversation is not on screen. */
export function voiceSendingFailed(recording: VoiceMessageRecording, voiceRecordingId: string, room: Room): void {
    sending.delete(recording);
    failed.add(recording);
    if (onScreen.has(voiceRecordingId)) return;

    const key = toastKey(voiceRecordingId);
    const close = (): void => ToastStore.sharedInstance().dismissToast(key);
    ToastStore.sharedInstance().addOrReplaceToast({
        key,
        title: _t("leveragers_voice|not_sent_title"),
        props: {
            description: _t("leveragers_voice|not_sent_description", { roomName: room.name }),
            primaryLabel: _t("leveragers_voice|open_room"),
            onPrimaryClick: () => {
                close();
                defaultDispatcher.dispatch<ViewRoomPayload>({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    metricsTrigger: undefined,
                });
            },
            secondaryLabel: _t("leveragers_voice|later"),
            onSecondaryClick: close,
        },
        component: GenericToast,
        priority: 90,
    });
}

export function voiceComposerShown(voiceRecordingId: string): void {
    onScreen.add(voiceRecordingId);
    ToastStore.sharedInstance().dismissToast(toastKey(voiceRecordingId));
}

export function voiceComposerHidden(voiceRecordingId: string): void {
    onScreen.delete(voiceRecordingId);
}

/** Whether what the composer of this room does still concerns the conversation on screen. */
export const isRoomOnScreen = (room: Room): boolean =>
    SDKContextClass.instance.roomViewStore.getRoomId() === room.roomId;

const toastKey = (voiceRecordingId: string): string => `leveragers_voice_not_sent_${voiceRecordingId}`;
