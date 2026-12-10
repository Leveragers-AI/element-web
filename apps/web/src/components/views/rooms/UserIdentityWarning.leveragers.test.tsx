/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { type MatrixClient, type Room, type RoomMember } from "matrix-js-sdk/src/matrix";
import { UserVerificationStatus } from "matrix-js-sdk/src/crypto-api";
import { render, screen, waitFor } from "test-utils-rtl";
import { stubClient } from "test-utils";

import { UserIdentityWarning } from "./UserIdentityWarning";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import SdkConfig from "../../../SdkConfig";

// Leveragers: `leveragers_silent_identity_reset` (see utils/leveragers/identityReset.ts)

const ROOM_ID = "!room:id";

function mockMember(userId: string, name: string): RoomMember {
    return {
        userId,
        name,
        rawDisplayName: name,
        roomId: ROOM_ID,
        getMxcAvatarUrl: vi.fn(),
    } as unknown as RoomMember;
}

function mockRoom(members: RoomMember[]): Room {
    return {
        roomId: ROOM_ID,
        getEncryptionTargetMembers: vi.fn(async () => members),
        getMember: vi.fn((userId: string) => members.find((m) => m.userId === userId) ?? null),
        shouldEncryptForInvitedMembers: vi.fn(() => true),
    } as unknown as Room;
}

function renderWarning(client: MatrixClient, room: Room) {
    return render(<UserIdentityWarning room={room} key={ROOM_ID} />, {
        wrapper: ({ ...rest }) => <MatrixClientContext.Provider value={client} {...rest} />,
    });
}

describe("UserIdentityWarning with leveragers_silent_identity_reset", () => {
    let client: MatrixClient;

    beforeEach(() => {
        client = stubClient();
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        SdkConfig.put({ leveragers_silent_identity_reset: true });
    });

    afterEach(() => {
        SdkConfig.reset();
        vi.restoreAllMocks();
    });

    it("accepts an unverified member's reset identity without a banner", async () => {
        const room = mockRoom([mockMember("@alice:example.org", "Alice")]);
        const crypto = client.getCrypto()!;
        vi.spyOn(crypto, "getUserVerificationStatus").mockResolvedValue(
            new UserVerificationStatus(false, false, false, true),
        );
        crypto.pinCurrentUserIdentity = vi.fn().mockResolvedValue(undefined);
        const { container } = renderWarning(client, room);

        await waitFor(() => expect(crypto.pinCurrentUserIdentity).toHaveBeenCalledWith("@alice:example.org"));
        expect(container.querySelector(".mx_UserIdentityWarning")).toBeNull();
    });

    it("keeps the critical banner for a member who had been verified", async () => {
        const room = mockRoom([mockMember("@alice:example.org", "Alice")]);
        const crypto = client.getCrypto()!;
        vi.spyOn(crypto, "getUserVerificationStatus").mockResolvedValue(
            new UserVerificationStatus(false, true, false, true),
        );
        crypto.pinCurrentUserIdentity = vi.fn().mockResolvedValue(undefined);
        renderWarning(client, room);

        await waitFor(() => expect(screen.getByRole("button", { name: "Withdraw verification" })).toBeInTheDocument());
        expect(crypto.pinCurrentUserIdentity).not.toHaveBeenCalled();
    });

    it("shows Element's banner when accepting the identity fails", async () => {
        const room = mockRoom([mockMember("@alice:example.org", "Alice")]);
        const crypto = client.getCrypto()!;
        vi.spyOn(crypto, "getUserVerificationStatus").mockResolvedValue(
            new UserVerificationStatus(false, false, false, true),
        );
        crypto.pinCurrentUserIdentity = vi.fn().mockRejectedValue(new Error("boom"));
        renderWarning(client, room);

        await waitFor(() => expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument());
    });
});
