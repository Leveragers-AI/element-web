/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { ClientPrefix, type MatrixClient, MatrixError, Method } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";
import { sleep } from "matrix-js-sdk/src/utils";

import {
    ACCOUNT_DATA_KEY_M_KEY_BACKUP,
    ACCOUNT_DATA_KEY_M_KEY_BACKUP_DISABLED_UNSTABLE,
    RECOVERY_ACCOUNT_DATA_KEY,
} from "../../device-listener/DeviceListenerCurrentDevice";
import {
    flushRecoveryKeyCopies,
    getRecoveryKeyRecipient,
    isRecoveryKeyCopyMissing,
    isRecoveryKeyCopySafe,
} from "./recoveryKeyEscrow";
import { resetKeyBackupAndWait } from "./resetKeyBackup";
import { setUpRecoverySilently } from "./silentRecoverySetup";

const logger = rootLogger.getChild("RecoveryKeyRenewal:");

/** Left to the app to settle after opening: Element's own start-up checks would otherwise show notices for longer. */
export const OPENING_DELAY_MS = 10_000;

/** The longest we hold a sign-out back: the SDK waits up to 10 s before it sends new message keys to the backup. */
export const LEAVING_LIMIT_MS = 15_000;

/** While signing out, how often we look whether the message keys have all been sent. */
export const KEYS_LEFT_POLL_MS = 500;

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
 * Whether this computer is confirmed and holds, itself, the three private keys of the identity.
 *
 * `bootstrapSecretStorage` saves under a new recovery key only what this computer holds, and leaves out the rest
 * without an error: a new key made without the backup key would never open the old messages on a new device.
 */
async function holdsIdentityKeys(crypto: CryptoApi): Promise<boolean> {
    if (!(await crypto.isCrossSigningReady())) return false;

    const { masterKey, selfSigningKey, userSigningKey } = (await crypto.getCrossSigningStatus())
        .privateKeysCachedLocally;
    return masterKey && selfSigningKey && userSigningKey;
}

/** Whether there is a key backup and this computer holds its key, for the same reason. */
async function holdsBackupKey(crypto: CryptoApi): Promise<boolean> {
    const backupInfo = await crypto.getKeyBackupInfo();
    return !!backupInfo && (await crypto.isKeyBackupTrusted(backupInfo)).matchesDecryptionKey;
}

/**
 * Whether there is no key backup, or one that never received anything: the page can be closed just as the server
 * creates the backup, whose key is then lost before it was saved here. Replacing it loses nothing.
 *
 * Asks the server itself: `getKeyBackupInfo` also answers null when the server cannot tell.
 */
async function hasNothingBackedUp(cli: MatrixClient): Promise<boolean> {
    try {
        const { count } = await cli.http.authedRequest<{ count?: number }>(
            Method.Get,
            "/room_keys/version",
            undefined,
            undefined,
            { prefix: ClientPrefix.V3 },
        );
        return count === 0;
    } catch (e) {
        if (e instanceof MatrixError && e.errcode === "M_NOT_FOUND") return true;
        throw e;
    }
}

/**
 * Whether the first sign-in stopped halfway (page closed, connection lost): the identity exists, but no recovery key
 * was ever made, and often no key backup either. Turning key storage or recovery off in the settings leaves the
 * account in the same state, but also a mark, which we respect.
 */
async function isSetupUnfinished(cli: MatrixClient, crypto: CryptoApi): Promise<boolean> {
    const read = (type: string): Promise<Content | null> => cli.getAccountDataFromServer(type as any);

    if ((await read(DEFAULT_KEY))?.key) return false;
    if ((await read(ACCOUNT_DATA_KEY_M_KEY_BACKUP))?.enabled === false) return false;
    if ((await read(ACCOUNT_DATA_KEY_M_KEY_BACKUP_DISABLED_UNSTABLE))?.disabled) return false;
    if ((await read(RECOVERY_ACCOUNT_DATA_KEY))?.enabled === false) return false;
    return (await holdsBackupKey(crypto)) || (await hasNothingBackedUp(cli));
}

/**
 * Whether the account needs a new recovery key: its first sign-in stopped halfway, or we have no copy of the current
 * key and this computer can replace it.
 */
async function isNewKeyNeeded(cli: MatrixClient, crypto: CryptoApi): Promise<boolean> {
    return (
        (await isSetupUnfinished(cli, crypto)) ||
        ((await holdsBackupKey(crypto)) && (await isRecoveryKeyCopyMissing(cli)))
    );
}

/**
 * Whether every message key of this computer is in the key backup. The SDK only tells when it has finished sending,
 * not that it has yet to start, so ask the library under it, which marks each key once the server has it. This field
 * is private to the SDK: should it go away, this throws, and the person is warned.
 */
async function areMessageKeysSaved(crypto: CryptoApi): Promise<boolean> {
    const { olmMachine } = crypto as unknown as {
        olmMachine: { roomKeyCounts(): Promise<{ total: number; backedUp: number }> };
    };
    const { total, backedUp } = await olmMachine.roomKeyCounts();
    return backedUp >= total;
}

/** The change being made: two at once would mix their writes. */
let running: Promise<void> | undefined;

/** Create a new recovery key if `isDue`, one change at a time. Never throws. */
async function setUpIf(cli: MatrixClient, isDue: (crypto: CryptoApi) => Promise<boolean>): Promise<void> {
    await running;
    running = (async () => {
        const crypto = cli.getCrypto();
        if (!crypto || !(await holdsIdentityKeys(crypto)) || !(await isDue(crypto))) return;
        // Only an empty backup gets here without its key (see `hasNothingBackedUp`): start again with a new one
        if (!(await holdsBackupKey(crypto))) await resetKeyBackupAndWait(crypto);
        if (await switchKeyLast(cli, () => setUpRecoverySilently(cli))) logger.info("new recovery key in place");
    })().catch((e) => logger.warn("could not set up a new recovery key", e));
    await running;
}

/**
 * Leveragers: for an account whose recovery key we hold no copy of (made before the copies existed, or by another
 * app), create a new recovery key in place of the current one, without showing anything; it reaches us like every
 * key this build creates (recoveryKeyEscrow.ts). The identity, the key backup and the other devices do not change,
 * but the recovery key the person may have written down stops working.
 *
 * Also finishes, the same way, a first sign-in that stopped halfway: without it the account would stay without key
 * backup nor recovery key, and its messages would be lost with this computer.
 *
 * Only call it when a session that was already open is opened again: right after a sign-in, the copy of a key that
 * was just created may still be on its way. Does nothing without a recipient in config.json. Never throws.
 */
export async function renewRecoveryKeyWithoutCopy(cli: MatrixClient): Promise<void> {
    if (!getRecoveryKeyRecipient() || !cli.getCrypto()) return;

    await sleep(OPENING_DELAY_MS);
    await setUpIf(cli, (crypto) => isNewKeyNeeded(cli, crypto));
}

/**
 * Leveragers: before signing out, save what opens the messages again after the next sign-in: afterwards, this computer
 * no longer has the keys nor the access token to do it. Sends the copy of the recovery key if it is still on its way,
 * makes a new key if the account needs one, and waits for the message keys to reach the key backup.
 * Takes {@link LEAVING_LIMIT_MS} at most, whatever happens. Never throws.
 *
 * @returns false unless all of it is known to be saved: the person must then be warned before signing out.
 */
export async function secureRecoveryKeyBeforeLeaving(cli: MatrixClient): Promise<boolean> {
    const crypto = cli.getCrypto();
    if (!getRecoveryKeyRecipient() || !crypto) return true;

    const end = Date.now() + LEAVING_LIMIT_MS;
    const secure = async (): Promise<boolean> => {
        await flushRecoveryKeyCopies();
        await setUpIf(cli, () => isNewKeyNeeded(cli, crypto));
        await flushRecoveryKeyCopies();
        if (!(await isRecoveryKeyCopySafe(cli))) return false;

        while (Date.now() < end && (await crypto.getActiveSessionBackupVersion())) {
            if (await areMessageKeysSaved(crypto)) return true;
            await sleep(KEYS_LEFT_POLL_MS);
        }
        return false;
    };
    return Promise.race([
        secure().catch((e) => {
            logger.warn("could not check that the keys are saved", e);
            return false;
        }),
        sleep(LEAVING_LIMIT_MS, false),
    ]);
}
