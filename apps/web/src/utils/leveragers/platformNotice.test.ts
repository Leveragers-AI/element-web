/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { appHue, NOTICE_KEY, readPlatformNotice, withoutSecret } from "./platformNotice";

const read = (data: unknown): ReturnType<typeof readPlatformNotice> =>
    readPlatformNotice({ msgtype: "m.notice", body: "text", [NOTICE_KEY]: data });
const app = { kind: "app_shared", by: "Léa", app: "ventes", title: "Ventes", url: "https://ventes-lea.leveragers.app" };
const page = "https://app.leveragers.com/x";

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
        expect(read({ kind: "key_request", url: page })).toBeNull();
        expect(read({ kind: "something_new" })).toBeNull();
        expect(read({ kind: "file_partial" })).toBeNull();
        expect(read({ kind: "connect_request", url: page })).toBeNull();
        expect(read({ kind: "integration_broken", url: page })).toBeNull();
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
        // `new URL()` quietly repairs these, the iPhone and Android apps refuse them
        "https://leveragers.com\\x",
        " https://app.leveragers.com/x",
        "https://app.leveragers.com/x ",
        "https://app.leveragers.com/a b",
        "https://app.leveragers.com/\n",
        "https://app.leveragers.com/a\tb",
        undefined,
    ])("draws no card whose button would lead to %s", (url) => {
        expect(read({ ...app, url })).toBeNull();
        expect(read({ kind: "key_request", service: "Axonaut", url })).toBeNull();
        expect(read({ kind: "skill_shared", by: "Léa", title: "relances", url })).toBeNull();
        expect(read({ kind: "connect_request", service: "Gmail", url })).toBeNull();
        expect(read({ kind: "integration_broken", service: "Gmail", url })).toBeNull();
        expect(read({ kind: "claude_login", url })).toBeNull();
    });

    it("leads to an app, which anyone can publish, only from the card of a shared app", () => {
        expect(read(app)).not.toBeNull();
        for (const facts of [
            { kind: "key_request", service: "Axonaut" },
            { kind: "skill_shared", by: "Léa", title: "relances" },
            { kind: "connect_request", service: "Gmail" },
            { kind: "integration_broken", service: "Gmail" },
            { kind: "claude_login" },
            { kind: "message_held", reason: "claude_login" },
        ]) {
            expect(read({ ...facts, url: page })).not.toBeNull();
            expect(read({ ...facts, url: app.url })).toBeNull();
        }
    });

    it.each([
        "https://leveragers.com",
        "https://app.leveragers.com/connect-claude?reconnect=1",
        "https://app.leveragers.com/secrets#x_y-z",
        "https://app.leveragers.com/a%20b%5Cc",
    ])("keeps the card whose button leads to %s", (url) => {
        expect(read({ kind: "claude_login", url })).toEqual({ kind: "claude_login", url });
    });

    it.each([
        [15, 15],
        [14.5, 15],
        [0, undefined],
        [-3, undefined],
        [-0.5, undefined],
        ["15", undefined],
    ])("reads %j minutes as %j", (minutes, expected) => {
        for (const kind of ["key_request", "connect_request"]) {
            const link = { kind, service: "Gmail", url: "https://app.leveragers.com/x" };
            expect(read({ ...link, minutes })).toEqual({ ...link, minutes: expected });
        }
    });

    it("holds a message with or without its address, but not with an address that is not ours", () => {
        const held = { kind: "message_held", reason: "claude_login" };
        expect(read(held)).toEqual({ ...held, url: undefined });
        expect(read({ ...held, url: page })).toEqual({ ...held, url: page });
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

describe("a secret", () => {
    const secret = { kind: "secret", title: "Demo key", value: "demo-value", expires_at: 1798550640000 };

    it("reads its title, its value and when it goes away", () => {
        expect(read({ v: 1, ...secret })).toEqual({
            kind: "secret",
            title: "Demo key",
            value: "demo-value",
            expiresAt: 1798550640000,
        });
    });

    it.each(["  two spaces first", "one last ", "line 1\n  line 2\n", " ", "é".repeat(4096)])(
        "keeps the value %j as it was sent",
        (value) => expect(read({ ...secret, value })).toMatchObject({ value }),
    );

    it.each([
        { title: undefined },
        { title: " " },
        { title: 12 },
        { title: "a".repeat(121) },
        { value: undefined },
        { value: "" },
        { value: 12 },
        { value: "a".repeat(4097) },
        { expires_at: undefined },
        { expires_at: "1798550640000" },
        { expires_at: 1798550640000.5 },
        { expires_at: Number.MAX_SAFE_INTEGER },
        { expires_at: 0 },
    ])("shows the text when a field is missing or wrong: %j", (wrong) => {
        expect(read({ ...secret, ...wrong })).toBeNull();
    });

    it("stays behind when its message leaves the conversation, even with a field we cannot read", () => {
        for (const data of [secret, { ...secret, title: "" }]) {
            const content = { msgtype: "m.text", body: "text", [NOTICE_KEY]: data };
            expect(withoutSecret(content)).toEqual({ msgtype: "m.text", body: "text" });
            expect(content[NOTICE_KEY]).toBe(data);
        }
        const other = { msgtype: "m.notice", body: "text", [NOTICE_KEY]: app };
        expect(withoutSecret(other)).toBe(other);
        expect(withoutSecret({ body: "text" })).toEqual({ body: "text" });
    });
});

describe("appHue", () => {
    it("gives an app the hue it has in Mission Control", () => {
        // Values of `teinteDe` (pool, portal-web, app/apps/marque.ts)
        expect(["lectures", "ventes", "planning"].map(appHue)).toEqual([210, 350, 285]);
    });
});
