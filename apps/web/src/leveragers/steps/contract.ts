/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Leveragers: what the app and our server say to each other so that a room shows, while the agent works, one short
 * sentence about what it is doing. Only to-device messages: nothing is written in the room. The server keeps the same
 * types: a field added there is added here.
 */

/** A device says again that it looks every `renewMs`; without news for `leaseMs`, each side forgets the other. */
export const STEP_LINE_TIMING = { renewMs: 30_000, leaseMs: 90_000 } as const;

/** This device to every device of the room's agent, always encrypted. */
export const STEP_WATCH_EVENT = "com.leveragers.steps.watch";
export type StepWatchContent = {
    v: 1;
    room_id: string;
    device_id: string;
    /** `false`: this device no longer looks. */
    on: boolean;
    /** 32 bytes in base64, drawn by this device for this room; the last one received replaces the previous one. */
    key: string;
};

/** The room's agent to this device only; in clear, except `data`. */
export const STEP_LINE_EVENT = "com.leveragers.steps.line";
export type StepLineContent = {
    v: 1;
    room_id: string;
    /** 12 bytes in base64, drawn for each message. */
    iv: string;
    /** AES-256-GCM of a `StepLineUpdate` in JSON, in base64, tag at the end. Authenticated data: `room_id` in UTF-8. */
    data: string;
};
export type StepLineUpdate = {
    /**
     * Only ever grows for this room, in steps of any size and even when the server restarts: a sentence said again keeps
     * its own, a new step has another.
     */
    n: number;
    /** Absent: the agent is done, or has nothing to show yet. */
    text?: string;
};
