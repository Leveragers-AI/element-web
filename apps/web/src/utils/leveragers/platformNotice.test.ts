/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { appHue, NOTICE_KEY, readPlatformNotice } from "./platformNotice";

const read = (data: unknown): ReturnType<typeof readPlatformNotice> =>
    readPlatformNotice({ msgtype: "m.notice", body: "text", [NOTICE_KEY]: data });
const app = { kind: "app_shared", by: "Léa", app: "ventes", title: "Ventes", url: "https://ventes-lea.leveragers.app" };

describe("readPlatformNotice", () => {
    it("reads the facts of a shared app", () => {
        expect(read({ v: 1, ...app, description: " " })).toEqual({ ...app, description: undefined });
    });

    it("leaves a message without facts, or with missing ones, to its text", () => {
        expect(readPlatformNotice({ msgtype: "m.notice", body: "text" })).toBeNull();
        expect(read("app_shared")).toBeNull();
        expect(read({ ...app, by: "" })).toBeNull();
        expect(read({ ...app, title: 12 })).toBeNull();
        expect(read({ kind: "key_request", url: app.url })).toBeNull();
        expect(read({ kind: "something_new" })).toBeNull();
    });

    it.each([
        "http://ventes-lea.leveragers.app",
        "https://leveragers.app.example.org",
        "https://notleveragers.com",
        "https://leveragers.com@example.org",
        "https://user:pass@app.leveragers.com",
        "javascript:alert(1)",
        "/agents",
        undefined,
    ])("draws no card whose button would lead to %s", (url) => {
        expect(read({ ...app, url })).toBeNull();
        expect(read({ kind: "key_request", service: "Axonaut", url })).toBeNull();
        expect(read({ kind: "skill_shared", by: "Léa", title: "relances", url })).toBeNull();
    });

    it("reads a usage limit, with or without its reset time", () => {
        expect(read({ kind: "usage_limit", resets_at: 1000, will_resume: true })).toEqual({
            kind: "usage_limit",
            resetsAt: 1000,
            willResume: true,
        });
        expect(read({ kind: "usage_limit", resets_at: "soon" })).toEqual({
            kind: "usage_limit",
            resetsAt: undefined,
            willResume: false,
        });
    });
});

describe("appHue", () => {
    it("gives an app the hue it has in Mission Control", () => {
        // Values of `teinteDe` (pool, portal-web, app/apps/marque.ts)
        expect(["lectures", "ventes", "planning"].map(appHue)).toEqual([210, 350, 285]);
    });
});
