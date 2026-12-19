/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type Room, KnownMembership } from "matrix-js-sdk/src/matrix";

import { type FilterKey, type MultiKeyFilter } from ".";
import { devSectionTag, devSessionStatus } from "../../../../leveragers/devSessions";

/**
 * Gives a session room of a Dev Space the key of its status section (Done, Working or Settled),
 * whatever its tags, see `leveragers/devSessions.ts`. Other rooms, and pending invitations, get no key.
 *
 * It works beside `SectionFilter`, which still gives every room, sessions included, its usual
 * section. The store asks for these keys only in a Dev Space, so Home and the other spaces list
 * session rooms as before.
 */
export class DevSessionFilter implements MultiKeyFilter {
    public keyFor(room: Room): FilterKey | undefined {
        if (room.getMyMembership() === KnownMembership.Invite) return undefined;
        const status = devSessionStatus(room);
        return status ? devSectionTag(status) : undefined;
    }
}
