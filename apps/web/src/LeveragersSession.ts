/*
Copyright 2026 Leveragers
SPDX-License-Identifier: AGPL-3.0-only
*/

import { _t } from "./languageHandler";
import type { IMatrixClientCreds } from "./utils/createMatrixClient";

interface Session {
    portal: string;
    revision: string;
    csrfToken: string;
    devices: { mxid: string; device: string }[];
}

let current: Session | undefined;
let events: EventSource | undefined;
let ending = false;
export const unified = (): boolean => !!document.querySelector('meta[name="pool-session"][content="unified"]');
export const switchAddress = (): string | undefined => current && current.portal + "/auth/sign-in?changer=1";

export function matchesDevice(session: Session, user: string | null, device: string | null): boolean {
    return session.devices.some((d) => d.mxid === user && d.device === device);
}

function locked(message: string, label: string, action: () => void): void {
    const text = document.createElement("p");
    text.textContent = message;
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = action;
    const main = document.createElement("main");
    main.append(text, button);
    document.body.replaceChildren(main);
    document.documentElement.style.visibility = "";
}

async function readSession(): Promise<Session | undefined> {
    const response = await fetch("/signin/auth/session", { cache: "no-store", redirect: "error" });
    if (response.status === 401) return;
    if (!response.ok) throw Error();
    const session = await response.json();
    if (!session.revision || !session.csrfToken || !Array.isArray(session.devices)) throw Error();
    return session;
}

// Called after acquiring Element's tab lock, before restoring anything from disk.
export async function prepareSession(
    tokenLogin: boolean,
    stop: () => void,
    clear: () => Promise<void>,
): Promise<boolean> {
    if (!unified()) return true;
    const enter = (): void => location.replace("/signin/auth/enter");
    const retry = (): void => location.reload();
    const user = localStorage.getItem("mx_user_id");
    const device = localStorage.getItem("mx_device_id");
    let invalidated = false;
    const reset = (): void => {
        if (invalidated) return;
        invalidated = true;
        current = undefined;
        sessionStorage.removeItem("pool_login");
        events?.close();
        stop();
        if (user || localStorage.getItem("mx_user_id")) {
            // Never silently erase a local store with potentially unbacked-up keys.
            locked(_t("action|pool_recovery"), _t("action|sign_out"), async () => {
                await clear();
                enter();
            });
        } else {
            locked(_t("action|pool_signed_out"), _t("action|pool_connect"), enter);
        }
    };
    try {
        current = await readSession();
        if (!current || (user && !matchesDevice(current, user, device))) {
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
            const fresh = await readSession().catch(() => undefined);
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
        events.onmessage = () => {
            if (!ending) reset();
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
        locked(_t("action|pool_unavailable"), _t("action|retry"), retry);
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
    locked(_t("action|pool_pending"), _t("action|retry"), async () => {
        const result = await fetch("/signin/auth/termination/" + encodeURIComponent(operation), { cache: "no-store" });
        if (result.ok && (await result.json()).pending.length === 0) location.replace(location.origin);
    });
}
