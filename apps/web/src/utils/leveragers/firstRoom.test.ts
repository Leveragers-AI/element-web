/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, afterEach } from "vitest";
import { type MatrixClient, type Room, KnownMembership } from "matrix-js-sdk/src/matrix";

import dis from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { RoomListStoreV3Event } from "../../stores/room-list-v3/RoomListStoreV3Event";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import DMRoomMap from "../DMRoomMap";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { pickFirstRoom, redirectSpaceHome, viewFirstRoomOrHome } from "./firstRoom";

const SPACE = "!space:example.com";

function fakeRoom(roomId: string, membership: string = KnownMembership.Join, isSpace = false): Room {
    return {
        roomId,
        isSpaceRoom: () => isSpace,
        getMyMembership: () => membership,
        currentState: { getStateEvents: () => null },
    } as unknown as Room;
}

const inSpace = (ids: string[]) => (_space: string, roomId: string) => ids.includes(roomId);

describe("pickFirstRoom", () => {
    it("takes the first room of the space in list order, skipping rooms of other spaces", () => {
        const rooms = [fakeRoom("!other"), fakeRoom("!general"), fakeRoom("!second")];
        const picked = pickFirstRoom(rooms, SPACE, {
            isInSpace: inSpace(["!general", "!second"]),
            isDm: () => false,
        });
        expect(picked?.roomId).toBe("!general");
    });

    it("skips the private chat with the agent when the space has another room", () => {
        const rooms = [fakeRoom("!agent-dm"), fakeRoom("!general")];
        const picked = pickFirstRoom(rooms, SPACE, {
            isInSpace: inSpace(["!agent-dm", "!general"]),
            isDm: (id) => id === "!agent-dm",
        });
        expect(picked?.roomId).toBe("!general");
    });

    it("opens the private chat when it is the only room", () => {
        const picked = pickFirstRoom([fakeRoom("!agent-dm")], SPACE, {
            isInSpace: () => true,
            isDm: () => true,
        });
        expect(picked?.roomId).toBe("!agent-dm");
    });

    it("prefers a joined room to an invite, and never picks a space", () => {
        const rooms = [
            fakeRoom("!sub-space", KnownMembership.Join, true),
            fakeRoom("!invite", KnownMembership.Invite),
            fakeRoom("!joined"),
        ];
        const picked = pickFirstRoom(rooms, SPACE, { isInSpace: () => true, isDm: () => false });
        expect(picked?.roomId).toBe("!joined");
    });

    it("returns nothing for an empty space", () => {
        expect(pickFirstRoom([fakeRoom("!elsewhere")], SPACE, { isInSpace: () => false, isDm: () => false })).toBe(
            undefined,
        );
    });
});

describe("viewFirstRoomOrHome", () => {
    let setActiveSpace: ReturnType<typeof vi.spyOn>;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function setUp({ spaces, rooms, loading = false }: { spaces: string[]; rooms: Room[]; loading?: boolean }) {
        const store = SDKContextClass.instance.roomListStore;
        vi.spyOn(store, "isLoadingRooms", "get").mockReturnValue(loading);
        vi.spyOn(store, "getSortedRooms").mockReturnValue(rooms);
        const spaceStore = SDKContextClass.instance.spaceStore;
        vi.spyOn(spaceStore, "spacePanelSpaces", "get").mockReturnValue(spaces.map((id) => fakeRoom(id)));
        vi.spyOn(spaceStore, "isRoomInSpace").mockReturnValue(true);
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({ getUserIdForRoomId: () => undefined } as unknown as DMRoomMap);
        vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(null);
        setActiveSpace = vi.spyOn(spaceStore, "setActiveSpace").mockImplementation(() => {});
        return vi.spyOn(dis, "dispatch").mockImplementation(() => {});
    }

    it("opens the first room of the first space", async () => {
        const dispatch = setUp({ spaces: [SPACE], rooms: [fakeRoom("!general")] });
        await viewFirstRoomOrHome();
        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: "!general" }),
        );
    });

    it("selects the space before opening the room, so a private chat does not leave Element's Home selected", async () => {
        const dispatch = setUp({ spaces: [SPACE], rooms: [fakeRoom("!agent-dm")] });
        await viewFirstRoomOrHome();
        expect(setActiveSpace).toHaveBeenCalledWith(SPACE, false);
        expect(setActiveSpace.mock.invocationCallOrder[0]).toBeLessThan(dispatch.mock.invocationCallOrder[0]);
    });

    it("waits for the room list to load", async () => {
        const dispatch = setUp({ spaces: [SPACE], rooms: [fakeRoom("!general")], loading: true });
        const done = viewFirstRoomOrHome();
        await Promise.resolve();
        expect(dispatch).not.toHaveBeenCalled();
        SDKContextClass.instance.roomListStore.emit(RoomListStoreV3Event.ListsLoaded);
        await done;
        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: "!general" }),
        );
    });

    it("shows the home page, as before, without any space", async () => {
        const dispatch = setUp({ spaces: [], rooms: [fakeRoom("!general")] });
        await viewFirstRoomOrHome();
        expect(dispatch).toHaveBeenCalledWith({ action: Action.ViewHomePage });
        expect(setActiveSpace).not.toHaveBeenCalled();
    });

    it("leaves alone a room the person opened meanwhile", async () => {
        const dispatch = setUp({ spaces: [SPACE], rooms: [fakeRoom("!general")] });
        vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue("!clicked");
        await viewFirstRoomOrHome();
        expect(dispatch).not.toHaveBeenCalled();
    });
});

describe("redirectSpaceHome", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function setUp(target: Room | null, rooms: Room[]) {
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue({ getRoom: () => target } as unknown as MatrixClient);
        const store = SDKContextClass.instance.roomListStore;
        vi.spyOn(store, "isLoadingRooms", "get").mockReturnValue(false);
        vi.spyOn(store, "getSortedRooms").mockReturnValue(rooms);
        const spaceStore = SDKContextClass.instance.spaceStore;
        vi.spyOn(spaceStore, "isRoomInSpace").mockReturnValue(true);
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({ getUserIdForRoomId: () => undefined } as unknown as DMRoomMap);
        const setActiveSpace = vi.spyOn(spaceStore, "setActiveSpace").mockImplementation(() => {});
        const dispatch = vi.spyOn(dis, "dispatch").mockImplementation(() => {});
        return { setActiveSpace, dispatch, viewSpace: vi.fn() };
    }

    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const viewSpaceHome = { action: Action.ViewRoom, room_id: SPACE, metricsTrigger: undefined } as const;

    it("opens the first room of a joined space instead of its home page", async () => {
        const space = fakeRoom(SPACE, KnownMembership.Join, true);
        const { setActiveSpace, dispatch, viewSpace } = setUp(space, [fakeRoom("!general")]);
        expect(redirectSpaceHome(viewSpaceHome, viewSpace)).toBe(true);
        await flush();
        expect(setActiveSpace).toHaveBeenCalledWith(SPACE, false);
        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: "!general" }),
        );
        expect(viewSpace).not.toHaveBeenCalled();
    });

    it("opens the first session shown in a Dev Space, not one filed away", async () => {
        const withState = (room: Room, type: string, content: object): Room =>
            Object.assign(room, {
                currentState: { getStateEvents: (t: string) => (t === type ? { getContent: () => content } : null) },
            });
        const session = (id: string, status: string): Room =>
            withState(fakeRoom(id), "com.leveragers.session", { status });
        const space = withState(fakeRoom(SPACE, KnownMembership.Join, true), "com.leveragers.dev_space", { v: 1 });
        const { dispatch, viewSpace } = setUp(space, [
            session("!settled", "settled"),
            session("!working", "working"),
            session("!done", "done"),
        ]);
        expect(redirectSpaceHome(viewSpaceHome, viewSpace)).toBe(true);
        await flush();
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ action: Action.ViewRoom, room_id: "!done" }));
    });

    it("keeps the page of a space the person is only invited to", () => {
        const { dispatch, viewSpace } = setUp(fakeRoom(SPACE, KnownMembership.Invite, true), [fakeRoom("!general")]);
        expect(redirectSpaceHome(viewSpaceHome, viewSpace)).toBe(false);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("keeps the developer-mode timeline of a space", () => {
        const { viewSpace } = setUp(fakeRoom(SPACE, KnownMembership.Join, true), [fakeRoom("!general")]);
        expect(redirectSpaceHome({ ...viewSpaceHome, forceTimeline: true }, viewSpace)).toBe(false);
    });

    it("leaves an ordinary room alone", () => {
        const { viewSpace } = setUp(fakeRoom("!general"), []);
        expect(redirectSpaceHome({ ...viewSpaceHome, room_id: "!general" }, viewSpace)).toBe(false);
    });

    it("shows the page as before when the space has no room", async () => {
        const { dispatch, viewSpace } = setUp(fakeRoom(SPACE, KnownMembership.Join, true), []);
        expect(redirectSpaceHome(viewSpaceHome, viewSpace)).toBe(true);
        await flush();
        expect(viewSpace).toHaveBeenCalled();
        expect(dispatch).not.toHaveBeenCalled();
    });
});
