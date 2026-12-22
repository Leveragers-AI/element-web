/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";

import { _t } from "../../../languageHandler";

interface Props {
    /** "here": this window may take the session; "paused": another window took it from this one. */
    kind: "here" | "paused";
    /** The single action of the screen: take the session in this window. */
    onAction: () => void;
}

function Mark(): JSX.Element {
    return (
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
                d="M25.4887 0H2.51132C1.12436 0 0 1.12436 0 2.51132V25.4887C0 26.8756 1.12436 28 2.51132 28H25.4887C26.8756 28 28 26.8756 28 25.4887V2.51132C28 1.12436 26.8756 0 25.4887 0Z"
                fill="#2CF8E5"
            />
            <path
                d="M10.6581 5.47342C11.1541 4.97743 12.0029 5.32902 12.0029 6.03093V20.4271C12.0029 21.1692 12.9333 21.4994 13.4017 20.9243L19.7955 13.0689C20.2639 12.4938 21.1943 12.8253 21.1943 13.5662V21.9866C21.1943 22.4223 20.8415 22.7752 20.4058 22.7752H7.35569C6.91998 22.7752 6.56714 22.4223 6.56714 21.9866V10.7849C6.56714 10.6041 6.62992 10.4283 6.74419 10.2876L10.6581 5.47342Z"
                fill="#0A082B"
            />
            <path
                d="M19.2042 9.68116C20.4345 9.68116 21.4318 8.68386 21.4318 7.45362C21.4318 6.22338 20.4345 5.22607 19.2042 5.22607C17.974 5.22607 16.9767 6.22338 16.9767 7.45362C16.9767 8.68386 17.974 9.68116 19.2042 9.68116Z"
                fill="#0A082B"
            />
        </svg>
    );
}

/** Two stacked windows: the app is open somewhere else. */
function WindowsIcon(): JSX.Element {
    return (
        <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <rect x="7.5" y="3.5" width="13" height="10" rx="2" />
            <path d="M7.5 6.5h13" />
            <path d="M16.5 16.5v1a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h2" />
        </svg>
    );
}

function PauseIcon(): JSX.Element {
    return (
        <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="12" r="8.5" />
            <path d="M10 9v6M14 9v6" />
        </svg>
    );
}

/** The texts of each screen, as literal keys for the translation tools. */
function texts(kind: Props["kind"]): { title: string; description: string; action: string } {
    if (kind === "here") {
        return {
            title: _t("leveragers_session_lock|here_title"),
            description: _t("leveragers_session_lock|here_description"),
            action: _t("leveragers_session_lock|here_action"),
        };
    }
    return {
        title: _t("leveragers_session_lock|paused_title"),
        description: _t("leveragers_session_lock|paused_description"),
        action: _t("leveragers_session_lock|paused_action"),
    };
}

/**
 * Leveragers: the screen shown when Agents is open in two windows of the same browser, in the plain layout of our
 * passage and error pages (brand on top, an icon, a title, one sentence, one button). Element's own screens said
 * the other window would be "disconnected": it is paused, nothing is signed out.
 */
export function SessionLockScreen({ kind, onAction }: Props): JSX.Element {
    const t = texts(kind);
    return (
        <div className="mx_LeveragersSessionLock">
            <header className="mx_LeveragersSessionLock_header">
                <div className="mx_LeveragersSessionLock_lockup">
                    <Mark />
                    <div>
                        <b>Agents</b>
                        <i>by Leveragers</i>
                    </div>
                </div>
            </header>
            <main className="mx_LeveragersSessionLock_main">
                <div className="mx_LeveragersSessionLock_box">
                    <div className="mx_LeveragersSessionLock_icon">
                        {kind === "here" ? <WindowsIcon /> : <PauseIcon />}
                    </div>
                    <h1>{t.title}</h1>
                    <p>{t.description}</p>
                    <button type="button" className="mx_LeveragersSessionLock_button" onClick={onAction}>
                        {t.action}
                    </button>
                </div>
            </main>
        </div>
    );
}
