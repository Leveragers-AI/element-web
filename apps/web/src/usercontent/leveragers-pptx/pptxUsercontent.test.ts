/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";

import {
    fitScale,
    piesBelowTitle,
    startPptxUsercontent,
    StillCharts,
    tidySlide,
    withFallbackFont,
} from "./pptxUsercontent";

vi.mock("@aiden0z/pptx-renderer", () => ({ RECOMMENDED_ZIP_LIMITS: {} }));

describe("withFallbackFont", () => {
    it.each([
        ["Sora", "Sora, Arial, Helvetica, sans-serif"],
        ["Cambria", "Cambria, Georgia, serif"],
        ["PT Sans", "PT Sans, Arial, Helvetica, sans-serif"],
        ["Consolas", "Consolas, monospace"],
        ["Calibri, sans-serif", "Calibri, sans-serif"],
        ["", ""],
    ])("turns %s into %s", (font, expected) => {
        expect(withFallbackFont(font)).toBe(expected);
    });
});

describe("tidySlide", () => {
    function slide(html: string): HTMLElement {
        const element = document.createElement("div");
        element.innerHTML = html;
        return element;
    }

    it("empties the library's placeholders and says something is missing", () => {
        const element = slide('<div style="border: 1px dashed red" title="x"><span>Image not found</span></div>');

        expect(tidySlide(element)).toBe(true);
        expect(element.textContent).toBe("");
        expect(element.firstElementChild!.hasAttribute("title")).toBe(false);
    });

    it("leaves the deck's own text and dashed shapes alone", () => {
        const element = slide(
            '<div style="border: 1px dashed red">À compléter</div><div style="color: red">Image not found</div>',
        );

        expect(tidySlide(element)).toBe(false);
        expect(element.textContent).toBe("À compléterImage not found");
    });
});

describe("StillCharts", () => {
    it("shows no tooltip: the library writes the text of the deck into them as HTML", () => {
        const setOption = vi.fn();
        new StillCharts().add({ setOption, getOption: () => ({}), getHeight: () => 100 } as any);
        expect(setOption).toHaveBeenCalledWith(expect.objectContaining({ tooltip: { show: false } }));
    });
});

describe("fitScale", () => {
    it("shows one whole slide, whichever side is short", () => {
        expect(fitScale({ width: 1000, height: 500 }, { width: 532, height: 900 })).toBe(0.5);
        expect(fitScale({ width: 500, height: 1000 }, { width: 900, height: 532 })).toBe(0.5);
    });

    it("stays within limits, even in a panel with no size", () => {
        expect(fitScale({ width: 1000, height: 500 }, { width: 0, height: 0 })).toBe(0.1);
        expect(fitScale({ width: 10, height: 10 }, { width: 2000, height: 2000 })).toBe(4);
    });
});

describe("piesBelowTitle", () => {
    const ring = {
        type: "pie",
        center: ["50%", "50%"] as [string, string],
        radius: ["40%", "80%"] as [string, string],
    };
    const chart = (option: object): Parameters<typeof piesBelowTitle>[0] => ({
        getWidth: () => 400,
        getHeight: () => 400,
        getOption: () => option,
    });

    it("moves a ring below the title and keeps its proportions", () => {
        const [series] = piesBelowTitle(
            chart({
                title: [{ text: "Part", textStyle: { fontSize: 20 } }],
                series: [{ ...ring, radius: ["45%", "90%"] }],
            }),
        )!;
        const [inner, outer] = series.radius as [number, number];
        const y = series.center![1] as number;

        expect(series.center![0]).toBe("50%");
        // The title ends at 37; the bottom of the ring does not move.
        expect(y - outer).toBeCloseTo(37);
        expect(y + outer).toBeCloseTo(380);
        expect(inner / outer).toBeCloseTo(0.5);
    });

    it.each([
        ["without a title", { series: [ring] }],
        ["with an empty title", { title: [{ text: " " }], series: [ring] }],
        ["that is not a pie", { title: [{ text: "Part" }], series: [{ type: "bar" }] }],
        ["already below its title", { title: [{ text: "Part" }], series: [{ ...ring, radius: "40%" }] }],
        ["of a size not understood", { title: [{ text: "Part" }], series: [{ ...ring, radius: undefined }] }],
    ])("leaves a chart %s", (_, option) => {
        expect(piesBelowTitle(chart(option))).toBeUndefined();
    });
});

describe("startPptxUsercontent", () => {
    it("shuts the network and scripts off, and sends nothing when opened on its own", () => {
        startPptxUsercontent(window);

        const policy = document.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')!.content;
        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("script-src 'none'");
        expect(policy).toContain("connect-src 'none'");
        expect(policy).not.toMatch(/https?:|\*/);
    });
});
