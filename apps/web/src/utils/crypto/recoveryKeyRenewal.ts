/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";
import { sleep } from "matrix-js-sdk/src/utils";

import { getRecoveryKeyRecipient, isRecoveryKeyCopyMissing } from "./recoveryKeyEscrow";
import { setUpRecoverySilently } from "./silentRecoverySetup";

const logger = rootLogger.getChild("RecoveryKeyRenewal:");

/** Left to the app to settle after opening: Element's own start-up checks would otherwise show notices for longer. */
export const OPENING_DELAY_MS = 10_000;

const DEFAULT_KEY = "m.secret_storage.default_key";
const LAST_SECRET = "m.megolm_backup.v1";
const SECRETS = ["m.cross_signing.master", "m.cross_signing.user_signing", "m.cross_signing.self_signing", LAST_SECRET];

type Content = Record<string, any>;

/**
 * Run `setUp`, which calls `bootstrapSecretStorage`, so that the other devices never see a half-made change.
 *
 * `bootstrapSecretStorage` makes the new key the default one first, then saves the secrets under it one by one: in
 * between, every other open Element shows "Your key storage is out of sync", and a tab closed at that moment leaves
 * the account with a key that opens nothing. Here its writes are held back until the last one, then sent in an order
 * where each step is complete: the secrets readable with the old key and the new one, and the new default key last.
 * If a secret is missing, nothing is written.
 */
async function switchKeyLast<T>(cli: MatrixClient, setUp: () => Promise<T>): Promise<T> {
    // Put back as they are at the end, called on the client meanwhile
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const { setAccountData, getAccountDataFromServer } = cli;
    const write = setAccountData.bind(cli) as (type: string, content: Content) => Promise<any>;
    const read = getAccountDataFromServer.bind(cli) as (type: string) => Promise<Content | null>;

    const oldKeyId = (await read(DEFAULT_KEY))?.key;
    let held: Map<string, Content> | undefined = new Map();

    const hold = async (type: string, content: Content): Promise<any> => {
        if (!held || !(type.startsWith("m.secret_storage.") || SECRETS.includes(type))) return write(type, content);

        if (SECRETS.includes(type)) {
            const old = (await read(type))?.encrypted?.[oldKeyId];
            content = { encrypted: { ...(old && { [oldKeyId]: old }), ...content.encrypted } };
        }
        held.set(type, content);
        if (type !== LAST_SECRET) return {};

        const { [DEFAULT_KEY]: newDefaultKey, ...others } = Object.fromEntries(held);
        if (!newDefaultKey || !SECRETS.every((name) => name in others)) throw new Error("a secret is missing");
        held = undefined;
        for (const [name, value] of Object.entries(others)) await write(name, value);
        return write(DEFAULT_KEY, newDefaultKey);
    };

    try {
        cli.setAccountData = hold as MatrixClient["setAccountData"];
        cli.getAccountDataFromServer = (async (type: string) =>
            held?.get(type) ?? read(type)) as MatrixClient["getAccountDataFromServer"];
        return await setUp();
    } finally {
        cli.setAccountData = setAccountData;
        cli.getAccountDataFromServer = getAccountDataFromServer;
    }
}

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
        await sleep(OPENING_DELAY_MS);
        if (!(await holdsEverySecret(crypto)) || !(await isRecoveryKeyCopyMissing(cli))) return;
        if (await switchKeyLast(cli, () => setUpRecoverySilently(cli))) logger.info("recovery key renewed");
    } catch (e) {
        logger.warn("could not renew the recovery key", e);
    }
}
