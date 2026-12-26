/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import routes from "../../../cloudflare-pages/_routes.json";

const APP = "https://app.example";
const PATH = "/_leveragers/support";
const DSN = "https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.example/42";
const SENTRY = "https://o1.ingest.sentry.example/api/42/envelope/";

const MAX_MB = 3;

/** An envelope: a line for the header, then its items; a compressed recording is not text. */
const envelope = (header: object = { dsn: DSN }): Uint8Array<ArrayBuffer> =>
    Uint8Array.from([
        ...new TextEncoder().encode(`${JSON.stringify(header)}\n{"type":"x"}\n`),
        0x78,
        0x9c,
        0xff,
        0,
        10,
    ]);

const upstream = vi.fn<typeof fetch>();
let settings: unknown;
let onRequest: (context: any) => Promise<Response>;

function send(init: RequestInit = {}, headers: Record<string, string> = {}): Promise<Response> {
    const body = init.method === "GET" ? undefined : (init.body ?? envelope());
    // A browser announces it by itself.
    const size = body instanceof ReadableStream || !body ? 0 : new Blob([body as BlobPart]).size;
    const request = new Request(APP + PATH, {
        method: "POST",
        ...init,
        body,
        headers: { "origin": APP, "cf-connecting-ip": "203.0.113.7", "content-length": `${size}`, ...headers },
    });
    // "" in a test: not announced at all.
    if (!request.headers.get("content-length")) request.headers.delete("content-length");
    const ASSETS = {
        fetch: async (url: URL) => {
            expect(url.href).toBe(`${APP}/config.json`);
            return Response.json(settings);
        },
    };
    return onRequest({ request, env: { ASSETS } });
}

describe("our own address for Sentry", () => {
    beforeEach(async () => {
        // It counts by the minute: a run that crosses one would count twice.
        vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T10:00:00Z") });
        settings = { sentry: { leveragers: { dsn: DSN, tunnel: PATH } } };
        upstream.mockReset().mockImplementation(async () => new Response('{"id":"1"}', { status: 200 }));
        vi.stubGlobal("fetch", upstream);
        // What it counts lives in the module.
        vi.resetModules();
        ({ onRequest } = await import("../../../cloudflare-pages/functions/_leveragers/support"));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("is the only address of the app that runs our code", () => {
        expect(routes).toEqual({ version: 1, include: [PATH], exclude: [] });
    });

    it("passes on what the page sent, as it is, with the browser, the page and the person's address only", async () => {
        await send(
            {},
            {
                "user-agent": "Firefox/140",
                "cookie": "lvg_last_email=camille@example.com",
                "authorization": "Bearer token",
                "referer": `${APP}/#/room/!secret:chat.example`,
                "x-forwarded-for": "198.51.100.1",
            },
        );
        expect(upstream).toHaveBeenCalledOnce();
        const [url, init] = upstream.mock.lastCall!;
        expect(url).toBe(`${SENTRY}?sentry_version=7&sentry_key=0123456789abcdef0123456789abcdef`);
        expect(init).toMatchObject({ method: "POST", redirect: "manual" });
        expect(Object.fromEntries(new Headers(init!.headers))).toEqual({
            "cf-connecting-ip": "203.0.113.7",
            "content-type": "application/x-sentry-envelope",
            "origin": APP,
            "user-agent": "Firefox/140",
            "x-forwarded-for": "203.0.113.7",
        });
        expect(new Uint8Array(init!.body as ArrayBuffer)).toEqual(envelope());
    });

    it("answers with Sentry's code and how long to wait, and nothing else", async () => {
        upstream.mockResolvedValue(
            new Response("a reason of Sentry", {
                status: 429,
                headers: {
                    "retry-after": "120",
                    "x-sentry-rate-limits": "120:replay:organization",
                    "set-cookie": "a=b",
                },
            }),
        );
        const answer = await send();
        expect(answer.status).toBe(429);
        expect(await answer.text()).toBe("");
        expect(Object.fromEntries(answer.headers)).toEqual({
            "cache-control": "no-store",
            "retry-after": "120",
            "x-sentry-rate-limits": "120:replay:organization",
        });
    });

    it.each<[string, number, RequestInit?, Record<string, string>?]>([
        ["a page being read", 405, { method: "GET" }],
        ["another site", 403, {}, { origin: "https://elsewhere.example" }],
        ["a site with our name in its own", 403, {}, { origin: `${APP}.elsewhere.example` }],
        ["no site", 403, {}, { origin: "" }],
        ["another project", 403, { body: envelope({ dsn: DSN.replace("/42", "/43") }) }],
        ["another server", 403, { body: envelope({ dsn: DSN.replace("sentry.example", "elsewhere.example") }) }],
        ["an address that starts like ours", 403, { body: envelope({ dsn: `${DSN}1` }) }],
        ["an address in a list", 403, { body: envelope({ dsn: [DSN] }) }],
        ["no project", 403, { body: envelope({}) }],
        ["something else than an envelope", 400, { body: `dsn=${DSN}` }],
        ["an empty envelope", 400, { body: "null\n" }],
        ["an envelope without a line end", 400, { body: `${JSON.stringify({ dsn: DSN })}x` }],
    ])("sends nothing for %s", async (_what, code, init, headers) => {
        const answer = await send(init, headers);
        expect(answer.status).toBe(code);
        expect(await answer.text()).toBe("");
        expect(upstream).not.toHaveBeenCalled();
    });

    it("answers 411 to an empty send of our own site: from outside, the sign that it runs and is set up", async () => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        const answer = await send({ body: "" });
        expect(answer.status).toBe(411);
        expect(upstream).not.toHaveBeenCalled();
        expect(line).not.toHaveBeenCalled();

        settings = {};
        expect((await send({ body: "" })).status).toBe(404);
    });

    it("sends nothing when the page is closed halfway", async () => {
        const cut = new ReadableStream({ start: (controller) => controller.error(new Error("gone")) });
        const answer = await send({ body: cut, duplex: "half" } as RequestInit, { "content-length": "5000" });
        expect(answer.status).toBe(400);
        expect(upstream).not.toHaveBeenCalled();
    });

    it("takes what a recording weighs, and refuses more, or a size it is not told", async () => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        const recording = (size: number): Blob => new Blob([envelope(), new Uint8Array(size)]);
        expect((await send({ body: recording(MAX_MB * 1024 * 1024 - 1000) })).status).toBe(200);
        upstream.mockClear();

        expect((await send({ body: recording(MAX_MB * 1024 * 1024) })).status).toBe(413);
        expect(
            (await send({ body: recording(1), duplex: "half" } as RequestInit, { "content-length": "" })).status,
        ).toBe(411);
        expect(upstream).not.toHaveBeenCalled();
        // A company's web filter may drop the size: the only sign that these people's sends are refused.
        expect(line.mock.calls).toEqual([["relay: refused 413"], ["relay: refused 411"]]);
    });

    it("says that it refuses our own pages, not that it refuses others", async () => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        await send({}, { origin: "https://elsewhere.example" });
        await send({ body: "not an envelope" });
        expect(line).not.toHaveBeenCalled();
        await send({ body: envelope({ dsn: DSN.replace("0123", "[secret]") }) });
        expect(line.mock.calls).toEqual([["relay: refused 403"]]);
    });

    it.each([
        ["Sentry is off", {}],
        ["the pages send to Sentry directly", { sentry: { leveragers: { dsn: DSN } } }],
    ])("does not exist when %s", async (_what, config) => {
        settings = config;
        expect((await send()).status).toBe(404);
        expect(upstream).not.toHaveBeenCalled();
    });

    it("stops a person who sends without end, for a minute, and nobody else", async () => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        const codes: number[] = [];
        for (let i = 0; i < 700; i++) codes.push((await send()).status);
        expect(codes.filter((code) => code === 200)).toHaveLength(600);
        const refused = await send();
        expect(refused.status).toBe(429);
        expect(refused.headers.get("retry-after")).toBe("60");
        expect(upstream).toHaveBeenCalledTimes(600);
        expect(line.mock.calls).toEqual([["relay: refused 429"]]);

        expect((await send({}, { "cf-connecting-ip": "203.0.113.8" })).status).toBe(200);
        vi.setSystemTime(new Date("2026-01-01T10:01:00Z"));
        expect((await send()).status).toBe(200);
    });

    it("counts an IPv6 subscriber once, whatever the address among theirs", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const codes: number[] = [];
        for (let i = 0; i < 601; i++) {
            const address = `2001:db8:1:2:${i.toString(16)}:0:0:1`;
            codes.push((await send({}, { "cf-connecting-ip": address })).status);
        }
        expect(codes.slice(-2)).toEqual([200, 429]);
        expect((await send({}, { "cf-connecting-ip": "2001:db8:1:2::9" })).status).toBe(429);
        expect((await send({}, { "cf-connecting-ip": "2001:db8:1:3::9" })).status).toBe(200);
        // Sentry still gets the whole address.
        expect(new Headers(upstream.mock.lastCall![1]!.headers).get("x-forwarded-for")).toBe("2001:db8:1:3::9");
    });

    it.each<[string, () => Promise<Response>, number]>([
        ["cannot be reached", () => Promise.reject(new TypeError("down")), 502],
        ["is too slow", () => Promise.reject(new DOMException("slow", "TimeoutError")), 502],
        ["sends elsewhere", async () => new Response(null, { status: 302, headers: { location: APP } }), 502],
        ["is broken", async () => new Response("oops", { status: 503 }), 503],
    ])("tells the pages to wait when Sentry %s, and says it once", async (_what, answers, code) => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        const limit = vi.spyOn(AbortSignal, "timeout");
        upstream.mockImplementation(answers);
        const answer = await send();
        await send();
        expect(answer.status).toBe(code);
        expect(answer.headers.get("retry-after")).toBe("60");
        expect(answer.headers.get("location")).toBeNull();
        expect(limit).toHaveBeenCalledWith(10_000);
        expect(upstream.mock.lastCall![1]!.signal).toBe(limit.mock.results.at(-1)!.value);
        // The code, and nothing of the envelope.
        expect(line.mock.calls).toEqual([[`relay: Sentry ${code}`]]);
    });

    it("says each code once a minute: one does not hide another", async () => {
        const line = vi.spyOn(console, "error").mockImplementation(() => {});
        for (const status of [429, 429, 503, 200, 429]) {
            upstream.mockResolvedValueOnce(new Response(null, { status }));
            await send();
        }
        vi.setSystemTime(new Date("2026-01-01T10:01:00Z"));
        upstream.mockResolvedValueOnce(new Response(null, { status: 429 }));
        await send();
        expect(line.mock.calls.flat()).toEqual(["relay: Sentry 429", "relay: Sentry 503", "relay: Sentry 429"]);
    });
});
