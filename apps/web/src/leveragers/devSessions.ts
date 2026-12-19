/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type Room } from "matrix-js-sdk/src/matrix";

/**
 * The status Pool gives a session room of a Dev Space: the agent is working on it, it has answered
 * (done), or the person has filed the session away (settled).
 */
export type DevSessionStatus = "working" | "done" | "settled";

/** Room state event, empty state key, in which Pool writes a session's status: `{status, at}`. */
export const DEV_SESSION_STATE_EVENT = "com.leveragers.session";
/** Space state event, empty content, that makes a Space a Dev Space. */
export const DEV_SPACE_STATE_EVENT = "com.leveragers.dev_space";
/** Room state event, empty content, that marks the room receiving the `!session` command. */
export const DEV_LAUNCHER_STATE_EVENT = "com.leveragers.dev_launcher";
/** Field of the notice Pool posts in the launcher after `!session`, holding the new session room's id. */
export const DEV_SESSION_ROOM_FIELD = "com.leveragers.session_room";

/** Section of the sessions whose agent has answered. */
export const DEV_DONE_TAG = "leveragers.dev.done";
/** Section of the sessions whose agent is working. */
export const DEV_WORKING_TAG = "leveragers.dev.working";
/** Section of the sessions the person has filed away. */
export const DEV_SETTLED_TAG = "leveragers.dev.settled";
/** The sections of a Dev Space, in display order. */
export const DEV_SECTION_TAGS = [DEV_DONE_TAG, DEV_WORKING_TAG, DEV_SETTLED_TAG];

const SECTION_TAG_BY_STATUS: Record<DevSessionStatus, string> = {
    working: DEV_WORKING_TAG,
    done: DEV_DONE_TAG,
    settled: DEV_SETTLED_TAG,
};

function isDevSessionStatus(value: unknown): value is DevSessionStatus {
    return typeof value === "string" && Object.hasOwn(SECTION_TAG_BY_STATUS, value);
}

function hasStateEvent(room: Room, eventType: string): boolean {
    return !!room.currentState.getStateEvents(eventType, "");
}

/**
 * Whether the given space is a Dev Space, where each room is a coding session.
 * @param space - The space, or nothing for Home and the other meta spaces.
 */
export function isDevSpace(space: Room | null | undefined): boolean {
    return !!space && hasStateEvent(space, DEV_SPACE_STATE_EVENT);
}

/**
 * Whether the given room is the launcher of a Dev Space, the room that receives `!session`.
 * @param room - The room to check.
 */
export function isDevLauncher(room: Room): boolean {
    return hasStateEvent(room, DEV_LAUNCHER_STATE_EVENT);
}

/**
 * The status of a session room, or undefined when the room is not a session.
 * A session event whose status is missing or unknown counts as done, so the room stays in the Dev Space.
 * @param room - The room to read.
 */
export function devSessionStatus(room: Room): DevSessionStatus | undefined {
    const event = room.currentState.getStateEvents(DEV_SESSION_STATE_EVENT, "");
    if (!event) return undefined;
    const status = event.getContent().status;
    return isDevSessionStatus(status) ? status : "done";
}

/**
 * The tag of the room list section holding the sessions with the given status.
 * @param status - The session status.
 */
export function devSectionTag(status: DevSessionStatus): string {
    return SECTION_TAG_BY_STATUS[status];
}
