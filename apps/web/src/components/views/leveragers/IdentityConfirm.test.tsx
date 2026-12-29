/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import EventEmitter from "node:events";
import { act, fireEvent, render, type RenderResult, screen } from "test-utils-rtl";
import { flushPromises, stubClient, tearDownAfterTest } from "test-utils";
import { type MatrixClient, type SecretStorage } from "matrix-js-sdk/src/matrix";
import {
    type CryptoApi,
    CryptoEvent,
    decodeRecoveryKey,
    type DeviceVerificationStatus,
    encodeRecoveryKey,
    VerificationPhase,
    type VerificationRequest,
    VerificationRequestEvent,
} from "matrix-js-sdk/src/crypto-api";

import { IdentityConfirm, OTHER_DEVICE_LATE_MS, REQUEST_SILENCE_MS } from "./IdentityConfirm";
import { type KeyParams } from "../dialogs/security/AccessSecretStorageDialog";
import { Phase, SetupEncryptionStore } from "../../../stores/SetupEncryptionStore";
import { getKeyPrompt } from "../../../utils/leveragers/keyPrompt";

type MockRequest = VerificationRequest & {
    phase: VerificationPhase;
    cancel: ReturnType<typeof vi.fn<() => Promise<void>>>;
};

function makeRequest(): MockRequest {
    const request = Object.assign(new EventEmitter(), {
        phase: VerificationPhase.Requested,
        initiatedByMe: true,
        otherPartySupportsMethod: vi.fn().mockReturnValue(true),
        cancel: vi.fn(async () => {
            request.phase = VerificationPhase.Cancelled;
            request.emit(VerificationRequestEvent.Change);
        }),
    });
    return request as unknown as MockRequest;
}

describe("IdentityConfirm", () => {
    let client: MatrixClient;
    let crypto: CryptoApi;
    let store: SetupEncryptionStore;
    let requestVerification: ReturnType<typeof vi.fn<() => Promise<VerificationRequest>>>;

    // What the server and this computer know
    let hasKeys: boolean;
    let signed: boolean;

    beforeEach(() => {
        client = stubClient();
        crypto = client.getCrypto()!;
        hasKeys = false;
        signed = false;
        requestVerification = vi.fn(async () => makeRequest());
        crypto.requestOwnUserVerification = requestVerification;
        crypto.getCrossSigningKeyId = vi.fn(async () => (hasKeys ? "master key" : null));
        crypto.userHasCrossSigningKeys = vi.fn().mockResolvedValue(true);
        vi.mocked(crypto.getDeviceVerificationStatus).mockImplementation(
            async () => ({ crossSigningVerified: signed }) as DeviceVerificationStatus,
        );

        store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.hasDevicesToVerifyAgainst = true;
            store.keyInfo = {} as SecretStorage.SecretStorageKeyDescription;
            store.phase = Phase.Intro;
            store.emit("update");
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    async function show(): Promise<RenderResult> {
        store.start();
        return act(async () => render(<IdentityConfirm onFinished={() => {}} />));
    }

    async function click(name: string | RegExp): Promise<void> {
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name }));
            await flushPromises();
        });
    }

    const heading = (name: string): HTMLElement | null => screen.queryByRole("heading", { name });

    describe("the recovery key typed or pasted", () => {
        const key = encodeRecoveryKey(new Uint8Array(32).fill(7))!;
        const groups = key.split(" ");

        /** Opens the key screen as Element does, types `value`, and returns what Element gets. */
        async function answerWith(
            value: string,
            keyInfo: Partial<SecretStorage.SecretStorageKeyDescription>,
            checkPrivateKey: (input: KeyParams) => Promise<boolean>,
        ): Promise<KeyParams | false | undefined> {
            let answer: KeyParams | false | undefined;
            vi.spyOn(store, "usePassPhrase").mockImplementation(async () => {
                answer = await getKeyPrompt()!({
                    keyInfo: keyInfo as SecretStorage.SecretStorageKeyDescription,
                    checkPrivateKey,
                });
            });
            await show();
            await click("Use a recovery key");
            fireEvent.change(screen.getByRole("textbox", { name: "Recovery key" }), { target: { value } });
            await click("Confirm");
            return answer;
        }

        it.each([
            ["on two lines", `${groups.slice(0, 6).join(" ")}\n${groups.slice(6).join(" ")}`],
            ["on two lines from Windows", `${groups.slice(0, 6).join(" ")}\r\n${groups.slice(6).join(" ")}\r\n`],
            ["with non-breaking spaces", groups.join("\u00A0")],
            ["with a tab", `\t${groups.join("\t")}`],
            ["with zero-width characters", `\uFEFF${groups.join(" \u200B")}\u200D\u2060`],
        ])("accepts a key %s", async (_, pasted) => {
            // the real decoding, which only removes plain spaces
            const check = async ({ recoveryKey }: KeyParams): Promise<boolean> =>
                decodeRecoveryKey(recoveryKey!).every((byte) => byte === 7);

            await expect(answerWith(pasted, {}, check)).resolves.toEqual({ recoveryKey: groups.join("") });
        });

        it("tries a passphrase as typed, with its spaces", async () => {
            const passphrase = "un  mot de\u00A0passe";
            const keyInfo = { passphrase: { algorithm: "m.pbkdf2", salt: "salt", iterations: 1 } } as const;
            const check = async (input: KeyParams): Promise<boolean> => input.passphrase === passphrase;

            await expect(answerWith(passphrase, keyInfo, check)).resolves.toEqual({ passphrase });
        });
    });

    describe('"confirmed" only when this computer is signed', () => {
        /** The keys are imported (the store says Done at once), then this computer's signature is sent. */
        function importKeysThen(sendSignature: () => Promise<void>): void {
            vi.mocked(client.secretStorage.hasKey).mockResolvedValue(true);
            vi.mocked(crypto.bootstrapCrossSigning).mockImplementation(async () => {
                if (hasKeys) return; // as Element: with the keys here, nothing is sent again
                hasKeys = true;
                client.emit(CryptoEvent.UserTrustStatusChanged, client.getSafeUserId(), {} as any);
                await sendSignature();
            });
        }

        it("waits for the signature, not only for the keys", async () => {
            const { promise: signature, resolve: signatureSent } = Promise.withResolvers<void>();
            importKeysThen(() => signature);
            // a signature shows here once our own keys are read again
            vi.mocked(crypto.userHasCrossSigningKeys).mockImplementation(async () => (signed = true));

            await show();
            await click("Use a recovery key");
            expect(store.phase).toBe(Phase.Done);
            expect(heading("You're all set")).not.toBeInTheDocument();

            await act(async () => {
                signatureSent();
                await flushPromises();
            });
            expect(heading("You're all set")).toBeInTheDocument();
            expect(crypto.crossSignDevice).not.toHaveBeenCalled();
        });

        it("says so when the signature could not be sent, and sends it again on demand", async () => {
            importKeysThen(() => Promise.reject(new Error("network")));
            vi.mocked(crypto.crossSignDevice).mockRejectedValueOnce(new Error("network"));

            await show();
            await click("Use a recovery key");
            // `withSecretStorageKeyCache` ends with a lazy import, slow the first time in the tests
            await expect(
                screen.findByRole("heading", { name: "This computer isn't confirmed yet" }, { timeout: 4000 }),
            ).resolves.toBeInTheDocument();
            expect(heading("You're all set")).not.toBeInTheDocument();

            vi.mocked(crypto.crossSignDevice).mockImplementation(async () => {
                signed = true;
            });
            await click("Try again");
            expect(crypto.crossSignDevice).toHaveBeenLastCalledWith("ABCDEFGHI");
            expect(heading("You're all set")).toBeInTheDocument();
        });

        it("says so when the right key was given but the keys could not be read", async () => {
            vi.spyOn(store, "usePassPhrase").mockImplementation(async () => {
                await getKeyPrompt()!({ keyInfo: {} as any, checkPrivateKey: async () => true });
                store.phase = Phase.Intro;
                store.emit("update");
            });
            await show();
            await click("Use a recovery key");
            fireEvent.change(screen.getByRole("textbox", { name: "Recovery key" }), { target: { value: "key" } });
            await click("Confirm");
            expect(heading("This computer isn't confirmed yet")).toBeInTheDocument();

            // going back leaves the other ways open, and giving up on the key is not an error
            await click("Back");
            expect(heading("Confirm it's you")).toBeInTheDocument();
            await click("Use a recovery key");
            await click("Back");
            expect(heading("Confirm it's you")).toBeInTheDocument();
        });

        it("signs this computer after a confirmation with another device that left it unsigned", async () => {
            const request = makeRequest();
            requestVerification.mockResolvedValue(request);
            vi.mocked(crypto.crossSignDevice).mockRejectedValueOnce(new Error("network"));
            await show();
            await click(/With another device/);

            hasKeys = true;
            await act(async () => {
                request.phase = VerificationPhase.Done;
                request.emit(VerificationRequestEvent.Change);
                await flushPromises();
            });
            expect(heading("This computer isn't confirmed yet")).toBeInTheDocument();

            vi.mocked(crypto.crossSignDevice).mockImplementation(async () => {
                signed = true;
            });
            await click("Try again");
            expect(heading("You're all set")).toBeInTheDocument();
        });
    });

    describe("when the other device goes to sleep half way", () => {
        const late = "Keep Agents open on your other device";
        const matching = "Do the symbols match?";

        /** A request whose symbols are on both screens. */
        function withSymbols(): MockRequest {
            const confirm = vi.fn().mockResolvedValue(undefined);
            const callbacks = { sas: { emoji: Array.from({ length: 7 }, () => ["🐶", "dog"]) }, confirm };
            const verifier = Object.assign(new EventEmitter(), {
                getShowSasCallbacks: () => callbacks,
                verify: () => new Promise(() => {}),
            });
            return Object.assign(makeRequest(), { phase: VerificationPhase.Started, verifier }) as MockRequest;
        }

        const press = (name: string | RegExp): Promise<void> =>
            act(async () => {
                fireEvent.click(screen.getByRole("button", { name }));
            });
        const wait = (ms: number): Promise<void> =>
            act(async () => {
                await vi.advanceTimersByTimeAsync(ms);
            });
        const end = (request: MockRequest): Promise<void> =>
            act(async () => {
                request.phase = VerificationPhase.Done;
                request.emit(VerificationRequestEvent.Change);
            });

        async function confirmHere(): Promise<MockRequest> {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
            const request = withSymbols();
            requestVerification.mockResolvedValueOnce(request);
            await show();
            await press(/With another device/);
            expect(heading(matching)).toBeInTheDocument();
            await press("Yes, they match");
            return request;
        }

        it("says what to do once the symbols are confirmed here only, and can start again", async () => {
            const request = await confirmHere();
            await wait(OTHER_DEVICE_LATE_MS - 1);
            expect(heading(late)).not.toBeInTheDocument();
            await wait(1);
            expect(heading(late)).toBeInTheDocument();
            // To be compared again on the other device
            expect(screen.getAllByText("🐶")).toHaveLength(7);
            expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();

            await press("Send the request again");
            expect(request.cancel).toHaveBeenCalledTimes(1);
            expect(requestVerification).toHaveBeenCalledTimes(2);
            expect(heading("Accept the request on your other device")).toBeInTheDocument();
        });

        it("says nothing as long as the symbols are not confirmed here", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            requestVerification.mockResolvedValueOnce(withSymbols());
            await show();
            await press(/With another device/);
            await wait(OTHER_DEVICE_LATE_MS * 2);
            expect(heading(matching)).toBeInTheDocument();
        });

        it("goes on by itself when the other device wakes up", async () => {
            const request = await confirmHere();
            await wait(OTHER_DEVICE_LATE_MS);
            hasKeys = signed = true;
            await end(request);
            await wait(1000);
            expect(heading("You're all set")).toBeInTheDocument();
        });

        it("keeps waiting for the keys, says so, and goes on when they come, even much later", async () => {
            const request = await confirmHere();
            await end(request);
            await wait(OTHER_DEVICE_LATE_MS);
            expect(heading(late)).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Send the request again" })).toBeEnabled();

            await wait(120_000);
            expect(heading(late)).toBeInTheDocument();
            hasKeys = signed = true;
            await wait(1000);
            expect(heading("You're all set")).toBeInTheDocument();
        });

        it("comes back to the choice on demand", async () => {
            await end(await confirmHere());
            await wait(OTHER_DEVICE_LATE_MS);
            await press("Back");
            expect(heading("Confirm it's you")).toBeInTheDocument();
        });
    });

    describe("the request to the other device", () => {
        const waiting = "Accept the request on your other device";

        async function waitForSilence(): Promise<void> {
            await act(async () => vi.advanceTimersByTimeAsync(REQUEST_SILENCE_MS));
            expect(heading("Nothing on your other device?")).toBeInTheDocument();
        }

        it("is sent once, however many times the button is clicked", async () => {
            const { promise, resolve } = Promise.withResolvers<VerificationRequest>();
            requestVerification.mockReturnValue(promise);
            await show();
            await click(/With another device/);
            expect(screen.getByRole("button", { name: /With another device/ })).toBeDisabled();
            await click(/With another device/);
            expect(requestVerification).toHaveBeenCalledTimes(1);

            await act(async () => resolve(makeRequest()));
            expect(heading(waiting)).toBeInTheDocument();
        });

        it("is sent again only once the previous one is cancelled, which then no longer counts", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const first = makeRequest();
            const second = makeRequest();
            const { promise: cancelled, resolve: endCancel } = Promise.withResolvers<void>();
            first.cancel.mockReturnValue(cancelled);
            requestVerification.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
            await show();
            await act(async () => screen.getByRole("button", { name: /With another device/ }).click());
            await waitForSilence();

            await act(async () => screen.getByRole("button", { name: "Send the request again" }).click());
            expect(first.cancel).toHaveBeenCalledTimes(1);
            expect(requestVerification).toHaveBeenCalledTimes(1);
            expect(screen.getByRole("button", { name: "Sending the request…" })).toBeDisabled();

            await act(async () => endCancel());
            expect(requestVerification).toHaveBeenCalledTimes(2);
            expect(heading(waiting)).toBeInTheDocument();

            // the end of the first one arrives late
            await act(async () => {
                first.phase = VerificationPhase.Cancelled;
                first.emit(VerificationRequestEvent.Change);
            });
            expect(heading(waiting)).toBeInTheDocument();
            expect(second.cancel).not.toHaveBeenCalled();
        });

        it("is sent again even if the previous one could not be cancelled", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const first = makeRequest();
            first.cancel.mockRejectedValue(new Error("network"));
            requestVerification.mockResolvedValueOnce(first);
            await show();
            await act(async () => screen.getByRole("button", { name: /With another device/ }).click());
            await waitForSilence();

            await act(async () => screen.getByRole("button", { name: "Send the request again" }).click());
            expect(requestVerification).toHaveBeenCalledTimes(2);
            expect(heading(waiting)).toBeInTheDocument();
        });

        it("says when it could not be sent, and can be sent again", async () => {
            // Our side keeps the request that did not leave: it would cancel the next one
            const unsent = makeRequest();
            const incoming = Object.assign(makeRequest(), { initiatedByMe: false });
            vi.mocked(crypto.getVerificationRequestsToDeviceInProgress).mockReturnValue([]);
            requestVerification.mockImplementationOnce(async () => {
                vi.mocked(crypto.getVerificationRequestsToDeviceInProgress).mockReturnValue([unsent, incoming]);
                throw new Error("network");
            });
            await show();
            await click(/With another device/);
            expect(heading("The request couldn't be sent")).toBeInTheDocument();
            expect(unsent.cancel).toHaveBeenCalled();
            expect(incoming.cancel).not.toHaveBeenCalled();

            await click("Send the request again");
            expect(heading(waiting)).toBeInTheDocument();
        });

        it("does not stay on the other device when the screen closes", async () => {
            const request = makeRequest();
            requestVerification.mockResolvedValue(request);
            const { unmount } = await show();
            await click(/With another device/);
            expect(request.cancel).not.toHaveBeenCalled();
            unmount();
            expect(request.cancel).toHaveBeenCalledTimes(1);
        });

        it("does not stay on the other device when the screen closes while it is being sent", async () => {
            const { promise, resolve } = Promise.withResolvers<VerificationRequest>();
            requestVerification.mockReturnValue(promise);
            const { unmount } = await show();
            await click(/With another device/);
            unmount();

            const request = makeRequest();
            resolve(request);
            await flushPromises();
            expect(request.cancel).toHaveBeenCalledTimes(1);
        });

        it("comes back to the choice when it is cancelled here, without calling it a cancelled request", async () => {
            await show();
            await click(/With another device/);
            await click("Cancel");
            expect(heading("Confirm it's you")).toBeInTheDocument();
            expect(screen.queryByText("The request was cancelled. You can send it again.")).not.toBeInTheDocument();
        });
    });
});
