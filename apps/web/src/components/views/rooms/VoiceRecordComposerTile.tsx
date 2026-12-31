/*
Copyright 2024 New Vector Ltd.
Copyright 2021, 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MediaBody } from "@element-hq/web-shared-components";
import { type Room, type IEventRelation, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { DeleteIcon, StopSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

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
import LiveRecordingWaveform from "../audio_messages/LiveRecordingWaveform";
import LiveRecordingClock from "../audio_messages/LiveRecordingClock";
import { VoiceRecordingStore } from "../../../stores/VoiceRecordingStore";
import { UPDATE_EVENT } from "../../../stores/AsyncStore";
import RecordingPlayback, { PlaybackLayout } from "../audio_messages/RecordingPlayback";
import MediaDeviceHandler, { MediaDeviceKindEnum } from "../../../MediaDeviceHandler";
import { NotificationBadge } from "./NotificationBadge/NotificationBadge";
import { StaticNotificationState } from "../../../stores/notifications/StaticNotificationState";
import { NotificationLevel } from "../../../stores/notifications/NotificationLevel";
import InlineSpinner from "../elements/InlineSpinner";
import { PlaybackManager } from "../../../audio/PlaybackManager";
import { doMaybeLocalRoomAction } from "../../../utils/local-room";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { attachMentions, attachRelation } from "../../../utils/messages";
import { addReplyToMessageContent } from "../../../utils/Reply";
import RoomContext from "../../../contexts/RoomContext";
import { type IUpload, type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { createVoiceMessageContent } from "../../../utils/createVoiceMessageContent";
import AccessibleButton from "../elements/AccessibleButton";
import { scrollToSent } from "../../../utils/leveragers/scrollToSent";
import {
    askMicrophoneTest,
    type AudioChoice,
    chooseDevice,
    hearVoice,
    microphoneProblem,
    type MicrophoneProblem,
} from "../../../utils/leveragers/audioDevices";
import MicrophoneNotice from "../leveragers/MicrophoneNotice";
import { Action } from "../../../dispatcher/actions";
import { type OpenToTabPayload } from "../../../dispatcher/payloads/OpenToTabPayload";
import { UserTab } from "../dialogs/UserTab";

interface IProps {
    room: Room;
    relation?: IEventRelation;
    replyToEvent?: MatrixEvent;
    /** Leveragers: where to say, above the bar, that nobody is heard or that the microphone fails */
    noticeRef?: RefObject<HTMLElement | null>;
}

interface IState {
    recorder?: VoiceMessageRecording;
    recordingPhase?: RecordingState;
    didUploadFail?: boolean;
    // Leveragers: see MicrophoneNotice
    microphoneProblem?: MicrophoneProblem;
    microphoneChanged?: boolean;
    /** How many recordings started here */
    recordings: number;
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
    // Leveragers: another microphone is replacing the one which was recording
    private changingMicrophone = false;

    public constructor(props: IProps) {
        super(props);

        this.state = { recordings: 0 };

        this.voiceRecordingId = VoiceRecordingStore.getVoiceRecordingId(this.props.room, this.props.relation);
    }

    public componentDidMount(): void {
        voiceComposerShown(this.voiceRecordingId);
        VoiceRecordingStore.instance.on(UPDATE_EVENT, this.onStoreUpdate);
        const recorder = VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId);
        if (recorder) {
            if (recorder.isRecording || !recorder.hasRecording) {
                logger.warn("Cached recording hasn't ended yet and might cause issues");
            }
            this.bindNewRecorder(recorder);
            // Leveragers: it may have been sent from here before the conversation was closed, and still be on its way
            this.setState({
                recorder,
                recordingPhase: isVoiceSending(recorder) ? RecordingState.Uploading : RecordingState.Ended,
                didUploadFail: hasVoiceFailed(recorder),
            });
        }
    }

    public async componentWillUnmount(): Promise<void> {
        this.unmounted = true;
        voiceComposerHidden(this.voiceRecordingId);
        VoiceRecordingStore.instance.off(UPDATE_EVENT, this.onStoreUpdate);
        if (this.starting) {
            // Leveragers: nothing is recorded yet. Let go of the microphone, which would otherwise start unseen.
            await VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);
            return;
        }

        // Stop recording, but keep the recording memory (don't dispose it). This is to let the user
        // come back and finish working with it.
        const recording = VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId);
        await recording?.stop();

        // Clean up our listeners by binding a falsy recorder
        this.bindNewRecorder(null);
    }

    // Leveragers: the composer which started sending disposes of the recording, even after it has been closed
    private onStoreUpdate = (): void => {
        const { recorder } = this.state;
        if (this.changingMicrophone) return; // the strip stays as it is until the next recording starts
        if (!recorder || VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId) === recorder) return;
        this.setState({ recorder: undefined, recordingPhase: undefined, didUploadFail: false });
    };

    /** Leveragers: the composer keeps showing the recording while its microphone changes */
    public get isChangingMicrophone(): boolean {
        return this.changingMicrophone;
    }

    // called by composer
    public async send(): Promise<void> {
        if (!this.state.recorder) {
            throw new Error("No recording started - cannot send anything");
        }

        if (this.changingMicrophone) return; // Leveragers: that recording is gone
        // Leveragers: sent once, whatever the number of clicks
        if (isVoiceSending(this.state.recorder)) return;
        voiceSendingStarted(this.state.recorder);

        const { replyToEvent, relation } = this.props;

        let upload: IUpload;
        try {
            await this.state.recorder.stop();
            upload = await this.state.recorder.upload(this.voiceRecordingId);
        } catch (e) {
            logger.error("Error uploading voice message:", e);

            // Flag error and move on. The recording phase will be reset by the upload function.
            this.setState({ didUploadFail: true });
            voiceSendingFailed(this.state.recorder, this.voiceRecordingId, this.props.room);

            return; // don't dispose the recording: the user has a chance to re-upload
        }

        try {
            const content = createVoiceMessageContent(
                upload.mxc,
                this.state.recorder.contentType,
                Math.round(this.state.recorder.durationSeconds * 1000),
                this.state.recorder.contentLength,
                upload.encrypted,
                this.state.recorder.getPlayback().thumbnailWaveform.map((v) => Math.round(v * 1024)),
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
    }

    private onCancel = async (): Promise<void> => {
        if (this.changingMicrophone) return;
        if (this.state.recorder && isVoiceSending(this.state.recorder)) return; // Leveragers: too late
        await this.disposeRecording();
    };

    public onRecordStartEndClick = async (): Promise<void> => {
        // Leveragers: a second click while the microphone starts does nothing
        if (this.starting || this.changingMicrophone) return;
        if (this.state.recorder) {
            await this.state.recorder.stop();
            return;
        }

        this.starting = true;
        try {
            await this.startRecording();
        } finally {
            this.starting = false;
        }
    };

    private startRecording = async (): Promise<void> => {
        this.setState({ microphoneProblem: undefined }); // Leveragers: trying again shows, even when it fails again
        // Leveragers: said above the bar, with what to do, instead of the same dialog whatever the reason
        const accessError = async (e: unknown): Promise<void> => {
            const problem = await microphoneProblem(e);
            if (!this.unmounted) this.setState({ microphoneProblem: problem });
        };

        // Do a sanity test to ensure we're about to grab a valid microphone reference. Things might
        // change between this and recording, but at least we will have tried.
        try {
            const devices = await MediaDeviceHandler.getDevices();
            if (!devices?.[MediaDeviceKindEnum.AudioInput]?.length) {
                this.setState({ microphoneProblem: "none" });
                return;
            }
            // else we probably have a device that is good enough
        } catch (e) {
            logger.error("Error getting devices: ", e);
            await accessError(e);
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

            const microphoneChanged = this.changingMicrophone;
            this.setState(({ recordings }) => ({
                recorder,
                recordingPhase: RecordingState.Started,
                microphoneProblem: undefined,
                microphoneChanged,
                recordings: recordings + 1,
            }));
        } catch (e) {
            logger.error("Error starting recording: ", e);
            if (this.unmounted) return;
            void accessError(e);

            // if this goes wrong we don't want it to affect the call stack
            void VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);
        }
    };

    /** Leveragers: records again from the start, with another microphone. */
    private onMicrophoneChosen = async (microphone: AudioChoice): Promise<void> => {
        const { recorder } = this.state;
        if (!recorder || this.starting || this.changingMicrophone || isVoiceSending(recorder)) return;
        this.changingMicrophone = this.starting = true;
        try {
            await chooseDevice(MediaDeviceKindEnum.AudioInput, microphone);
            await VoiceRecordingStore.instance.disposeRecording(this.voiceRecordingId);
            if (!this.unmounted) await this.startRecording();
        } finally {
            this.changingMicrophone = this.starting = false;
            // It could not start: back to the empty bar
            const recording = VoiceRecordingStore.instance.getActiveRecording(this.voiceRecordingId);
            if (!this.unmounted && !recording?.isRecording) await this.disposeRecording();
        }
    };

    /** Leveragers: the recording waits in the bar, unless there is nothing to hear in it. */
    private onOpenAudioSettings = (test: boolean): void => {
        const { recorder } = this.state;
        if (recorder?.isRecording) {
            if (hearVoice(recorder.amplitudes) === "silent") void this.disposeRecording();
            else void recorder.stop();
        }
        if (test) askMicrophoneTest();
        defaultDispatcher.dispatch<OpenToTabPayload>({
            action: Action.ViewUserSettings,
            initialTabId: UserTab.Voice,
        });
    };

    private onNoticeClosed = (): void => this.setState({ microphoneProblem: undefined });

    private renderMicrophoneNotice(): ReactNode {
        const { recorder, recordingPhase, microphoneProblem, microphoneChanged, recordings } = this.state;
        const recording = recordingPhase === RecordingState.Started ? recorder : undefined;
        if (!this.props.noticeRef?.current || !(recording || microphoneProblem)) return null;
        return createPortal(
            <MicrophoneNotice
                key={recordings}
                recorder={recording}
                problem={microphoneProblem}
                changed={!!microphoneChanged}
                onChoose={this.onMicrophoneChosen}
                onOpenSettings={this.onOpenAudioSettings}
                onRetry={this.onRecordStartEndClick}
                onClose={this.onNoticeClosed}
            />,
            this.props.noticeRef.current,
        );
    }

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
        this.setState(({ recordingPhase, didUploadFail }) => ({
            recordingPhase: ev,
            // Leveragers: a composer opened while the message was being sent only learns the failure from here
            didUploadFail:
                didUploadFail || (ev === RecordingState.Ended && recordingPhase === RecordingState.Uploading),
        }));
    };

    private renderWaveformArea(): ReactNode {
        if (!this.state.recorder) return null; // no recorder means we're not recording: no waveform

        if (this.state.recordingPhase !== RecordingState.Started) {
            return <RecordingPlayback playback={this.state.recorder.getPlayback()} layout={PlaybackLayout.Composer} />;
        }

        // only other UI is the recording-in-progress UI
        return (
            <MediaBody className="mx_VoiceMessagePrimaryContainer mx_VoiceRecordComposerTile_recording">
                {/* Leveragers: they only listen to the recorder they start with */}
                <LiveRecordingClock key={`clock${this.state.recordings}`} recorder={this.state.recorder} />
                <LiveRecordingWaveform key={`wave${this.state.recordings}`} recorder={this.state.recorder} />
            </MediaBody>
        );
    }

    public render(): ReactNode {
        const microphoneNotice = this.renderMicrophoneNotice();
        if (!this.state.recordingPhase) return microphoneNotice;

        let stopBtn;
        let deleteButton;
        if (this.state.recordingPhase === RecordingState.Started) {
            let tooltip = _t("composer|send_voice_message");
            if (!!this.state.recorder) {
                tooltip = _t("composer|stop_voice_message");
            }

            stopBtn = (
                <AccessibleButton
                    className="mx_VoiceRecordComposerTile_stop"
                    onClick={this.onRecordStartEndClick}
                    title={tooltip}
                >
                    <StopSolidIcon />
                </AccessibleButton>
            );
            if (this.state.recorder && !this.state.recorder?.isRecording) {
                stopBtn = null;
            }
        }

        if (this.state.recorder && this.state.recordingPhase !== RecordingState.Uploading) {
            deleteButton = (
                <AccessibleButton
                    className="mx_VoiceRecordComposerTile_delete"
                    title={_t("action|delete")}
                    onClick={this.onCancel}
                >
                    <DeleteIcon />
                </AccessibleButton>
            );
        }

        let uploadIndicator;
        if (this.state.recordingPhase === RecordingState.Uploading) {
            uploadIndicator = (
                <span className="mx_VoiceRecordComposerTile_uploadingState">
                    <InlineSpinner size={16} />
                </span>
            );
        } else if (this.state.didUploadFail && this.state.recordingPhase === RecordingState.Ended) {
            uploadIndicator = (
                <span className="mx_VoiceRecordComposerTile_failedState">
                    <span className="mx_VoiceRecordComposerTile_uploadState_badge">
                        {/* Need to stick the badge in a span to ensure it doesn't create a block component */}
                        <NotificationBadge
                            notification={StaticNotificationState.forSymbol("!", NotificationLevel.Highlight)}
                        />
                    </span>
                    <span className="text-warning">{_t("timeline|send_state_failed")}</span>
                </span>
            );
        }

        return (
            <>
                {microphoneNotice}
                {uploadIndicator}
                {deleteButton}
                {stopBtn}
                {this.renderWaveformArea()}
            </>
        );
    }
}
