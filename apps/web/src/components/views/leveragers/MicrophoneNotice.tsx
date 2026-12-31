/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useState } from "react";
import { Button, IconButton, Menu, MenuItem, RadioMenuItem, Separator } from "@vector-im/compound-web";
import {
    CloseIcon,
    InfoIcon,
    MicOffIcon,
    MicOnIcon,
    SettingsIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { _t } from "../../../languageHandler";
import {
    type AudioChoice,
    DEFAULT_DEVICE,
    hearVoice,
    isInstalledApp,
    type MicrophoneProblem,
    useAudioDevices,
} from "../../../utils/leveragers/audioDevices";

const LOOK_EVERY_MS = 250;
const INFO_MS = 6000;

export const deviceLabel = ({ id, name }: AudioChoice): string => {
    if (id !== DEFAULT_DEVICE) return name || _t("leveragers_audio|unnamed");
    return name ? _t("leveragers_audio|default_named", { name }) : _t("leveragers_audio|default");
};

export function problemTitle(problem: MicrophoneProblem): string {
    switch (problem) {
        case "blocked":
            return _t("leveragers_audio|blocked");
        case "blocked_by_computer":
            return _t("leveragers_audio|blocked_by_computer");
        case "not_allowed":
            return _t("leveragers_audio|not_allowed");
        case "none":
            return _t("leveragers_audio|none");
        case "not_responding":
            return _t("leveragers_audio|not_responding");
    }
}

export function problemHelp(problem: MicrophoneProblem): string {
    switch (problem) {
        case "blocked":
            return isInstalledApp()
                ? _t("leveragers_audio|blocked_help_app")
                : _t("leveragers_audio|blocked_help_browser");
        case "blocked_by_computer":
            return _t("leveragers_audio|blocked_by_computer_help");
        case "not_allowed":
            return _t("leveragers_audio|not_allowed_help");
        case "none":
            return _t("leveragers_audio|none_help");
        case "not_responding":
            return _t("leveragers_audio|not_responding_help");
    }
}

interface Props {
    /** The voice message being recorded. */
    recorder?: VoiceMessageRecording;
    /** Why it could not be. */
    problem?: MicrophoneProblem;
    /** This recording started because another microphone was chosen here. */
    changed: boolean;
    onChoose: (microphone: AudioChoice) => void;
    onOpenSettings: (test: boolean) => void;
    onRetry: () => void;
    onClose: () => void;
}

/** Above the bar while a voice message is recorded: nobody is heard, the microphone is not the usual one, or fails. */
export default function MicrophoneNotice(props: Props): JSX.Element | null {
    const { recorder, problem, changed, onClose } = props;
    const [devices] = useAudioDevices();
    const [silent, setSilent] = useState(false);
    const [infoOver, setInfoOver] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);

    useEffect(() => {
        if (!recorder) return;
        const looking = window.setInterval(() => {
            const heard = hearVoice(recorder.amplitudes);
            setSilent(heard === "silent");
            if (heard === "heard") window.clearInterval(looking);
        }, LOOK_EVERY_MS);
        const info = window.setTimeout(() => setInfoOver(true), INFO_MS);
        return () => {
            window.clearInterval(looking);
            window.clearTimeout(info);
        };
    }, [recorder]);

    // Allowed again, or plugged in: the notice has nothing to say any more
    const solved =
        !!devices &&
        ((problem === "blocked" && devices.permission !== "denied") ||
            (problem === "none" && devices.microphones.choices.length > 0));
    useEffect(() => {
        if (solved) onClose();
    }, [solved, onClose]);

    if (problem) {
        return (
            <Notice kind="warning" icon={MicOffIcon} title={problemTitle(problem)} text={problemHelp(problem)}>
                {problem !== "blocked" && (
                    <Button size="md" kind="secondary" onClick={props.onRetry}>
                        {_t("action|retry")}
                    </Button>
                )}
                <IconButton size="28px" aria-label={_t("action|close")} onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Notice>
        );
    }
    if (!recorder || !devices) return null;

    const { choices, current, missing } = devices.microphones;
    const name = current.name || _t("leveragers_audio|default_microphone");
    if (changed && !infoOver && !menuOpen) {
        return <Notice icon={MicOnIcon} title={_t("leveragers_audio|changed")} text={name} />;
    }

    const change =
        choices.length > 1 ? (
            <Menu
                title={_t("leveragers_audio|microphone")}
                open={menuOpen}
                onOpenChange={setMenuOpen}
                side="top"
                align="end"
                trigger={
                    <Button size="md" kind="secondary">
                        {_t("leveragers_audio|change")}
                    </Button>
                }
            >
                {choices.map((choice) => (
                    <RadioMenuItem
                        key={choice.id}
                        label={deviceLabel(choice)}
                        checked={choice.id === current.id}
                        onSelect={() => choice.id !== current.id && props.onChoose(choice)}
                    />
                ))}
                <Separator />
                <MenuItem
                    Icon={SettingsIcon}
                    label={_t("leveragers_audio|settings")}
                    onSelect={() => props.onOpenSettings(false)}
                />
            </Menu>
        ) : (
            <Button size="md" kind="secondary" onClick={() => props.onOpenSettings(true)}>
                {_t("leveragers_audio|test_microphone")}
            </Button>
        );

    if (missing && !silent && (!infoOver || menuOpen)) {
        return (
            <Notice
                icon={InfoIcon}
                title={_t("leveragers_audio|unplugged", { name: missing })}
                text={_t("leveragers_audio|recording_with", { name })}
            >
                {change}
            </Notice>
        );
    }
    // Not taken away from under the menu, should a voice be heard meanwhile
    if (!silent && !menuOpen) return null;
    return (
        <Notice
            kind="warning"
            icon={MicOffIcon}
            title={_t("leveragers_audio|not_heard_title")}
            text={_t("leveragers_audio|in_use", { name })}
        >
            {change}
        </Notice>
    );
}

function Notice(props: {
    kind?: "warning";
    icon: React.ComponentType<React.SVGAttributes<SVGElement>>;
    title: string;
    text: string;
    children?: ReactNode;
}): JSX.Element {
    const Icon = props.icon;
    return (
        <div className="mx_LeveragersMicrophoneNotice" data-kind={props.kind}>
            <Icon width="20" height="20" aria-hidden />
            <p>
                <b>{props.title}</b>
                <span>{props.text}</span>
            </p>
            {props.children}
        </div>
    );
}
