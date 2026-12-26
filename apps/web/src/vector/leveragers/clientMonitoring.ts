/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    ClientEvent,
    EventStatus,
    KnownMembership,
    RoomEvent,
    RoomStateEvent,
    SyncState,
    type MatrixClient,
    type MatrixEvent,
    type Room,
    type SyncStateData,
} from "matrix-js-sdk/src/matrix";

import SdkConfig from "../../SdkConfig";
import dis from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ActionPayload } from "../../dispatcher/payloads";
import { type UploadErrorPayload } from "../../dispatcher/payloads/UploadPayload";
import type * as ClientMonitoringSentry from "./clientMonitoringSentry";
import { type ErrorDetails } from "./clientMonitoringSentry";
import { readLastEmail } from "./frontDoor";

/*
 * Leveragers: who Sentry is on for, and when it starts (`clientMonitoringSentry.ts` is Sentry itself). It starts only
 * with a `leveragers` object in the `sentry` settings of config.json, and only for the people whose personal Space
 * says so: our server writes there what is switched on for them. For everyone else the library is not even loaded.
 */

/**
 * The `leveragers` object of `sentry` in config.json. The rates go from 0 (never) to 1 (always). The address is here and
 * not in `sentry.dsn`, where Element reads its own: a build without this code, or settings half removed, send nothing.
 */
export interface MonitoringSettings {
    dsn?: string;
    /** Our own address that passes on to Sentry (`cloudflare-pages/`), which ad blockers do not stop. Without it, Sentry's. */
    tunnel?: string;
    environment?: string;
    /** Sessions recorded whole. */
    replay_session_sample_rate: number;
    /** Sessions kept from the minute before an error, among those not recorded whole. */
    replay_error_sample_rate: number;
    /** Page loads and navigations timed. */
    traces_sample_rate: number;
}

/** What is switched on for a person, written in their Space by our server; the iOS app reads the same event. */
const FEATURES_EVENT = "com.leveragers.features";

/** The library waits for the first sync, then for this long, then for the page to have nothing to do. */
const START_DELAY_MS = 3000;
const IDLE_TIMEOUT_MS = 10_000;

const MAX_EARLY_ERRORS = 20;

let earlyErrors: { error: unknown; details: ErrorDetails }[] | undefined;
let sentry: typeof ClientMonitoringSentry | undefined;
/** `starting` until the library is there; `over` once stopped: the next page starts again. */
let phase: "off" | "starting" | "on" | "over" = "off";

/** Our settings, or nothing: Sentry then works as in Element. */
export function monitoringSettings(): MonitoringSettings | undefined {
    return SdkConfig.get("sentry")?.leveragers;
}

/** Whether Sentry is receiving what happens on this page. */
export function isMonitoring(): boolean {
    return phase === "on";
}

function onEarlyError(ev: ErrorEvent | PromiseRejectionEvent): void {
    if (!earlyErrors || earlyErrors.length >= MAX_EARLY_ERRORS) return;
    const error = ev instanceof ErrorEvent ? (ev.error ?? ev.message) : ev.reason;
    const details = { handled: false, extra: { seconds_after_opening: Math.round(performance.now() / 1000) } };
    earlyErrors.push({ error, details });
}

/** Keep the errors of the start in memory until we know whether Sentry is on for this person. */
export function keepEarlyErrors(): void {
    if (earlyErrors || phase !== "off") return;
    earlyErrors = [];
    window.addEventListener("error", onEarlyError);
    window.addEventListener("unhandledrejection", onEarlyError);
}

function forgetEarlyErrors(): NonNullable<typeof earlyErrors> {
    window.removeEventListener("error", onEarlyError);
    window.removeEventListener("unhandledrejection", onEarlyError);
    const kept = earlyErrors ?? [];
    earlyErrors = undefined;
    return kept;
}

/** Report an error the app caught and showed something for, such as a component that could not be drawn. */
export function reportError(error: unknown, extra?: Record<string, unknown>): void {
    const details: ErrorDetails = { handled: true, extra };
    if (isMonitoring()) sentry?.captureError(error, details);
    else if (earlyErrors && earlyErrors.length < MAX_EARLY_ERRORS) earlyErrors.push({ error, details });
}

/**
 * Whether `sender` is the main agent of `me`, `@<person>.main` on her server; the oldest bear the first part of her name
 * only. Its account writes what our server says: anyone else may write in a Space she joined.
 */
export function isMainAgentOf(me: string, sender: string | undefined): boolean {
    const [, person, server] = /^(@[^:]+)\.main(:.+)$/.exec(sender ?? "") ?? [];
    return !!person && (me === person + server || (me.startsWith(`${person}.`) && me.endsWith(server)));
}

function isOnFor(client: MatrixClient): boolean {
    const me = client.getSafeUserId();
    return client.getRooms().some((room) => {
        if (!room.isSpaceRoom() || room.getMyMembership() !== KnownMembership.Join) return false;
        const event = room.currentState.getStateEvents(FEATURES_EVENT, "");
        const features = event?.getContent();
        return (
            isMainAgentOf(me, event?.getSender()) &&
            features?.v === 1 &&
            features.monitoring === true &&
            Array.isArray(features.users) &&
            features.users.includes(me)
        );
    });
}

/** The tokens of the session, the replaced ones included: a line printed before the change can leave after it. */
function secretsOf(client: MatrixClient): () => string[] {
    const known = new Set<string>();
    return () => {
        for (const token of [client.getAccessToken(), client.getRefreshToken()]) if (token) known.add(token);
        return [...known];
    };
}

async function start(client: MatrixClient): Promise<void> {
    const settings = monitoringSettings();
    if (phase !== "off" || !settings?.dsn) return;
    phase = "starting";
    try {
        const id = client.getSafeUserId();
        const email = readLastEmail();
        const library = await import(/* webpackChunkName: "leveragers-monitoring" */ "./clientMonitoringSentry");
        // Signed out, or switched off, while it was loading.
        if (phase !== "starting") return;
        library.startSentry({
            dsn: settings.dsn,
            settings,
            user: { id, name: client.getUser(id)?.rawDisplayName, ...(email.includes("@") && { email }) },
            server: client.getDomain() ?? "",
            liveSecrets: secretsOf(client),
        });
        sentry = library;
        phase = "on";
        for (const { error, details } of forgetEarlyErrors()) library.captureError(error, details);
    } catch {
        // Blocked by the browser or the network: the app goes on as if Sentry did not exist.
        phase = "over";
        forgetEarlyErrors();
    }
}

/** `sendLast`: at sign-out, not when it is switched off. */
function stop(sendLast: boolean): void {
    forgetEarlyErrors();
    if (phase === "off") return;
    const running = phase === "on";
    phase = "over";
    if (running) sentry?.stopSentry({ sendLast }).catch(() => {});
}

/** The code of a `MatrixError` (`M_FORBIDDEN`), else the name of the error (`ConnectionError`). */
function failureOf(error: unknown): { errcode: string; http_status: string } {
    const { errcode, httpStatus, name } = (error ?? {}) as { errcode?: string; httpStatus?: number; name?: string };
    return { errcode: errcode ?? name ?? "unknown", http_status: String(httpStatus ?? "none") };
}

function reportFailedSend(failure: "send" | "upload", error: unknown, room: object, event_type?: string): void {
    if (!isMonitoring()) return;
    const { errcode, http_status } = failureOf(error);
    sentry?.captureError(error, {
        handled: true,
        fingerprint: [`${failure}-failed`, errcode, http_status],
        tags: { failure, errcode, http_status, ...(event_type && { event_type }) },
        extra: { ...room },
    });
}

/** Start Sentry for this account if it is on for it, and follow the switch until sign-out. */
export function watchClient(client: MatrixClient): void {
    let ready = false;

    const follow = (): void => {
        if (isOnFor(client)) void start(client);
        else if (phase === "off") forgetEarlyErrors();
        else stop(false);
    };
    const onSync = (state: SyncState, _previous: SyncState | null, data?: SyncStateData): void => {
        // The first state may come from the copy the browser kept: what the server says now may differ.
        if (ready || data?.fromCache || (state !== SyncState.Prepared && state !== SyncState.Syncing)) return;
        ready = true;
        setTimeout(() => {
            // Safari has no `requestIdleCallback`.
            if (window.requestIdleCallback) window.requestIdleCallback(follow, { timeout: IDLE_TIMEOUT_MS });
            else follow();
        }, START_DELAY_MS);
    };
    const onState = (event: MatrixEvent): void => {
        if (ready && event.getType() === FEATURES_EVENT) follow();
    };
    const onLocalEcho = (event: MatrixEvent, room: Room): void => {
        if (event.status !== EventStatus.NOT_SENT || !event.error) return;
        reportFailedSend("send", event.error, { room_id: event.getRoomId(), room_name: room.name }, event.getType());
    };
    const dispatcherRef = dis.register((payload: ActionPayload) => {
        if (payload.action === Action.UploadFailed) {
            const { upload, error } = payload as UploadErrorPayload;
            reportFailedSend("upload", error, { room_id: upload.roomId });
        } else if (payload.action === Action.OnLoggedOut) {
            // Before the sign-in screen shows.
            stop(true);
            dis.unregister(dispatcherRef);
            client.off(ClientEvent.Sync, onSync);
            client.off(RoomStateEvent.Events, onState);
            client.off(RoomEvent.LocalEchoUpdated, onLocalEcho);
        }
    });
    client.on(ClientEvent.Sync, onSync);
    client.on(RoomStateEvent.Events, onState);
    client.on(RoomEvent.LocalEchoUpdated, onLocalEcho);
}
