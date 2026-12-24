/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    breadcrumbsIntegration,
    browserSessionIntegration,
    browserTracingIntegration,
    captureException,
    close,
    consoleIntegration,
    cultureContextIntegration,
    dedupeIntegration,
    eventFiltersIntegration,
    functionToStringIntegration,
    getClient,
    getReplay,
    globalHandlersIntegration,
    httpContextIntegration,
    init,
    linkedErrorsIntegration,
    makeFetchTransport,
    replayIntegration,
} from "@sentry/browser";

import { type MonitoringSettings } from "./clientMonitoring";
import { BLOCKED_SELECTORS } from "./secretScreens";
import { hideNamedSecret, scrubbingTransport } from "./secretScrub";

/*
 * Leveragers: Sentry itself, loaded by `clientMonitoring.ts` only for the people it is on for, once their page is
 * usable. Sentry then has errors, replays, timings and console lines, with the person's name and what they saw.
 */

export interface SentryOptions {
    dsn: string;
    settings: MonitoringSettings;
    user: { id: string; name?: string; email?: string };
    /** The chat server of the account. */
    server: string;
    /** The tokens of the session, taken out of everything that is sent. */
    liveSecrets: () => string[];
}

export interface ErrorDetails {
    /** Whether the app went on by itself; false for an uncaught error. */
    handled: boolean;
    fingerprint?: string[];
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
}

/** The same error is sent at most this many times per page: one broken loop must not use up the month. */
const MAX_SAME_ERROR = 5;

/** `/sync` waits for the next message: its time says nothing, and it would keep every page load open. */
const LONG_POLL = /\/_matrix\/client\/[^?]*\/sync(?:\?|$)/;

/** The kind of page (`/#/room`), without the room: Sentry groups page timings by this name. */
function pageName(): string {
    return `/#/${window.location.hash.split(/[/?]/)[1] ?? ""}`;
}

/** Start sending. Called once per page. */
export function startSentry({ dsn, settings, user, server, liveSecrets }: SentryOptions): void {
    const seen = new Map<string, number>();

    init({
        dsn,
        // Whole: the library compares it with the addresses the browser gives, to leave its own requests out.
        tunnel: settings.tunnel && new URL(settings.tunnel, window.location.origin).href,
        environment: settings.environment,
        // oxlint-disable-next-line node/no-process-env
        release: process.env.VERSION,
        initialScope: { user, tags: { server } },
        transport: scrubbingTransport(liveSecrets, makeFetchTransport),
        // Nothing of ours goes in the requests to the chat server: they would be refused (CORS).
        tracePropagationTargets: [],
        dataCollection: {
            userInfo: true,
            cookies: false,
            httpHeaders: { request: { allow: ["User-Agent"] }, response: false },
            httpBodies: [],
        },
        tracesSampleRate: settings.traces_sample_rate,
        replaysSessionSampleRate: settings.replay_session_sample_rate,
        replaysOnErrorSampleRate: settings.replay_error_sample_rate,
        defaultIntegrations: false,
        // Sentry's own list, without the one that wraps every timer and listener of the page.
        integrations: [
            eventFiltersIntegration(),
            functionToStringIntegration(),
            breadcrumbsIntegration(),
            consoleIntegration(),
            globalHandlersIntegration(),
            linkedErrorsIntegration(),
            dedupeIntegration(),
            httpContextIntegration(),
            cultureContextIntegration(),
            browserSessionIntegration(),
            browserTracingIntegration({
                shouldCreateSpanForRequest: (url) => !LONG_POLL.test(url),
                beforeStartSpan: (options) => ({ ...options, name: pageName() }),
            }),
            replayIntegration({
                // "Mask" means here: ask `maskFn`, which gives back every text as it is, unless it is a named secret.
                // The only words lost are those of the `<input type="submit">` buttons, which the library stars itself.
                maskAllText: true,
                maskFn: hideNamedSecret,
                maskAllInputs: false,
                maskAttributes: [],
                blockAllMedia: false,
                block: BLOCKED_SELECTORS,
                // Readable until our transport has taken the secrets out; it compresses it then.
                useCompression: false,
            }),
        ],
        beforeSend: (event) => {
            const { type, value } = event.exception?.values?.at(-1) ?? { value: event.message };
            const key = `${type}: ${value}`;
            const count = (seen.get(key) ?? 0) + 1;
            seen.set(key, count);
            return count > MAX_SAME_ERROR ? null : event;
        },
    });
}

/** Send an error the page did not let through to the browser. */
export function captureError(error: unknown, { handled, ...context }: ErrorDetails): void {
    captureException(error, {
        mechanism: { type: "leveragers", handled },
        captureContext: context,
    });
}

/** Stop for good, at once. `sendLast`: whether what is waiting is sent first, or dropped. */
export async function stopSentry({ sendLast }: { sendLast: boolean }): Promise<void> {
    const client = getClient();
    if (client && !sendLast) client.getOptions().enabled = false;
    await getReplay()?.stop({ flush: sendLast });
    await close(2000);
}
