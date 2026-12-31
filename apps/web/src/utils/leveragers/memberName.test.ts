/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient, MatrixEvent, type RoomMember, RoomState } from "matrix-js-sdk/src/matrix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MatrixClientPeg } from "../../MatrixClientPeg";
import { memberName } from "./memberName";

const roomId = "!room:example.org";

describe("memberName", () => {
    let state: RoomState;

    const setMember = (userId: string, displayname: string, membership = "join"): RoomMember => {
        state.setStateEvents([
            new MatrixEvent({
                type: "m.room.member",
                room_id: roomId,
                sender: userId,
                state_key: userId,
                event_id: `$${userId}${membership}${displayname}`,
                content: { membership, displayname },
            }),
        ]);
        return state.getMember(userId)!;
    };

    beforeEach(() => {
        state = new RoomState(roomId);
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue({
            getUserId: () => "@me:example.org",
            getDomain: () => "example.org",
            getRoom: (id: string) => (id === roomId ? { currentState: state } : null),
        } as unknown as MatrixClient);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("is the name alone when nobody shares it", () => {
        expect(memberName(setMember("@lea:example.org", "Léa Moreau"))).toBe("Léa Moreau");
    });

    it("is undefined without a member", () => {
        expect(memberName(null)).toBeUndefined();
        expect(memberName(undefined)).toBeUndefined();
    });

    it("is the name alone when the other one left", () => {
        setMember("@lea.old:example.org", "Léa Moreau", "leave");
        const lea = setMember("@lea:example.org", "Léa Moreau");
        // What the SDK would show
        expect(lea.name).toBe("Léa Moreau (@lea:example.org)");
        expect(memberName(lea)).toBe("Léa Moreau");
    });

    it.each(["join", "invite"])("adds the username when the other one is there (%s)", (membership) => {
        const lea = setMember("@lea:example.org", "Léa Moreau");
        const other = setMember("@lea.m:example.org", "Léa Moreau", membership);
        expect(memberName(state.getMember(lea.userId))).toBe("Léa Moreau (@lea)");
        expect(memberName(other)).toBe("Léa Moreau (@lea.m)");
    });

    it("keeps the full id of someone from another server", () => {
        setMember("@lea:example.org", "Léa Moreau");
        expect(memberName(setMember("@lea:other.org", "Léa Moreau"))).toBe("Léa Moreau (@lea:other.org)");
    });

    it("never adds anything to the reader's own name", () => {
        setMember("@me.too:example.org", "Arnaud");
        expect(memberName(setMember("@me:example.org", "Arnaud"))).toBe("Arnaud");
    });

    it.each(["@boss:example.org", "\u202Eaél"])("keeps the full id of a misleading name: %s", (displayname) => {
        const member = setMember("@fake:example.org", displayname);
        expect(memberName(member)).toBe(member.name);
        expect(member.name).toContain("(@fake:example.org)");
    });
});
