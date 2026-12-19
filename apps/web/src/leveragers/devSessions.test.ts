/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import EventEmitter from "node:events";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
    EventType,
    type IContent,
    KnownMembership,
    type MatrixClient,
    MatrixEvent,
    MatrixEventEvent,
    type Room,
    RoomEvent,
} from "matrix-js-sdk/src/matrix";
import { decryptExistingEvent } from "matrix-js-sdk/src/testing";
import { mkEvent, mkStubRoom, mockStateEventImplementation } from "test-utils";

import {
    DEV_DONE_TAG,
    DEV_LAUNCHER_STATE_EVENT,
    DEV_SECTION_TAGS,
    DEV_SESSION_ROOM_FIELD,
    DEV_SESSION_STATE_EVENT,
    DEV_SETTLED_TAG,
    DEV_SPACE_STATE_EVENT,
    DEV_WORKING_TAG,
    devSectionTag,
    devSessionStatus,
    findDevLauncher,
    isDevLauncher,
    isDevSpace,
    openDevSession,
    sendDevSessionCommand,
} from "./devSessions";

/** A room whose state holds one state event of each given type, with an empty state key. */
function mkRoomWithState(state: Record<string, IContent> = {}): Room {
    return mkRoomWithStateEvents(
        "!room:example.org",
        Object.entries(state).map(([type, content]) => ({ type, content, stateKey: "" })),
    );
}

/** A room whose state holds the given state events. */
function mkRoomWithStateEvents(
    roomId: string,
    state: Array<{ type: string; content: IContent; stateKey: string }>,
): Room {
    const room = mkStubRoom(roomId, "Room");
    const events = state.map(({ type, content, stateKey }) =>
        mkEvent({ event: true, type, content, skey: stateKey, user: "@dev:example.org", room: roomId }),
    );
    room.currentState.getStateEvents = mockStateEventImplementation(events) as Room["currentState"]["getStateEvents"];
    return room;
}

const LAUNCHER_ID = "!launcher:example.org";
const COMMAND_ID = "$command";
const SESSION_ID = "!session:example.org";

/** A client that only sends messages and receipts and emits events, enough for {@link openDevSession}. */
class FakeClient extends EventEmitter {
    public sendMessage = vi.fn().mockResolvedValue({ event_id: COMMAND_ID });
    public sendReadReceipt = vi.fn().mockResolvedValue({});
}

/**
 * Pool's answer in the launcher room, in reply to `replyTo`: by default its real content, an `m.text` message naming
 * the new room (Pool's channel sends its notices as `m.text`).
 */
function mkAnswer(
    replyTo: string,
    content: IContent = {
        msgtype: "m.text",
        body: `Session ouverte : https://matrix.to/#/${SESSION_ID}`,
        [DEV_SESSION_ROOM_FIELD]: SESSION_ID,
    },
    roomId = LAUNCHER_ID,
) {
    return new MatrixEvent({
        type: EventType.RoomMessage,
        room_id: roomId,
        sender: "@dev:example.org",
        event_id: "$answer" + Math.random(),
        content: { ...content, "m.relates_to": { "m.in_reply_to": { event_id: replyTo } } },
    });
}

describe("devSessions", () => {
    describe("devSessionStatus", () => {
        it.each(["working", "done", "settled"])("reads the status %s", (status) => {
            const room = mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: { status, at: "2026-12-19T12:00:00Z" } });
            expect(devSessionStatus(room)).toBe(status);
        });

        it("is undefined for a room without a session event", () => {
            expect(devSessionStatus(mkRoomWithState())).toBeUndefined();
        });

        it.each([
            { description: "an unknown status", content: { status: "weird" } },
            { description: "no status", content: {} },
            { description: "a status that is not a string", content: { status: 3 } },
            { description: "a status named after an object property", content: { status: "toString" } },
        ])("counts a session event with $description as done", ({ content }) => {
            expect(devSessionStatus(mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: content }))).toBe("done");
        });
    });

    describe("devSectionTag", () => {
        it("gives each status its section tag", () => {
            expect(devSectionTag("done")).toBe(DEV_DONE_TAG);
            expect(devSectionTag("working")).toBe(DEV_WORKING_TAG);
            expect(devSectionTag("settled")).toBe(DEV_SETTLED_TAG);
        });

        it("orders the sections Done, Working, Settled", () => {
            expect(DEV_SECTION_TAGS).toEqual([
                "leveragers.dev.done",
                "leveragers.dev.working",
                "leveragers.dev.settled",
            ]);
        });
    });

    describe("isDevSpace", () => {
        it("is true for a space carrying the Dev Space event", () => {
            expect(isDevSpace(mkRoomWithState({ [DEV_SPACE_STATE_EVENT]: {} }))).toBe(true);
        });

        it("is false for an ordinary space, and without a space", () => {
            expect(isDevSpace(mkRoomWithState())).toBe(false);
            expect(isDevSpace(null)).toBe(false);
            expect(isDevSpace(undefined)).toBe(false);
        });
    });

    describe("isDevLauncher", () => {
        it("is true for a room carrying the launcher event", () => {
            expect(isDevLauncher(mkRoomWithState({ [DEV_LAUNCHER_STATE_EVENT]: {} }))).toBe(true);
        });

        it("is false for a session room and an ordinary room", () => {
            expect(isDevLauncher(mkRoomWithState({ [DEV_SESSION_STATE_EVENT]: { status: "done" } }))).toBe(false);
            expect(isDevLauncher(mkRoomWithState())).toBe(false);
        });
    });

    describe("openDevSession", () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        /** Lets the send of `!session` return. */
        const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

        it("sends !session to the launcher and resolves with the room of Pool's answer", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();

            client.emit(RoomEvent.Timeline, mkAnswer(COMMAND_ID));

            await expect(opening).resolves.toBe(SESSION_ID);
            expect(client.sendMessage).toHaveBeenCalledWith(LAUNCHER_ID, { msgtype: "m.text", body: "!session" });
            expect(client.listenerCount(RoomEvent.Timeline)).toBe(0);
            expect(client.listenerCount(MatrixEventEvent.Decrypted)).toBe(0);
        });

        it("resolves on Pool's real answer, whatever its msgtype", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();

            client.emit(
                RoomEvent.Timeline,
                new MatrixEvent({
                    type: EventType.RoomMessage,
                    room_id: LAUNCHER_ID,
                    sender: "@dev:example.org",
                    event_id: "$answer",
                    content: {
                        "msgtype": "m.text",
                        "body": "Session ouverte : https://matrix.to/#/!new:x",
                        "com.leveragers.session_room": "!new:x",
                        "m.relates_to": { "m.in_reply_to": { event_id: COMMAND_ID } },
                    },
                }),
            );

            await expect(opening).resolves.toBe("!new:x");
        });

        it("marks Pool's answer as read, so the hidden launcher leaves no unread dot", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();
            const answer = mkAnswer(COMMAND_ID);

            client.emit(RoomEvent.Timeline, answer);

            await expect(opening).resolves.toBe(SESSION_ID);
            expect(client.sendReadReceipt).toHaveBeenCalledWith(answer);
        });

        it("ignores messages replying to another event, replying to nothing, or in another room", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();
            const settled = vi.fn();
            opening.then(settled, settled);

            client.emit(
                RoomEvent.Timeline,
                mkAnswer("$other", { msgtype: "m.text", body: "x", [DEV_SESSION_ROOM_FIELD]: "!wrong:example.org" }),
            );
            client.emit(RoomEvent.Timeline, mkAnswer("$other", { msgtype: "m.text", body: "Refus d'autre chose" }));
            client.emit(
                RoomEvent.Timeline,
                new MatrixEvent({
                    type: EventType.RoomMessage,
                    room_id: LAUNCHER_ID,
                    sender: "@dev:example.org",
                    event_id: "$plain",
                    content: { msgtype: "m.text", body: "x", [DEV_SESSION_ROOM_FIELD]: "!wrong:example.org" },
                }),
            );
            client.emit(
                RoomEvent.Timeline,
                mkAnswer(
                    COMMAND_ID,
                    { msgtype: "m.text", body: "x", [DEV_SESSION_ROOM_FIELD]: "!wrong:example.org" },
                    "!elsewhere:example.org",
                ),
            );
            await flush();
            expect(settled).not.toHaveBeenCalled();
            expect(client.sendReadReceipt).not.toHaveBeenCalled();

            client.emit(RoomEvent.Timeline, mkAnswer(COMMAND_ID));
            await expect(opening).resolves.toBe(SESSION_ID);
        });

        it.each([
            { description: "without the room field", extra: {} },
            { description: "with an empty room field", extra: { [DEV_SESSION_ROOM_FIELD]: "" } },
        ])("rejects at once with the text of Pool's reply $description", async ({ extra }) => {
            vi.useFakeTimers();
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await vi.advanceTimersByTimeAsync(0);
            const refusal = mkAnswer(COMMAND_ID, {
                msgtype: "m.text",
                body: "Les sessions dev ne sont pas ouvertes pour ce compte.",
                ...extra,
            });

            const settled = vi.fn();
            opening.then(settled, settled);

            client.emit(RoomEvent.Timeline, refusal);
            await vi.advanceTimersByTimeAsync(0);

            expect(settled).toHaveBeenCalled();
            await expect(opening).rejects.toThrow("Les sessions dev ne sont pas ouvertes pour ce compte.");
            expect(client.sendReadReceipt).toHaveBeenCalledWith(refusal);
            expect(client.listenerCount(RoomEvent.Timeline)).toBe(0);
            expect(client.listenerCount(MatrixEventEvent.Decrypted)).toBe(0);
        });

        it("reads the answer once it is decrypted, the launcher being encrypted", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();

            client.emit(MatrixEventEvent.Decrypted, mkAnswer(COMMAND_ID));

            await expect(opening).resolves.toBe(SESSION_ID);
        });

        it("ignores a reply not decrypted yet or that failed to decrypt, then reads it once decrypted", async () => {
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            await flush();
            const settled = vi.fn();
            opening.then(settled, settled);
            // As sent by Pool's encrypted launcher: the reply relation stays in clear, the rest is encrypted
            const answer = new MatrixEvent({
                type: EventType.RoomMessageEncrypted,
                room_id: LAUNCHER_ID,
                sender: "@dev:example.org",
                event_id: "$encrypted",
                content: {
                    "algorithm": "m.megolm.v1.aes-sha2",
                    "ciphertext": "AwgA",
                    "m.relates_to": { "m.in_reply_to": { event_id: COMMAND_ID } },
                },
            });

            client.emit(RoomEvent.Timeline, answer);
            await answer.attemptDecryption({
                decryptEvent: async () => {
                    throw new Error("The sender's device has not sent us the keys for this message.");
                },
            } as unknown as Parameters<MatrixEvent["attemptDecryption"]>[0]);
            client.emit(MatrixEventEvent.Decrypted, answer);
            await flush();
            expect(settled).not.toHaveBeenCalled();

            await decryptExistingEvent(answer, {
                plainType: EventType.RoomMessage,
                plainContent: {
                    msgtype: "m.text",
                    body: `Session ouverte : https://matrix.to/#/${SESSION_ID}`,
                    [DEV_SESSION_ROOM_FIELD]: SESSION_ID,
                },
            });
            client.emit(MatrixEventEvent.Decrypted, answer);

            await expect(opening).resolves.toBe(SESSION_ID);
        });

        it("keeps an answer that arrives before the send of !session returns", async () => {
            const client = new FakeClient();
            let returnSend: (value: { event_id: string }) => void = () => {};
            client.sendMessage.mockReturnValue(new Promise((resolve) => (returnSend = resolve)));
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);

            client.emit(RoomEvent.Timeline, mkAnswer(COMMAND_ID));
            returnSend({ event_id: COMMAND_ID });

            await expect(opening).resolves.toBe(SESSION_ID);
        });

        it("rejects after the timeout without an answer, and stops listening", async () => {
            vi.useFakeTimers();
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID, 5_000);
            const settled = vi.fn();
            opening.then(settled, settled);

            await vi.advanceTimersByTimeAsync(4_999);
            expect(settled).not.toHaveBeenCalled();
            expect(client.listenerCount(RoomEvent.Timeline)).toBe(1);
            await vi.advanceTimersByTimeAsync(1);

            await expect(opening).rejects.toThrow("No answer after 5 seconds.");
            expect(client.listenerCount(RoomEvent.Timeline)).toBe(0);
            expect(client.listenerCount(MatrixEventEvent.Decrypted)).toBe(0);
        });

        // Pool may wait up to 45 s for the force-join of the new room before it answers.
        it("waits 60 seconds by default", async () => {
            vi.useFakeTimers();
            const client = new FakeClient();
            const opening = openDevSession(client as unknown as MatrixClient, LAUNCHER_ID);
            const settled = vi.fn();
            opening.then(settled, settled);

            await vi.advanceTimersByTimeAsync(59_999);
            expect(settled).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            await expect(opening).rejects.toThrow("No answer after 60 seconds.");
        });

        it("rejects with the error of a failed send, and stops listening", async () => {
            const client = new FakeClient();
            client.sendMessage.mockRejectedValue(new Error("M_FORBIDDEN"));

            await expect(openDevSession(client as unknown as MatrixClient, LAUNCHER_ID)).rejects.toThrow("M_FORBIDDEN");
            expect(client.listenerCount(RoomEvent.Timeline)).toBe(0);
            expect(client.listenerCount(MatrixEventEvent.Decrypted)).toBe(0);
        });
    });

    describe("findDevLauncher", () => {
        const SPACE_ID = "!space:example.org";
        const launcherEvent = { type: DEV_LAUNCHER_STATE_EVENT, content: {}, stateKey: "" };
        const parentLink = (spaceId: string) => ({
            type: EventType.SpaceParent,
            content: { via: ["example.org"] },
            stateKey: spaceId,
        });

        function mkClient(rooms: Room[]): MatrixClient {
            return { getRooms: () => rooms } as unknown as MatrixClient;
        }

        it("finds the joined launcher whose m.space.parent is the space", () => {
            const space = mkRoomWithStateEvents(SPACE_ID, []);
            const launcher = mkRoomWithStateEvents(LAUNCHER_ID, [launcherEvent, parentLink(SPACE_ID)]);
            const other = mkRoomWithStateEvents("!other:example.org", [parentLink(SPACE_ID)]);

            expect(findDevLauncher(mkClient([other, launcher]), space)).toBe(launcher);
        });

        it("finds the launcher listed as a m.space.child of the space", () => {
            const space = mkRoomWithStateEvents(SPACE_ID, [
                { type: EventType.SpaceChild, content: { via: ["example.org"] }, stateKey: LAUNCHER_ID },
            ]);
            const launcher = mkRoomWithStateEvents(LAUNCHER_ID, [launcherEvent]);

            expect(findDevLauncher(mkClient([launcher]), space)).toBe(launcher);
        });

        it("ignores the launcher of another space, a removed link and a launcher not joined", () => {
            const space = mkRoomWithStateEvents(SPACE_ID, [
                { type: EventType.SpaceChild, content: {}, stateKey: "!removed:example.org" },
            ]);
            const elsewhere = mkRoomWithStateEvents(LAUNCHER_ID, [
                launcherEvent,
                parentLink("!other-space:example.org"),
            ]);
            const removed = mkRoomWithStateEvents("!removed:example.org", [launcherEvent]);
            const left = mkRoomWithStateEvents("!left:example.org", [launcherEvent, parentLink(SPACE_ID)]);
            vi.mocked(left.getMyMembership).mockReturnValue(KnownMembership.Leave);

            expect(findDevLauncher(mkClient([elsewhere, removed, left]), space)).toBeUndefined();
        });
    });

    describe("sendDevSessionCommand", () => {
        it.each(["settle", "unsettle"] as const)("sends !%s as a text message in the room", async (command) => {
            const client = new FakeClient();

            await sendDevSessionCommand(client as unknown as MatrixClient, SESSION_ID, command);

            expect(client.sendMessage).toHaveBeenCalledWith(SESSION_ID, { msgtype: "m.text", body: `!${command}` });
        });
    });
});
