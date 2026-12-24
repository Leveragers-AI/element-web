/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { EventType, JoinRule, type MatrixClient, type Room, RoomEvent, RoomType } from "matrix-js-sdk/src/matrix";
import { createTestClient, mkEvent, mkRoom, mkSpace, mockStateEventImplementation, TestSDKContext } from "test-utils";

import { RoomListHeaderViewModel } from "./RoomListHeaderViewModel";
import { MetaSpace, UPDATE_HOME_BEHAVIOUR, UPDATE_SELECTED_SPACE } from "../../stores/spaces";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import SettingsStore from "../../settings/SettingsStore";
import { SortingAlgorithm } from "../../stores/room-list-v3/skip-list/sorters";
import {
    shouldShowSpaceSettings,
    showCreateNewRoom,
    showSpaceInvite,
    showSpacePreferences,
    showSpaceSettings,
} from "../../utils/space";
import { createRoom, hasCreateRoomRights } from "./utils";
import { shouldShowComponent } from "../../customisations/helpers/UIComponents";
import { UIComponent } from "../../settings/UIFeature";
import PosthogTrackers from "../../PosthogTrackers";
import { ReleaseAnnouncementStore } from "../../stores/ReleaseAnnouncementStore";
import Modal from "../../Modal";
import ErrorDialog from "../../components/views/dialogs/ErrorDialog";
import { DEV_LAUNCHER_STATE_EVENT, DEV_SPACE_STATE_EVENT, openDevSession } from "../../leveragers/devSessions";

vi.mock("../../PosthogTrackers", () => ({
    default: {
        trackInteraction: vi.fn(),
        trackSectionCreation: vi.fn(),
        trackCollapseOrExpandSection: vi.fn(),
    },
}));

vi.mock("../../utils/space", () => ({
    shouldShowSpaceSettings: vi.fn(),
    showCreateNewRoom: vi.fn(),
    showSpaceInvite: vi.fn(),
    showSpacePreferences: vi.fn(),
    showSpaceSettings: vi.fn(),
}));

vi.mock("../../customisations/helpers/UIComponents", () => ({
    shouldShowComponent: vi.fn().mockReturnValue(true),
}));

vi.mock("./utils", () => ({
    createRoom: vi.fn(),
    hasCreateRoomRights: vi.fn(),
}));

vi.mock("../../leveragers/devSessions", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../leveragers/devSessions")>()),
    openDevSession: vi.fn(),
}));

describe("RoomListHeaderViewModel", () => {
    let matrixClient: MatrixClient;
    let mockSpace: Room;
    let vm: RoomListHeaderViewModel;
    let sdkContext: TestSDKContext;

    beforeEach(() => {
        matrixClient = createTestClient();
        sdkContext = new TestSDKContext();
        sdkContext._client = matrixClient;

        mockSpace = mkSpace(matrixClient, "!space:server");

        vi.mocked(hasCreateRoomRights).mockReturnValue(true);
        vi.mocked(shouldShowComponent).mockReturnValue(true);
        vi.mocked(shouldShowSpaceSettings).mockReturnValue(true);

        vi.spyOn(ReleaseAnnouncementStore.instance, "getReleaseAnnouncement").mockReturnValue(null);
        vi.spyOn(ReleaseAnnouncementStore.instance, "nextReleaseAnnouncement").mockResolvedValue(undefined);

        vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
            if (settingName === "RoomList.preferredSorting") return SortingAlgorithm.Recency;
            if (settingName === "feature_video_rooms") return true;
            if (settingName === "feature_element_call_video_rooms") return true;
            if (settingName === "RoomList.OrderedCustomSections") return [];
            return false;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vm.dispose();
    });

    describe("snapshot", () => {
        it("should compute snapshot for Home space", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(MetaSpace.Home);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            const snapshot = vm.getSnapshot();
            expect(snapshot.title).toBe("Home");
            expect(snapshot.displaySpaceMenu).toBe(false);
            expect(snapshot.canStartChat).toBe(true);
            expect(snapshot.canCreateRoom).toBe(true);
            expect(snapshot.canCreateVideoRoom).toBe(true);
            // Leveragers: nothing is created outside a space, so no "+" on the Home
            expect(snapshot.hideComposeMenu).toBe(true);
            expect(snapshot.activeSortOption).toBe("recent");
        });

        it("should not allow starting a chat when DM creation is hidden", () => {
            vi.mocked(shouldShowComponent).mockReturnValue(false);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(vm.getSnapshot().canStartChat).toBe(false);
            expect(shouldShowComponent).toHaveBeenCalledWith(UIComponent.CreateDM);
        });

        it("should compute snapshot for active space", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            const snapshot = vm.getSnapshot();
            expect(snapshot.title).toBe(mockSpace.roomId);
            expect(snapshot.hideComposeMenu).toBe(false);
        });

        it("should hide video room option when feature is disabled", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "feature_video_rooms") return false;
                return false;
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().canCreateVideoRoom).toBe(false);
        });

        it("should show alphabetical sort option when RoomList.preferredSorting is Alphabetic", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "RoomList.preferredSorting") return SortingAlgorithm.Alphabetic;
                return false;
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().activeSortOption).toBe("alphabetical");
        });

        it("should show invite option when space is public", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);
            vi.spyOn(mockSpace, "getJoinRule").mockReturnValue(JoinRule.Public);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().canInviteInSpace).toBe(true);
        });

        it("should hide invite option when user cannot invite", () => {
            vi.mocked(mockSpace.canInvite).mockReturnValue(false);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().canInviteInSpace).toBe(false);
        });

        it("should hide space settings when user cannot access them", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.mocked(shouldShowSpaceSettings).mockReturnValue(false);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().canAccessSpaceSettings).toBe(false);
        });

        it("should show message preview when RoomList.showMessagePreview is enabled", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "RoomList.showMessagePreview") return true;
                return false;
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().isMessagePreviewEnabled).toBe(true);
        });

        it("should set areSectionsEnabled to true when RoomList.showSections is enabled", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "RoomList.showSections") return true;
                return false;
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().areSectionsEnabled).toBe(true);
        });

        it("should update areSectionsEnabled when RoomList.showSections setting changes", () => {
            let watchCallback: () => void = () => {};
            vi.spyOn(SettingsStore, "watchSetting").mockImplementation((settingName, _roomId, callback) => {
                if (settingName === "RoomList.showSections") watchCallback = callback as () => void;
                return "watcher-id";
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().areSectionsEnabled).toBe(false);

            // Enable sections
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "RoomList.showSections") return true;
                return false;
            });
            watchCallback();

            expect(vm.getSnapshot().areSectionsEnabled).toBe(true);
        });

        it("should set displaySectionReleaseAnnouncement to true when sections feature is enabled and announcement is active", () => {
            vi.spyOn(ReleaseAnnouncementStore.instance, "getReleaseAnnouncement").mockReturnValue("room_list_section");

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().displaySectionReleaseAnnouncement).toBe(true);
        });
    });

    describe("Dev Space (Leveragers)", () => {
        const DEV_SPACE_ID = "!dev:server";
        const LAUNCHER_ID = "!launcher:server";
        let devSpace: Room;
        let launcher: Room;

        /** Gives the room the given state events, by type and state key. */
        const setState = (room: Room, events: Array<{ type: string; stateKey: string; content: object }>): void => {
            vi.mocked(room.currentState.getStateEvents).mockImplementation(
                mockStateEventImplementation(
                    events.map(({ type, stateKey, content }) =>
                        mkEvent({ event: true, type, skey: stateKey, content, user: "@dev:server", room: room.roomId }),
                    ),
                ),
            );
        };

        const createViewModel = (): RoomListHeaderViewModel =>
            new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

        beforeEach(() => {
            vi.mocked(openDevSession).mockReset();
            devSpace = mkSpace(matrixClient, DEV_SPACE_ID);
            setState(devSpace, [
                { type: DEV_SPACE_STATE_EVENT, stateKey: "", content: {} },
                { type: EventType.SpaceChild, stateKey: LAUNCHER_ID, content: { via: ["server"] } },
            ]);
            launcher = mkRoom(matrixClient, LAUNCHER_ID);
            setState(launcher, [{ type: DEV_LAUNCHER_STATE_EVENT, stateKey: "", content: {} }]);
            vi.mocked(matrixClient.getRooms).mockReturnValue([launcher]);
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(DEV_SPACE_ID);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(devSpace);
        });

        it("shows the New session button in a Dev Space with a launcher", () => {
            vm = createViewModel();
            expect(vm.getSnapshot().canCreateDevSession).toBe(true);
        });

        it("hides the sort order in a Dev Space only, whose sessions are always sorted by activity", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((name) => name === "RoomList.showSections");
            vm = createViewModel();
            expect(vm.getSnapshot().hideSortOptions).toBe(true);

            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);
            sdkContext.spaceStore.emit(UPDATE_SELECTED_SPACE);
            expect(vm.getSnapshot().hideSortOptions).toBe(false);
        });

        it("keeps the sort order in a Dev Space shown without sections", () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue(false);
            vm = createViewModel();
            expect(vm.getSnapshot().hideSortOptions).toBe(false);
        });

        it("shows no button in a Dev Space without a launcher", () => {
            vi.mocked(matrixClient.getRooms).mockReturnValue([]);
            vm = createViewModel();
            expect(vm.getSnapshot().canCreateDevSession).toBe(false);
        });

        it("shows no button in an ordinary space, nor in Home", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);
            vm = createViewModel();
            expect(vm.getSnapshot().canCreateDevSession).toBe(false);

            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(MetaSpace.Home);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);
            sdkContext.spaceStore.emit(UPDATE_SELECTED_SPACE);
            expect(vm.getSnapshot().canCreateDevSession).toBe(false);
        });

        it("shows the button once the Dev Space is selected", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(MetaSpace.Home);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);
            vm = createViewModel();

            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(DEV_SPACE_ID);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(devSpace);
            sdkContext.spaceStore.emit(UPDATE_SELECTED_SPACE);

            expect(vm.getSnapshot().canCreateDevSession).toBe(true);
        });

        it("opens a session through the launcher, then shows the room Pool created", async () => {
            let answer: (roomId: string) => void = () => {};
            vi.mocked(openDevSession).mockReturnValue(new Promise((resolve) => (answer = resolve)));
            const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch");
            vm = createViewModel();

            const creating = vm.createDevSession();
            expect(openDevSession).toHaveBeenCalledWith(matrixClient, LAUNCHER_ID);
            expect(vm.getSnapshot().isCreatingDevSession).toBe(true);

            answer("!session:server");
            await creating;

            expect(dispatchSpy).toHaveBeenCalledWith({
                action: Action.ViewRoom,
                room_id: "!session:server",
                metricsTrigger: "RoomList",
            });
            expect(vm.getSnapshot().isCreatingDevSession).toBe(false);
        });

        it("ignores a second click while a session is opening", async () => {
            let answer: (roomId: string) => void = () => {};
            vi.mocked(openDevSession).mockReturnValue(new Promise((resolve) => (answer = resolve)));
            vm = createViewModel();

            const creating = vm.createDevSession();
            await vm.createDevSession();
            answer("!session:server");
            await creating;

            expect(openDevSession).toHaveBeenCalledTimes(1);
        });

        it("shows the reason in an error dialog when the session cannot be opened", async () => {
            vi.mocked(openDevSession).mockRejectedValue(new Error("No answer after 60 seconds."));
            const dialogSpy = vi.spyOn(Modal, "createDialog").mockReturnValue({ close: vi.fn() } as any);
            const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch");
            vm = createViewModel();

            await vm.createDevSession();

            expect(dialogSpy).toHaveBeenCalledWith(ErrorDialog, {
                title: "Couldn't open a new session",
                description: "No answer after 60 seconds.",
            });
            expect(dispatchSpy).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.ViewRoom }));
            expect(vm.getSnapshot().isCreatingDevSession).toBe(false);
        });
    });

    describe("event listeners", () => {
        it.each([UPDATE_SELECTED_SPACE, UPDATE_HOME_BEHAVIOUR])(
            "should update snapshot when %s event is emitted",
            (event) => {
                vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(MetaSpace.Home);
                vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);

                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
                vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);
                sdkContext.spaceStore.emit(event);

                expect(vm.getSnapshot().title).toBe(mockSpace.roomId);
            },
        );

        it("should update snapshot when space name changes", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            mockSpace.name = "new name";
            mockSpace.emit(RoomEvent.Name, mockSpace);

            expect(vm.getSnapshot().title).toBe("new name");
        });
    });

    describe("actions", () => {
        beforeEach(() => {
            vi.spyOn(sdkContext.spaceStore, "activeSpace", "get").mockReturnValue(mockSpace.roomId);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(mockSpace);
        });

        it("should fire CreateChat action when createChatRoom is called", () => {
            const fireSpy = vi.spyOn(defaultDispatcher, "fire");
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            vm.createChatRoom(new Event("click"));
            expect(fireSpy).toHaveBeenCalledWith(Action.CreateChat);
        });

        it("should call createRoom with active space when in a space", () => {
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.createRoom(new Event("click"));

            expect(createRoom).toHaveBeenCalledWith(mockSpace);
        });

        it("should show create video room dialog for space when createVideoRoom is called", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "feature_element_call_video_rooms") return false;
                return false;
            });

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.createVideoRoom();
            expect(showCreateNewRoom).toHaveBeenCalledWith(mockSpace, RoomType.ElementVideo);
        });

        it("should use UnstableCall type when element_call_video_rooms is enabled", () => {
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);

            const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch");
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.createVideoRoom();

            expect(dispatchSpy).toHaveBeenCalledWith({
                action: Action.CreateRoom,
                type: RoomType.UnstableCall,
            });
        });

        it("should dispatch ViewRoom action when openSpaceHome is called", () => {
            const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch");
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.openSpaceHome();

            expect(dispatchSpy).toHaveBeenCalledWith({
                action: Action.ViewRoom,
                room_id: "!space:server",
                metricsTrigger: undefined,
            });
        });

        it("should show space invite dialog when inviteInSpace is called", () => {
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.inviteInSpace();

            expect(showSpaceInvite).toHaveBeenCalledWith(mockSpace);
        });

        it("should show space preferences dialog when openSpacePreferences is called", () => {
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.openSpacePreferences();

            expect(showSpacePreferences).toHaveBeenCalledWith(mockSpace);
        });

        it("should show space settings dialog when openSpaceSettings is called", () => {
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.openSpaceSettings();

            expect(showSpaceSettings).toHaveBeenCalledWith(mockSpace);
        });

        it.each([
            ["recent" as const, SortingAlgorithm.Recency],
            ["alphabetical" as const, SortingAlgorithm.Alphabetic],
            ["unread-first" as const, SortingAlgorithm.Unread],
        ])("should resort when sort is called with '%s'", (option, expectedAlgorithm) => {
            const resortSpy = vi.spyOn(sdkContext.roomListStore, "resort").mockImplementation(vi.fn());
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.sort(option);
            expect(resortSpy).toHaveBeenCalledWith(expectedAlgorithm);
        });

        it("should track analytics on resort", () => {
            vi.spyOn(sdkContext.roomListStore, "activeSortAlgorithm", "get").mockReturnValue(
                SortingAlgorithm.Alphabetic,
            );
            PosthogTrackers.trackRoomListSortingAlgorithmChange = vi.fn();

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vi.spyOn(sdkContext.roomListStore, "resort").mockImplementation(vi.fn());
            vm.sort("unread-first");

            expect(PosthogTrackers.trackRoomListSortingAlgorithmChange).toHaveBeenCalledWith(
                SortingAlgorithm.Alphabetic,
                SortingAlgorithm.Unread,
            );
        });

        it("should call createSection on RoomListStoreV3 when createSection is called", () => {
            const createSectionSpy = vi
                .spyOn(sdkContext.roomListStore, "createSection")
                .mockResolvedValue("element.io.section.work");
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            vm.createSection();
            expect(createSectionSpy).toHaveBeenCalled();
        });

        describe("collapseOrExpandSections", () => {
            it("should dispatch RoomListCollapseAllSections when collapseSections is not 'expand'", () => {
                const fireSpy = vi.spyOn(defaultDispatcher, "fire");
                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                vm.collapseOrExpandSections();

                expect(fireSpy).toHaveBeenCalledWith(Action.RoomListCollapseAllSections);
            });

            it("should dispatch RoomListExpandAllSections when collapseSections is 'expand'", () => {
                const fireSpy = vi.spyOn(defaultDispatcher, "fire");
                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Drive the VM into the "expand" state by simulating all sections collapsed
                defaultDispatcher.dispatch(
                    {
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "collapse",
                    },
                    true,
                );
                expect(vm.getSnapshot().collapseSections).toBe("expand");
                vm.collapseOrExpandSections();

                expect(fireSpy).toHaveBeenCalledWith(Action.RoomListExpandAllSections);
            });
        });

        describe("RoomListSectionsCollapseStateChanged handling", () => {
            it("should set collapseSections to 'expand' when collapseSections is collapse", () => {
                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                defaultDispatcher.dispatch(
                    {
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "collapse",
                    },
                    true,
                );

                expect(vm.getSnapshot().collapseSections).toBe("expand");
            });

            it("should set collapseSections to 'collapse' when collapseSections is expand", () => {
                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                defaultDispatcher.dispatch(
                    {
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "expand",
                    },
                    true,
                );

                expect(vm.getSnapshot().collapseSections).toBe("collapse");
            });

            it("should set collapseSections to undefined when collapseSections is undefined", () => {
                vm = new RoomListHeaderViewModel({
                    matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // First drive it into a non-undefined state
                defaultDispatcher.dispatch(
                    {
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "collapse",
                    },
                    true,
                );
                expect(vm.getSnapshot().collapseSections).toBe("expand");

                defaultDispatcher.dispatch(
                    {
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: undefined,
                    },
                    true,
                );

                expect(vm.getSnapshot().collapseSections).toBeUndefined();
            });
        });

        it("should toggle message preview from enabled to disabled", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string) => {
                if (settingName === "RoomList.showMessagePreview") return true;
                return false;
            });
            const setValueSpy = vi.spyOn(SettingsStore, "setValue").mockImplementation(vi.fn());

            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            expect(vm.getSnapshot().isMessagePreviewEnabled).toBe(true);

            vm.toggleMessagePreview();

            expect(setValueSpy).toHaveBeenCalledWith("RoomList.showMessagePreview", null, expect.anything(), false);
            expect(vm.getSnapshot().isMessagePreviewEnabled).toBe(false);
        });

        it("should call nextReleaseAnnouncement and set displaySectionReleaseAnnouncement to false when closeSectionReleaseAnnouncement is called", () => {
            vm = new RoomListHeaderViewModel({
                matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });

            vm.closeSectionReleaseAnnouncement();

            expect(ReleaseAnnouncementStore.instance.nextReleaseAnnouncement).toHaveBeenCalled();
            expect(vm.getSnapshot().displaySectionReleaseAnnouncement).toBe(false);
        });
    });
});
