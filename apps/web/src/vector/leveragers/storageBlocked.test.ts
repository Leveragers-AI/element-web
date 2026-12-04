/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";

import { isStorageBlocked, showStorageBlocked, STORAGE_BLOCKED_TEXTS, storageBlockedLanguage } from "./storageBlocked";

const blockStorage = (): (() => void) => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: () => {
            throw new DOMException("Access is denied for this document.", "SecurityError");
        },
    });
    return () => {
        if (original) Object.defineProperty(window, "localStorage", original);
    };
};

describe("storageBlocked", () => {
    afterEach(() => {
        delete (navigator as Navigator & { brave?: unknown }).brave;
        document.body.replaceChildren();
    });

    it("sees a working storage", () => {
        expect(isStorageBlocked()).toBe(false);
    });

    it("sees a storage the browser refuses", () => {
        const restore = blockStorage();
        try {
            expect(isStorageBlocked()).toBe(true);
        } finally {
            restore();
        }
    });

    it("speaks French to a French browser, English otherwise", () => {
        expect(storageBlockedLanguage(["fr-FR", "en"])).toBe("fr");
        expect(storageBlockedLanguage(["de-DE"])).toBe("en");
    });

    it("explains the fix with the site's address, and Brave's own steps on Brave", async () => {
        await showStorageBlocked();
        expect(document.body.textContent).toContain(location.host);
        expect(document.querySelectorAll(".lvgI-steps li")).toHaveLength(2);
        expect(document.querySelector("button")).not.toBeNull();

        Object.defineProperty(navigator, "brave", { configurable: true, value: { isBrave: () => true } });
        await showStorageBlocked();
        expect(document.querySelectorAll(".lvgI-steps li")).toHaveLength(3);
        expect(document.body.textContent).toMatch(/lion/);
    });

    it("has the same keys in both languages", () => {
        expect(Object.keys(STORAGE_BLOCKED_TEXTS.fr).sort()).toEqual(Object.keys(STORAGE_BLOCKED_TEXTS.en).sort());
        expect(STORAGE_BLOCKED_TEXTS.fr.braveSteps).toHaveLength(STORAGE_BLOCKED_TEXTS.en.braveSteps.length);
    });
});
