/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { vi, describe, it, expect, afterEach } from "vitest";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";

import SdkConfig from "../../SdkConfig";
import { acceptIdentityResetSilently } from "./identityReset";

function mockCrypto(pin: () => Promise<void>): CryptoApi {
    return { pinCurrentUserIdentity: vi.fn(pin) } as unknown as CryptoApi;
}

describe("acceptIdentityResetSilently", () => {
    afterEach(() => {
        SdkConfig.reset();
    });

    it("does nothing when the option is absent", async () => {
        const crypto = mockCrypto(async () => {});
        expect(await acceptIdentityResetSilently(crypto, "@alice:example.org")).toBe(false);
        expect(crypto.pinCurrentUserIdentity).not.toHaveBeenCalled();
    });

    it("does nothing when the option is false", async () => {
        SdkConfig.put({ leveragers_silent_identity_reset: false });
        const crypto = mockCrypto(async () => {});
        expect(await acceptIdentityResetSilently(crypto, "@alice:example.org")).toBe(false);
        expect(crypto.pinCurrentUserIdentity).not.toHaveBeenCalled();
    });

    it("pins the new identity when the option is on", async () => {
        SdkConfig.put({ leveragers_silent_identity_reset: true });
        const crypto = mockCrypto(async () => {});
        expect(await acceptIdentityResetSilently(crypto, "@alice:example.org")).toBe(true);
        expect(crypto.pinCurrentUserIdentity).toHaveBeenCalledWith("@alice:example.org");
    });

    it("falls back to the banner when pinning fails", async () => {
        SdkConfig.put({ leveragers_silent_identity_reset: true });
        const crypto = mockCrypto(async () => {
            throw new Error("boom");
        });
        expect(await acceptIdentityResetSilently(crypto, "@alice:example.org")).toBe(false);
    });
});
