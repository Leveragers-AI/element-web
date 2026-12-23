/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import SdkConfig from "../../SdkConfig";
import { shouldSkipSetupEncryption } from "../crypto/shouldSkipSetupEncryption";
import { timeout } from "../promise";

/** How long the server has to say whether the account has an identity, before we let the person in. */
export const IDENTITY_CHECK_MS = 10000;

/**
 * Leveragers: what a session that opens must go through before the app when `force_verification` is on. To call after
 * the first sync. Unlike Element, it covers every computer not yet confirmed, not only the ones that signed in after
 * the setting was turned on (Arnaud, 21/12).
 *
 * @returns
 *  - "verify": the account has an identity (cross-signing keys), this computer must be confirmed.
 *  - "setup": the first sign-in stopped before the account's identity was created. There is nothing to confirm
 *    against: Element's first setup must run again.
 *  - null: nothing to do, or the check failed: the person is let in, and the check runs again next time.
 */
export async function securityStepAtOpening(client: MatrixClient): Promise<"verify" | "setup" | null> {
    if (!SdkConfig.get("force_verification")) return null;

    const crypto = client.getCrypto();
    if (client.isGuest() || !crypto) return null;

    try {
        // This computer first: once it is confirmed, the server is not asked anything.
        if (await crypto.isCrossSigningReady()) return null;

        const hasIdentity = await timeout(
            crypto.userHasCrossSigningKeys(client.getSafeUserId(), true).catch((e) => {
                logger.warn("Could not check the account's cross-signing keys", e);
                return undefined;
            }),
            undefined,
            IDENTITY_CHECK_MS,
        );
        if (hasIdentity) return "verify";
        // Only on a clear "no" from the server: a new identity would replace one we failed to see.
        const signedInUnderSetting = !!localStorage.getItem("force_verification_on_at_login");
        if (hasIdentity === false && signedInUnderSetting && !(await shouldSkipSetupEncryption(client))) {
            return "setup";
        }
    } catch (e) {
        logger.warn("Could not check whether this device is confirmed", e);
    }
    return null;
}
