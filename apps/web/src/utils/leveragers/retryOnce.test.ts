/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { vi, describe, it, expect, afterEach } from "vitest";

import { retryOnce } from "./retryOnce";
import { LazyValue } from "../LazyValue";

afterEach(() => {
    vi.useRealTimers();
});

describe("retryOnce", () => {
    it("returns the first result without waiting", async () => {
        const fn = vi.fn().mockResolvedValue("ok");
        await expect(retryOnce(fn)).resolves.toBe("ok");
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("tries a second time after the delay", async () => {
        vi.useFakeTimers();
        const fn = vi.fn().mockRejectedValueOnce(new Error("401")).mockResolvedValueOnce("ok");
        const result = retryOnce(fn, 1000);
        await vi.advanceTimersByTimeAsync(999);
        expect(fn).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await expect(result).resolves.toBe("ok");
        expect(fn).toHaveBeenCalledTimes(2);
    });

    it("throws the second failure", async () => {
        const fn = vi.fn().mockRejectedValueOnce(new Error("first")).mockRejectedValueOnce(new Error("second"));
        await expect(retryOnce(fn, 0)).rejects.toThrow("second");
        expect(fn).toHaveBeenCalledTimes(2);
    });

    it("gets a fresh value from a LazyValue whose first fetch failed", async () => {
        const getFn = vi.fn().mockRejectedValueOnce(new Error("401")).mockResolvedValue("blob");
        const lazy = new LazyValue(getFn);
        await expect(retryOnce(() => lazy.value, 0)).resolves.toBe("blob");
        expect(getFn).toHaveBeenCalledTimes(2);
    });
});

describe("LazyValue", () => {
    it("keeps a success", async () => {
        const getFn = vi.fn().mockResolvedValue(1);
        const lazy = new LazyValue(getFn);
        await lazy.value;
        await lazy.value;
        expect(getFn).toHaveBeenCalledTimes(1);
        expect(lazy.present).toBe(true);
        expect(lazy.cachedValue).toBe(1);
    });

    it("does not keep a failure: the next call tries again", async () => {
        const getFn = vi.fn().mockRejectedValueOnce(new Error("401")).mockResolvedValueOnce(2);
        const lazy = new LazyValue(getFn);
        await expect(lazy.value).rejects.toThrow("401");
        expect(lazy.present).toBe(false);
        await expect(lazy.value).resolves.toBe(2);
        expect(getFn).toHaveBeenCalledTimes(2);
    });

    it("shares one pending fetch between callers", async () => {
        const getFn = vi.fn().mockResolvedValue(3);
        const lazy = new LazyValue(getFn);
        await Promise.all([lazy.value, lazy.value]);
        expect(getFn).toHaveBeenCalledTimes(1);
    });
});
