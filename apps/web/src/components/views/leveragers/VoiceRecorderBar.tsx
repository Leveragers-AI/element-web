/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useRef, useState } from "react";
import { InlineSpinner, Tooltip } from "@vector-im/compound-web";
import { Clock } from "@element-hq/web-shared-components";
import { logger } from "matrix-js-sdk/src/logger";
import DeleteIcon from "@vector-im/compound-design-tokens/assets/web/icons/delete";
import ErrorIcon from "@vector-im/compound-design-tokens/assets/web/icons/error-solid";
import MicOnIcon from "@vector-im/compound-design-tokens/assets/web/icons/mic-on";
import PauseIcon from "@vector-im/compound-design-tokens/assets/web/icons/pause-solid";
import PlayIcon from "@vector-im/compound-design-tokens/assets/web/icons/play-solid";

import { _t } from "../../../languageHandler";
import { type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { type Playback, PlaybackState } from "../../../audio/Playback";
import { UPDATE_EVENT } from "../../../stores/AsyncStore";
import { LiveVoiceWave, VoiceWave } from "./VoiceWave";

interface Props {
    recorder: VoiceMessageRecording;
    phase: "recording" | "paused" | "ended" | "sending" | "failed";
    /** The microphone is being asked for again */
    resuming: boolean;
    onDelete: () => void;
    onPause: () => void;
    onResume: () => void;
    onSend: () => void;
}

function BarButton({
    label,
    onClick,
    disabled,
    busy,
    className = "",
    children,
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    /** Pressed, and not done yet: it keeps the focus */
    busy?: boolean;
    className?: string;
    children: ReactNode;
}): JSX.Element {
    return (
        <Tooltip label={label} placement="top">
            <button
                type="button"
                className={`mx_VoiceBar_button ${className}`}
                aria-label={label}
                disabled={disabled}
                aria-disabled={busy || undefined}
                // The second click of a double click is not for the button which takes the place of the first
                onClick={(ev) => !busy && ev.detail < 2 && onClick()}
            >
                {children}
            </button>
        </Tooltip>
    );
}

/** The time of what is being recorded: it counts, and stays when it is paused. */
function useRecordedSeconds(recorder: VoiceMessageRecording, recording: boolean): number {
    const [, setSecond] = useState(0);
    useEffect(() => {
        if (!recording) return;
        const timer = setInterval(() => setSecond(Math.floor(recorder.durationSeconds)), 100);
        return () => clearInterval(timer);
    }, [recorder, recording]);
    return recorder.durationSeconds;
}

function usePlayback(playback: Playback): { state: PlaybackState; failed: boolean } {
    const [state, setState] = useState(playback.currentState);
    const [failed, setFailed] = useState(false);
    const [, setTime] = useState(0);
    useEffect(() => {
        let gone = false;
        const update = (): void => setState(playback.currentState);
        playback.on(UPDATE_EVENT, update);
        // It has no way to stop listening
        playback.liveData.onUpdate(([time]) => !gone && setTime(time));
        playback.prepare().catch((e) => {
            logger.error("Error processing voice message:", e);
            if (!gone) setFailed(true);
        });
        return () => {
            gone = true;
            playback.off(UPDATE_EVENT, update);
        };
    }, [playback]);
    return { state, failed };
}

/** What was recorded so far, to listen to before it is sent. */
function Recorded({ recorder, failed }: { recorder: VoiceMessageRecording; failed: boolean }): JSX.Element {
    const playback = recorder.getPlayback();
    const { state, failed: cannotPlay } = usePlayback(playback);
    const playing = state === PlaybackState.Playing;
    const started = playing || state === PlaybackState.Paused;
    const duration = playback.durationSeconds || recorder.durationSeconds;
    const time = started ? playback.timeSeconds : 0;

    let label = playing ? _t("leveragers_voice|stop_listening") : _t("leveragers_voice|listen");
    if (cannotPlay) label = _t("timeline|m.audio|error_processing_voice_message");
    return (
        <>
            <BarButton
                label={label}
                disabled={cannotPlay || !(started || state === PlaybackState.Stopped)}
                onClick={() => void playback.toggle()}
            >
                {playing ? <PauseIcon /> : <PlayIcon />}
            </BarButton>
            <Clock className="mx_VoiceBar_clock" seconds={Math.floor(started ? time : duration)} minutesMinLength={1} />
            {failed && !started ? (
                <span className="mx_VoiceBar_failed" role="alert">
                    <ErrorIcon />
                    <span>{_t("leveragers_voice|failed")}</span>
                </span>
            ) : (
                <VoiceWave
                    amplitudes={recorder.amplitudes}
                    playback={playback}
                    time={time}
                    duration={duration}
                    playing={playing}
                    ready={started || state === PlaybackState.Stopped}
                />
            )}
        </>
    );
}

const OPEN_LAYER = ".mx_Dialog_wrapper, .mx_ContextualMenu, [role='dialog'], [role='menu']";

/** Whether this Enter is for the voice message, and not for what has the focus. */
function isForBar(ev: KeyboardEvent, bar: HTMLElement): boolean {
    if (ev.key !== "Enter" || ev.shiftKey || ev.altKey || ev.repeat || ev.isComposing || ev.defaultPrevented)
        return false;
    const target = ev.target as Element;
    if (bar.contains(target)) return !target.closest("button");
    // Nothing has the focus: for the only voice message on screen
    return (
        target === document.body &&
        document.querySelector("[data-voice-bar]") === bar &&
        !document.querySelector(OPEN_LAYER)
    );
}

/**
 * A voice message in the message box, as in WhatsApp: it takes the whole line, can be paused, listened to, then gone on
 * with, and Enter sends it.
 */
export function VoiceRecorderBar(props: Props): JSX.Element {
    const { recorder, phase, resuming, onSend } = props;
    const ref = useRef<HTMLDivElement>(null);
    const recording = phase === "recording";
    const seconds = useRecordedSeconds(recorder, recording);

    const send = useRef(onSend);
    useEffect(() => {
        send.current = onSend;
    });
    useEffect(() => {
        const onKeyDown = (ev: KeyboardEvent): void => {
            if (!ref.current || !isForBar(ev, ref.current)) return;
            ev.preventDefault();
            ev.stopPropagation();
            send.current();
        };
        document.addEventListener("keydown", onKeyDown, true);
        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, []);

    // The button which started it is gone, and Enter must not press the next one
    useEffect(() => {
        if (recording) ref.current?.focus({ preventScroll: true });
    }, [recording]);
    // A click leaves the focus on the button, where Enter would press it again; the keyboard needs it there
    useEffect(() => {
        const bar = ref.current!;
        const onClick = (ev: MouseEvent): void => {
            if (ev.detail > 0 && !(ev.target instanceof HTMLInputElement)) bar.focus({ preventScroll: true });
        };
        bar.addEventListener("click", onClick);
        return () => bar.removeEventListener("click", onClick);
    }, []);

    const label = recording ? _t("leveragers_voice|recording") : _t("leveragers_voice|recorded");
    return (
        <div ref={ref} className="mx_VoiceBar" role="group" aria-label={label} tabIndex={-1} data-voice-bar>
            {phase === "sending" ? (
                <span className="mx_VoiceBar_sending" role="status" aria-label={_t("leveragers_voice|sending")}>
                    <InlineSpinner size={20} />
                </span>
            ) : (
                <BarButton label={_t("action|delete")} onClick={props.onDelete}>
                    <DeleteIcon />
                </BarButton>
            )}
            {recording ? (
                <>
                    <span className="mx_VoiceBar_dot" aria-hidden />
                    <Clock className="mx_VoiceBar_clock" seconds={Math.floor(seconds)} minutesMinLength={1} />
                    <LiveVoiceWave recorder={recorder} />
                </>
            ) : (
                <Recorded recorder={recorder} failed={phase === "failed"} />
            )}
            {/* One button for both, so that it keeps the focus of the keyboard */}
            {(recording || phase === "paused") && (
                <BarButton
                    label={recording ? _t("leveragers_voice|pause") : _t("leveragers_voice|resume")}
                    className="mx_VoiceBar_toggle"
                    busy={resuming}
                    onClick={recording ? props.onPause : props.onResume}
                >
                    {recording ? <PauseIcon /> : <MicOnIcon />}
                </BarButton>
            )}
        </div>
    );
}
