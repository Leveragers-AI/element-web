/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { barPath, liveWave, loudness, wholeWave } from "./voiceWave";

describe("voiceWave", () => {
    it("fills the line from the start, with dots where nothing was recorded yet", () => {
        const bars = liveWave([0.4, 0.4], undefined, 100);
        expect(bars).toHaveLength(20);
        expect(bars.at(-1)!.x).toBe(98.5);
        expect(bars.at(-1)!.level).toBeGreaterThan(0.8);
        expect(bars.slice(0, -1).every((bar) => bar.level === 0)).toBe(true);
    });

    it("glides to the left until the next bar comes in", () => {
        const amplitudes = [0.4, 0.4, 0.2, 0.2];
        const x = (seconds: number): number => liveWave(amplitudes, seconds, 100).at(-1)!.x;
        expect(x(0.25)).toBe(98.5);
        expect(x(0.3125)).toBe(96);
        // Never further than the place of the next one, even when it is late
        expect(x(2)).toBe(93.5);
    });

    it("shows a whole recording on the whole line, short or long", () => {
        for (const seconds of [1, 20, 900]) {
            const bars = wholeWave(Array(seconds * 16).fill(0.2), 300);
            expect(bars[0].x).toBe(1.5);
            expect(bars.at(-1)!.x).toBeCloseTo(298.5);
            expect(bars.every((bar) => bar.level === loudness(0.2))).toBe(true);
        }
        expect(wholeWave([0.2], 0)).toEqual([]);
        expect(wholeWave([], 100).every((bar) => bar.level === 0)).toBe(true);
    });

    it("draws silence as a dot", () => {
        expect(barPath([{ x: 1.5, level: 0 }])).toBe("M1.50 14.00v0.01");
        expect(barPath([{ x: 1.5, level: 1 }])).toBe("M1.50 1.50v25.00");
    });
});
