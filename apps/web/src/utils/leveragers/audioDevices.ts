/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useCallback, useEffect, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";

import MediaDeviceHandler, { MediaDeviceHandlerEvent, MediaDeviceKindEnum } from "../../MediaDeviceHandler";

/*
 * The installed app has no address bar, so no way to pick another microphone or speaker than the ones the browser
 * chose. These are shown in the settings ("Audio"), used for voice messages and for every sound of the app.
 */

export type AudioKind = MediaDeviceKindEnum.AudioInput | MediaDeviceKindEnum.AudioOutput;

/** The device the computer uses by default, whichever it is at the time. */
export const DEFAULT_DEVICE = "default";

export interface AudioChoice {
    id: string;
    /** As the computer calls it. Empty when the browser does not tell. */
    name: string;
}

export interface AudioChoices {
    /** The default device first. Empty when there is none. */
    choices: AudioChoice[];
    /** The one in use. */
    current: AudioChoice;
    /** The name of the device chosen earlier, no longer plugged in: the default one replaces it meanwhile. */
    missing?: string;
}

export type MicrophonePermission = "granted" | "prompt" | "denied";

export interface AudioDevices {
    permission: MicrophonePermission;
    microphones: AudioChoices;
    speakers: AudioChoices;
}

type Device = Pick<MediaDeviceInfo, "deviceId" | "groupId" | "kind" | "label">;

/** Only Chrome and Edge let a page choose where its sounds go. */
export const canChooseSpeaker = (): boolean =>
    typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;

/** Chrome adds the USB identifiers of the device: "Webcam C920 (046d:0892)". */
const readable = (label: string): string => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "");

const nameKey = (kind: AudioKind): string => `lvg_${kind}_name`;

/** What to offer for one kind of device, from what the browser lists. */
export function toChoices(all: Device[], kind: AudioKind, chosenId: string): AudioChoices {
    const devices = all.filter((d) => d.kind === kind);
    const real = devices.filter((d) => d.deviceId && ![DEFAULT_DEVICE, "communications"].includes(d.deviceId));
    // Chrome lists the default device twice: under its own name, and as "Default - <its name>" in the user's language
    const label = devices.find((d) => d.deviceId === DEFAULT_DEVICE)?.label ?? "";
    const group = devices.find((d) => d.deviceId === DEFAULT_DEVICE)?.groupId;
    const twin =
        real.find((d) => d.label && d.groupId === group && label.endsWith(d.label)) ??
        (real.length === 1 ? real[0] : undefined);

    const byDefault: AudioChoice = {
        id: DEFAULT_DEVICE,
        name: readable(twin?.label ?? (/^[^-]+ - (.+)$/.exec(label)?.[1] || "")),
    };
    const others = real.filter((d) => d !== twin).map((d) => ({ id: d.deviceId, name: readable(d.label) }));
    const choices = devices.length ? [byDefault, ...others] : [];

    const chosen = chosenId && chosenId !== DEFAULT_DEVICE && chosenId !== twin?.deviceId ? chosenId : undefined;
    const current = others.find((c) => c.id === chosen);
    // Without the permission, the browser hides the identifiers too: nothing tells that the device is gone.
    const known = !devices.length || real.length > 0;
    return {
        choices,
        current: current ?? byDefault,
        missing: (chosen && !current && known && localStorage.getItem(nameKey(kind))) || undefined,
    };
}

async function readPermission(devices: Device[]): Promise<MicrophonePermission> {
    // The names are only given once the microphone is allowed. Some browsers do not answer the question itself.
    if (devices.some((d) => d.kind === MediaDeviceKindEnum.AudioInput && d.label)) return "granted";
    return (await microphonePermission())?.state ?? "prompt";
}

const microphonePermission = async (): Promise<PermissionStatus | undefined> => {
    try {
        return await navigator.permissions.query({ name: "microphone" });
    } catch {
        return undefined;
    }
};

export async function readAudioDevices(): Promise<AudioDevices> {
    let all: Device[] = [];
    try {
        all = await navigator.mediaDevices.enumerateDevices();
    } catch (e) {
        logger.warn("Unable to list the audio devices", e);
    }
    return {
        permission: await readPermission(all),
        microphones: toChoices(all, MediaDeviceKindEnum.AudioInput, MediaDeviceHandler.getAudioInput()),
        speakers: toChoices(all, MediaDeviceKindEnum.AudioOutput, MediaDeviceHandler.getAudioOutput()),
    };
}

/** The devices, kept up to date: one plugged in or out, the microphone allowed or blocked. */
export function useAudioDevices(): [AudioDevices | undefined, () => Promise<void>] {
    const [devices, setDevices] = useState<AudioDevices>();
    const refresh = useCallback(async () => setDevices(await readAudioDevices()), []);

    useEffect(() => {
        let gone = false;
        let permission: PermissionStatus | undefined;
        const onChange = (): void => {
            void readAudioDevices().then((read) => !gone && setDevices(read));
        };
        onChange();
        navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
        // Not every browser tells when the permission changes: look again when the person is back.
        window.addEventListener("focus", onChange);
        void microphonePermission().then((status) => {
            if (gone) return;
            permission = status;
            permission?.addEventListener?.("change", onChange);
        });
        return () => {
            gone = true;
            navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
            window.removeEventListener("focus", onChange);
            permission?.removeEventListener?.("change", onChange);
        };
    }, []);

    return [devices, refresh];
}

/** Uses this device from now on, on this computer. */
export async function chooseDevice(kind: AudioKind, choice: AudioChoice): Promise<void> {
    localStorage.setItem(nameKey(kind), choice.name);
    await MediaDeviceHandler.instance.setDevice(choice.id, kind);
}

/**
 * Opens the chosen microphone, or the default one while the chosen one is unplugged (Element refused to record then).
 * The choice is kept, for when it is plugged in again.
 */
export async function openMicrophone(audio: MediaTrackConstraints = {}): Promise<MediaStream> {
    const id = MediaDeviceHandler.getAudioInput();
    if (id && id !== DEFAULT_DEVICE) {
        try {
            return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: id } } });
        } catch (e) {
            if (!["OverconstrainedError", "NotFoundError"].includes((e as Error)?.name)) throw e;
            logger.warn("The chosen microphone is not there, using the default one");
        }
    }
    return navigator.mediaDevices.getUserMedia({ audio });
}

/** Why the microphone could not be opened. */
export type MicrophoneProblem = "blocked" | "blocked_by_computer" | "not_allowed" | "none" | "not_responding";

export async function microphoneProblem(error: unknown): Promise<MicrophoneProblem> {
    const name = (error as Error | undefined)?.name;
    if (name === "NotFoundError") return "none";
    if (name !== "NotAllowedError") return "not_responding";
    switch ((await microphonePermission())?.state) {
        case "denied":
            return "blocked";
        case "granted":
            return "blocked_by_computer";
        default:
            return "not_allowed"; // the question was closed without an answer
    }
}

/** The installed app has a menu where the browser has an address bar. */
export const isInstalledApp = (): boolean => window.matchMedia?.("(display-mode: standalone)").matches ?? false;

type SpeakerContext = AudioContext & { sinkId?: unknown; setSinkId?(id: string): Promise<void> };

/** What has played so far: these contexts are paused and used again, never closed. */
const followed = new Set<WeakRef<SpeakerContext>>();
let following = false;

async function moveToChosenSpeaker(context: SpeakerContext): Promise<void> {
    let id = MediaDeviceHandler.getAudioOutput();
    if (!id || id === DEFAULT_DEVICE) {
        id = "";
    } else {
        const devices = await navigator.mediaDevices.enumerateDevices();
        // Unplugged: the default speaker, rather than no sound at all
        if (!devices.some((d) => d.kind === MediaDeviceKindEnum.AudioOutput && d.deviceId === id)) id = "";
    }
    if ((context.sinkId ?? "") !== id) await context.setSinkId!(id);
}

const moveAll = (): void => {
    for (const ref of followed) {
        const context = ref.deref();
        if (!context || context.state === "closed") followed.delete(ref);
        else void moveToChosenSpeaker(context).catch((e) => logger.warn("Unable to change speaker", e));
    }
};

/** To call before playing something: it comes out of the chosen speaker, and follows a later change. */
export async function playOnChosenSpeaker(context: SpeakerContext): Promise<void> {
    if (!context.setSinkId) return;
    if (!following) {
        following = true;
        MediaDeviceHandler.instance.on(MediaDeviceHandlerEvent.AudioOutputChanged, moveAll);
        navigator.mediaDevices?.addEventListener?.("devicechange", moveAll);
    }
    if (![...followed].some((ref) => ref.deref() === context)) followed.add(new WeakRef(context));
    try {
        await moveToChosenSpeaker(context);
    } catch (e) {
        logger.warn("Unable to use the chosen speaker, using the default one", e);
    }
}

/** Marks per second in a recording (see RecorderWorklet). */
export const MARKS_PER_SECOND = 16;
const VOICE = 0.005;
const HEARD_MARKS = MARKS_PER_SECOND / 4;
const SILENT_MARKS = MARKS_PER_SECOND * 4;

/**
 * Whether somebody can be heard, from the amplitudes (0 to 1) measured so far: a quarter of a second of voice is
 * enough, whenever it comes; four seconds without it are not a pause any more. No measure (Safari, sometimes) says
 * nothing.
 */
export function hearVoice(amplitudes: number[]): "waiting" | "heard" | "silent" {
    let loud = 0;
    for (const amplitude of amplitudes) {
        if (amplitude > VOICE && ++loud >= HEARD_MARKS) return "heard";
    }
    return amplitudes.length >= SILENT_MARKS ? "silent" : "waiting";
}

let testAsked = false;
/** The settings are about to open on "Audio": start testing the microphone at once. */
export const askMicrophoneTest = (): void => {
    testAsked = true;
};
export const takeMicrophoneTest = (): boolean => {
    const asked = testAsked;
    testAsked = false;
    return asked;
};
