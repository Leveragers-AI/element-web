/*
Copyright 2024 New Vector Ltd.
Copyright 2021, 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { createRef, type RefObject } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixClient, MsgType, type Room } from "matrix-js-sdk/src/matrix";
import { mkEvent } from "test-utils";

import VoiceRecordComposerTile from "./VoiceRecordComposerTile";
import { RecordingState } from "../../../audio/VoiceRecording";
import { SDKContextClass } from "../../../contexts/SDKContextClass";
import MediaDeviceHandler, { MediaDeviceKindEnum } from "../../../MediaDeviceHandler";
import Modal from "../../../Modal";
import ToastStore from "../../../stores/ToastStore";
import { StaticNotificationState } from "../../../stores/notifications/StaticNotificationState";
import { doMaybeLocalRoomAction } from "../../../utils/local-room";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import { type IUpload, type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { VoiceRecordingStore } from "../../../stores/VoiceRecordingStore";
import { type PlaybackClock } from "../../../audio/PlaybackClock";
import defaultDispatcher from "../../../dispatcher/dispatcher";

vi.mock("../../../utils/local-room", () => ({
    doMaybeLocalRoomAction: vi.fn(),
}));

vi.mock("../../../stores/VoiceRecordingStore", () => ({
    VoiceRecordingStore: {
        getVoiceRecordingId: vi.fn().mockReturnValue("voice-recording-id"),
        instance: {
            getActiveRecording: vi.fn(),
            disposeRecording: vi.fn(),
            startRecording: vi.fn(),
            on: vi.fn(),
            off: vi.fn(),
        },
    },
}));

describe("<VoiceRecordComposerTile/>", () => {
    let voiceRecordComposerTile: RefObject<VoiceRecordComposerTile | null>;
    let mockRecorder: VoiceMessageRecording;
    let mockUpload: IUpload;
    let mockClient: MatrixClient;
    const roomId = "!room:example.com";

    beforeEach(() => {
        mockClient = {
            getSafeUserId: vi.fn().mockReturnValue("@alice:example.com"),
            sendMessage: vi.fn(),
        } as unknown as MatrixClient;
        MatrixClientPeg.get = () => mockClient;
        MatrixClientPeg.safeGet = () => mockClient;

        const room = {
            roomId,
        } as unknown as Room;

        voiceRecordComposerTile = createRef();
        const props = {
            room,
            ref: voiceRecordComposerTile,
        };
        mockUpload = {
            mxc: "mxc://example.com/voice",
        };
        mockRecorder = {
            on: vi.fn(),
            off: vi.fn(),
            stop: vi.fn(),
            upload: () => Promise.resolve(mockUpload),
            durationSeconds: 1337,
            contentType: "audio/ogg",
            getPlayback: () => ({
                on: vi.fn(),
                off: vi.fn(),
                prepare: vi.fn().mockResolvedValue(void 0),
                clockInfo: {
                    timeSeconds: 0,
                    liveData: {
                        onUpdate: vi.fn(),
                    },
                } as unknown as PlaybackClock,
                waveform: [1.4, 2.5, 3.6],
                waveformData: {
                    onUpdate: vi.fn(),
                },
                thumbnailWaveform: [1.4, 2.5, 3.6],
            }),
        } as unknown as VoiceMessageRecording;
        vi.mocked(VoiceRecordingStore.instance.getActiveRecording).mockReturnValue(mockRecorder);
        render(<VoiceRecordComposerTile {...props} />);

        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                return fn(roomId);
            },
        );
    });

    describe("send", () => {
        it("should send the voice recording", async () => {
            await voiceRecordComposerTile.current!.send();
            expect(mockClient.sendMessage).toHaveBeenCalledWith(roomId, {
                "body": "Voice message.ogg",
                "file": undefined,
                "info": {
                    duration: 1337000,
                    mimetype: "audio/ogg",
                    size: undefined,
                },
                "msgtype": MsgType.Audio,
                "org.matrix.msc1767.audio": {
                    duration: 1337000,
                    waveform: [1434, 2560, 3686],
                },
                "org.matrix.msc1767.file": {
                    file: undefined,
                    mimetype: "audio/ogg",
                    name: "Voice message.ogg",
                    size: undefined,
                    url: "mxc://example.com/voice",
                },
                "org.matrix.msc1767.text": "Voice message",
                "org.matrix.msc3245.voice": {},
                "url": "mxc://example.com/voice",
                "m.mentions": {},
            });
        });

        it("goes down to the voice message once sent, not when its upload fails", async () => {
            const dispatch = vi.spyOn(defaultDispatcher, "dispatch");
            const down = expect.objectContaining({ action: "scroll_to_bottom" });
            mockRecorder.upload = () => Promise.reject(new Error("offline"));
            await voiceRecordComposerTile.current!.send();
            expect(dispatch).not.toHaveBeenCalledWith(down);

            mockRecorder.upload = () => Promise.resolve(mockUpload);
            await voiceRecordComposerTile.current!.send();
            expect(dispatch).toHaveBeenCalledWith(down);
        });

        it("reply with voice recording", async () => {
            const room = {
                roomId,
            } as unknown as Room;

            const replyToEvent = mkEvent({
                type: "m.room.message",
                user: "@bob:test",
                room: roomId,
                content: {},
                event: true,
            });

            const props = {
                room,
                ref: voiceRecordComposerTile,
                replyToEvent,
            };
            render(<VoiceRecordComposerTile {...props} />);

            await voiceRecordComposerTile.current!.send();
            expect(mockClient.sendMessage).toHaveBeenCalledWith(roomId, {
                "body": "Voice message.ogg",
                "file": undefined,
                "info": {
                    duration: 1337000,
                    mimetype: "audio/ogg",
                    size: undefined,
                },
                "msgtype": MsgType.Audio,
                "org.matrix.msc1767.audio": {
                    duration: 1337000,
                    waveform: [1434, 2560, 3686],
                },
                "org.matrix.msc1767.file": {
                    file: undefined,
                    mimetype: "audio/ogg",
                    name: "Voice message.ogg",
                    size: undefined,
                    url: "mxc://example.com/voice",
                },
                "org.matrix.msc1767.text": "Voice message",
                "org.matrix.msc3245.voice": {},
                "url": "mxc://example.com/voice",
                "m.relates_to": {
                    "m.in_reply_to": {
                        event_id: replyToEvent.getId(),
                    },
                },
                "m.mentions": { user_ids: ["@bob:test"] },
            });
        });
    });

    // Leveragers
    describe("when the conversation is left", () => {
        const room = { roomId, name: "Quotes" } as unknown as Room;
        const store = VoiceRecordingStore.instance;
        let endUpload: { resolve: () => void; reject: () => void };
        let listeners: Set<(ev: RecordingState) => void>;
        let ref: RefObject<VoiceRecordComposerTile | null>;
        let badges: StaticNotificationState[];

        const open = (props = {}): ReturnType<typeof render> => {
            ref = createRef();
            return render(<VoiceRecordComposerTile room={room} ref={ref} {...props} />);
        };
        const emit = (state: RecordingState): void => act(() => listeners.forEach((listener) => listener(state)));

        beforeEach(() => {
            listeners = new Set();
            const storeListeners = new Set<() => void>();
            vi.mocked(store.on).mockImplementation((_ev, fn) => {
                storeListeners.add(fn as () => void);
                return store;
            });
            vi.mocked(store.off).mockImplementation((_ev, fn) => {
                storeListeners.delete(fn as () => void);
                return store;
            });
            vi.mocked(store.disposeRecording).mockImplementation(async () => {
                vi.mocked(store.getActiveRecording).mockReturnValue(undefined);
                act(() => storeListeners.forEach((listener) => listener()));
            });
            vi.mocked(mockRecorder.on).mockImplementation((_ev, fn) => {
                listeners.add(fn as (ev: RecordingState) => void);
                return mockRecorder;
            });
            vi.mocked(mockRecorder.off).mockImplementation((_ev, fn) => {
                listeners.delete(fn as (ev: RecordingState) => void);
                return mockRecorder;
            });
            mockRecorder.upload = vi.fn().mockImplementation(async () => {
                emit(RecordingState.Uploading);
                try {
                    await new Promise<void>((resolve, reject) => (endUpload = { resolve, reject }));
                    emit(RecordingState.Uploaded);
                } catch (e) {
                    emit(RecordingState.Ended);
                    throw e;
                }
                return mockUpload;
            });
            vi.spyOn(Modal, "createDialog").mockReturnValue({} as any);
            // One per render of the failure, which nothing destroys
            badges = [];
            vi.spyOn(StaticNotificationState, "forSymbol").mockImplementation((symbol, level) => {
                badges.push(new StaticNotificationState(symbol, 0, level));
                return badges.at(-1)!;
            });
        });

        afterEach(() => {
            ToastStore.sharedInstance().reset();
            badges.forEach((badge) => badge.destroy());
            vi.restoreAllMocks();
        });

        it("still shows the message on its way, and sends it once", async () => {
            const { unmount } = open();
            const sent = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalled());
            unmount();

            const { container } = open();
            expect(container.querySelector(".mx_VoiceRecordComposerTile_uploadingState")).toBeInTheDocument();
            expect(container.querySelector(".mx_VoiceRecordComposerTile_delete")).not.toBeInTheDocument();
            await act(() => ref.current!.send());
            expect(mockRecorder.upload).toHaveBeenCalledTimes(1);

            endUpload.resolve();
            await act(() => sent);
            expect(mockClient.sendMessage).toHaveBeenCalledTimes(1);
            expect(container.querySelector(".mx_VoiceMessagePrimaryContainer")).not.toBeInTheDocument();
        });

        it("says that the message was not sent, until its conversation is opened", async () => {
            const { unmount } = open();
            const sent = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalled());
            unmount();
            endUpload.reject();
            await sent;

            const toasts = ToastStore.sharedInstance().getToasts();
            expect(toasts).toHaveLength(1);
            expect(toasts[0].props!.description).toContain("Quotes");

            open();
            expect(ToastStore.sharedInstance().getToasts()).toHaveLength(0);
            expect(screen.getByText("Failed to send")).toBeInTheDocument();
        });

        it("shows the failure in the composer opened meanwhile, without a toast", async () => {
            const { unmount } = open();
            const sent = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalled());
            unmount();
            open();
            endUpload.reject();
            await act(() => sent);

            expect(screen.getByText("Failed to send")).toBeInTheDocument();
            expect(ToastStore.sharedInstance().getToasts()).toHaveLength(0);
        });

        it("sends the message again after a failure", async () => {
            open();
            const first = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalledTimes(1));
            endUpload.reject();
            await act(() => first);
            const second = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalledTimes(2));
            endUpload.resolve();
            await act(() => second);
            expect(mockClient.sendMessage).toHaveBeenCalledTimes(1);
        });

        it.each([
            ["clears the reply", roomId, 1],
            ["keeps the reply being written in another conversation", "!other:example.com", 0],
        ])("%s", async (_name, openRoomId, times) => {
            vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(openRoomId);
            const dispatch = vi.spyOn(defaultDispatcher, "dispatch");
            const replyToEvent = mkEvent({
                type: "m.room.message",
                user: "@b:t",
                room: roomId,
                content: {},
                event: true,
            });
            open({ replyToEvent });
            const sent = ref.current!.send();
            await waitFor(() => expect(mockRecorder.upload).toHaveBeenCalled());
            endUpload.resolve();
            await act(() => sent);
            expect(dispatch.mock.calls.filter(([p]) => p.action === "reply_to_event")).toHaveLength(times);
        });

        describe("the microphone", () => {
            const HEADSET = { id: "headset", name: "Casque Jabra" };
            let place: RefObject<HTMLDivElement | null>;
            let next: VoiceMessageRecording;

            const device = (deviceId: string, label: string): MediaDeviceInfo =>
                ({ deviceId, label, groupId: deviceId, kind: "audioinput" }) as MediaDeviceInfo;
            const plug = (...devices: MediaDeviceInfo[]): void => {
                Object.defineProperties(navigator, {
                    mediaDevices: { configurable: true, value: { enumerateDevices: async () => devices } },
                    permissions: { configurable: true, value: { query: async () => ({ state: "granted" }) } },
                });
            };
            const recorder = (amplitudes: number[]): VoiceMessageRecording =>
                ({
                    ...mockRecorder,
                    isRecording: true,
                    amplitudes,
                    start: vi.fn().mockResolvedValue(undefined),
                    stop: vi.fn(),
                    liveData: { onUpdate: vi.fn() },
                }) as unknown as VoiceMessageRecording;
            const record = async (): Promise<void> => {
                place = createRef();
                ref = createRef();
                render(
                    <>
                        <div ref={place} />
                        <VoiceRecordComposerTile room={room} ref={ref} noticeRef={place} />
                    </>,
                );
                await act(() => ref.current!.onRecordStartEndClick());
            };
            const startWith = (...recorders: VoiceMessageRecording[]): void => {
                vi.mocked(store.getActiveRecording).mockReturnValue(undefined);
                vi.mocked(store.startRecording)
                    .mockReset()
                    .mockImplementation(() => {
                        const started = recorders.shift()!;
                        vi.mocked(store.getActiveRecording).mockReturnValue(started);
                        return started;
                    });
            };

            beforeEach(() => {
                plug(device("default", "Default - Built-in"), device("mic", "Built-in"), device("headset", HEADSET.name));
                next = recorder([]);
                startWith(recorder(Array(64).fill(0)), next);
                vi.spyOn(MediaDeviceHandler.instance, "setDevice").mockResolvedValue();
                vi.spyOn(MediaDeviceHandler, "getDevices").mockResolvedValue({
                    [MediaDeviceKindEnum.AudioInput]: [device("mic", "Built-in")],
                    [MediaDeviceKindEnum.VideoInput]: [],
                    [MediaDeviceKindEnum.AudioOutput]: [],
                });
            });

            afterEach(() => {
                Reflect.deleteProperty(navigator, "mediaDevices");
                Reflect.deleteProperty(navigator, "permissions");
            });

            it("says that nobody is heard, and records again with another one", async () => {
                await record();
                expect(await screen.findByText("You cannot be heard")).toBeInTheDocument();
                expect(place.current).toHaveTextContent("Microphone in use: Built-in");

                await userEvent.click(screen.getByRole("button", { name: "Change microphone" }));
                await userEvent.click(await screen.findByRole("menuitemradio", { name: HEADSET.name }));
                await waitFor(() => expect(next.start).toHaveBeenCalledTimes(1));
                expect(MediaDeviceHandler.instance.setDevice).toHaveBeenCalledWith(HEADSET.id, "audioinput");
                expect(store.disposeRecording).toHaveBeenCalledTimes(1);
                expect(await screen.findByText("Microphone changed, the recording starts again")).toBeInTheDocument();
            });

            it("goes back to the empty bar, and says why, when the other one fails", async () => {
                vi.mocked(next.start).mockRejectedValue(Object.assign(new Error(), { name: "NotReadableError" }));
                await record();
                await userEvent.click(await screen.findByRole("button", { name: "Change microphone" }));
                await userEvent.click(await screen.findByRole("menuitemradio", { name: HEADSET.name }));
                expect(await screen.findByText("The microphone does not respond")).toBeInTheDocument();
                await waitFor(() => expect(ref.current!.isChangingMicrophone).toBe(false));
                expect(ref.current!.state.recorder).toBeUndefined();
            });

            it("says nothing to somebody who is heard", async () => {
                startWith(recorder(Array(64).fill(0.1)));
                await record();
                await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
                expect(place.current).toBeEmptyDOMElement();
            });

            it("offers the test in the settings when there is no other one", async () => {
                plug(device("default", "Default - Built-in"), device("mic", "Built-in"));
                const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
                await record();
                await userEvent.click(await screen.findByRole("button", { name: "Test the microphone" }));
                expect(dispatch).toHaveBeenCalledWith({ action: "view_user_settings", initialTabId: "USER_VOICE_TAB" });
                expect(store.disposeRecording).toHaveBeenCalled(); // nothing to hear in it
            });

            it("tries again after a failure", async () => {
                const failing = recorder([]);
                vi.mocked(failing.start).mockRejectedValue(Object.assign(new Error(), { name: "NotAllowedError" }));
                startWith(failing, next);
                await record();
                expect(await screen.findByText("Your computer blocks the microphone")).toBeInTheDocument();
                await userEvent.click(screen.getByRole("button", { name: "Retry" }));
                await waitFor(() => expect(next.start).toHaveBeenCalled());
                expect(screen.queryByText("Your computer blocks the microphone")).not.toBeInTheDocument();
            });
        });

        describe("while the microphone starts", () => {
            let started: () => void;

            beforeEach(() => {
                vi.mocked(store.getActiveRecording).mockReturnValue(undefined);
                Object.assign(mockRecorder, { isRecording: true, liveData: { onUpdate: vi.fn() } });
                mockRecorder.start = vi.fn().mockImplementation(() => new Promise<void>((r) => (started = r)));
                vi.mocked(store.startRecording)
                    .mockReset()
                    .mockImplementationOnce(() => mockRecorder)
                    .mockImplementation(() => {
                        throw new Error("A recording is already in progress");
                    });
                vi.spyOn(MediaDeviceHandler, "getDevices").mockResolvedValue({
                    [MediaDeviceKindEnum.AudioInput]: [{ deviceId: "mic" } as MediaDeviceInfo],
                    [MediaDeviceKindEnum.VideoInput]: [],
                    [MediaDeviceKindEnum.AudioOutput]: [],
                });
            });

            it("ignores a second click", async () => {
                open();
                const clicks = [ref.current!.onRecordStartEndClick(), ref.current!.onRecordStartEndClick()];
                await waitFor(() => expect(mockRecorder.start).toHaveBeenCalled());
                started();
                await act(() => Promise.all(clicks));
                expect(Modal.createDialog).not.toHaveBeenCalled();
                expect(store.disposeRecording).not.toHaveBeenCalled();
            });

            it("lets go of the microphone when the conversation is left", async () => {
                const { unmount } = open();
                const click = ref.current!.onRecordStartEndClick();
                await waitFor(() => expect(mockRecorder.start).toHaveBeenCalled());
                unmount();
                expect(store.disposeRecording).toHaveBeenCalledTimes(1);
                started();
                await click;
                expect(Modal.createDialog).not.toHaveBeenCalled();
            });
        });
    });
});
