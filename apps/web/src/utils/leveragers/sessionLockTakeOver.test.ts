/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach } from "vitest";

import { consumeSessionLockTakeOver, requestSessionLockTakeOver } from "./sessionLockTakeOver";

describe("sessionLockTakeOver", () => {
    beforeEach(() => window.sessionStorage.clear());

    it("is false when nothing was asked", () => {
        expect(consumeSessionLockTakeOver()).toBe(false);
    });

    it("is true once after a request", () => {
        requestSessionLockTakeOver();
        expect(consumeSessionLockTakeOver()).toBe(true);
        expect(consumeSessionLockTakeOver()).toBe(false);
    });
});
