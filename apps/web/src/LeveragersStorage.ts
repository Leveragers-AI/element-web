/*
Copyright 2026 Leveragers
SPDX-License-Identifier: AGPL-3.0-only
*/

// Loaded before any SDK module captures window.localStorage. One fresh namespace
// per Matrix enrolment, including a return to the same person on a new device.
// A namespace is not proof of identity. prepareSession checks both MXID and device.
const pointer = "pool.element.active";
let backing: Storage | undefined;
export let deviceScope = "";

export function deviceStorage(store: Storage, scope: string): Storage {
    const prefix = "pool.element." + scope + ".";
    const keys = (): string[] =>
        Object.keys(store)
            .filter((k) => k.startsWith(prefix))
            .map((k) => k.slice(prefix.length));
    // The single-tab lock must coordinate all devices, including pre-upgrade tabs.
    const name = (k: string): string => (k.startsWith("react_sdk_session_lock_") ? k : prefix + k);
    const methods = {
        get length() {
            return keys().length;
        },
        key: (i: number) => keys()[i] ?? null,
        clear: () => {
            for (const k of keys()) store.removeItem(prefix + k);
        },
        getItem: (k: string) => store.getItem(name(String(k))),
        setItem: (k: string, value: string) => store.setItem(name(String(k)), value),
        removeItem: (k: string) => store.removeItem(name(String(k))),
    };
    return new Proxy(methods, {
        get: (target, key) =>
            typeof key === "string" && !(key in target)
                ? (methods.getItem(key) ?? undefined)
                : Reflect.get(target, key),
        set: (_, key, value) => {
            methods.setItem(String(key), value);
            return true;
        },
        deleteProperty: (_, key) => {
            methods.removeItem(String(key));
            return true;
        },
        ownKeys: keys,
        has: (target, key) => key in target || methods.getItem(String(key)) !== null,
        getOwnPropertyDescriptor: (_, key) => {
            const value = methods.getItem(String(key));
            return value === null ? undefined : { enumerable: true, configurable: true, writable: true, value };
        },
    });
}

export function installDeviceStorage(): void {
    if (!document.querySelector('meta[name="pool-session"][content="unified"]') || backing) return;
    backing = window.localStorage;
    const enrolling = new URLSearchParams(location.search).has("loginToken") && !!sessionStorage.getItem("pool_login");
    const previous = backing.getItem(pointer);
    deviceScope = !enrolling && previous && /^[0-9a-f-]{36}$/.test(previous) ? previous : crypto.randomUUID();
    const local = deviceStorage(backing, deviceScope);
    Object.defineProperty(window, "localStorage", { value: local, configurable: true });
    // Preserve the one-use bootstrap and logout handoff across navigations.
    const tab = window.sessionStorage;
    const scopedTab = deviceStorage(tab, deviceScope);
    for (const key of ["pool_login", "pool_pending"]) {
        const value = tab.getItem(key);
        if (value !== null) {
            scopedTab.setItem(key, value);
            tab.removeItem(key);
        }
    }
    Object.defineProperty(window, "sessionStorage", { value: scopedTab, configurable: true });
}

export function activateDevice(): void {
    if (backing && deviceScope) backing.setItem(pointer, deviceScope);
}

export function detachDevice(): void {
    if (backing && backing.getItem(pointer) === deviceScope) backing.removeItem(pointer);
}

export function deviceDatabase(name: string): string {
    return deviceScope ? name + "-" + deviceScope : name;
}
