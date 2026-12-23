/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { stubClient } from "test-utils";

import SdkConfig from "../../SdkConfig";
import { IDENTITY_CHECK_MS, securityStepAtOpening } from "./securityStep";

describe("securityStepAtOpening", () => {
    let client: MatrixClient;
    let crypto: CryptoApi;

    beforeEach(() => {
        client = stubClient();
        crypto = client.getCrypto()!;
        vi.mocked(client.isGuest).mockReturnValue(false);
        SdkConfig.add({ force_verification: true });
        vi.spyOn(crypto, "isCrossSigningReady").mockResolvedValue(false);
        crypto.userHasCrossSigningKeys = vi.fn().mockResolvedValue(true);
    });

    afterEach(() => {
        SdkConfig.reset();
        localStorage.removeItem("force_verification_on_at_login");
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const signedInUnderSetting = (): void => localStorage.setItem("force_verification_on_at_login", "true");

    it("does nothing, and asks nothing, while force_verification is off", async () => {
        SdkConfig.add({ force_verification: false });
        signedInUnderSetting();

        await expect(securityStepAtOpening(client)).resolves.toBeNull();
        expect(crypto.isCrossSigningReady).not.toHaveBeenCalled();
        expect(crypto.userHasCrossSigningKeys).not.toHaveBeenCalled();
    });

    it("does not ask the server when the computer is already confirmed", async () => {
        vi.mocked(crypto.isCrossSigningReady).mockResolvedValue(true);

        await expect(securityStepAtOpening(client)).resolves.toBeNull();
        expect(crypto.userHasCrossSigningKeys).not.toHaveBeenCalled();
    });

    it.each([true, false])("confirms a computer when the account has an identity (flag: %s)", async (flag) => {
        if (flag) signedInUnderSetting();
        await expect(securityStepAtOpening(client)).resolves.toBe("verify");
    });

    it("runs the first setup again when the first sign-in stopped before the identity was created", async () => {
        signedInUnderSetting();
        vi.mocked(crypto.userHasCrossSigningKeys).mockResolvedValue(false);
        await expect(securityStepAtOpening(client)).resolves.toBe("setup");
    });

    it("lets in an older session whose account has no identity", async () => {
        vi.mocked(crypto.userHasCrossSigningKeys).mockResolvedValue(false);
        await expect(securityStepAtOpening(client)).resolves.toBeNull();
    });

    it("lets the person in, without creating an identity, when a check fails", async () => {
        signedInUnderSetting();
        vi.mocked(crypto.userHasCrossSigningKeys).mockRejectedValue(new Error("network"));
        await expect(securityStepAtOpening(client)).resolves.toBeNull();

        vi.mocked(crypto.isCrossSigningReady).mockRejectedValue(new Error("network"));
        await expect(securityStepAtOpening(client)).resolves.toBeNull();
    });

    it("lets the person in when the server does not answer", async () => {
        vi.useFakeTimers();
        signedInUnderSetting();
        vi.mocked(crypto.userHasCrossSigningKeys).mockReturnValue(new Promise(() => {}));

        const step = securityStepAtOpening(client);
        await vi.advanceTimersByTimeAsync(IDENTITY_CHECK_MS);
        await expect(step).resolves.toBeNull();
    });
});
