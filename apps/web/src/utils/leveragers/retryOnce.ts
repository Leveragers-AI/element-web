/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { sleep } from "matrix-js-sdk/src/utils";

/**
 * Runs `fn`, and if it fails, runs it once more after `delayMs`. The second failure is thrown.
 * Used for file downloads: the first request can go out before the service worker has added the
 * access token (it gives the tab one second to answer), and fails with a 401 that a retry fixes.
 */
export async function retryOnce<T>(fn: () => Promise<T>, delayMs = 1000): Promise<T> {
    try {
        return await fn();
    } catch {
        await sleep(delayMs);
        return fn();
    }
}
