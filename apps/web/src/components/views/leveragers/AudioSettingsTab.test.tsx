/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { act, render, screen, waitFor } from "test-utils-rtl";

import AudioSettingsTab from "./AudioSettingsTab";
import { createAudioContext } from "../../../audio/compat";
import MediaDeviceHandler from "../../../MediaDeviceHandler";
import { askMicrophoneTest } from "../../../utils/leveragers/audioDevices";

vi.mock("../../../audio/compat", () => ({ createAudioContext: vi.fn() }));

const device = (kind: string, deviceId: string, label: string): MediaDeviceInfo =>
    ({ kind, deviceId, label, groupId: deviceId && `group of ${label}` }) as MediaDeviceInfo;
const failure = (name: string): Error => Object.assign(new Error(name), { name });

describe("<AudioSettingsTab />", () => {
    let devices: MediaDeviceInfo[];
    let permission: string;
    let level: number;
    const stopTrack = vi.fn();
    const getUserMedia = vi.fn();
    const changed = new EventTarget();
    const close = vi.fn();

    beforeEach(() => {
        localStorage.clear();
        permission = "granted";
        level = 0.1;
        devices = [device("audioinput", "mic", "Built-in"), device("audioinput", "headset", "Casque Jabra")];
        getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
        stopTrack.mockClear();
        close.mockClear();
        Object.assign(changed, { enumerateDevices: async () => devices, getUserMedia });
        Object.defineProperties(navigator, {
            mediaDevices: { configurable: true, value: changed },
            permissions: { configurable: true, value: { query: async () => ({ state: permission }) } },
        });
        vi.spyOn(MediaDeviceHandler, "getAudioInput").mockReturnValue("default");
        vi.spyOn(MediaDeviceHandler, "getAudioOutput").mockReturnValue("default");
        vi.mocked(createAudioContext).mockImplementation(
            () =>
                ({
                    createAnalyser: () => ({
                        fftSize: 8,
                        getFloatTimeDomainData: (samples: Float32Array) =>
                            samples.forEach((_, i) => (samples[i] = i % 2 ? level : -level)),
                    }),
                    createMediaStreamSource: () => ({ connect: vi.fn() }),
                    resume: async () => {},
                    close,
                }) as unknown as AudioContext,
        );
    });

    afterEach(() => {
        Reflect.deleteProperty(navigator, "mediaDevices");
        Reflect.deleteProperty(navigator, "permissions");
        vi.restoreAllMocks();
    });

    it("chooses a microphone", async () => {
        const setDevice = vi.spyOn(MediaDeviceHandler.instance, "setDevice").mockImplementation(async (id) => {
            vi.mocked(MediaDeviceHandler.getAudioInput).mockReturnValue(id);
        });
        render(<AudioSettingsTab />);
        const list = await screen.findByRole("combobox", { name: "Microphone" });
        await userEvent.selectOptions(list, "Casque Jabra");
        expect(setDevice).toHaveBeenCalledWith("headset", "audioinput");
        await waitFor(() => expect(list).toHaveValue("headset"));
    });

    it("tells that the person is heard, and lets go of the microphone when the test ends", async () => {
        render(<AudioSettingsTab />);
        await userEvent.click(await screen.findByRole("button", { name: "Test the microphone" }));
        expect(await screen.findByText("You can be heard.")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Stop the test" }));
        expect(stopTrack).toHaveBeenCalled();
        expect(close).toHaveBeenCalled();
    });

    it("tells that nobody is heard after four seconds", async () => {
        level = 0;
        askMicrophoneTest(); // opened from the notice above the bar: the test starts by itself
        render(<AudioSettingsTab />);
        expect(await screen.findByText("Speak, the bar should move.")).toBeInTheDocument();
        expect(await screen.findByText("You cannot be heard.", {}, { timeout: 7000 })).toBeInTheDocument();
    }, 10000);

    it("lets go of a microphone which opens after the settings are closed", async () => {
        let opened: (stream: unknown) => void;
        getUserMedia.mockReturnValue(new Promise((resolve) => (opened = resolve)));
        const { unmount } = render(<AudioSettingsTab />);
        await userEvent.click(await screen.findByRole("button", { name: "Test the microphone" }));
        unmount();
        await act(async () => opened({ getTracks: () => [{ stop: stopTrack }] }));
        expect(stopTrack).toHaveBeenCalled();
    });

    it("asks for the permission first, then shows the names", async () => {
        const named = devices;
        devices = [device("audioinput", "", "")];
        permission = "prompt";
        render(<AudioSettingsTab />);
        const allow = await screen.findByRole("button", { name: "Allow the microphone" });
        getUserMedia.mockImplementation(async () => {
            devices = named;
            return { getTracks: () => [{ stop: stopTrack }] };
        });
        await userEvent.click(allow);
        expect(await screen.findByRole("option", { name: "Casque Jabra" })).toBeInTheDocument();
        expect(stopTrack).toHaveBeenCalled();
    });

    it("explains how to unblock the microphone, and notices when it is done", async () => {
        const named = devices;
        devices = [device("audioinput", "", "")];
        permission = "denied";
        render(<AudioSettingsTab />);
        expect(await screen.findByText("The microphone is blocked for this app")).toBeInTheDocument();
        devices = named;
        permission = "granted";
        await act(async () => void window.dispatchEvent(new Event("focus")));
        expect(await screen.findByRole("combobox", { name: "Microphone" })).toBeInTheDocument();
    });

    it("explains a microphone which does not respond", async () => {
        getUserMedia.mockRejectedValue(failure("NotReadableError"));
        render(<AudioSettingsTab />);
        await userEvent.click(await screen.findByRole("button", { name: "Test the microphone" }));
        expect(await screen.findByText("The microphone does not respond")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Test the microphone" })).toBeInTheDocument();
    });

    it("follows what is plugged in", async () => {
        devices = [];
        render(<AudioSettingsTab />);
        expect(await screen.findByText("No microphone found")).toBeInTheDocument();
        devices = [device("audioinput", "mic", "Built-in")];
        await act(async () => void changed.dispatchEvent(new Event("devicechange")));
        const list = await screen.findByRole("combobox", { name: "Microphone" });
        expect(list).toBeDisabled(); // a single one: its name, nothing to choose
        expect(screen.getByRole("option", { name: "Default: Built-in" })).toBeInTheDocument();
    });

    it("says where the sound goes when the browser does not let us choose", async () => {
        render(<AudioSettingsTab />);
        expect(await screen.findByText(/chosen in your computer’s settings/)).toBeInTheDocument();
        expect(screen.queryByRole("combobox", { name: "Speaker" })).not.toBeInTheDocument();
    });
});
