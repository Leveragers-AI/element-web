/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/src/logger";
import {
    CheckCircleIcon,
    ChevronDownIcon,
    InfoIcon,
    MicOffIcon,
    MicOnIcon,
    VolumeOnIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { createAudioContext } from "../../../audio/compat";
import { _t } from "../../../languageHandler";
import { MediaDeviceKindEnum } from "../../../MediaDeviceHandler";
import {
    type AudioChoice,
    type AudioChoices,
    canChooseSpeaker,
    chooseDevice,
    hearVoice,
    MARKS_PER_SECOND,
    microphoneProblem,
    type MicrophoneProblem,
    openMicrophone,
    playOnChosenSpeaker,
    takeMicrophoneTest,
    useAudioDevices,
} from "../../../utils/leveragers/audioDevices";
import SettingsTab from "../settings/tabs/SettingsTab";
import { deviceLabel, problemHelp, problemTitle } from "./MicrophoneNotice";

const METER_BARS = 32;

function DeviceSelect(props: {
    label: string;
    devices: AudioChoices;
    onChoose: (choice: AudioChoice) => void;
}): JSX.Element {
    const { choices, current } = props.devices;
    return (
        <div className="mx_LeveragersAudio_select">
            <select
                aria-label={props.label}
                value={current.id}
                disabled={choices.length < 2}
                onChange={(ev) => props.onChoose(choices.find((c) => c.id === ev.target.value)!)}
            >
                {choices.map((choice) => (
                    <option key={choice.id} value={choice.id}>
                        {deviceLabel(choice)}
                    </option>
                ))}
            </select>
            {choices.length > 1 && <ChevronDownIcon width="20" height="20" aria-hidden />}
        </div>
    );
}

function Status(props: { kind?: "ok" | "warning"; icon: ReactNode; children: ReactNode }): JSX.Element {
    return (
        <p className="mx_LeveragersAudio_status" data-kind={props.kind}>
            {props.icon}
            <span>{props.children}</span>
        </p>
    );
}

const icon = { width: 20, height: 20, "aria-hidden": true } as const;

/** Listens to the chosen microphone as long as it is mounted, without recording anything. */
function MicrophoneTest(props: { alone: boolean; onProblem: (problem: MicrophoneProblem) => void }): JSX.Element {
    const [state, setState] = useState<ReturnType<typeof hearVoice>>("waiting");
    const meter = useRef<HTMLDivElement>(null);
    const { onProblem } = props;

    useEffect(() => {
        let stopped = false;
        let stream: MediaStream | undefined;
        let context: AudioContext | undefined;
        let frame = 0;

        const listen = async (): Promise<void> => {
            stream = await openMicrophone();
            if (stopped) return stop();
            context = createAudioContext();
            const analyser = context.createAnalyser();
            context.createMediaStreamSource(stream).connect(analyser);
            await context.resume();
            if (stopped) return;

            const samples = new Float32Array(analyser.fftSize);
            const marks: number[] = [];
            let lastMark = performance.now();
            let level = 0;
            const measure = (): void => {
                frame = requestAnimationFrame(measure);
                analyser.getFloatTimeDomainData(samples);
                let min = 1;
                let max = -1;
                for (const sample of samples) {
                    if (sample < min) min = sample;
                    if (sample > max) max = sample;
                }
                const amplitude = (max - min) / 2;
                // From a whisper to a loud voice, as the ear hears it; goes down more slowly than it goes up
                level = Math.max((20 * Math.log10(amplitude + 1e-6) + 56) / 50, level * 0.86);
                const lit = Math.round(Math.min(level, 1) * METER_BARS);
                [...(meter.current?.children ?? [])].forEach((bar, i) => bar.toggleAttribute("data-on", i < lit));

                const now = performance.now();
                if (now - lastMark < 1000 / MARKS_PER_SECOND) return;
                lastMark = now;
                marks.push(amplitude);
                setState(hearVoice(marks));
            };
            measure();
        };
        const stop = (): void => {
            cancelAnimationFrame(frame);
            stream?.getTracks().forEach((track) => track.stop());
            if (context) void context.close();
        };

        listen().catch(async (e) => {
            logger.warn("Unable to test the microphone", e);
            const problem = await microphoneProblem(e);
            if (!stopped) onProblem(problem);
        });
        return () => {
            stopped = true;
            stop();
        };
    }, [onProblem]);

    return (
        <>
            <div className="mx_LeveragersAudio_meter" ref={meter} aria-hidden>
                {Array.from({ length: METER_BARS }, (_, i) => (
                    <i key={i} />
                ))}
            </div>
            <div role="status">
                {state === "heard" && (
                    <Status kind="ok" icon={<CheckCircleIcon {...icon} />}>
                        {_t("leveragers_audio|heard")}
                    </Status>
                )}
                {state === "silent" && (
                    <Status kind="warning" icon={<MicOffIcon {...icon} />}>
                        <b>{_t("leveragers_audio|not_heard")}</b>{" "}
                        {props.alone ? _t("leveragers_audio|not_heard_check") : _t("leveragers_audio|not_heard_change")}
                    </Status>
                )}
                {state === "waiting" && (
                    <Status icon={<MicOnIcon {...icon} />}>{_t("leveragers_audio|speak")}</Status>
                )}
            </div>
        </>
    );
}

function MicrophoneSection(props: { devices: ReturnType<typeof useAudioDevices> }): JSX.Element | null {
    const [devices, refresh] = props.devices;
    const headingId = useId();
    const [testing, setTesting] = useState(takeMicrophoneTest);
    const [asking, setAsking] = useState(false);
    const [problem, setProblem] = useState<MicrophoneProblem>();
    const onProblem = useCallback(
        (found: MicrophoneProblem): void => {
            setTesting(false);
            setProblem(found);
            void refresh();
        },
        [refresh],
    );
    if (!devices) return null;

    const { permission, microphones } = devices;
    const alone = microphones.choices.length < 2;

    const onAllow = async (): Promise<void> => {
        setAsking(true);
        setProblem(undefined);
        try {
            const stream = await openMicrophone();
            // Some browsers only tell the names while the microphone is open
            await refresh();
            stream.getTracks().forEach((track) => track.stop());
        } catch (e) {
            onProblem(await microphoneProblem(e));
        } finally {
            setAsking(false);
        }
    };

    let content: ReactNode;
    if (permission === "denied" || problem === "blocked") {
        content = <Problem problem="blocked" />;
    } else if (!microphones.choices.length) {
        content = <Problem problem="none" />;
    } else if (permission === "prompt" && !testing) {
        content = (
            <>
                <div className="mx_LeveragersAudio_box">
                    <p>{_t("leveragers_audio|allow_text")}</p>
                    <Button size="md" disabled={asking} onClick={() => void onAllow()}>
                        {_t("leveragers_audio|allow")}
                    </Button>
                </div>
                {problem && <Problem problem={problem} />}
            </>
        );
    } else {
        content = (
            <>
                <div className="mx_LeveragersAudio_line">
                    <DeviceSelect
                        label={_t("leveragers_audio|microphone")}
                        devices={microphones}
                        onChoose={(choice) => {
                            setProblem(undefined);
                            void chooseDevice(MediaDeviceKindEnum.AudioInput, choice).finally(refresh);
                        }}
                    />
                    <Button
                        size="md"
                        kind="secondary"
                        Icon={testing ? undefined : MicOnIcon}
                        onClick={() => {
                            setProblem(undefined);
                            setTesting(!testing);
                        }}
                    >
                        {testing ? _t("leveragers_audio|stop_test") : _t("leveragers_audio|test_microphone")}
                    </Button>
                </div>
                {testing && (
                    // Starts again on another microphone, the default one changing included
                    <MicrophoneTest
                        key={`${microphones.current.id} ${microphones.current.name}`}
                        alone={alone}
                        onProblem={onProblem}
                    />
                )}
                {!testing && problem && <Problem problem={problem} />}
                {!testing && !problem && microphones.missing && (
                    <Status icon={<InfoIcon {...icon} />}>
                        {_t(
                            "leveragers_audio|microphone_missing",
                            { name: microphones.missing },
                            { b: (sub) => <b>{sub}</b> },
                        )}
                    </Status>
                )}
            </>
        );
    }

    return (
        <section aria-labelledby={headingId}>
            <h2 id={headingId}>{_t("leveragers_audio|microphone")}</h2>
            {content}
        </section>
    );
}

function Problem({ problem }: { problem: MicrophoneProblem }): JSX.Element {
    return (
        <div className="mx_LeveragersAudio_box" data-kind="warning" role="status">
            <MicOffIcon {...icon} />
            <p>
                <b>{problemTitle(problem)}</b> {problemHelp(problem)}
                {problem === "blocked" && ` ${_t("leveragers_audio|updates_itself")}`}
            </p>
        </div>
    );
}

/** Three notes going up, a second long. */
async function playChime(): Promise<void> {
    const context = createAudioContext();
    try {
        await playOnChosenSpeaker(context);
        await context.resume();
        for (const [frequency, delay] of [
            [659, 0],
            [784, 0.16],
            [988, 0.32],
        ]) {
            const at = context.currentTime + 0.05 + delay;
            const note = context.createOscillator();
            const volume = context.createGain();
            note.frequency.value = frequency;
            volume.gain.setValueAtTime(0, at);
            volume.gain.linearRampToValueAtTime(0.22, at + 0.02);
            volume.gain.exponentialRampToValueAtTime(0.001, at + 0.7);
            note.connect(volume).connect(context.destination);
            note.start(at);
            note.stop(at + 0.75);
        }
        await new Promise((resolve) => setTimeout(resolve, 1300));
    } finally {
        await context.close();
    }
}

function SpeakerSection(props: { devices: ReturnType<typeof useAudioDevices> }): JSX.Element | null {
    const [devices, refresh] = props.devices;
    const headingId = useId();
    const [sound, setSound] = useState<"playing" | "played">();
    if (!devices) return null;

    const { speakers } = devices;
    const canChoose = canChooseSpeaker() && speakers.choices.length > 0;

    const onTest = async (): Promise<void> => {
        if (sound === "playing") return;
        setSound("playing");
        try {
            await playChime();
        } catch (e) {
            logger.warn("Unable to play the test sound", e);
        }
        setSound("played");
    };

    return (
        <section aria-labelledby={headingId}>
            <h2 id={headingId}>{_t("leveragers_audio|speaker")}</h2>
            <div className="mx_LeveragersAudio_line">
                {canChoose ? (
                    <DeviceSelect
                        label={_t("leveragers_audio|speaker")}
                        devices={speakers}
                        onChoose={(choice) => {
                            setSound(undefined);
                            void chooseDevice(MediaDeviceKindEnum.AudioOutput, choice).finally(refresh);
                        }}
                    />
                ) : (
                    <p>{_t("leveragers_audio|speaker_of_computer")}</p>
                )}
                <Button size="md" kind="secondary" Icon={VolumeOnIcon} onClick={() => void onTest()}>
                    {_t("leveragers_audio|test_speaker")}
                </Button>
            </div>
            <div role="status">
                {sound === "playing" && <Status icon={null}>{_t("leveragers_audio|playing")}</Status>}
                {sound === "played" && (
                    <Status icon={null}>
                        {canChoose && speakers.choices.length > 1
                            ? _t("leveragers_audio|played_change")
                            : _t("leveragers_audio|played_volume")}
                    </Status>
                )}
            </div>
            {!sound && canChoose && speakers.missing && (
                <Status icon={<InfoIcon {...icon} />}>
                    {_t(
                        "leveragers_audio|speaker_missing",
                        { name: speakers.missing },
                        { b: (sub) => <b>{sub}</b> },
                    )}
                </Status>
            )}
        </section>
    );
}

/**
 * Settings, "Audio": which microphone and which speaker the app uses, with a test for each.
 * Shown instead of Element's "Voice & Video", which is all about calls and goes away with them (UIFeature.voip).
 */
export default function AudioSettingsTab(): JSX.Element {
    const devices = useAudioDevices();
    return (
        <SettingsTab className="mx_LeveragersAudio">
            <p>{_t("leveragers_audio|intro")}</p>
            <MicrophoneSection devices={devices} />
            <SpeakerSection devices={devices} />
        </SettingsTab>
    );
}
