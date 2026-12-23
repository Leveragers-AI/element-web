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

    it("needs nothing more than its kind to say an account or a limit is back", () => {
        for (const kind of ["claude_restored", "usage_restored"]) {
            expect(read({ kind })).toEqual({ kind });
            expect(read({ kind, for: "@lea:example.org" })).toEqual({ kind, for: "@lea:example.org" });
            expect(read({ kind, for: "" })).toBeNull();
        }
    });

    it("leaves a message without facts, or with missing ones, to its text", () => {
        expect(readPlatformNotice({ msgtype: "m.notice", body: "text" })).toBeNull();
        expect(read("app_shared")).toBeNull();
        expect(read({ ...app, by: "" })).toBeNull();
        expect(read({ ...app, title: 12 })).toBeNull();
        expect(read({ kind: "key_request", url: app.url })).toBeNull();
        expect(read({ kind: "something_new" })).toBeNull();
        expect(read({ kind: "file_partial" })).toBeNull();
        expect(read({ kind: "connect_request", url: app.url })).toBeNull();
        expect(read({ kind: "integration_broken", url: app.url })).toBeNull();
        expect(read({ kind: "message_held" })).toBeNull();
        expect(read({ kind: "message_held", reason: "mood" })).toBeNull();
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
        expect(read({ kind: "connect_request", service: "Gmail", url })).toBeNull();
        expect(read({ kind: "integration_broken", service: "Gmail", url })).toBeNull();
        expect(read({ kind: "claude_login", url })).toBeNull();
    });

    it("holds a message with or without its address, but not with an address that is not ours", () => {
        const held = { kind: "message_held", reason: "claude_login" };
        expect(read(held)).toEqual({ ...held, url: undefined });
        expect(read({ ...held, url: app.url })).toEqual({ ...held, url: app.url });
        expect(read({ ...held, url: "https://example.org" })).toBeNull();
    });

    it("reads who a message is about, on any card, and shows the text when it cannot", () => {
        expect(read({ ...app, for: "@lea:example.org" })).toMatchObject({ for: "@lea:example.org" });
        expect(read({ kind: "message_failed", for: "@lea:example.org" })).toEqual({
            kind: "message_failed",
            for: "@lea:example.org",
        });
        expect(read({ kind: "message_failed", for: 12 })).toBeNull();
        expect(read({ kind: "message_failed", for: "" })).toBeNull();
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
