/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, type Mock, type Mocked } from "vitest";
import { type MatrixClient, MatrixError } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { createTestClient } from "test-utils";

import SdkConfig from "../../SdkConfig";
import { flushRecoveryKeyCopies, isRecoveryKeyCopyMissing, isRecoveryKeyCopySafe } from "./recoveryKeyEscrow";
import {
    KEYS_LEFT_POLL_MS,
    LEAVING_LIMIT_MS,
    OPENING_DELAY_MS,
    renewRecoveryKeyWithoutCopy,
    secureRecoveryKeyBeforeLeaving,
} from "./recoveryKeyRenewal";
import { setUpRecoverySilently } from "./silentRecoverySetup";

vi.mock("./recoveryKeyEscrow", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./recoveryKeyEscrow")>()),
    flushRecoveryKeyCopies: vi.fn(),
    isRecoveryKeyCopyMissing: vi.fn(),
    isRecoveryKeyCopySafe: vi.fn(),
}));
vi.mock("./silentRecoverySetup", () => ({ setUpRecoverySilently: vi.fn() }));

/** Open the app, and let it settle. */
async function open(client: MatrixClient): Promise<void> {
    const done = renewRecoveryKeyWithoutCopy(client);
    await vi.advanceTimersByTimeAsync(OPENING_DELAY_MS);
    await done;
}

describe("renewRecoveryKeyWithoutCopy", () => {
    let client: Mocked<MatrixClient>;
    let crypto: Mocked<CryptoApi>;

    let accountData: Record<string, any>;
    let backupAnswer: Mock<() => Promise<any>>;
    let roomKeyCounts: Mock<() => Promise<{ total: number; backedUp: number }>>;

    const cached = { masterKey: true, selfSigningKey: true, userSigningKey: true };
    const holds = (privateKeysCachedLocally: typeof cached): void => {
        crypto.getCrossSigningStatus.mockResolvedValue({
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: true,
            privateKeysCachedLocally,
        });
    };

    // A confirmed computer that holds everything, of an account whose key we have no copy of
    beforeEach(() => {
        vi.useFakeTimers();
        client = vi.mocked(createTestClient());
        crypto = vi.mocked(client.getCrypto()!);
        crypto.isCrossSigningReady.mockResolvedValue(true);
        holds(cached);
        accountData = { "m.secret_storage.default_key": { key: "old" } };
        client.getAccountDataFromServer.mockImplementation(async (type) => accountData[type] ?? null);
        backupAnswer = vi.fn().mockResolvedValue({ version: "1" });
        Object.assign(client, { http: { authedRequest: backupAnswer } });
        crypto.getKeyBackupInfo.mockResolvedValue({ version: "1" } as any);
        crypto.isKeyBackupTrusted.mockResolvedValue({ trusted: true, matchesDecryptionKey: true });
        crypto.getActiveSessionBackupVersion.mockResolvedValue("1");
        roomKeyCounts = vi.fn().mockResolvedValue({ total: 12, backedUp: 12 });
        Object.assign(crypto, { olmMachine: { roomKeyCounts } });
        vi.mocked(flushRecoveryKeyCopies).mockReset().mockResolvedValue();
        vi.mocked(isRecoveryKeyCopyMissing).mockReset().mockResolvedValue(true);
        vi.mocked(isRecoveryKeyCopySafe).mockReset().mockResolvedValue(true);
        vi.mocked(setUpRecoverySilently).mockReset().mockResolvedValue(true);
        SdkConfig.put({ leveragers_recovery_key_recipient: "the-public-key" });
    });

    afterEach(() => {
        vi.useRealTimers();
        SdkConfig.reset();
    });

    it("renews the key when we have no copy of it", async () => {
        await open(client);
        expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
    });

    it("leaves the key alone when we have a copy", async () => {
        vi.mocked(isRecoveryKeyCopyMissing).mockResolvedValue(false);
        await open(client);
        expect(setUpRecoverySilently).not.toHaveBeenCalled();
    });

    it("leaves the key alone, without throwing, when we cannot ask", async () => {
        vi.mocked(isRecoveryKeyCopyMissing).mockRejectedValue(new TypeError("Failed to fetch"));
        await open(client);
        expect(setUpRecoverySilently).not.toHaveBeenCalled();
    });

    it.each<[string, () => void]>([
        ["no recipient is configured", () => SdkConfig.reset()],
        ["this computer is not confirmed", () => crypto.isCrossSigningReady.mockResolvedValue(false)],
        ["it lacks the master key", () => holds({ ...cached, masterKey: false })],
        ["it lacks the self-signing key", () => holds({ ...cached, selfSigningKey: false })],
        ["it lacks the user-signing key", () => holds({ ...cached, userSigningKey: false })],
        ["there is no key backup", () => crypto.getKeyBackupInfo.mockResolvedValue(null)],
        [
            "it lacks the key of the current backup",
            () => crypto.isKeyBackupTrusted.mockResolvedValue({ trusted: true, matchesDecryptionKey: false }),
        ],
    ])("does not even ask when %s", async (_what, given) => {
        given();
        await open(client);
        expect(isRecoveryKeyCopyMissing).not.toHaveBeenCalled();
        expect(setUpRecoverySilently).not.toHaveBeenCalled();
    });

    it("waits for the app to settle", async () => {
        const done = renewRecoveryKeyWithoutCopy(client);
        await vi.advanceTimersByTimeAsync(OPENING_DELAY_MS - 1);
        expect(isRecoveryKeyCopyMissing).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await done;
        expect(setUpRecoverySilently).toHaveBeenCalled();
    });

    describe("when the first sign-in stopped halfway", () => {
        const noBackup = (): void => {
            crypto.getKeyBackupInfo.mockResolvedValue(null);
            backupAnswer.mockRejectedValue(new MatrixError({ errcode: "M_NOT_FOUND" }, 404));
        };

        // The identity was made, then nothing
        beforeEach(() => {
            accountData = {};
            noBackup();
            // The service answers about the current key: there is none, and it may well not say so
            vi.mocked(isRecoveryKeyCopyMissing).mockResolvedValue(false);
        });

        it("finishes it when the app is opened again", async () => {
            await open(client);
            expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
        });

        it("finishes it when only the recovery key was still to make", async () => {
            crypto.getKeyBackupInfo.mockResolvedValue({ version: "1" } as any);
            backupAnswer.mockResolvedValue({ version: "1", count: 12 });
            await open(client);
            expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
            expect(crypto.resetKeyBackup).not.toHaveBeenCalled();
        });

        it("starts the backup again when the page was closed as the server created it: empty, and its key lost", async () => {
            crypto.getKeyBackupInfo.mockResolvedValue({ version: "1" } as any);
            crypto.isKeyBackupTrusted.mockResolvedValue({ trusted: true, matchesDecryptionKey: false });
            backupAnswer.mockResolvedValue({ version: "1", count: 0 });
            await open(client);
            expect(crypto.resetKeyBackup).toHaveBeenCalledTimes(1);
            expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
            expect(crypto.resetKeyBackup).toHaveBeenCalledBefore(vi.mocked(setUpRecoverySilently));
        });

        it("finishes it before signing out", async () => {
            expect(await secureRecoveryKeyBeforeLeaving(client)).toBe(true);
            expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
            // Once more after it, for the copy of the key just made
            expect(flushRecoveryKeyCopies).toHaveBeenCalledTimes(2);
        });

        it("never makes two keys at once", async () => {
            const { promise, resolve } = Promise.withResolvers<boolean>();
            vi.mocked(setUpRecoverySilently).mockImplementation(async () => {
                await promise;
                accountData["m.secret_storage.default_key"] = { key: "new" };
                return true;
            });
            const opening = open(client);
            await vi.advanceTimersByTimeAsync(OPENING_DELAY_MS);
            const leaving = secureRecoveryKeyBeforeLeaving(client);
            await vi.advanceTimersByTimeAsync(10);
            resolve(true);
            await Promise.all([opening, leaving]);
            expect(setUpRecoverySilently).toHaveBeenCalledTimes(1);
        });

        it.each<[string, () => void]>([
            ["key storage was turned off", () => (accountData["m.key_backup"] = { enabled: false })],
            [
                "key storage was turned off (older mark)",
                () => (accountData["m.org.matrix.custom.backup_disabled"] = { disabled: true }),
            ],
            ["recovery was turned off", () => (accountData["io.element.recovery"] = { enabled: false })],
            ["a recovery key exists", () => (accountData["m.secret_storage.default_key"] = { key: "old" })],
            ["the server cannot tell about the backup", () => backupAnswer.mockRejectedValue(new Error("down"))],
            ["there is a backup we cannot read", () => backupAnswer.mockResolvedValue({ version: "2", count: 12 })],
            ["this computer lacks a private key", () => holds({ ...cached, masterKey: false })],
            ["no recipient is configured", () => SdkConfig.reset()],
        ])("changes nothing when %s", async (_what, given) => {
            given();
            await open(client);
            await secureRecoveryKeyBeforeLeaving(client);
            expect(setUpRecoverySilently).not.toHaveBeenCalled();
            expect(crypto.resetKeyBackup).not.toHaveBeenCalled();
        });
    });

    describe("secureRecoveryKeyBeforeLeaving", () => {
        beforeEach(() => vi.mocked(isRecoveryKeyCopyMissing).mockResolvedValue(false));

        /** Whether everything is saved, and after how long we say so. */
        async function leave(): Promise<{ saved: boolean; after: number }> {
            const start = Date.now();
            const done = secureRecoveryKeyBeforeLeaving(client).then((saved) => ({ saved, after: Date.now() - start }));
            await vi.advanceTimersByTimeAsync(LEAVING_LIMIT_MS);
            return done;
        }

        it("waits for the copy on its way, and leaves alone a key we have a copy of", async () => {
            expect(await leave()).toEqual({ saved: true, after: 0 });
            expect(flushRecoveryKeyCopies).toHaveBeenCalled();
            expect(setUpRecoverySilently).not.toHaveBeenCalled();
        });

        it("replaces a key whose copy never left", async () => {
            vi.mocked(isRecoveryKeyCopyMissing).mockResolvedValue(true);
            expect(await leave()).toEqual({ saved: true, after: 0 });
            expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
        });

        it("waits for the message keys to reach the backup", async () => {
            roomKeyCounts
                .mockResolvedValueOnce({ total: 12, backedUp: 10 })
                .mockResolvedValueOnce({ total: 13, backedUp: 12 });
            expect(await leave()).toEqual({ saved: true, after: 2 * KEYS_LEFT_POLL_MS });
        });

        it.each<[string, number, () => void]>([
            ["we have no copy of the key", 0, () => vi.mocked(isRecoveryKeyCopySafe).mockResolvedValue(false)],
            ["we cannot ask", 0, () => vi.mocked(isRecoveryKeyCopySafe).mockRejectedValue(new TypeError("offline"))],
            ["nothing is backed up", 0, () => crypto.getActiveSessionBackupVersion.mockResolvedValue(null)],
            ["the message keys cannot be counted", 0, () => roomKeyCounts.mockRejectedValue(new Error("closed"))],
            [
                "message keys are still there at the limit",
                LEAVING_LIMIT_MS,
                () => roomKeyCounts.mockResolvedValue({ total: 12, backedUp: 11 }),
            ],
            [
                "the copy is still on its way at the limit",
                LEAVING_LIMIT_MS,
                () => vi.mocked(flushRecoveryKeyCopies).mockReturnValue(new Promise(() => {})),
            ],
        ])("says that not everything is saved when %s", async (_what, after, given) => {
            given();
            expect(await leave()).toEqual({ saved: false, after });
        });

        it("stops counting after the limit", async () => {
            roomKeyCounts.mockResolvedValue({ total: 12, backedUp: 11 });
            await leave();
            await vi.advanceTimersByTimeAsync(KEYS_LEFT_POLL_MS);
            roomKeyCounts.mockClear();
            await vi.advanceTimersByTimeAsync(LEAVING_LIMIT_MS);
            expect(roomKeyCounts).not.toHaveBeenCalled();
        });
    });

    describe("what the other devices see", () => {
        const names = ["m.cross_signing.master", "m.cross_signing.user_signing", "m.cross_signing.self_signing"];
        const backup = "m.megolm_backup.v1";
        let written: string[];

        /** What `bootstrapSecretStorage` does to the account data, through `secretStorage`. */
        const bootstrap = async (secrets: string[]): Promise<void> => {
            const set = (type: string, content: any): Promise<any> => client.setAccountData(type as any, content);
            await set("m.secret_storage.key.new", { iv: "iv", mac: "mac" });
            await set("m.secret_storage.default_key", { key: "new" });
            for (const name of secrets) {
                const { key } = (await client.getAccountDataFromServer("m.secret_storage.default_key" as any)) as any;
                await set(name, { encrypted: { [key]: `${name} under ${key}` } });
            }
        };

        beforeEach(() => {
            accountData = { "m.secret_storage.default_key": { key: "old" }, "m.secret_storage.key.old": {} };
            for (const name of [...names, backup]) {
                accountData[name] = { encrypted: { old: `${name} under old`, older: "from a key before" } };
            }
            written = [];
            client.setAccountData.mockImplementation(async (type, content) => {
                written.push(type);
                accountData[type] = content;
                // At every step, the current key is described and opens every secret
                const { key } = accountData["m.secret_storage.default_key"];
                expect(accountData[`m.secret_storage.key.${key}`]).toBeDefined();
                for (const name of [...names, backup]) expect(accountData[name].encrypted[key]).toBeDefined();
                return {};
            });
        });

        it("each step is complete, and the new key becomes the current one last", async () => {
            const { setAccountData, getAccountDataFromServer } = client;
            vi.mocked(setUpRecoverySilently).mockImplementation(async () => {
                await bootstrap([...names, backup]);
                // Written once the switch is made: right away
                await client.setAccountData("io.element.recovery" as any, { enabled: true } as any);
                return true;
            });

            await open(client);

            expect(written).toEqual([
                "m.secret_storage.key.new",
                ...names,
                backup,
                "m.secret_storage.default_key",
                "io.element.recovery",
            ]);
            expect(accountData["m.secret_storage.default_key"]).toEqual({ key: "new" });
            expect(accountData[backup]).toEqual({
                encrypted: { old: `${backup} under old`, new: `${backup} under new` },
            });
            expect(client.setAccountData).toBe(setAccountData);
            expect(client.getAccountDataFromServer).toBe(getAccountDataFromServer);
        });

        it.each([
            ["the backup key", names],
            ["an identity key", [...names.slice(1), backup]],
        ])("nothing is written when %s is left out", async (_what, secrets) => {
            const { setAccountData } = client;
            vi.mocked(setUpRecoverySilently).mockImplementation(async () => {
                await bootstrap(secrets);
                return true;
            });

            await open(client);

            expect(written).toEqual([]);
            expect(accountData["m.secret_storage.default_key"]).toEqual({ key: "old" });
            expect(client.setAccountData).toBe(setAccountData);
        });
    });
});
