/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";

import { getRecoveryKeyRecipient, isRecoveryKeyCopyMissing } from "./recoveryKeyEscrow";
import { setUpRecoverySilently } from "./silentRecoverySetup";

const logger = rootLogger.getChild("RecoveryKeyRenewal:");

/**
 * Whether this computer is confirmed and holds, itself, everything the recovery key gives access to: the three
 * private keys of the identity, and the key of the current key backup.
 *
 * `bootstrapSecretStorage` saves under a new recovery key only what this computer holds, and leaves out the rest
 * without an error: a new key made without the backup key would never open the old messages on a new device.
 */
async function holdsEverySecret(crypto: CryptoApi): Promise<boolean> {
    if (!(await crypto.isCrossSigningReady())) return false;

    const { masterKey, selfSigningKey, userSigningKey } = (await crypto.getCrossSigningStatus())
        .privateKeysCachedLocally;
    if (!masterKey || !selfSigningKey || !userSigningKey) return false;

    // No backup: the person may have turned key storage off, and setting up recovery would turn it back on
    const backupInfo = await crypto.getKeyBackupInfo();
    return !!backupInfo && (await crypto.isKeyBackupTrusted(backupInfo)).matchesDecryptionKey;
}

/**
 * Leveragers: for an account whose recovery key we hold no copy of (made before the copies existed, or by another
 * app), create a new recovery key in place of the current one, without showing anything; it reaches us like every
 * key this build creates (recoveryKeyEscrow.ts). The identity, the key backup and the other devices do not change,
 * but the recovery key the person may have written down stops working.
 *
 * Only call it when a session that was already open is opened again: right after a sign-in, the copy of a key that
 * was just created may still be on its way. Does nothing without a recipient in config.json. Never throws.
 */
export async function renewRecoveryKeyWithoutCopy(cli: MatrixClient): Promise<void> {
    const crypto = cli.getCrypto();
    if (!getRecoveryKeyRecipient() || !crypto) return;

    try {
        if (!(await holdsEverySecret(crypto)) || !(await isRecoveryKeyCopyMissing(cli))) return;
        if (await setUpRecoverySilently(cli)) logger.info("recovery key renewed");
    } catch (e) {
        logger.warn("could not renew the recovery key", e);
    }
}
