/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import {
    APPS_FILE_URL,
    appLinks,
    fetchAppLinks,
    pageLanguage,
    platformOrder,
    renderStoreLinks,
    TEXTS,
} from "./agentsApps";

// The file as served on 2026-12-03.
const FILE = {
    v: 1,
    ios: { min_build: 29, recommended_build: 29, update_url: "https://testflight.apple.com/join/zMWdSWBu" },
    android: {
        min_build: 0,
        recommended_build: 0,
        update_url: "https://play.google.com/store/apps/details?id=com.leveragers.agents",
    },
};
const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const ANDROID =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36";

const respond = (body: unknown, status = 200): typeof fetch =>
    (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;

describe("appLinks", () => {
    it("takes each platform's update_url from the apps' update file", () => {
        expect(appLinks(FILE)).toEqual({
            ios: "https://testflight.apple.com/join/zMWdSWBu",
            android: "https://play.google.com/store/apps/details?id=com.leveragers.agents",
        });
    });

    it("leaves out a platform without a valid https address", () => {
        expect(appLinks({ v: 1, ios: FILE.ios })).toEqual({ ios: FILE.ios.update_url });
        expect(appLinks({ ios: { update_url: "http://example.org/app" }, android: { update_url: 42 } })).toEqual({});
        expect(appLinks({ ios: { update_url: "javascript:alert(1)" }, android: { update_url: "not a url" } })).toEqual(
            {},
        );
        expect(appLinks({ ios: "https://example.org" })).toEqual({});
    });

    it("gives nothing for something that is not the file", () => {
        for (const file of [null, undefined, "text", 3, [], {}]) expect(appLinks(file)).toEqual({});
    });
});

describe("fetchAppLinks", () => {
    it("reads the file at its address", async () => {
        let asked = "";
        const fetchImpl = (async (url: string) => {
            asked = url;
            return new Response(JSON.stringify(FILE));
        }) as unknown as typeof fetch;
        expect(await fetchAppLinks(fetchImpl)).toEqual(appLinks(FILE));
        expect(asked).toBe(APPS_FILE_URL);
    });

    it("gives no link when the file cannot be read", async () => {
        expect(await fetchAppLinks(respond(FILE, 404))).toEqual({});
        expect(await fetchAppLinks(respond("<html>not json"))).toEqual({});
        const blocked = (async () => {
            throw new TypeError("Failed to fetch"); // network error, or CORS
        }) as typeof fetch;
        expect(await fetchAppLinks(blocked)).toEqual({});
    });

    it("gives up after the timeout", async () => {
        const never = ((_url: string, init?: RequestInit) =>
            new Promise((_resolve, reject) =>
                init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
            )) as unknown as typeof fetch;
        expect(await fetchAppLinks(never, 20)).toEqual({});
    });
});

describe("platformOrder", () => {
    it("puts the visitor's platform first", () => {
        expect(platformOrder(ANDROID)).toEqual(["android", "ios"]);
        expect(platformOrder(IPHONE)).toEqual(["ios", "android"]);
    });
});

describe("pageLanguage", () => {
    it("takes the first of the browser's languages that is French or English, English otherwise", () => {
        expect(pageLanguage(["fr-FR", "en-US"])).toBe("fr");
        expect(pageLanguage(["en-GB", "fr"])).toBe("en");
        expect(pageLanguage(["de-DE", "fr-FR"])).toBe("fr");
        expect(pageLanguage(["de-DE"])).toBe("en");
        expect(pageLanguage([])).toBe("en");
    });
});

describe("renderStoreLinks", () => {
    const render = (links: Parameters<typeof renderStoreLinks>[1], order = platformOrder(IPHONE)): HTMLElement => {
        const container = document.createElement("div");
        renderStoreLinks(container, links, order, TEXTS.fr);
        return container;
    };

    it("shows a button per app, the visitor's platform first", () => {
        const container = render(appLinks(FILE), platformOrder(ANDROID));
        const buttons = Array.from(container.querySelectorAll("a"));
        expect(buttons.map((a) => [a.id, a.textContent, a.getAttribute("href")])).toEqual([
            ["android_link", "Installer sur Android", FILE.android.update_url],
            ["ios_link", "Installer sur iPhone", FILE.ios.update_url],
        ]);
        for (const button of buttons) {
            expect(button.getAttribute("target")).toBe("_blank");
            expect(button.getAttribute("rel")).toBe("noopener noreferrer");
            expect(button.className).toBe("mx_Button");
        }
    });

    it("says « bientôt disponible » for a platform without a link", () => {
        const container = render({ ios: FILE.ios.update_url });
        expect(container.querySelector("#ios_link")).not.toBeNull();
        expect(container.querySelector("#android_link")).toBeNull();
        expect(container.querySelector("#android_soon")?.textContent).toBe("Android : bientôt disponible.");
    });

    it("says « bientôt disponible » for both when the file could not be read", () => {
        const container = render({});
        expect(container.querySelector("a")).toBeNull();
        expect(Array.from(container.querySelectorAll(".mx_ComingSoon")).map((p) => p.textContent)).toEqual([
            "iPhone : bientôt disponible.",
            "Android : bientôt disponible.",
        ]);
    });
});
