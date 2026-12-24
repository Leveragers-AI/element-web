/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, type Mocked } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { createTestClient } from "test-utils";

import SdkConfig from "../../SdkConfig";
import { isRecoveryKeyCopyMissing } from "./recoveryKeyEscrow";
import { renewRecoveryKeyWithoutCopy } from "./recoveryKeyRenewal";
import { setUpRecoverySilently } from "./silentRecoverySetup";

vi.mock("./recoveryKeyEscrow", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./recoveryKeyEscrow")>()),
    isRecoveryKeyCopyMissing: vi.fn(),
}));
vi.mock("./silentRecoverySetup", () => ({ setUpRecoverySilently: vi.fn() }));

describe("renewRecoveryKeyWithoutCopy", () => {
    let client: Mocked<MatrixClient>;
    let crypto: Mocked<CryptoApi>;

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
        client = vi.mocked(createTestClient());
        crypto = vi.mocked(client.getCrypto()!);
        crypto.isCrossSigningReady.mockResolvedValue(true);
        holds(cached);
        crypto.getKeyBackupInfo.mockResolvedValue({ version: "1" } as any);
        crypto.isKeyBackupTrusted.mockResolvedValue({ trusted: true, matchesDecryptionKey: true });
        vi.mocked(isRecoveryKeyCopyMissing).mockReset().mockResolvedValue(true);
        vi.mocked(setUpRecoverySilently).mockReset().mockResolvedValue(true);
        SdkConfig.put({ leveragers_recovery_key_recipient: "the-public-key" });
    });

    afterEach(() => {
        SdkConfig.reset();
    });

    it("renews the key when we have no copy of it", async () => {
        await renewRecoveryKeyWithoutCopy(client);
        expect(setUpRecoverySilently).toHaveBeenCalledExactlyOnceWith(client);
    });

    it("leaves the key alone when we have a copy", async () => {
        vi.mocked(isRecoveryKeyCopyMissing).mockResolvedValue(false);
        await renewRecoveryKeyWithoutCopy(client);
        expect(setUpRecoverySilently).not.toHaveBeenCalled();
    });

    it("leaves the key alone, without throwing, when we cannot ask", async () => {
        vi.mocked(isRecoveryKeyCopyMissing).mockRejectedValue(new TypeError("Failed to fetch"));
        await renewRecoveryKeyWithoutCopy(client);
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
        await renewRecoveryKeyWithoutCopy(client);
        expect(isRecoveryKeyCopyMissing).not.toHaveBeenCalled();
        expect(setUpRecoverySilently).not.toHaveBeenCalled();
    });
});
