/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MediaDeviceHandler, { MediaDeviceHandlerEvent, MediaDeviceKindEnum } from "../../MediaDeviceHandler";
import {
    askMicrophoneTest,
    chooseDevice,
    hearVoice,
    microphoneProblem,
    openMicrophone,
    playOnChosenSpeaker,
    readAudioDevices,
    takeMicrophoneTest,
    toChoices,
} from "./audioDevices";

const { AudioInput, AudioOutput } = MediaDeviceKindEnum;
const device = (deviceId: string, label: string, groupId = deviceId, kind = AudioInput): MediaDeviceInfo =>
    ({ deviceId, label, groupId, kind }) as unknown as MediaDeviceInfo;
const failure = (name: string): Error => Object.assign(new Error(name), { name });

const DEFAULT = device("default", "Par défaut - Micro (Realtek Audio)", "g1");
const COMMUNICATIONS = device("communications", "Communications - Casque Jabra", "g2");
const REALTEK = device("m1", "Micro (Realtek Audio)", "g1");
const JABRA = device("m2", "Casque Jabra (0b0e:0412)", "g2");

describe("audio devices", () => {
    let enumerateDevices: ReturnType<typeof vi.fn>;
    let getUserMedia: ReturnType<typeof vi.fn>;
    let permission: string | undefined;

    beforeEach(() => {
        localStorage.clear();
        permission = "prompt";
        enumerateDevices = vi.fn().mockResolvedValue([]);
        getUserMedia = vi.fn().mockResolvedValue("stream");
        const on = vi.fn();
        vi.stubGlobal("navigator", {
            mediaDevices: { enumerateDevices, getUserMedia, addEventListener: on, removeEventListener: on },
            permissions: {
                query: async () => {
                    if (!permission) throw new TypeError("unknown permission");
                    return { state: permission };
                },
            },
        });
        vi.spyOn(MediaDeviceHandler, "getAudioInput").mockReturnValue("default");
        vi.spyOn(MediaDeviceHandler, "getAudioOutput").mockReturnValue("default");
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe("what to choose from", () => {
        it("names the default device, and lists each device once", () => {
            const { choices, current, missing } = toChoices(
                [DEFAULT, COMMUNICATIONS, REALTEK, JABRA, device("o1", "Speakers", "g1", AudioOutput)],
                AudioInput,
                "default",
            );
            expect(choices).toEqual([
                { id: "default", name: "Micro (Realtek Audio)" },
                { id: "m2", name: "Casque Jabra" },
            ]);
            expect(current.id).toBe("default");
            expect(missing).toBeUndefined();
        });

        it("offers a single device once, named, in browsers without a default entry too", () => {
            const single = [{ id: "default", name: "Micro (Realtek Audio)" }];
            expect(toChoices([DEFAULT, REALTEK], AudioInput, "default").choices).toEqual(single);
            expect(toChoices([REALTEK], AudioInput, "default").choices).toEqual(single);
        });

        it("does not invent a name for the default device", () => {
            const { choices } = toChoices([REALTEK, JABRA], AudioInput, "default");
            expect(choices.map((c) => c.name)).toEqual(["", "Micro (Realtek Audio)", "Casque Jabra"]);
        });

        it("keeps the choice, and says when it is unplugged", async () => {
            vi.spyOn(MediaDeviceHandler.instance, "setDevice").mockResolvedValue();
            await chooseDevice(AudioInput, { id: "m2", name: "Casque Jabra" });
            expect(MediaDeviceHandler.instance.setDevice).toHaveBeenCalledWith("m2", AudioInput);

            expect(toChoices([DEFAULT, REALTEK, JABRA], AudioInput, "m2")).toMatchObject({
                current: { id: "m2", name: "Casque Jabra" },
                missing: undefined,
            });
            expect(toChoices([DEFAULT, REALTEK], AudioInput, "m2")).toMatchObject({
                current: { id: "default", name: "Micro (Realtek Audio)" },
                missing: "Casque Jabra",
            });
            // Not allowed any more: the browser hides everything, the device may well be there
            expect(toChoices([device("", "")], AudioInput, "m2").missing).toBeUndefined();
        });

        it("has nothing to offer without a microphone", () => {
            expect(toChoices([], AudioInput, "default").choices).toEqual([]);
        });
    });

    it.each([
        ["granted", [REALTEK], undefined],
        ["prompt", [device("", "")], undefined],
        ["denied", [device("", "")], "denied"],
    ])("tells whether the microphone is allowed: %s", async (expected, devices, state) => {
        permission = state;
        enumerateDevices.mockResolvedValue(devices);
        expect((await readAudioDevices()).permission).toBe(expected);
    });

    describe("opening the microphone", () => {
        it("opens the chosen one", async () => {
            vi.mocked(MediaDeviceHandler.getAudioInput).mockReturnValue("m2");
            await expect(openMicrophone({ channelCount: 1 })).resolves.toBe("stream");
            expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
                audio: { channelCount: 1, deviceId: { exact: "m2" } },
            });
        });

        it("falls back to the default one when the chosen one is unplugged", async () => {
            vi.mocked(MediaDeviceHandler.getAudioInput).mockReturnValue("m2");
            getUserMedia.mockRejectedValueOnce(failure("OverconstrainedError"));
            await expect(openMicrophone({ channelCount: 1 })).resolves.toBe("stream");
            expect(getUserMedia).toHaveBeenLastCalledWith({ audio: { channelCount: 1 } });
        });

        it("does not ask twice when the microphone is refused", async () => {
            vi.mocked(MediaDeviceHandler.getAudioInput).mockReturnValue("m2");
            getUserMedia.mockRejectedValue(failure("NotAllowedError"));
            await expect(openMicrophone()).rejects.toThrow("NotAllowedError");
            expect(getUserMedia).toHaveBeenCalledTimes(1);
        });
    });

    it.each([
        ["NotAllowedError", "denied", "blocked"],
        ["NotAllowedError", "granted", "blocked_by_computer"],
        ["NotAllowedError", "prompt", "not_allowed"],
        ["NotAllowedError", undefined, "not_allowed"],
        ["NotFoundError", "granted", "none"],
        ["NotReadableError", "granted", "not_responding"],
        ["TypeError", "granted", "not_responding"],
    ])("explains a failure: %s, permission %s", async (name, state, expected) => {
        permission = state;
        await expect(microphoneProblem(failure(name))).resolves.toBe(expected);
    });

    describe("the speaker", () => {
        const speaker = device("o2", "Casque Jabra", "g2", AudioOutput);
        type Context = AudioContext & { sinkId: string; setSinkId(id: string): Promise<void> };
        const newContext = (): Context => {
            const context = {
                sinkId: "",
                state: "running",
                setSinkId: vi.fn(async (id: string) => {
                    context.sinkId = id;
                }),
            };
            return context as unknown as Context;
        };

        it("plays on the chosen one, on the default one while it is unplugged, and back", async () => {
            vi.mocked(MediaDeviceHandler.getAudioOutput).mockReturnValue("o2");
            enumerateDevices.mockResolvedValue([speaker]);
            const context = newContext();
            await playOnChosenSpeaker(context);
            expect(context.sinkId).toBe("o2");

            enumerateDevices.mockResolvedValue([]);
            await playOnChosenSpeaker(context);
            expect(context.sinkId).toBe("");
        });

        it("follows a change while playing", async () => {
            const context = newContext();
            await playOnChosenSpeaker(context);
            expect(context.setSinkId).not.toHaveBeenCalled();

            vi.mocked(MediaDeviceHandler.getAudioOutput).mockReturnValue("o2");
            enumerateDevices.mockResolvedValue([speaker]);
            MediaDeviceHandler.instance.emit(MediaDeviceHandlerEvent.AudioOutputChanged, "o2");
            await vi.waitFor(() => expect(context.sinkId).toBe("o2"));
        });

        it("never keeps a sound from playing", async () => {
            await playOnChosenSpeaker({} as AudioContext); // Safari, Firefox
            vi.mocked(MediaDeviceHandler.getAudioOutput).mockReturnValue("o2");
            enumerateDevices.mockRejectedValue(new Error("no"));
            await expect(playOnChosenSpeaker(newContext())).resolves.toBeUndefined();
        });
    });

    describe("hearing somebody", () => {
        const quiet = (n: number): number[] => Array(n).fill(0.001);
        const loud = (n: number): number[] => Array(n).fill(0.05);

        it("waits four seconds before saying that nobody is heard", () => {
            expect(hearVoice(quiet(63))).toBe("waiting");
            expect(hearVoice(quiet(64))).toBe("silent");
        });

        it("hears a voice whenever it comes, not a click", () => {
            expect(hearVoice([...quiet(10), ...loud(4)])).toBe("heard");
            expect(hearVoice([...quiet(200), ...loud(4), ...quiet(200)])).toBe("heard");
            expect(hearVoice([...quiet(64), ...loud(2)])).toBe("silent");
        });

        it("says nothing without any measure", () => {
            expect(hearVoice([])).toBe("waiting");
        });
    });

    it("starts the test once when the settings open for it", () => {
        askMicrophoneTest();
        expect(takeMicrophoneTest()).toBe(true);
        expect(takeMicrophoneTest()).toBe(false);
    });
});
