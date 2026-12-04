/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { pageLanguage, TEXTS } from "./agentsApps";

describe("pageLanguage", () => {
    it("takes the first of the browser's languages that is French or English, English otherwise", () => {
        expect(pageLanguage(["fr-FR", "en-US"])).toBe("fr");
        expect(pageLanguage(["en-GB", "fr"])).toBe("en");
        expect(pageLanguage(["de-DE", "fr-FR"])).toBe("fr");
        expect(pageLanguage(["de-DE"])).toBe("en");
        expect(pageLanguage([])).toBe("en");
    });
});

describe("TEXTS", () => {
    it("has the same keys in both languages", () => {
        expect(Object.keys(TEXTS.en).sort()).toEqual(Object.keys(TEXTS.fr).sort());
    });

    it("gives no install link: the team sends the app", () => {
        for (const text of [...Object.values(TEXTS.fr), ...Object.values(TEXTS.en)]) {
            expect(text).not.toMatch(/https?:|testflight|play\.google|apps\.apple/i);
        }
    });
});
