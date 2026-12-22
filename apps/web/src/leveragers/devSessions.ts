/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    KnownMembership,
    type MatrixClient,
    type MatrixEvent,
    MatrixEventEvent,
    MsgType,
    type Room,
    RoomEvent,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../languageHandler";

/**
 * The status Pool gives a session room of a Dev Space: the agent is working on it, it has answered
 * (done), or the person has filed the session away (settled).
 */
export type DevSessionStatus = "working" | "done" | "settled";

/** Room state event, empty state key, in which Pool writes a session's status: `{status, at}`. */
export const DEV_SESSION_STATE_EVENT = "com.leveragers.session";
/** Space state event, whatever its content, that makes a Space a Dev Space. */
export const DEV_SPACE_STATE_EVENT = "com.leveragers.dev_space";
/** Room state event, whatever its content, that marks the room receiving the `!session` command. */
export const DEV_LAUNCHER_STATE_EVENT = "com.leveragers.dev_launcher";
/** Field of Pool's answer to `!session` in the launcher, holding the new session room's id. */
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

/**
 * Whether `room` holds a space link (`m.space.parent` or `m.space.child`) to `stateKey` that was not removed.
 * A removed link is left in the state with empty content, without `via`.
 */
function hasSpaceLink(room: Room, eventType: EventType.SpaceParent | EventType.SpaceChild, stateKey: string): boolean {
    return Array.isArray(room.currentState.getStateEvents(eventType, stateKey)?.getContent().via);
}

/**
 * The launcher room of a Dev Space: a joined room carrying the launcher event and linked to the space, by its
 * own `m.space.parent` or by the space's `m.space.child`.
 * @param client - The Matrix client.
 * @param space - The Dev Space.
 */
export function findDevLauncher(client: MatrixClient, space: Room): Room | undefined {
    return client
        .getRooms()
        .find(
            (room) =>
                room.getMyMembership() === KnownMembership.Join &&
                isDevLauncher(room) &&
                (hasSpaceLink(room, EventType.SpaceParent, space.roomId) ||
                    hasSpaceLink(space, EventType.SpaceChild, room.roomId)),
        );
}

/**
 * Opens a new session: sends `!session` to the launcher room, then waits for Pool's answer, the message of the
 * launcher that replies to it (whatever its msgtype: Pool answers with an `m.notice`). The answer names the new
 * session room in {@link DEV_SESSION_ROOM_FIELD}; an answer without it is a refusal, whose text gives the reason.
 * The answer is marked as read, so the hidden launcher leaves no unread dot on the Dev Space.
 * @param client - The Matrix client.
 * @param launcherRoomId - The id of the Dev Space's launcher room.
 * @param timeoutMs - How long to wait for Pool's answer. The default is above the 45 s Pool may wait for the user's
 *   force-join of the new room before it answers.
 * @returns The id of the new session room. Rejects when the send fails, with the text of Pool's refusal, or when no
 *   answer came in time.
 */
export function openDevSession(client: MatrixClient, launcherRoomId: string, timeoutMs = 60_000): Promise<string> {
    return new Promise((resolve, reject) => {
        let commandId: string | undefined;
        // Pool may answer before the send returns the id of `!session`: its answers are kept until then, by the
        // id of the event they reply to.
        const earlyAnswers = new Map<string, MatrixEvent>();

        const onAnswer = (answer: MatrixEvent): void => {
            client.sendReadReceipt(answer).catch((error) => logger.warn("Could not mark Pool's answer as read", error));
            const content = answer.getContent();
            const sessionRoomId = content[DEV_SESSION_ROOM_FIELD];
            if (typeof sessionRoomId === "string" && sessionRoomId) {
                finish(() => resolve(sessionRoomId));
            } else {
                finish(() => reject(new Error(content.body)));
            }
        };

        // Called for each new event, and again once an encrypted event is decrypted: the launcher is encrypted.
        const onEvent = (event: MatrixEvent): void => {
            const replyTo = event.replyEventId;
            if (event.getRoomId() !== launcherRoomId || !replyTo) return;
            // The reply relation of an encrypted event is in clear: wait until its content is decrypted
            if (event.getType() !== EventType.RoomMessage || event.isDecryptionFailure()) return;

            if (commandId === undefined) {
                if (!earlyAnswers.has(replyTo)) earlyAnswers.set(replyTo, event);
            } else if (replyTo === commandId) {
                onAnswer(event);
            }
        };

        const finish = (settle: () => void): void => {
            clearTimeout(timer);
            client.off(RoomEvent.Timeline, onEvent);
            client.off(MatrixEventEvent.Decrypted, onEvent);
            settle();
        };

        const timer = setTimeout(
            () =>
                finish(() => reject(new Error(_t("leveragers_dev_sessions|no_answer", { seconds: timeoutMs / 1000 })))),
            timeoutMs,
        );
        client.on(RoomEvent.Timeline, onEvent);
        client.on(MatrixEventEvent.Decrypted, onEvent);

        client.sendMessage(launcherRoomId, { msgtype: MsgType.Text, body: "!session" }).then(
            ({ event_id: eventId }) => {
                commandId = eventId;
                const answer = earlyAnswers.get(eventId);
                if (answer) onAnswer(answer);
            },
            (error) => finish(() => reject(error)),
        );
    });
}

/**
 * Sends a session command, `!settle` or `!unsettle`, as a text message in a session room. Pool then writes the
 * new status in the room state.
 * @param client - The Matrix client.
 * @param roomId - The id of the session room.
 * @param command - The command to send.
 */
export async function sendDevSessionCommand(
    client: MatrixClient,
    roomId: string,
    command: "settle" | "unsettle",
): Promise<void> {
    await client.sendMessage(roomId, { msgtype: MsgType.Text, body: `!${command}` });
}
