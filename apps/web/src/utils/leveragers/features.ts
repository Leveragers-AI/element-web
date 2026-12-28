/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { KnownMembership, type MatrixClient } from "matrix-js-sdk/src/matrix";

/** What is switched on for a person, written in their Space by our server; the iOS app reads the same event. */
export const FEATURES_EVENT = "com.leveragers.features";

/** An agent's account is named after its person: `@<person>.<agent>:<server>`. */
const AGENT_ID = /^(@[^:]+)\.([^.:]+)(:.+)$/;

/**
 * Whether `sender` is the main agent of `me`, `@<person>.main` on her server; the oldest bear the first part of her name
 * only. Its account writes what our server says: anyone else may write in a Space she joined.
 */
export function isMainAgentOf(me: string, sender: string | undefined): sender is string {
    const [, person, name, server] = AGENT_ID.exec(sender ?? "") ?? [];
    return name === "main" && (me === person + server || (me.startsWith(`${person}.`) && me.endsWith(server)));
}

/** Whether these two accounts are named as agents of the same person. */
export function areAgentsOfOnePerson(a: string, b: string): boolean {
    const [, person, , server] = AGENT_ID.exec(a) ?? [];
    const [, otherPerson, , otherServer] = AGENT_ID.exec(b) ?? [];
    return !!person && person === otherPerson && server === otherServer;
}

/** Whether this account only holds messages brought from another app, `@<person>.tg-<number>`: nobody answers with it. */
export const holdsOldMessages = (userId: string): boolean => /\.tg-\d+:/.test(userId);

/** The main agent that says `feature` is on for the person signed in, or nothing when it is off. */
export function switchedOnBy(client: MatrixClient, feature: string): string | undefined {
    const me = client.getSafeUserId();
    for (const room of client.getRooms()) {
        if (!room.isSpaceRoom() || room.getMyMembership() !== KnownMembership.Join) continue;
        const event = room.currentState.getStateEvents(FEATURES_EVENT, "");
        const sender = event?.getSender();
        const features = event?.getContent();
        if (
            isMainAgentOf(me, sender) &&
            features?.v === 1 &&
            features[feature] === true &&
            Array.isArray(features.users) &&
            features.users.includes(me)
        ) {
            return sender;
        }
    }
}
