/*
Copyright 2024 New Vector Ltd.
Copyright 2021, 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type ComponentProps, type ReactNode } from "react";
import { type Room, type IEventRelation, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../languageHandler";
import {
    hasVoiceFailed,
    isRoomOnScreen,
    isVoiceSending,
    voiceComposerHidden,
    voiceComposerShown,
    voiceSendingFailed,
    voiceSendingStarted,
} from "../../../utils/leveragers/voiceSending";
import { RecordingState } from "../../../audio/VoiceRecording";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import { VoiceRecordingStore } from "../../../stores/VoiceRecordingStore";
import { UPDATE_EVENT } from "../../../stores/AsyncStore";
import Modal from "../../../Modal";
import ErrorDialog from "../dialogs/ErrorDialog";
import MediaDeviceHandler, { MediaDeviceKindEnum } from "../../../MediaDeviceHandler";
import { PlaybackManager } from "../../../audio/PlaybackManager";
import { doMaybeLocalRoomAction } from "../../../utils/local-room";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { attachMentions, attachRelation } from "../../../utils/messages";
import { addReplyToMessageContent } from "../../../utils/Reply";
import RoomContext from "../../../contexts/RoomContext";
import { type IUpload, type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { createVoiceMessageContent } from "../../../utils/createVoiceMessageContent";
import { scrollToSent } from "../../../utils/leveragers/scrollToSent";
import { VoiceRecorderBar } from "../leveragers/VoiceRecorderBar";
import { Action } from "../../../dispatcher/actions";

interface IProps {
    room: Room;
    relation?: IEventRelation;
    replyToEvent?: MatrixEvent;
}

interface IState {
    recorder?: VoiceMessageRecording;
    recordingPhase?: RecordingState;
    didUploadFail?: boolean;
    /** Leveragers: the microphone is asked for again */
    resuming?: boolean;
}

/**
 * Container tile for rendering the voice message recorder in the composer.
 */
export default class VoiceRecordComposerTile extends React.PureComponent<IProps, IState> {
    public static contextType = RoomContext;
    declare public context: React.ContextType<typeof RoomContext>;
    private voiceRecordingId: string;
    // Leveragers: the microphone is starting, or this composer has been closed
    private starting = false;
    private unmounted = false;

    public constructor(props: IProps) {
        super(props);

        this.state = {};

        this.voiceRecordingId = VoiceRecordingStore.getVoiceRecordingId(this.props.room, this.props.relation);
    }

    public componentDidMount(): void {
        this.unmounted = false;
        voiceComposerShown(this.voiceRecordingId);
        VoiceRecordingStore.instance.on(UPDATE_EVENT, this.onStoreUpdate);
        const recorder = VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId);
        if (recorder) void this.showAgain(recorder);
    }

    /** Leveragers: a recording left earlier waits in pause. It may still be pausing: shown once all of it is there. */
    private async showAgain(recorder: VoiceMessageRecording): Promise<void> {
        this.bindNewRecorder(recorder);
        // It may have been sent from here before the conversation was closed, and still be on its way
        if (isVoiceSending(recorder)) return this.setState({ recorder, recordingPhase: RecordingState.Uploading });
        this.setState({ recorder });
        await recorder.pause();
        // Sent, deleted or gone on with in the meantime: its events tell the rest
        if (this.unmounted || this.state.recorder !== recorder || this.state.recordingPhase) return;
        this.setState({
            recordingPhase: recorder.isPaused ? RecordingState.Paused : RecordingState.Ended,
            didUploadFail: hasVoiceFailed(recorder),
        });
    }

    /** Leveragers: the composer which sends a recording disposes of it, even after it has been closed. */
    private onStoreUpdate = (): void => {
        const { recorder } = this.state;
        if (!recorder || VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId) === recorder) return;
        this.setState({ recorder: undefined, recordingPhase: undefined, didUploadFail: false });
    };

    public componentWillUnmount(): void {
        this.unmounted = true;
        voiceComposerHidden(this.voiceRecordingId);
        VoiceRecordingStore.instance.off(UPDATE_EVENT, this.onStoreUpdate);
        // Clean up our listeners by binding a falsy recorder
        this.bindNewRecorder(null);
        if (this.starting) {
            // Leveragers: nothing is recorded yet. Let go of the microphone, which would otherwise start unseen.
            void VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);
            return;
        }
        // Leveragers: pause the recording instead of ending it, to let the user come back and go on with it.
        void VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId)?.pause();
    }

    // called by composer
    public async send(): Promise<void> {
        if (!this.state.recorder) {
            throw new Error("No recording started - cannot send anything");
        }

        // Leveragers: sent once, whatever the number of clicks
        const { recorder } = this.state;
        if (isVoiceSending(recorder)) return;
        voiceSendingStarted(recorder);

        const { replyToEvent, relation } = this.props;

        let upload: IUpload;
        try {
            await recorder.stop();
            upload = await recorder.upload(this.voiceRecordingId);
        } catch (e) {
            logger.error("Error uploading voice message:", e);

            // Flag error and move on. The recording phase will be reset by the upload function.
            this.setState({ didUploadFail: true });
            voiceSendingFailed(recorder, this.voiceRecordingId, this.props.room);

            return; // don't dispose the recording: the user has a chance to re-upload
        }

        try {
            const content = createVoiceMessageContent(
                upload.mxc,
                recorder.contentType,
                Math.round(recorder.durationSeconds * 1000),
                recorder.contentLength,
                upload.encrypted,
                recorder.getPlayback().thumbnailWaveform.map((v) => Math.round(v * 1024)),
            );

            // Attach mentions, which really only applies if there's a replyToEvent.
            attachMentions(MatrixClientPeg.safeGet().getSafeUserId(), content, null, replyToEvent);
            attachRelation(content, relation);
            if (replyToEvent) {
                addReplyToMessageContent(content, replyToEvent);
                // Clear reply_to_event as we put the message into the queue
                // if the send fails, retry will handle resending.
                // Leveragers: unless another conversation is open now, this would clear the reply being written there.
                if (isRoomOnScreen(this.props.room)) {
                    defaultDispatcher.dispatch({
                        action: "reply_to_event",
                        event: null,
                        context: this.context.timelineRenderingType,
                    });
                }
            }

            // we don't care if it fails, it'll get queued.
            void doMaybeLocalRoomAction(
                this.props.room.roomId,
                (actualRoomId: string) => MatrixClientPeg.safeGet().sendMessage(actualRoomId, content),
                this.props.room.client,
            );
            // Leveragers: show it, as for a written message, even when the view is held at the start of a long reply
            scrollToSent(this.context.timelineRenderingType, this.props.room.roomId);
        } catch (e) {
            logger.error("Error sending voice message:", e);

            // Voice message should be in the timeline at this point, so let other things take care
            // of error handling. We also shouldn't need the recording anymore, so fall through to
            // disposal.
        }
        await this.disposeRecording();
    }

    private async disposeRecording(): Promise<void> {
        await VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);

        // Reset back to no recording, which means no phase (ie: restart component entirely)
        this.setState({ recorder: undefined, recordingPhase: undefined, didUploadFail: false });

        // Leveragers: back to the text, except on a phone where it would open the keyboard
        if (this.unmounted || window.matchMedia?.("(pointer: coarse)").matches) return;
        defaultDispatcher.dispatch({
            action: Action.FocusSendMessageComposer,
            context: this.context.timelineRenderingType,
        });
    }

    private onCancel = async (): Promise<void> => {
        if (this.state.recorder && isVoiceSending(this.state.recorder)) return; // Leveragers: too late
        await this.disposeRecording();
    };

    // The "microphone access error" dialogs are used a lot, so let's functionify them
    private accessError(): Promise<unknown> {
        const { finished } = Modal.createDialog(ErrorDialog, {
            title: _t("voip|unable_to_access_audio_input_title"),
            description: <p>{_t("voip|unable_to_access_audio_input_description")}</p>,
        });
        return finished;
    }

    private onPause = (): void => void this.state.recorder?.pause();

    private onResume = async (): Promise<void> => {
        const { recorder } = this.state;
        if (!recorder || this.state.resuming || isVoiceSending(recorder)) return;
        this.setState({ resuming: true });
        const focused = document.activeElement;
        try {
            // stop any noises which might be happening
            PlaybackManager.instance.pauseAllExcept();
            await recorder.resume();
        } catch (e) {
            logger.error("Error resuming recording: ", e);
            // Deleted or sent without waiting for the microphone: nothing to say
            if (this.unmounted || !recorder.isPaused) return;
            await this.accessError();
            // Left to itself, the dialog gives the focus to the first button: Enter would delete the recording
            setTimeout(() => focused instanceof HTMLElement && focused.focus({ preventScroll: true }));
        } finally {
            this.setState({ resuming: false });
        }
    };

    private onSend = (): void => void this.send();

    public onRecordStartEndClick = async (): Promise<void> => {
        if (this.state.recorder) {
            await this.state.recorder.pause();
            return;
        }

        // Leveragers: a second click while the microphone starts does nothing
        if (this.starting) return;
        this.starting = true;
        try {
            await this.startRecording();
        } finally {
            this.starting = false;
        }
    };

    private startRecording = async (): Promise<void> => {
        // Do a sanity test to ensure we're about to grab a valid microphone reference. Things might
        // change between this and recording, but at least we will have tried.
        try {
            const devices = await MediaDeviceHandler.getDevices();
            if (!devices?.[MediaDeviceKindEnum.AudioInput]?.length) {
                Modal.createDialog(ErrorDialog, {
                    title: _t("voip|no_audio_input_title"),
                    description: <p>{_t("voip|no_audio_input_description")}</p>,
                });
                return;
            }
            // else we probably have a device that is good enough
        } catch (e) {
            logger.error("Error getting devices: ", e);
            void this.accessError();
            return;
        }

        if (this.unmounted) return;

        try {
            // stop any noises which might be happening
            PlaybackManager.instance.pauseAllExcept();
            const recorder = VoiceRecordingStore.instance.startRecording(this.voiceRecordingId);
            await recorder.start();
            if (this.unmounted) {
                // Leveragers: see componentWillUnmount, it had just started
                if (recorder.isRecording) await recorder.stop();
                return;
            }

            this.bindNewRecorder(recorder);

            this.setState({ recorder, recordingPhase: RecordingState.Started });
        } catch (e) {
            logger.error("Error starting recording: ", e);
            if (this.unmounted) return;
            void this.accessError();

            // if this goes wrong we don't want it to affect the call stack
            void VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);
        }
    };

    private bindNewRecorder(recorder: VoiceMessageRecording | null): void {
        if (this.state.recorder) {
            this.state.recorder.off(UPDATE_EVENT, this.onRecordingUpdate);
        }
        if (recorder) {
            recorder.on(UPDATE_EVENT, this.onRecordingUpdate);
        }
    }

    private onRecordingUpdate = (ev: RecordingState): void => {
        if (ev === RecordingState.EndingSoon) return; // ignore this state: it has no UI purpose here
        this.setState(({ recordingPhase }) => ({
            recordingPhase: ev,
            // Leveragers: that is how a failed upload ends, whichever composer started it
            didUploadFail: ev === RecordingState.Ended && recordingPhase === RecordingState.Uploading,
        }));
    };

    public render(): ReactNode {
        const { recorder, recordingPhase, didUploadFail, resuming } = this.state;
        if (!recorder || !recordingPhase) return null;

        let phase: ComponentProps<typeof VoiceRecorderBar>["phase"] = didUploadFail ? "failed" : "ended";
        if (recordingPhase === RecordingState.Uploading || recordingPhase === RecordingState.Uploaded)
            phase = "sending";
        else if (recordingPhase === RecordingState.Started) phase = "recording";
        else if (recordingPhase === RecordingState.Paused) phase = "paused";

        return (
            <VoiceRecorderBar
                recorder={recorder}
                phase={phase}
                resuming={!!resuming}
                onDelete={this.onCancel}
                onPause={this.onPause}
                onResume={this.onResume}
                onSend={this.onSend}
            />
        );
    }
}
