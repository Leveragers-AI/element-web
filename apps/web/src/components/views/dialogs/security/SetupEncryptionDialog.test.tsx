/*
Copyright 2024 New Vector Ltd.
Copyright 2018-2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { act } from "react";
import { render, screen } from "test-utils-rtl";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { vi, describe, it, expect, afterEach, type Mocked } from "vitest";

import { getMockClientWithEventEmitter, tearDownAfterTest } from "test-utils";
import SetupEncryptionDialog from "./SetupEncryptionDialog";
import { Phase, SetupEncryptionStore } from "../../../../stores/SetupEncryptionStore";

describe("SetupEncryptionDialog", () => {
    afterEach(() => {
        vi.resetAllMocks();
        vi.restoreAllMocks();
    });

    // Leveragers: the window shows the same screen as at sign-in (IdentityConfirm): no "Can't confirm?" reset.
    it("shows the sign-in confirmation screen, without any reset", async () => {
        mockClient();
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);

        const onFinished = vi.fn();
        render(<SetupEncryptionDialog onFinished={onFinished} />);
        await act(async () => await store.fetchKeyInfo());
        expect(store.phase).toBe(Phase.Intro);

        expect(screen.getByRole("heading", { name: "Confirm it's you" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /With another device/ })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Can't confirm?" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    });

    it("closes once the computer is confirmed", async () => {
        mockClient({ crossSigningVerified: true });
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.phase = Phase.Done;
            store.emit("update");
        });

        const onFinished = vi.fn();
        render(<SetupEncryptionDialog onFinished={onFinished} />);
        await act(async () => await store.fetchKeyInfo());
        await act(async () => screen.getByRole("button", { name: "Continue" }).click());
        expect(onFinished).toHaveBeenCalled();
    });
});

function mockClient({ crossSigningVerified } = { crossSigningVerified: false }) {
    const mockCrypto = {
        getDeviceVerificationStatus: vi.fn().mockResolvedValue({
            crossSigningVerified,
        }),
        getUserDeviceInfo: vi.fn().mockResolvedValue(new Map()),
        isCrossSigningReady: vi.fn().mockResolvedValue(true),
        isSecretStorageReady: vi.fn().mockResolvedValue(true),
        userHasCrossSigningKeys: vi.fn(),
        getActiveSessionBackupVersion: vi.fn(),
        getCrossSigningStatus: vi.fn().mockReturnValue({
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: true,
            privateKeysCachedLocally: {
                masterKey: true,
                selfSigningKey: true,
                userSigningKey: true,
            },
        }),
        getSessionBackupPrivateKey: vi.fn(),
        isEncryptionEnabledInRoom: vi.fn(),
        getKeyBackupInfo: vi.fn().mockResolvedValue(null),
        getVerificationRequestsToDeviceInProgress: vi.fn().mockReturnValue([]),
    } as unknown as Mocked<CryptoApi>;

    const userId = "@user:server";
    const deviceId = "ADEVICE";

    getMockClientWithEventEmitter({
        getCrypto: vi.fn().mockReturnValue(mockCrypto),
        getUserId: vi.fn().mockReturnValue(userId),
        getSafeUserId: vi.fn().mockReturnValue(userId),
        getDeviceId: vi.fn().mockReturnValue(deviceId),
        secretStorage: { isStored: vi.fn().mockReturnValue({}) },
    });
}
