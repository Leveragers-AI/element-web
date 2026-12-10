/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { logger } from "matrix-js-sdk/src/logger";

import SdkConfig from "../../SdkConfig";

/**
 * When a room member resets their cryptographic identity (typically after signing in again without their recovery
 * key), Element shows "X's digital identity was reset" in every encrypted room shared with them, until the user
 * dismisses it. On our managed homeservers this alarms people for no action they can take, so with
 * `leveragers_silent_identity_reset` the new identity is pinned straight away, as the "Dismiss" button would.
 *
 * Only for members the user had not verified: a reset by a verified member is a verification violation, which keeps
 * Element's critical banner.
 *
 * @returns true when the identity was accepted, so no banner is needed; false when the option is off or pinning
 *   failed, so Element's banner is shown as usual.
 */
export async function acceptIdentityResetSilently(cryptoApi: CryptoApi, userId: string): Promise<boolean> {
    if (SdkConfig.get("leveragers_silent_identity_reset") !== true) return false;
    try {
        await cryptoApi.pinCurrentUserIdentity(userId);
        return true;
    } catch (e) {
        logger.warn(`Could not accept the reset identity of ${userId} silently`, e);
        return false;
    }
}
