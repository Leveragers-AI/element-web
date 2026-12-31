/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

export const WAVE_HEIGHT = 28;
/** From one bar to the next: 3px of bar, 2px of nothing (the width of a bar is in _LeveragersVoiceRecording.pcss). */
const STEP = 5;
const BAR = 3;

/** VoiceRecording measures the sound 16 times a second (RecorderWorklet.ts), and two measures make a bar. */
const MEASURES_PER_BAR = 2;
const BARS_PER_SECOND = 8;

interface Bar {
    /** Its middle, in pixels from the left */
    x: number;
    /** From 0 (nothing heard, a dot) to 1 */
    level: number;
}

/** The voice of someone near their microphone is around 0.1 to 0.4: that takes most of the height. */
export function loudness(amplitude: number): number {
    return Math.min(Math.max((amplitude - 0.015) / 0.45, 0), 1) ** 0.6;
}

/**
 * The last bars that fit in `width`, the newest on the right. With the `seconds` recorded so far, they glide between two
 * bars instead of jumping. Dots where nothing was recorded yet: the line is whole from the start.
 */
export function liveWave(amplitudes: number[], seconds: number | undefined, width: number): Bar[] {
    const known = Math.floor(amplitudes.length / MEASURES_PER_BAR);
    // How far we are in the next bar
    const next = seconds === undefined ? 0 : Math.min(Math.max(seconds * BARS_PER_SECOND - known, 0), 1);
    const bars: Bar[] = [];
    for (let i = known - 1; ; i--) {
        const x = width - BAR / 2 - (known - 1 - i + next) * STEP;
        if (x < BAR / 2) return bars.reverse();
        const measures = i < 0 ? [0] : amplitudes.slice(i * MEASURES_PER_BAR, (i + 1) * MEASURES_PER_BAR);
        bars.push({ x, level: loudness(Math.max(...measures)) });
    }
}

/** All the recording, on the whole `width`. */
export function wholeWave(amplitudes: number[], width: number): Bar[] {
    const count = Math.floor((width + STEP - BAR) / STEP);
    if (count < 2) return [];
    const gap = (width - BAR) / (count - 1);
    return Array.from({ length: count }, (_, i) => {
        const from = (i / count) * amplitudes.length;
        const to = ((i + 1) / count) * amplitudes.length;
        let amplitude: number;
        if (to - from >= 1) {
            amplitude = Math.max(...amplitudes.slice(Math.floor(from), Math.ceil(to)));
        } else {
            // Shorter than the line: from one measure to the next
            const at = Math.max((from + to) / 2 - 0.5, 0);
            const before = amplitudes[Math.floor(at)] ?? 0;
            amplitude = before + ((amplitudes[Math.floor(at) + 1] ?? before) - before) * (at % 1);
        }
        return { x: BAR / 2 + i * gap, level: loudness(amplitude) };
    });
}

/** One line per bar, for a path with round ends: without height, it is a dot. */
export function barPath(bars: Bar[]): string {
    return bars
        .map(({ x, level }) => {
            const height = level * (WAVE_HEIGHT - BAR);
            return `M${x.toFixed(2)} ${((WAVE_HEIGHT - height) / 2).toFixed(2)}v${Math.max(height, 0.01).toFixed(2)}`;
        })
        .join("");
}
