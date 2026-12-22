/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import EventEmitter from "node:events";
import { stubClient, tearDownAfterTest } from "test-utils";

import CompleteSecurity from "./CompleteSecurity";
import { Phase, SetupEncryptionStore } from "../../../stores/SetupEncryptionStore";
import SdkConfig from "../../../SdkConfig";
import { KnownMembership, Room, type SecretStorage } from "matrix-js-sdk/src/matrix";
import {
    type DeviceVerificationStatus,
    VerificationPhase,
    VerificationRequestEvent,
} from "matrix-js-sdk/src/crypto-api";

import { getKeyPrompt } from "../../../utils/leveragers/keyPrompt";

class MockSetupEncryptionStore extends EventEmitter {
    public phase: Phase = Phase.Intro;
    public lostKeys(): boolean {
        return false;
    }

    public start: () => void = vi.fn();
    public stop: () => void = vi.fn();
}

describe("CompleteSecurity", () => {
    beforeEach(() => {
        const client = stubClient();
        const deviceIdToDevice = new Map();
        deviceIdToDevice.set("DEVICE_ID", {
            deviceId: "DEVICE_ID",
            userId: "USER_ID",
        });
        const userIdToDevices = new Map();
        userIdToDevices.set("USER_ID", deviceIdToDevice);
        vi.mocked(client.getCrypto()!.getUserDeviceInfo).mockResolvedValue(userIdToDevices);

        const mockSetupEncryptionStore = new MockSetupEncryptionStore();
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(
            mockSetupEncryptionStore as SetupEncryptionStore,
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // Leveragers: Element's screen (skip button, three equal buttons, "Can't confirm?") is replaced by
    // IdentityConfirm: confirming is required, another device first, the recovery key as a secondary link, no reset
    // is ever offered (Arnaud, 21/12).

    it("never offers to skip, even when verification is not forced", () => {
        vi.spyOn(SdkConfig, "get").mockImplementation((key: string) => {
            if (key === "force_verification") return false;
        });

        render(<CompleteSecurity onFinished={() => {}} />);

        expect(screen.queryByRole("button", { name: "Skip verification for now" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Can't confirm?" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    });

    it("offers another device first, without a recovery key link when there is no key", async () => {
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.hasDevicesToVerifyAgainst = true;
            store.phase = Phase.Intro;
            store.emit("update");
        });
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        await act(() => render(<CompleteSecurity onFinished={() => {}} />));

        expect(screen.getByRole("heading", { name: "Confirm it's you" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /With another device/ })).toBeEnabled();
        expect(screen.queryByRole("button", { name: "Use a recovery key" })).not.toBeInTheDocument();
    });

    it("offers the recovery key when there is no other device", async () => {
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.keyInfo = {} as any;
            store.phase = Phase.Intro;
            store.emit("update");
        });
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        await act(() => render(<CompleteSecurity onFinished={() => {}} />));

        expect(screen.getByRole("button", { name: /With another device/ })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Use a recovery key" })).toBeEnabled();
    });

    it("asks for the recovery key in the page and checks it", async () => {
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.keyInfo = {} as any;
            store.phase = Phase.Intro;
            store.emit("update");
        });
        const keyInfo = {} as SecretStorage.SecretStorageKeyDescription;
        const checkPrivateKey = vi.fn(async (input: { recoveryKey?: string }) => input.recoveryKey === "goodkey");
        let answer: Promise<unknown> | undefined;
        vi.spyOn(store, "usePassPhrase").mockImplementation(async () => {
            answer = getKeyPrompt()!({ keyInfo, checkPrivateKey });
        });
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        await act(() => render(<CompleteSecurity onFinished={() => {}} />));

        await act(async () => screen.getByRole("button", { name: "Use a recovery key" }).click());
        expect(screen.getByRole("heading", { name: "Enter your recovery key" })).toBeInTheDocument();
        expect(screen.getByText("Don't have your key? Ask the Leveragers team for it.")).toBeInTheDocument();

        const field = screen.getByRole("textbox", { name: "Recovery key" });
        await act(async () => fireEvent.change(field, { target: { value: "bad key" } }));
        await act(async () => screen.getByRole("button", { name: "Confirm" }).click());
        expect(screen.getByRole("alert")).toHaveTextContent("This key doesn't match.");

        await act(async () => fireEvent.change(field, { target: { value: "good key" } }));
        await act(async () => screen.getByRole("button", { name: "Confirm" }).click());
        await expect(answer).resolves.toEqual({ recoveryKey: "goodkey" });
    });

    it("never offers a reset: without another device nor a key, the person contacts the team", async () => {
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        await act(() => render(<CompleteSecurity onFinished={() => {}} anyEncryptedRooms={true} />));

        expect(screen.getByRole("button", { name: /With another device/ })).toBeDisabled();
        expect(screen.queryByRole("button", { name: "Use a recovery key" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /reset|start over/i })).not.toBeInTheDocument();
        expect(
            screen.getByText("Contact the Leveragers team: they will help you confirm this computer."),
        ).toBeInTheDocument();
    });

    it("compares the symbols in the page once the other device accepts", async () => {
        const client = stubClient();
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.hasDevicesToVerifyAgainst = true;
            store.phase = Phase.Intro;
            store.emit("update");
        });
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);

        const sasCallbacks = {
            sas: { emoji: Array.from({ length: 7 }, () => ["🐶", "dog"]) },
            confirm: vi.fn().mockResolvedValue(undefined),
            mismatch: vi.fn(),
            cancel: vi.fn(),
        };
        const verifier = Object.assign(new EventEmitter(), {
            getShowSasCallbacks: vi.fn().mockReturnValue(sasCallbacks),
            verify: vi.fn().mockResolvedValue(undefined),
        });
        const request = Object.assign(new EventEmitter(), {
            phase: VerificationPhase.Requested,
            verifier: undefined as unknown,
            otherPartySupportsMethod: vi.fn().mockReturnValue(true),
            startVerification: vi.fn(async () => {
                request.verifier = verifier;
                request.phase = VerificationPhase.Started;
                request.emit(VerificationRequestEvent.Change);
            }),
            cancel: vi.fn().mockResolvedValue(undefined),
        });
        (client.getCrypto() as any).requestOwnUserVerification = vi.fn().mockResolvedValue(request);
        await act(() => render(<CompleteSecurity onFinished={() => {}} />));

        await act(async () => screen.getByRole("button", { name: /With another device/ }).click());
        expect(screen.getByRole("heading", { name: "Accept the request on your other device" })).toBeInTheDocument();

        // the other device accepts: we start the emoji comparison ourselves
        await act(async () => {
            request.phase = VerificationPhase.Ready;
            request.emit(VerificationRequestEvent.Change);
        });
        expect(request.startVerification).toHaveBeenCalled();
        expect(screen.getByRole("heading", { name: "Do the symbols match?" })).toBeInTheDocument();

        await act(async () => screen.getByRole("button", { name: "Yes, they match" }).click());
        expect(sasCallbacks.confirm).toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Waiting for your other device…" })).toBeDisabled();

        // both devices agree, and the other one signed this computer: the page says so
        (client.getCrypto() as any).getCrossSigningKeyId = vi.fn().mockResolvedValue("master key");
        vi.mocked(client.getCrypto()!.getDeviceVerificationStatus).mockResolvedValue({
            crossSigningVerified: true,
        } as DeviceVerificationStatus);
        await act(async () => {
            request.phase = VerificationPhase.Done;
            request.emit(VerificationRequestEvent.Change);
        });
        expect(screen.getByRole("heading", { name: "You're all set" })).toBeInTheDocument();
    });

    it("ends on a confirmation page that opens the app", async () => {
        vi.mocked(stubClient().getCrypto()!.getDeviceVerificationStatus).mockResolvedValue({
            crossSigningVerified: true,
        } as DeviceVerificationStatus);
        const store = tearDownAfterTest(new SetupEncryptionStore());
        vi.spyOn(store, "fetchKeyInfo").mockImplementation(async () => {
            store.phase = Phase.Done;
            store.emit("update");
        });
        vi.spyOn(SetupEncryptionStore, "sharedInstance").mockReturnValue(store);
        const onFinished = vi.fn();
        await act(() => render(<CompleteSecurity onFinished={onFinished} />));

        expect(screen.getByRole("heading", { name: "You're all set" })).toBeInTheDocument();
        await act(async () => screen.getByRole("button", { name: "Open Agents" }).click());
        expect(onFinished).toHaveBeenCalled();
    });

    it("Finds encrypted rooms when they exist", () => {
        // Given some encrypted room exists (as well as another)
        const client = stubClient();
        const publicRoom = new Room("!r1:s.co", client, "@u:s.co");
        publicRoom.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        const encryptedRoom = new Room("!r2:s.co", client, "@u:s.co");
        encryptedRoom.hasEncryptionStateEvent = vi.fn().mockReturnValue(true);
        encryptedRoom.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        client.getRooms = vi.fn().mockReturnValue([publicRoom, encryptedRoom]);

        // When we ask whether there are encrypted rooms
        // Then the answer is yes
        expect(CompleteSecurity.anyEncryptedRooms(client)).toBeTruthy();
    });

    it("Finds no encrypted rooms when they don't exist", () => {
        // Given no encrypted rooms exist but some others do
        const client = stubClient();
        const publicRoom1 = new Room("!r1:s.co", client, "@u:s.co");
        publicRoom1.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        const publicRoom2 = new Room("!r2:s.co", client, "@u:s.co");
        publicRoom2.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        client.getRooms = vi.fn().mockReturnValue([publicRoom1, publicRoom2]);

        // When we ask whether there are encrypted rooms
        // Then the answer is no
        expect(CompleteSecurity.anyEncryptedRooms(client)).toBeFalsy();
    });

    it("Ignores encrypted spaces", () => {
        // Given an enecrypted space exists but no rooms
        const client = stubClient();
        const encryptedSpace = new Room("!r1:s.co", client, "@u:s.co");
        encryptedSpace.hasEncryptionStateEvent = vi.fn().mockReturnValue(true);
        encryptedSpace.isSpaceRoom = vi.fn().mockReturnValue(true);
        encryptedSpace.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        const publicRoom = new Room("!r2:s.co", client, "@u:s.co");
        publicRoom.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        client.getRooms = vi.fn().mockReturnValue([encryptedSpace, publicRoom]);

        // When we ask whether there are encrypted rooms
        // Then the answer is no
        expect(CompleteSecurity.anyEncryptedRooms(client)).toBeFalsy();
    });

    it("Ignores non-joined rooms", () => {
        // Given some encrypted room exists but the user is not a member of it
        const client = stubClient();
        const publicRoom = new Room("!r1:s.co", client, "@u:s.co");
        publicRoom.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        const encryptedRoom = new Room("!r2:s.co", client, "@u:s.co");
        encryptedRoom.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Leave);
        encryptedRoom.hasEncryptionStateEvent = vi.fn().mockReturnValue(true);
        client.getRooms = vi.fn().mockReturnValue([publicRoom, encryptedRoom]);

        // When we ask whether there are encrypted rooms
        // Then the answer is no
        expect(CompleteSecurity.anyEncryptedRooms(client)).toBeFalsy();
    });
});
