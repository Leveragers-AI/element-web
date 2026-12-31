/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { type Playback } from "../../../audio/Playback";
import { _t } from "../../../languageHandler";
import { barPath, liveWave, wholeWave, WAVE_HEIGHT } from "../../../utils/leveragers/voiceWave";

/** The width it has, so that it is filled whatever the size of the message box. */
function useWidth(ref: RefObject<HTMLElement | null>): number {
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const update = (): void => setWidth(element.clientWidth);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}

/** Calls back before each image the screen shows, while `active`. */
function useFrames(active: boolean, onFrame: () => void): void {
    const callback = useRef(onFrame);
    useLayoutEffect(() => {
        callback.current = onFrame;
    });
    useEffect(() => {
        if (!active) return;
        let frame = requestAnimationFrame(function tick() {
            callback.current();
            frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [active]);
}

/** What the microphone hears: it comes in on the right and goes left, on the whole width of the message box. */
export function LiveVoiceWave({ recorder }: { recorder: VoiceMessageRecording }): JSX.Element {
    const ref = useRef<HTMLDivElement>(null);
    const path = useRef<SVGPathElement>(null);
    const width = useWidth(ref);

    const draw = (): void => {
        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const bars = liveWave(recorder.amplitudes, still ? undefined : recorder.durationSeconds, width);
        path.current?.setAttribute("d", barPath(bars));
    };
    useLayoutEffect(draw);
    useFrames(true, draw);

    return (
        <div ref={ref} className="mx_VoiceWave" aria-hidden>
            <svg width={width} height={WAVE_HEIGHT}>
                <path ref={path} />
            </svg>
        </div>
    );
}

/** All that was recorded, with where it is played from. */
export function VoiceWave({
    amplitudes,
    playback,
    time,
    duration,
    playing,
    ready,
}: {
    amplitudes: number[];
    playback: Playback;
    time: number;
    duration: number;
    playing: boolean;
    ready: boolean;
}): JSX.Element {
    const ref = useRef<HTMLDivElement>(null);
    const width = useWidth(ref);
    const path = barPath(wholeWave(amplitudes, width));

    const move = (): void => {
        const played = duration ? Math.min((playing ? playback.timeSeconds : time) / duration, 1) : 0;
        ref.current?.style.setProperty("--played", `${played * width}px`);
    };
    useLayoutEffect(move);
    useFrames(playing, move);

    return (
        <div ref={ref} className="mx_VoiceWave">
            <svg width={width} height={WAVE_HEIGHT} aria-hidden>
                <path d={path} />
            </svg>
            <svg className="mx_VoiceWave_played" width={width} height={WAVE_HEIGHT} aria-hidden>
                <path d={path} />
            </svg>
            <input
                type="range"
                min={0}
                max={duration}
                step={0.01}
                value={Math.min(time, duration)}
                disabled={!ready}
                aria-label={_t("a11y|seek_bar_label")}
                aria-valuetext={_t("leveragers_voice|position", {
                    seconds: Math.floor(time),
                    total: Math.floor(duration),
                })}
                onChange={(ev) => void playback.skipTo(Number(ev.target.value))}
                onKeyDown={(ev) => {
                    // One second at a time, not one step
                    const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key];
                    if (!way) return;
                    ev.preventDefault();
                    void playback.skipTo(Math.min(Math.max(time + way, 0), duration));
                }}
            />
            <span className="mx_VoiceWave_cursor" aria-hidden />
        </div>
    );
}
