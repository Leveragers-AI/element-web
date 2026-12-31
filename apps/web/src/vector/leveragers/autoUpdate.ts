/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { GenericToast } from "@element-hq/web-shared-components";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../languageHandler";
import ToastStore from "../../stores/ToastStore";

/** Out of sight for this long: the person is elsewhere, not passing from one window to another. */
export const HIDDEN_MS = 30 * 1000;
/** In sight, but nobody touched anything for this long. */
export const IDLE_MS = 5 * 60 * 1000;
/** How often to see whether the moment has come. */
export const TICK_MS = 15 * 1000;
/** Coming and going must not ask the server for its version each time. */
export const RECHECK_MS = 60 * 1000;

const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

interface Options {
    /** Looks for a new version, and calls `offer` when there is one. */
    check(this: void): void;
    /** Whether the server answers, with this version. */
    isServed(this: void, version: string): Promise<boolean>;
    /** Loads the new version now. */
    install(this: void, version: string): void;
}

/**
 * Leveragers: an app left open updates by itself. Element only shows a toast, that other toasts hide and that "Dismiss"
 * silences until the next day. Here the toast stays, and the app reloads as soon as nobody looks at it and nothing would
 * be lost. A new version is also looked for when the person leaves the app or comes back, not only every 10 minutes: a
 * computer that sleeps stops the clock.
 */
export class AutoUpdate {
    private version?: string;
    private blocker?: () => string | undefined;
    private lastReason?: string;
    private hiddenSince?: number;
    private lastActivity = Date.now();
    private lastCheck = Date.now();
    private timer?: number;
    private installing = false;

    public constructor(private readonly options: Options) {}

    public start(): void {
        this.onVisibility();
        document.addEventListener("visibilitychange", this.onVisibility);
        for (const type of ACTIVITY) window.addEventListener(type, this.onActivity, { capture: true, passive: true });
        // Now, not when a new version is out: the files of this one are no longer on the server by then
        import("./updateBlockers").then(
            ({ updateBlocker }) => (this.blocker = updateBlocker),
            (error) => logger.warn("The app will not update by itself", error),
        );
    }

    public stop(): void {
        document.removeEventListener("visibilitychange", this.onVisibility);
        for (const type of ACTIVITY) window.removeEventListener(type, this.onActivity, { capture: true });
        clearInterval(this.timer);
        this.timer = undefined;
    }

    /** A new version is out: says so, and waits for the right moment to load it. */
    public offer(version: string): void {
        this.version = version;
        ToastStore.sharedInstance().addOrReplaceToast({
            key: "update", // Element's key, for its own `hideToast`
            title: _t("leveragers_update|title"),
            props: {
                description: _t("leveragers_update|description"),
                primaryLabel: _t("action|update"),
                onPrimaryClick: () => this.options.install(version),
            },
            component: GenericToast,
            // Above the toasts that stay for days (notifications, verification), below calls
            priority: 88,
        });
        this.timer ??= window.setInterval(() => void this.tryInstall(), TICK_MS);
    }

    /** There is nothing new after all. */
    public withdraw(): void {
        this.version = undefined;
        clearInterval(this.timer);
        this.timer = undefined;
    }

    private isAway(): boolean {
        const now = Date.now();
        if (this.hiddenSince !== undefined) return now - this.hiddenSince >= HIDDEN_MS;
        return now - this.lastActivity >= IDLE_MS;
    }

    private canInstall(): boolean {
        if (!this.version || !this.blocker || !this.isAway()) return false;
        const reason = this.blocker();
        if (reason !== this.lastReason) logger.info(`Update waits: ${reason ?? "no longer"}`);
        this.lastReason = reason;
        return !reason;
    }

    private async tryInstall(): Promise<void> {
        if (this.installing || !this.canInstall()) return;
        this.installing = true;
        try {
            const version = this.version!;
            // Without the network, a reload would leave an error page instead of the app. The person may also have come back
            if ((await this.options.isServed(version)) && this.canInstall()) this.options.install(version);
        } finally {
            this.installing = false;
        }
    }

    private readonly onVisibility = (): void => {
        this.hiddenSince = document.visibilityState === "hidden" ? (this.hiddenSince ?? Date.now()) : undefined;
        this.lastActivity = Date.now();
        if (Date.now() - this.lastCheck < RECHECK_MS) return;
        this.lastCheck = Date.now();
        this.options.check();
    };

    private readonly onActivity = (): void => {
        this.lastActivity = Date.now();
    };
}
