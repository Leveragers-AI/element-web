/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ToastStore from "../../stores/ToastStore";
import { AutoUpdate, HIDDEN_MS, IDLE_MS, RECHECK_MS, TICK_MS } from "./autoUpdate";

const blocker = vi.hoisted(() => vi.fn<() => string | undefined>());
vi.mock("./updateBlockers", () => ({ updateBlocker: blocker }));

describe("AutoUpdate", () => {
    const check = vi.fn();
    const install = vi.fn();
    const isServed = vi.fn<(version: string) => Promise<boolean>>();
    let update: AutoUpdate;

    const show = (state: DocumentVisibilityState): void => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
        document.dispatchEvent(new Event("visibilitychange"));
    };
    const toast = () =>
        ToastStore.sharedInstance()
            .getToasts()
            .find(({ key }) => key === "update");

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        blocker.mockReturnValue(undefined);
        isServed.mockResolvedValue(true);
        ToastStore.sharedInstance().reset();
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
        update = new AutoUpdate({ check, isServed, install });
        update.start();
        await vi.dynamicImportSettled();
    });

    afterEach(() => {
        update.stop();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("shows a toast that cannot be dismissed, above those that stay for days", () => {
        ToastStore.sharedInstance().addOrReplaceToast({ key: "verify", priority: 85, component: vi.fn() as any });
        update.offer("2");
        expect(ToastStore.sharedInstance().getToasts()[0]).toBe(toast());
        expect(toast()!.props).not.toHaveProperty("secondaryLabel");
    });

    it("installs at once from the toast", () => {
        update.offer("2");
        (toast()!.props as any).onPrimaryClick();
        expect(install).toHaveBeenCalledWith("2");
    });

    it("does not reload while the app is used", async () => {
        update.offer("2");
        for (let time = 0; time < 2 * IDLE_MS; time += TICK_MS) {
            window.dispatchEvent(new Event("pointermove"));
            await vi.advanceTimersByTimeAsync(TICK_MS);
        }
        expect(install).not.toHaveBeenCalled();
    });

    it("reloads once the app is out of sight for a moment", async () => {
        update.offer("2");
        show("hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
        expect(install).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(TICK_MS);
        expect(install).toHaveBeenCalledExactlyOnceWith("2");
    });

    it("does not reload when the person was only passing by another window", async () => {
        update.offer("2");
        show("hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_MS / 2);
        show("visible");
        await vi.advanceTimersByTimeAsync(HIDDEN_MS * 2);
        expect(install).not.toHaveBeenCalled();
    });

    it("reloads an app in sight that nobody touches", async () => {
        update.offer("2");
        await vi.advanceTimersByTimeAsync(IDLE_MS + TICK_MS);
        expect(install).toHaveBeenCalledWith("2");
    });

    it("waits as long as something would be lost", async () => {
        blocker.mockReturnValue("call");
        update.offer("2");
        show("hidden");
        await vi.advanceTimersByTimeAsync(10 * HIDDEN_MS);
        expect(install).not.toHaveBeenCalled();

        blocker.mockReturnValue(undefined);
        await vi.advanceTimersByTimeAsync(TICK_MS);
        expect(install).toHaveBeenCalled();
    });

    it("does not reload without the network, and tries again", async () => {
        isServed.mockResolvedValueOnce(false);
        update.offer("2");
        show("hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_MS + 1);
        expect(isServed).toHaveBeenCalledTimes(1);
        expect(install).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(TICK_MS);
        expect(install).toHaveBeenCalled();
    });

    it("does not reload under someone who comes back while the server answers", async () => {
        let answer!: (served: boolean) => void;
        isServed.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        update.offer("2");
        show("hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_MS + TICK_MS);
        show("visible");
        answer(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(install).not.toHaveBeenCalled();
    });

    it("looks for a new version when the person leaves or comes back, not each time", async () => {
        show("hidden");
        show("visible");
        expect(check).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(RECHECK_MS);
        show("hidden");
        show("visible");
        expect(check).toHaveBeenCalledTimes(1);
    });

    it("does nothing without a new version, or once it is withdrawn", async () => {
        show("hidden");
        await vi.advanceTimersByTimeAsync(10 * HIDDEN_MS);
        update.offer("2");
        update.withdraw();
        await vi.advanceTimersByTimeAsync(10 * HIDDEN_MS);
        expect(install).not.toHaveBeenCalled();
    });
});
