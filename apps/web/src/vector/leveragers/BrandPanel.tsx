/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";

import { _t } from "../../languageHandler";

/** Decorative icons used on the Leveragers entry screens. */
export function Icon({
    name,
    size = 16,
}: {
    name: "shield" | "lock" | "window" | "bell" | "check";
    size?: number;
}): JSX.Element {
    const paths: Record<typeof name, JSX.Element> = {
        shield: (
            <>
                <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
                <path d="m9 12 2 2 4-4" />
            </>
        ),
        lock: (
            <>
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </>
        ),
        window: (
            <>
                <rect x="3" y="4" width="18" height="14" rx="2" />
                <path d="M8 21h8" />
            </>
        ),
        bell: (
            <>
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </>
        ),
        check: <path d="M20 6 9 17l-5-5" />,
    };
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={name === "check" ? 2.25 : 2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {paths[name]}
        </svg>
    );
}

function Mark(): JSX.Element {
    return (
        <svg width="36" height="36" viewBox="0 0 28 28" role="img" aria-label="Leveragers">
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

/** Shared brand and privacy panel. The pitch can contain text or an installation demo. */
export function BrandPanel({ children }: { children: ReactNode }): JSX.Element {
    return (
        <aside className="lvgI-brand">
            <div className="lvgI-lockup">
                <Mark />
                <div>
                    <p className="lvgI-name lvgI-display">Agents</p>
                    <p className="lvgI-by">by Leveragers</p>
                </div>
            </div>
            <div className="lvgI-pitch">
                <h2>{_t("leveragers_install|brand_title")}</h2>
                {children}
            </div>
            <ul>
                <li>
                    <Icon name="shield" />
                    {_t("leveragers_install|brand_encrypted")}
                </li>
                <li>
                    <Icon name="lock" />
                    {_t("leveragers_install|brand_private")}
                </li>
            </ul>
        </aside>
    );
}
