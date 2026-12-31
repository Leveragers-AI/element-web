/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type RoomMember } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { MatrixClientPeg } from "../../MatrixClientPeg";

/** Names that could pass for someone else: they contain an id, or characters that change the reading direction. */
const MISLEADING_NAME = /@.+:.+|[\u200E\u200F\u202A-\u202F]/;

const PRESENT: string[] = [KnownMembership.Join, KnownMembership.Invite];

/**
 * The name to show for a member. The SDK appends the Matrix id, « Léa (@lea:example.org) », as soon as another
 * account of the room has the same name, even one that left. We show « Léa », and « Léa (@lea) » only when the
 * other one is still there. The reader always sees their own name alone.
 * A name that could pass for someone else keeps its full id.
 */
export function memberName(member: RoomMember): string;
export function memberName(member: RoomMember | null | undefined): string | undefined;
export function memberName(member: RoomMember | null | undefined): string | undefined {
    if (!member?.disambiguate) return member?.name;

    const { name, userId, rawDisplayName, roomId } = member;
    const suffix = ` (${userId})`;
    // The SDK strips some of the direction characters from rawDisplayName: check the name as it was sent
    const sentName = member.events?.member?.getDirectionalContent().displayname ?? rawDisplayName;
    if (!name.endsWith(suffix) || MISLEADING_NAME.test(sentName)) return name;

    const client = MatrixClientPeg.get();
    const shortName = name.slice(0, -suffix.length);
    if (userId === client?.getUserId()) return shortName;

    const state = client?.getRoom(roomId)?.currentState;
    const isShared = state
        ?.getUserIdsWithDisplayName(rawDisplayName)
        .some((id) => id !== userId && PRESENT.includes(state.getMember(id)?.membership ?? ""));
    if (!isShared) return shortName;

    const username = userId.split(":")[0];
    return userId === `${username}:${client?.getDomain()}` ? `${shortName} (${username})` : name;
}
