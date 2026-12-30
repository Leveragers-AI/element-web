/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import { flushPromises, stubClient } from "test-utils";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";

import E2eSetup from "../../structures/auth/E2eSetup";
import SdkConfig from "../../../SdkConfig";
import dispatcher from "../../../dispatcher/dispatcher";
import { InitialCryptoSetupStore } from "../../../stores/InitialCryptoSetupStore";

describe("the first sign-in, when the server refuses to prepare the account", () => {
    let store: InitialCryptoSetupStore;
    let crypto: CryptoApi;
    const onCancelled = vi.fn();

    beforeEach(() => {
        crypto = stubClient().getCrypto()!;
        vi.mocked(crypto.isCrossSigningReady).mockResolvedValue(false);
        crypto.userHasCrossSigningKeys = vi.fn().mockResolvedValue(false);
        store = new InitialCryptoSetupStore();
        vi.spyOn(InitialCryptoSetupStore, "sharedInstance").mockReturnValue(store);
        SdkConfig.put({ force_verification: true });
    });

    afterEach(() => {
        SdkConfig.reset();
        vi.restoreAllMocks();
        onCancelled.mockReset();
    });

    async function status(value: "in_progress" | "error"): Promise<void> {
        await act(async () => {
            vi.spyOn(store, "getStatus").mockReturnValue(value);
            store.emit("update");
            await flushPromises();
        });
    }

    async function show(): Promise<void> {
        render(<E2eSetup onCancelled={onCancelled} />);
        await status("in_progress");
        await status("error");
    }

    const title = "Your account isn't ready yet";

    it("can try again, on the same screen", async () => {
        const retry = vi.spyOn(store, "retry").mockReturnValue(true);
        await show();
        expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(retry).toHaveBeenCalledTimes(1);
        await status("in_progress");
        expect(screen.getByRole("button", { name: "Trying again…" })).toBeDisabled();
        await status("error");
        expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    });

    it("can sign out, and does not offer to go on: the app would not open", async () => {
        const dispatch = vi.spyOn(dispatcher, "dispatch");
        await show();
        expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
        expect(dispatch).toHaveBeenCalledWith({ action: "logout" });
    });

    it("cannot sign out during a new attempt: it may be creating the identity", async () => {
        vi.spyOn(store, "retry").mockReturnValue(true);
        await show();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        await status("in_progress");
        expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    });

    it("cannot sign out when the server does not tell whether the identity is there", async () => {
        vi.mocked(crypto.userHasCrossSigningKeys).mockRejectedValue(new Error("offline"));
        await show();
        expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
        expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    });

    it("can only go on when the identity is there: signing out would lose its keys", async () => {
        // Known once it has been read again from the server
        vi.mocked(crypto.userHasCrossSigningKeys).mockImplementation(async () => {
            vi.mocked(crypto.isCrossSigningReady).mockResolvedValue(true);
            return true;
        });
        await show();
        expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Continue" }));
        expect(onCancelled).toHaveBeenCalledTimes(1);
    });

    it("leaves Element's screen where confirming is not required: its Cancel works there", async () => {
        SdkConfig.put({ force_verification: false });
        await show();
        expect(screen.queryByRole("heading", { name: title })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancelled).toHaveBeenCalledTimes(1);
    });
});
