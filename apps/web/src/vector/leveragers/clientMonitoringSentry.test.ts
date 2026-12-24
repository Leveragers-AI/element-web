/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { flush, getClient, getReplay, makeFetchTransport, replayIntegration } from "@sentry/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureError, startSentry, stopSentry } from "./clientMonitoringSentry";
import { BLOCKED_SELECTORS } from "./secretScreens";
import { HIDDEN, hideNamedSecret } from "./secretScrub";

vi.mock("@sentry/browser", async (importOriginal) => {
    const real = await importOriginal<object>();
    return {
        ...real,
        replayIntegration: vi.fn(() => ({ name: "Replay", stop: vi.fn() })),
        makeFetchTransport: vi.fn(),
    };
});

/** What the page sends, as the fake Sentry receives it. */
const sent: any[] = [];

const OPTIONS = {
    dsn: "https://publickey@sentry.example/1",
    settings: {
        environment: "test",
        replay_session_sample_rate: 0.5,
        replay_error_sample_rate: 1,
        traces_sample_rate: 0,
    },
    user: { id: "@camille:chat.example", name: "Camille Durand", email: "camille@example.com" },
    server: "chat.example",
    liveSecrets: () => ["live-token-of-the-session"],
};

const events = (): any[] =>
    sent.flatMap(([, items]) => items.filter(([h]: any) => h.type === "event").map(([, e]: any) => e));

describe("Sentry, as the page starts it", () => {
    beforeEach(() => {
        sent.length = 0;
        vi.mocked(makeFetchTransport).mockReturnValue({
            send: async (envelope) => {
                sent.push(envelope);
                return { statusCode: 200 };
            },
            flush: async () => true,
        });
        startSentry(OPTIONS);
    });

    afterEach(async () => {
        await stopSentry({ sendLast: true });
    });

    it("sends who, on which server, on which version, and no trace header to the chat server", async () => {
        captureError(new Error("Projet Atlas"), { handled: true });
        await flush();
        expect(events()[0]).toMatchObject({
            user: OPTIONS.user,
            environment: "test",
            tags: { server: "chat.example" },
            exception: { values: [{ value: "Projet Atlas", mechanism: { handled: true } }] },
        });
        expect(getClient()!.getOptions().tracePropagationTargets).toEqual([]);
    });

    it("hides nothing of what the person sees, except the listed screens and named secrets", () => {
        expect(replayIntegration).toHaveBeenLastCalledWith(
            expect.objectContaining({
                // Every text goes through `maskFn`, which gives it back as it is unless it is a secret.
                maskAllText: true,
                maskFn: hideNamedSecret,
                maskAllInputs: false,
                blockAllMedia: false,
                maskAttributes: [],
                block: BLOCKED_SELECTORS,
            }),
        );
        // The exit filter reads recordings, which it could not once compressed.
        expect(replayIntegration).toHaveBeenLastCalledWith(expect.objectContaining({ useCompression: false }));
    });

    it("sends uncaught errors, console lines included, without a secret", async () => {
        console.log("token is live-token-of-the-session", { access_token: "abcdef" }, "ligne utile");
        window.dispatchEvent(new ErrorEvent("error", { error: new Error("uncaught"), message: "uncaught" }));
        await flush();
        const text = JSON.stringify(events());
        expect(text).toContain("uncaught");
        expect(text).toContain("ligne utile");
        expect(text).toContain(HIDDEN);
        expect(text).not.toContain("live-token-of-the-session");
        expect(text).not.toContain("abcdef");
    });

    it("sends to Sentry, or to our own address when there is one, with the project it is for", async () => {
        const project = "https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.example/42";
        const address = (): string => vi.mocked(makeFetchTransport).mock.lastCall![0].url;
        expect(address()).toMatch(/^https:\/\/sentry\.example\/api\/1\/envelope\//);

        await stopSentry({ sendLast: true });
        startSentry({ ...OPTIONS, dsn: project, settings: { ...OPTIONS.settings, tunnel: "/_leveragers/support" } });
        // Whole, as the browser names it: the library then knows its own requests, and leaves them out of the replays.
        expect(address()).toBe(`${window.location.origin}/_leveragers/support`);
        sent.length = 0;
        captureError(new Error("Projet Atlas"), { handled: true });
        await flush();
        expect(sent.length).toBeGreaterThan(0);
        for (const [header] of sent) expect(header.dsn).toBe(project);
    });

    it("keeps saying which project it is for after somebody wrote its key in a message", async () => {
        const key = "0123456789abcdef0123456789abcdef";
        const project = `https://${key}@o1.ingest.sentry.example/42`;
        await stopSentry({ sendLast: true });
        startSentry({ ...OPTIONS, dsn: project, settings: { ...OPTIONS.settings, tunnel: "/_leveragers/support" } });
        sent.length = 0;
        // Taken for a secret, and hidden from then on wherever it comes back.
        captureError(new Error(`bloqué : https://o1.ingest.sentry.example/api/42/envelope/?sentry_key=${key}`), {
            handled: true,
        });
        captureError(new Error(`encore ${key}`), { handled: true });
        await flush();
        expect(JSON.stringify(events())).not.toContain(key);
        expect(events()).toHaveLength(2);
        for (const [header] of sent) {
            expect(header.dsn).toBe(project);
            // Sentry refuses the timings of a page without it.
            if (header.trace) expect(header.trace.public_key).toBe(key);
        }
        expect(sent.some(([header]) => header.trace)).toBe(true);
    });

    it("does not send the same error forever", async () => {
        for (let i = 0; i < 20; i++) {
            captureError(new Error("again"), { handled: true });
            captureError(new Error(`other ${i}`), { handled: true });
        }
        await flush();
        expect(events().filter((e) => e.exception.values[0].value === "again")).toHaveLength(5);
        expect(events().filter((e) => e.exception.values[0].value.startsWith("other"))).toHaveLength(20);
    });

    it("sends what was waiting at sign-out, and drops it when switched off", async () => {
        captureError(new Error("waiting at sign-out"), { handled: true });
        await stopSentry({ sendLast: true });
        expect(JSON.stringify(events())).toContain("waiting at sign-out");

        startSentry(OPTIONS);
        const stop = vi.mocked(replayIntegration).mock.lastCall && getReplay()!.stop;
        sent.length = 0;
        const stopped = stopSentry({ sendLast: false });
        captureError(new Error("waiting at the switch"), { handled: true });
        await stopped;
        expect(stop).toHaveBeenLastCalledWith({ flush: false });
        expect(sent).toEqual([]);
    });

    it("sends nothing once stopped", async () => {
        await stopSentry({ sendLast: true });
        sent.length = 0;
        captureError(new Error("late"), { handled: true });
        window.dispatchEvent(new ErrorEvent("error", { error: new Error("late"), message: "late" }));
        await flush();
        expect(events()).toEqual([]);
    });
});
