/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    ClientEvent,
    EventStatus,
    MatrixError,
    RoomEvent,
    RoomStateEvent,
    SyncState,
    type MatrixClient,
    type MatrixEvent,
} from "matrix-js-sdk/src/matrix";

import { Action } from "../../dispatcher/actions";
import type SdkConfigModule from "../../SdkConfig";
import type dispatcher from "../../dispatcher/dispatcher";
import type * as Monitoring from "./clientMonitoring";
import { rememberEmail } from "./frontDoor";

const ME = "@camille:chat.example";
const sentry = {
    startSentry: vi.fn(),
    stopSentry: vi.fn().mockResolvedValue(undefined),
    captureError: vi.fn(),
};
vi.mock("./clientMonitoringSentry", () => sentry);

const SETTINGS = {
    dsn: "https://k@sentry.example/1",
    environment: "test",
    replay_session_sample_rate: 0.5,
    replay_error_sample_rate: 1,
    traces_sample_rate: 0.2,
};

function marker(content: unknown, sender = "@camille.main:chat.example"): MatrixEvent {
    return {
        getType: () => "com.leveragers.features",
        getStateKey: () => "",
        getContent: () => content,
        getSender: () => sender,
    } as MatrixEvent;
}

function space(content?: unknown, sender?: string): any {
    return {
        isSpaceRoom: () => true,
        getMyMembership: () => "join",
        currentState: { getStateEvents: () => (content === undefined ? null : marker(content, sender)) },
    };
}

type FakeClient = MatrixClient & EventEmitter & { rooms: unknown[] };

function fakeClient(...rooms: unknown[]): FakeClient {
    return Object.assign(new EventEmitter(), {
        rooms,
        getRooms() {
            return this.rooms;
        },
        getUserId: () => ME,
        getSafeUserId: () => ME,
        getDomain: () => "chat.example",
        getUser: () => ({ rawDisplayName: "Camille Durand" }),
        getAccessToken: () => "live-token",
        getRefreshToken: () => "live-refresh",
    }) as unknown as FakeClient;
}

const ON = { v: 1, users: [ME], voice: false, monitoring: true };

describe("client monitoring", () => {
    let monitoring: typeof Monitoring;
    let SdkConfig: typeof SdkConfigModule;
    let dis: typeof dispatcher;

    beforeEach(async () => {
        vi.useFakeTimers();
        // A page starts Sentry once: each test is a new page.
        vi.resetModules();
        ({ default: SdkConfig } = await import("../../SdkConfig"));
        ({ default: dis } = await import("../../dispatcher/dispatcher"));
        monitoring = await import("./clientMonitoring");
        SdkConfig.put({ sentry: { leveragers: SETTINGS } });
    });

    afterEach(() => {
        dis.fire(Action.OnLoggedOut, true);
        vi.useRealTimers();
        vi.clearAllMocks();
        SdkConfig.reset();
    });

    async function ready(client: FakeClient): Promise<void> {
        monitoring.watchClient(client);
        client.emit(ClientEvent.Sync, SyncState.Prepared, null);
        await vi.runAllTimersAsync();
        await vi.dynamicImportSettled();
    }

    describe("who it is on for", () => {
        it("a person whose Space says so", async () => {
            await ready(fakeClient(space(), space(ON)));
            expect(sentry.startSentry).toHaveBeenCalledOnce();
        });

        it.each([
            ["no Space says anything", [space()]],
            ["the Space says no", [space({ ...ON, monitoring: false })]],
            ["the Space is about someone else", [space({ ...ON, users: ["@other:chat.example"] })]],
            ["another version of the marker", [space({ ...ON, v: 2 })]],
            ["the person has no Space", []],
            ["an ordinary room says so", [{ ...space(ON), isSpaceRoom: () => false }]],
            ["an invitation says so", [{ ...space(ON), getMyMembership: () => "invite" }]],
        ])("nobody when %s: the library is not loaded", async (_, rooms) => {
            await ready(fakeClient(...rooms));
            expect(sentry.startSentry).not.toHaveBeenCalled();
        });

        // Whoever may write in a Space the person joined must not be able to turn it on for her.
        it.each([
            ["the person herself", ME],
            ["a colleague", "@morgane:chat.example"],
            ["a colleague's main agent", "@morgane.main:chat.example"],
            ["another agent of hers", "@camille.coach:chat.example"],
            ["an agent of the same name on another server", "@camille.main:other.example"],
            ["an account that only looks like it", "@camille.main.main:chat.example"],
        ])("nobody when it was written by %s", async (_, sender) => {
            await ready(fakeClient(space(ON, sender)));
            expect(sentry.startSentry).not.toHaveBeenCalled();
        });

        it("a person whose main agent bears the first part of her name, as the oldest do", async () => {
            const me = "@camille.durand:chat.example";
            const client = Object.assign(fakeClient(space({ ...ON, users: [me] })), { getSafeUserId: () => me });
            await ready(client);
            expect(sentry.startSentry).toHaveBeenCalledOnce();
        });

        it("nobody without a DSN", async () => {
            SdkConfig.put({ sentry: { leveragers: { ...SETTINGS, dsn: undefined } } });
            await ready(fakeClient(space(ON)));
            expect(sentry.startSentry).not.toHaveBeenCalled();
        });

        it("waits for the first sync and for the page to be free", async () => {
            const client = fakeClient(space(ON));
            monitoring.watchClient(client);
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).not.toHaveBeenCalled();
            client.emit(ClientEvent.Sync, SyncState.Prepared, null);
            await vi.advanceTimersByTimeAsync(1000);
            expect(sentry.startSentry).not.toHaveBeenCalled();
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).toHaveBeenCalledOnce();
        });

        it("waits for the server: the copy kept by the browser may say what was true yesterday", async () => {
            const client = fakeClient(space(ON));
            monitoring.watchClient(client);
            client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true });
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).not.toHaveBeenCalled();
            client.rooms = [space({ ...ON, monitoring: false })];
            client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared, {});
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).not.toHaveBeenCalled();
        });

        it("starts at the first answer of the server when the browser had a copy", async () => {
            const client = fakeClient(space(ON));
            monitoring.watchClient(client);
            client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true });
            client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared, {});
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).toHaveBeenCalledOnce();
        });

        it("nobody when it is switched off while the library loads", async () => {
            const client = fakeClient(space(ON));
            monitoring.watchClient(client);
            client.emit(ClientEvent.Sync, SyncState.Prepared, null);
            // The page is free: the library is asked for, and not there yet.
            vi.advanceTimersByTime(20_000);
            client.rooms = [space({ ...ON, monitoring: false })];
            client.emit(RoomStateEvent.Events, marker({}));
            await vi.runAllTimersAsync();
            await vi.dynamicImportSettled();
            expect(sentry.startSentry).not.toHaveBeenCalled();
            expect(monitoring.isMonitoring()).toBe(false);
        });

        it("follows the Space while the app is open", async () => {
            const client = fakeClient(space());
            await ready(client);
            client.rooms = [space(ON)];
            client.emit(RoomStateEvent.Events, marker(ON));
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).toHaveBeenCalledOnce();
            client.rooms = [space({ ...ON, monitoring: false })];
            client.emit(RoomStateEvent.Events, marker({}));
            await vi.runAllTimersAsync();
            // What was waiting is not sent: she no longer agrees.
            expect(sentry.stopSentry).toHaveBeenCalledExactlyOnceWith({ sendLast: false });
        });
    });

    it("gives the account, the rates and the live secrets of the session", async () => {
        rememberEmail("camille@example.com");
        await ready(fakeClient(space(ON)));
        const options = sentry.startSentry.mock.lastCall![0];
        expect(options).toMatchObject({
            dsn: "https://k@sentry.example/1",
            settings: SETTINGS,
            user: { id: ME, name: "Camille Durand", email: "camille@example.com" },
            server: "chat.example",
        });
        expect(options.liveSecrets()).toEqual(["live-token", "live-refresh"]);
    });

    it("a username typed at sign-in is not given as an email", async () => {
        rememberEmail("camille");
        await ready(fakeClient(space(ON)));
        expect(sentry.startSentry.mock.lastCall![0].user).not.toHaveProperty("email");
    });

    it("stops at sign-out, and stays stopped", async () => {
        const client = fakeClient(space(ON));
        await ready(client);
        dis.fire(Action.OnLoggedOut, true);
        expect(sentry.stopSentry).toHaveBeenCalledExactlyOnceWith({ sendLast: true });
        client.emit(RoomStateEvent.Events, marker(ON));
        await vi.runAllTimersAsync();
        expect(sentry.startSentry).toHaveBeenCalledOnce();
    });

    it("does not follow the next account on the same page", async () => {
        await ready(fakeClient(space(ON)));
        dis.fire(Action.OnLoggedOut, true);
        await ready(fakeClient(space(ON)));
        expect(sentry.startSentry).toHaveBeenCalledOnce();
        expect(monitoring.isMonitoring()).toBe(false);
    });

    it("a library that does not load shows nothing", async () => {
        sentry.startSentry.mockImplementationOnce(() => {
            throw new Error("blocked");
        });
        const errors = vi.spyOn(console, "error");
        await ready(fakeClient(space(ON)));
        monitoring.reportError(new Error("later"));
        expect(sentry.captureError).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
    });

    describe("errors before the library", () => {
        const early = (error: unknown): void => {
            window.dispatchEvent(new ErrorEvent("error", { error }));
        };

        it("are given once it is there", async () => {
            monitoring.keepEarlyErrors();
            const error = new Error("at start");
            early(error);
            await ready(fakeClient(space(ON)));
            expect(sentry.captureError).toHaveBeenCalledWith(error, expect.objectContaining({ handled: false }));
        });

        it("are forgotten when it is off", async () => {
            monitoring.keepEarlyErrors();
            early(new Error("at start"));
            const client = fakeClient(space());
            await ready(client);
            client.rooms = [space(ON)];
            client.emit(RoomStateEvent.Events, marker(ON));
            await vi.runAllTimersAsync();
            expect(sentry.startSentry).toHaveBeenCalledOnce();
            expect(sentry.captureError).not.toHaveBeenCalled();
        });

        it("are at most 20, kept in memory only", async () => {
            monitoring.keepEarlyErrors();
            for (let i = 0; i < 50; i++) early(new Error(`${i}`));
            await ready(fakeClient(space(ON)));
            expect(sentry.captureError).toHaveBeenCalledTimes(20);
        });
    });

    describe("sending", () => {
        const failed = (error: Error): MatrixEvent =>
            ({
                status: EventStatus.NOT_SENT,
                error,
                getType: () => "m.room.message",
                getRoomId: () => "!room:chat.example",
            }) as unknown as MatrixEvent;

        it("a message that was not sent is reported with its Matrix error code", async () => {
            const client = fakeClient(space(ON));
            await ready(client);
            const error = new MatrixError({ errcode: "M_FORBIDDEN", error: "no" }, 403);
            client.emit(RoomEvent.LocalEchoUpdated, failed(error), { name: "Projet Atlas" });
            expect(sentry.captureError).toHaveBeenCalledWith(error, {
                handled: true,
                fingerprint: ["send-failed", "M_FORBIDDEN", "403"],
                tags: { failure: "send", errcode: "M_FORBIDDEN", http_status: "403", event_type: "m.room.message" },
                extra: { room_id: "!room:chat.example", room_name: "Projet Atlas" },
            });
        });

        it("a message on its way is not", async () => {
            const client = fakeClient(space(ON));
            await ready(client);
            client.emit(RoomEvent.LocalEchoUpdated, { status: EventStatus.SENT } as MatrixEvent, {});
            expect(sentry.captureError).not.toHaveBeenCalled();
        });

        it("a file that was not sent is reported", async () => {
            await ready(fakeClient(space(ON)));
            const error = new MatrixError({ errcode: "M_TOO_LARGE" }, 413);
            dis.dispatch({ action: Action.UploadFailed, upload: { roomId: "!room:chat.example" } as any, error }, true);
            expect(sentry.captureError).toHaveBeenCalledWith(
                error,
                expect.objectContaining({
                    tags: { failure: "upload", errcode: "M_TOO_LARGE", http_status: "413" },
                }),
            );
        });
    });

    it("an error shown to the person instead of a component is reported", async () => {
        await ready(fakeClient(space(ON)));
        const error = new Error("render");
        monitoring.reportError(error, { componentStack: "\n    at Foo" });
        expect(sentry.captureError).toHaveBeenCalledWith(error, {
            handled: true,
            extra: { componentStack: "\n    at Foo" },
        });
    });

    it("without our settings, nothing changes", () => {
        SdkConfig.put({ sentry: { dsn: "https://k@sentry.example/1", environment: "test" } });
        expect(monitoring.monitoringSettings()).toBeUndefined();
    });
});
