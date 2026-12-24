/*
Copyright 2026 Leveragers
SPDX-License-Identifier: AGPL-3.0-only
*/

import { detachDevice, deviceScope } from "./LeveragersStorage";
import { idbClear } from "./utils/StorageAccess";
import { _t } from "./languageHandler";
import { renderSessionScreen } from "./vector/leveragers/SessionScreen";
import type { IMatrixClientCreds } from "./utils/createMatrixClient";

interface Session {
    portal: string;
    revision: string;
    csrfToken: string;
    devices: { mxid: string; device: string }[];
}

let portal: string | undefined;
let current: Session | undefined;
let events: EventSource | undefined;
let ending = false;
export const unified = (): boolean => !!document.querySelector('meta[name="pool-session"][content="unified"]');
export const switchAddress = (): string | undefined => current && current.portal + "/auth/sign-in?changer=1";

export function matchesDevice(session: Session, user: string | null, device: string | null): boolean {
    return session.devices.some((d) => d.mxid === user && d.device === device);
}

async function readSession(): Promise<Session | undefined> {
    const response = await fetch("/signin/auth/session", { cache: "no-store", redirect: "error" });
    if (response.status === 401) {
        const info = await response.json().catch(() => undefined);
        portal = info?.portal ?? portal;
        return;
    }
    if (!response.ok) throw Error();
    const session = await response.json();
    if (!session.revision || !session.csrfToken || !Array.isArray(session.devices)) throw Error();
    portal = session.portal;
    return session;
}

// A retired web device must never be restored, but its SDK crypto databases,
// device identifiers and pickle key must survive even without a verified backup.
export async function retireDevice(): Promise<void> {
    if (!deviceScope) return;
    detachDevice();
    for (const key of ["mx_access_token", "mx_refresh_token"]) {
        localStorage.removeItem(key);
        localStorage.removeItem(key + "_fallback");
        localStorage.removeItem(key.replace("mx_", "mx_has_"));
    }
    await idbClear("account");
}

function awaitAccount(enter: () => void, previous?: string): void {
    if (!portal || !deviceScope) return;
    const url = new URL("/auth/availability", portal);
    if (previous) url.searchParams.set("after", previous);
    const stream = new EventSource(url.href, { withCredentials: true });
    stream.onmessage = ({ data }) => {
        if (!/^[a-f0-9]{64}$/.test(data) || data === previous) return;
        stream.close();
        enter();
    };
    const reconnect = (): void => {
        if (stream.readyState === EventSource.CLOSED) location.reload();
    };
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) reconnect();
    });
    window.addEventListener("pagehide", () => stream.close(), { once: true });
    window.addEventListener("pageshow", (e) => {
        if (e.persisted) location.reload();
    });
}

// Called after acquiring Element's tab lock, before restoring anything from disk.
export async function prepareSession(tokenLogin: boolean, stop: () => void): Promise<boolean> {
    if (!unified()) return true;
    const enter = (): void => location.replace("/signin/auth/enter");
    const retry = (): void => location.reload();
    const user = localStorage.getItem("mx_user_id");
    const device = localStorage.getItem("mx_device_id");
    let invalidated = false;
    const reset = (): void => {
        if (invalidated) return;
        invalidated = true;
        const previous = current?.revision;
        current = undefined;
        sessionStorage.removeItem("pool_login");
        events?.close();
        stop();
        renderSessionScreen("signedOut", enter);
        void retireDevice().catch(() => renderSessionScreen("unavailable", retry));
        awaitAccount(enter, previous);
    };
    try {
        current = await readSession();
        if (current && user && !matchesDevice(current, user, device)) {
            // A new profile was established while this tab was closed.
            current = undefined;
            reset();
            return false;
        }
        if (!current) {
            reset();
            return false;
        }
        if (tokenLogin && (user || sessionStorage.getItem("pool_login") !== current.revision)) {
            location.replace(location.origin);
            return false;
        }
        if (!tokenLogin && !user) {
            enter();
            return false;
        }
        const revision = current.revision;
        const recheck = async (): Promise<void> => {
            if (ending || invalidated) return;
            document.documentElement.style.visibility = "hidden";
            let fresh: Session | undefined;
            try {
                fresh = await readSession();
            } catch {
                if (!invalidated && !ending) {
                    invalidated = true;
                    events?.close();
                    stop();
                    renderSessionScreen("unavailable", retry);
                }
                return;
            }
            if (invalidated || ending) return;
            const activeUser = localStorage.getItem("mx_user_id");
            if (
                !fresh ||
                fresh.revision !== revision ||
                (activeUser && !matchesDevice(fresh, activeUser, localStorage.getItem("mx_device_id")))
            )
                return reset();
            document.documentElement.style.visibility = "";
        };
        events = new EventSource("/signin/auth/events?revision=" + revision);
        events.onmessage = ({ data }) => {
            if (data === "unavailable") void recheck();
            else if (!ending) reset();
        };
        events.onerror = recheck;
        events.onopen = recheck;
        window.addEventListener("online", recheck);
        const hide = (): void => {
            if (!invalidated && !ending) document.documentElement.style.visibility = "hidden";
        };
        window.addEventListener("offline", hide);
        window.addEventListener("pagehide", hide);
        window.addEventListener("pageshow", (event) => {
            if (event.persisted) void recheck();
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) hide();
            else void recheck();
        });
        return true;
    } catch {
        renderSessionScreen("unavailable", retry);
        return false;
    }
}

async function post(path: string, body: object): Promise<Response> {
    if (!current) throw Error();
    return fetch("/signin/auth/" + path, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-pool-revision": current.revision,
            "x-portal-csrf": current.csrfToken,
        },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
    });
}

export async function exchangeToken(homeserverUrl: string, token: string): Promise<IMatrixClientCreds> {
    if (
        !current ||
        sessionStorage.getItem("pool_login") !== current.revision ||
        new URL(homeserverUrl).origin !== location.origin
    )
        throw Error();
    sessionStorage.removeItem("pool_login");
    const result = await post("device", { token });
    if (!result.ok) throw Error();
    const data = await result.json();
    const latest = await readSession();
    if (
        !current ||
        !latest ||
        latest.revision !== current.revision ||
        !matchesDevice(latest, data.user_id, data.device_id)
    )
        throw Error();
    return {
        homeserverUrl: location.origin,
        userId: data.user_id,
        deviceId: data.device_id,
        accessToken: data.access_token,
    };
}

export async function globalLogout(): Promise<boolean> {
    if (!unified()) return true;
    if (ending) return false;
    ending = true;
    sessionStorage.removeItem("pool_pending");
    try {
        const response = await post("logout", {});
        if (response.status === 204) return true;
        if (response.status === 202) {
            const { operation } = await response.json();
            sessionStorage.setItem("pool_pending", operation);
            return true;
        }
    } catch {
        // Never repeat a logout against a replacement session.
    }
    ending = false;
    window.alert(_t("action|pool_unavailable"));
    location.reload();
    return false;
}

export function finishLogout(operation: string | null): void {
    events?.close();
    if (!operation) return location.replace(location.origin);
    const path = "/signin/auth/termination/" + encodeURIComponent(operation);
    const completion = new EventSource(path + "?watch=1");
    completion.onmessage = ({ data }) => {
        completion.close();
        if (data === "complete") location.replace(location.origin);
    };
    completion.onerror = () => completion.close();
    renderSessionScreen("pending", async () => {
        const result = await fetch(path, { cache: "no-store" });
        if (result.ok && (await result.json()).pending.length === 0) location.replace(location.origin);
    });
}
