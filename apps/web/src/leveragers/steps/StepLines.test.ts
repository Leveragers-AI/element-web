/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    ClientEvent,
    encodeBase64,
    KnownMembership,
    type MatrixEvent,
    RelationType,
    Room,
    RoomEvent,
    RoomStateEvent,
} from "matrix-js-sdk/src/matrix";
import { getMockClientWithEventEmitter, mkEvent } from "test-utils";

import { STEP_LINE_EVENT, STEP_WATCH_EVENT, type StepLineUpdate, type StepWatchContent } from "./contract";
import { StepLines } from "./StepLines";

const ME = "@camille:chat.example";
const MAIN = "@camille.main:chat.example";
const AGENT = "@camille.coach:chat.example";
const ROOM = "!room:chat.example";
const ON = { v: 1, users: [ME], steps: true };

type Told = StepWatchContent & { to: string[] };

describe("StepLines", () => {
    /** What the agent's devices were told, in clear. */
    let told: Told[];
    let marker: MatrixEvent | null;
    let client: ReturnType<typeof makeClient>;
    let room: Room;
    let lines: StepLines;
    let visibility: DocumentVisibilityState;
    let stop: () => void;
    const changed = vi.fn();

    function makeClient() {
        return getMockClientWithEventEmitter({
            getUserId: () => ME,
            getSafeUserId: () => ME,
            getDeviceId: () => "PHONE",
            getRooms: () => [
                {
                    isSpaceRoom: () => true,
                    getMyMembership: () => KnownMembership.Join,
                    currentState: { getStateEvents: () => marker },
                } as unknown as Room,
            ],
            sendToDevice: vi.fn().mockResolvedValue({}),
            getCrypto: () => ({
                getUserDeviceInfo: async ([agent]: string[]) =>
                    new Map([
                        [
                            agent,
                            new Map([
                                ["ONE", {}],
                                ["TWO", {}],
                            ]),
                        ],
                    ]),
                encryptToDeviceMessages: async (
                    type: string,
                    devices: { userId: string; deviceId: string }[],
                    content: StepWatchContent,
                ) => {
                    expect(type).toBe(STEP_WATCH_EVENT);
                    told.push({ ...content, to: devices.map((d) => `${d.userId} ${d.deviceId}`) });
                    return {
                        eventType: "m.room.encrypted",
                        batch: devices.map((d) => ({ ...d, payload: { ciphertext: "…" } })),
                    };
                },
            }),
        } as any);
    }

    function mark(content: object, sender = MAIN): MatrixEvent {
        return mkEvent({
            event: true,
            type: "com.leveragers.features",
            skey: "",
            user: sender,
            room: "!space:chat.example",
            content,
        });
    }

    function join(...members: string[]): void {
        vi.spyOn(room, "getJoinedMembers").mockReturnValue(members.map((userId) => ({ userId })) as any);
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
        told = [];
        marker = mark(ON);
        visibility = "visible";
        vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
        client = makeClient();
        room = new Room(ROOM, client, ME);
        vi.spyOn(room, "loadMembersIfNeeded").mockResolvedValue(true);
        vi.spyOn(room, "hasEncryptionStateEvent").mockReturnValue(true);
        join(ME, AGENT);
        lines = new StepLines(room);
        changed.mockClear();
    });

    afterEach(async () => {
        stop();
        await settle();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** Let what is being encrypted, sent or decrypted finish. */
    async function settle(): Promise<void> {
        await vi.advanceTimersByTimeAsync(0);
        await lines["sending"];
        await lines["receiving"];
    }

    async function watch(): Promise<void> {
        stop = lines.watch(changed);
        await settle();
    }

    /** What our server sends for this update, handed over when the returned function is called. */
    async function seal(
        update: StepLineUpdate,
        {
            sender = AGENT,
            roomId = ROOM,
            sealedFor = roomId,
            key = told.at(-1)!.key,
        }: { sender?: string; roomId?: string; sealedFor?: string; key?: string } = {},
    ): Promise<() => void> {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(sealedFor) },
            await crypto.subtle.importKey("raw", Buffer.from(key, "base64"), "AES-GCM", false, ["encrypt"]),
            new TextEncoder().encode(JSON.stringify(update)),
        );
        const content = { v: 1, room_id: roomId, iv: encodeBase64(iv), data: encodeBase64(new Uint8Array(data)) };
        return () => {
            client.emit(ClientEvent.ReceivedToDeviceMessage, {
                message: { type: STEP_LINE_EVENT, sender, content },
                encryptionInfo: null,
            });
        };
    }

    async function receive(...sent: Parameters<typeof seal>): Promise<void> {
        (await seal(...sent))();
        await settle();
    }

    function message(sender = AGENT, content: object = {}, type = "m.room.encrypted"): void {
        const event = mkEvent({ event: true, type, user: sender, room: ROOM, content });
        room.emit(RoomEvent.Timeline, event, room, false, false, { liveEvent: true } as any);
    }

    describe("saying that this device looks", () => {
        it("finds the agent next to the accounts that hold the messages brought from another app", async () => {
            join(ME, "@camille.tg-1000000001:chat.example", AGENT, "@camille.tg-1000000002:chat.example");
            await watch();
            expect(told).toMatchObject([{ on: true, to: [`${AGENT} ONE`, `${AGENT} TWO`] }]);
        });

        it("tells every device of the agent, encrypted, with a key for this room", async () => {
            await watch();
            expect(told).toEqual([
                {
                    v: 1,
                    room_id: ROOM,
                    device_id: "PHONE",
                    on: true,
                    key: expect.stringMatching(/^.{43}=$/),
                    to: [`${AGENT} ONE`, `${AGENT} TWO`],
                },
            ]);
            const [type, content] = client.sendToDevice.mock.calls[0];
            expect(type).toBe("m.room.encrypted");
            expect([...content.get(AGENT)!.keys()]).toEqual(["ONE", "TWO"]);
            expect(new StepLines(room)["key"]).not.toEqual(lines["key"]);
        });

        it("says it again every 30 s, with the same key", async () => {
            await watch();
            await vi.advanceTimersByTimeAsync(60_000);
            await settle();
            expect(told.map(({ on }) => on)).toEqual([true, true, true]);
            expect(new Set(told.map(({ key }) => key)).size).toBe(1);
        });

        const leaveRoom = (): void => stop();
        const hidePage = (): void => {
            visibility = "hidden";
            document.dispatchEvent(new Event("visibilitychange"));
        };

        it.each([
            ["the room", leaveRoom],
            ["the page", hidePage],
        ])("goes on while %s is off the screen: who comes back finds the sentence of the moment", async (_, leave) => {
            await watch();
            await receive({ n: 1, text: "Je relis le devis" });
            leave();
            expect(lines.getText()).toBe("Je relis le devis");
            await receive({ n: 2, text: "Je compare les prix" });
            await vi.advanceTimersByTimeAsync(60_000);
            await settle();
            expect(lines.getText()).toBe("Je compare les prix");
            expect(told.map(({ on }) => on)).toEqual([true, true, true]);

            visibility = "visible";
            if (leave === leaveRoom) stop = lines.watch(changed);
            else document.dispatchEvent(new Event("visibilitychange"));
            await settle();
            expect(lines.getText()).toBe("Je compare les prix");
            expect(told.map(({ on }) => on)).toEqual([true, true, true, true]);
            // Back for good: what was to stop it no longer does.
            await vi.advanceTimersByTimeAsync(300_000);
            await settle();
            expect(told.every(({ on }) => on)).toBe(true);
        });

        it.each([
            ["the room", leaveRoom],
            ["the page", hidePage],
        ])("says it stops, and forgets the sentence, once %s has been off the screen for 5 min", async (_, leave) => {
            await watch();
            leave();
            await vi.advanceTimersByTimeAsync(299_000);
            await receive({ n: 1, text: "Je relis le devis" });
            await vi.advanceTimersByTimeAsync(1000);
            await settle();
            expect(told.at(-1)!.on).toBe(false);
            expect(lines.getText()).toBeUndefined();
            const before = told.length;
            await vi.advanceTimersByTimeAsync(300_000);
            await settle();
            expect(told).toHaveLength(before);
        });

        it("hides the sentence when the agent answers while the room is off the screen", async () => {
            await watch();
            await receive({ n: 1, text: "Je relis le devis" });
            stop();
            message();
            await settle();
            expect(lines.getText()).toBeUndefined();
        });

        it("goes on after a message that could not leave", async () => {
            client.sendToDevice.mockRejectedValueOnce(new Error("offline"));
            await watch();
            await vi.advanceTimersByTimeAsync(30_000);
            await settle();
            expect(client.sendToDevice).toHaveBeenCalledTimes(2);
        });

        it("follows the switch while the room is on screen", async () => {
            marker = null;
            await watch();
            expect(told).toEqual([]);
            marker = mark(ON);
            client.emit(RoomStateEvent.Events, marker, {} as any, null);
            await settle();
            marker = mark({ ...ON, steps: false });
            client.emit(RoomStateEvent.Events, marker, {} as any, null);
            await settle();
            expect(told.map(({ on }) => on)).toEqual([true, false]);
        });

        it.each([
            ["no Space says anything", () => (marker = null)],
            ["the marker does not mention it", () => (marker = mark({ v: 1, users: [ME] }))],
            ["the marker is about someone else", () => (marker = mark({ ...ON, users: ["@other:chat.example"] }))],
            ["the marker was written by the person", () => (marker = mark(ON, ME))],
            ["the marker was written by another of her agents", () => (marker = mark(ON, AGENT))],
            ["the marker was written by a colleague's agent", () => (marker = mark(ON, "@morgane.main:chat.example"))],
            ["the room is not encrypted", () => vi.mocked(room.hasEncryptionStateEvent).mockReturnValue(false)],
            ["the room has no agent of hers", () => join(ME, "@morgane:chat.example", "@morgane.main:chat.example")],
            ["the agent is on another server", () => join(ME, "@camille.coach:other.example")],
            ["two of her agents are there", () => join(ME, AGENT, MAIN)],
        ])("tells nobody when %s", async (_, given) => {
            given();
            await watch();
            await vi.advanceTimersByTimeAsync(60_000);
            await settle();
            expect(told).toEqual([]);
            expect(client.sendToDevice).not.toHaveBeenCalled();
        });
    });

    describe("the sentence", () => {
        it("shows, changes, and goes when the agent is done", async () => {
            await watch();
            await receive({ n: 1, text: "Je relis le devis" });
            expect(lines.getText()).toBe("Je relis le devis");
            await receive({ n: 2, text: "Je compare les prix" });
            expect(lines.getText()).toBe("Je compare les prix");
            await receive({ n: 3 });
            expect(lines.getText()).toBeUndefined();
            expect(changed).toHaveBeenCalledTimes(3);
        });

        it.each([
            ["comes from another account", { sender: "@morgane:chat.example" }],
            ["comes from another agent of hers", { sender: MAIN }],
            ["is about another room", { roomId: "!other:chat.example" }],
            ["was encrypted for another room", { sealedFor: "!other:chat.example" }],
            ["was encrypted with another key", { key: encodeBase64(new Uint8Array(32)) }],
        ])("is ignored when it %s", async (_, from) => {
            await watch();
            await receive({ n: 1, text: "Je relis le devis" }, from);
            expect(lines.getText()).toBeUndefined();
            // And does not stop the ones that follow.
            await receive({ n: 1, text: "Je compare les prix" });
            expect(lines.getText()).toBe("Je compare les prix");
        });

        it("is forgotten after 90 s without being said again", async () => {
            await watch();
            await receive({ n: 1, text: "Je relis le devis" });
            await vi.advanceTimersByTimeAsync(60_000);
            await receive({ n: 1, text: "Je relis le devis" });
            await vi.advanceTimersByTimeAsync(89_000);
            expect(lines.getText()).toBe("Je relis le devis");
            await vi.advanceTimersByTimeAsync(1000);
            expect(lines.getText()).toBeUndefined();
        });

        it("ignores a late one, and follows a server that restarted", async () => {
            await watch();
            await receive({ n: 1_798_330_000_000, text: "Je relis le devis" });
            await receive({ n: 1_798_329_999_000, text: "J'ouvre le dossier" });
            expect(lines.getText()).toBe("Je relis le devis");

            // It counts from the time it is: larger again, by any amount. It knows this device at its next renewal.
            await receive({ n: 1_798_330_060_000 });
            expect(lines.getText()).toBeUndefined();
            message();
            await vi.advanceTimersByTimeAsync(30_000);
            await settle();
            expect(told.at(-1)!.on).toBe(true);
            await receive({ n: 1_798_330_090_000, text: "Je compare les prix" });
            expect(lines.getText()).toBe("Je compare les prix");
        });
    });

    describe("a message of the agent", () => {
        it("hides the sentence until the next step", async () => {
            await watch();
            await receive({ n: 5, text: "Je relis le devis" });
            message();
            expect(lines.getText()).toBeUndefined();
            // The renewal says the same sentence again.
            await receive({ n: 5, text: "Je relis le devis" });
            expect(lines.getText()).toBeUndefined();
            await receive({ n: 6, text: "Je compare les prix" });
            expect(lines.getText()).toBe("Je compare les prix");
        });

        it("also hides a sentence received just before it and still being decrypted", async () => {
            await watch();
            await receive({ n: 5, text: "Je relis le devis" });
            const arrive = await seal({ n: 6, text: "Je compare les prix" });
            arrive();
            message();
            await settle();
            expect(lines.getText()).toBeUndefined();
            await receive({ n: 7, text: "J'écris le résumé" });
            expect(lines.getText()).toBe("J'écris le résumé");
        });

        it.each([
            ["someone else writes", () => message(ME)],
            ["the agent reacts", () => message(AGENT, {}, "m.reaction")],
            [
                "the agent corrects a message",
                () => message(AGENT, { "m.relates_to": { rel_type: RelationType.Replace, event_id: "$1" } }),
            ],
        ])("is not one when %s: the sentence stays", async (_, happens) => {
            await watch();
            await receive({ n: 5, text: "Je relis le devis" });
            happens();
            await settle();
            expect(lines.getText()).toBe("Je relis le devis");
        });
    });
});
