/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Leveragers: passes on to Sentry what the app sends it, because ad blockers stop Sentry's own address. Runs on
 * Cloudflare Pages, next to the static files of the app, for this path only (`_routes.json`). It is on when config.json
 * has both `dsn` and `tunnel` in `sentry.leveragers`. The page has already taken the secrets out; nothing of what passes
 * here is written anywhere.
 */

interface Context {
    request: Request;
    /** The static files published with this function. */
    env: { ASSETS: { fetch(url: URL): Promise<Response> } };
}

/** Four times the heaviest piece of a recording seen (0.7 MB). A heavier one is refused, which ends the recording. */
const MAX_BYTES = 3 * 1024 * 1024;

/** For one sender, which may be a whole office: a page sends about 30 when all of it is recorded. */
const MAX_PER_MINUTE = 600;

const TIMEOUT_MS = 10_000;

/**
 * How long the pages stop sending errors and timings when Sentry does not answer: the library waits by itself. A
 * recording does not wait: any refusal ends it until the page is loaded again.
 */
const WAIT_S = "60";

/** What the library reads in Sentry's answer. */
const ANSWER_HEADERS = ["retry-after", "x-sentry-rate-limits"];

// Per copy of this function: Cloudflare runs several, and starts them again when it wants.
const counts = new Map<string, number>();
let countedMinute = 0;
/** The minute each line was last written. */
const written = new Map<string, number>();

const thisMinute = (): number => Math.floor(Date.now() / 60_000);

function sendsTooMuch(address: string): boolean {
    // An IPv6 subscriber has billions of addresses, which share their first four groups.
    const sender = address.split("::")[0].split(":").slice(0, 4).join(":");
    if (thisMinute() !== countedMinute) {
        countedMinute = thisMinute();
        counts.clear();
    }
    const count = (counts.get(sender) ?? 0) + 1;
    counts.set(sender, count);
    return count > MAX_PER_MINUTE;
}

/** What was lost, in Cloudflare's log: a code, once a minute, and nothing of what the page sent. */
function logLost(line: string): void {
    if (written.get(line) === thisMinute()) return;
    written.set(line, thisMinute());
    console.error(`relay: ${line}`);
}

function reply(status: number, headers: Record<string, string> = {}): Response {
    return new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });
}

/** The first line of an envelope, or nothing when it is not one. */
function readHeader(body: Uint8Array): { dsn?: unknown } | undefined {
    const end = body.indexOf(10);
    if (end < 0) return undefined;
    try {
        return JSON.parse(new TextDecoder().decode(body.subarray(0, end))) ?? undefined;
    } catch {
        return undefined;
    }
}

export async function onRequest({ request, env }: Context): Promise<Response> {
    if (request.method !== "POST") return reply(405, { allow: "POST" });
    const { origin } = new URL(request.url);
    if (request.headers.get("origin") !== origin) return reply(403);
    const address = request.headers.get("cf-connecting-ip") ?? "";
    if (sendsTooMuch(address)) {
        logLost("refused 429");
        return reply(429, { "retry-after": WAIT_S });
    }

    const config = await (await env.ASSETS.fetch(new URL("/config.json", origin))).json();
    const { dsn, tunnel } = config.sentry?.leveragers ?? {};
    if (!dsn || !tunnel) return reply(404);

    // Every browser announces the size, and nothing longer can follow. An empty send ends here too: 411 is how our watch
    // knows, from outside, that this function runs and is set up. The static files answer 405.
    const announced = request.headers.get("content-length");
    const size = Number(announced);
    if (!size) {
        // Something on the way dropped the size of a real send.
        if (announced === null) logLost("refused 411");
        return reply(411);
    }
    if (size > MAX_BYTES) {
        logLost("refused 413");
        return reply(413);
    }
    let body;
    try {
        // In one piece: piece by piece takes several times longer.
        body = new Uint8Array(await request.arrayBuffer());
    } catch {
        // The page was closed while it was sending.
        return reply(400);
    }
    const header = readHeader(body);
    if (!header) return reply(400);
    if (header.dsn !== dsn) {
        logLost("refused 403");
        return reply(403);
    }

    // From our settings, never from what came in.
    const { protocol, host, username, pathname } = new URL(dsn);
    let status = 502;
    const headers: Record<string, string> = {};
    try {
        const answer = await fetch(
            `${protocol}//${host}/api${pathname}/envelope/?sentry_version=7&sentry_key=${username}`,
            {
                method: "POST",
                // Sentry checks `origin`, and reads the person's address in the first of the last two it finds.
                headers: {
                    "content-type": "application/x-sentry-envelope",
                    "user-agent": request.headers.get("user-agent") ?? "",
                    origin,
                    ...(address && { "cf-connecting-ip": address, "x-forwarded-for": address }),
                },
                body,
                redirect: "manual",
                signal: AbortSignal.timeout(TIMEOUT_MS),
            },
        );
        await answer.body?.cancel();
        if (answer.status < 300 || answer.status >= 400) status = answer.status;
        for (const name of ANSWER_HEADERS) {
            const value = answer.headers.get(name);
            if (value) headers[name] = value;
        }
    } catch {
        // Down, or too slow.
    }
    if (status >= 500) headers["retry-after"] ??= WAIT_S;
    if (status >= 400) logLost(`Sentry ${status}`);
    return reply(status, headers);
}
