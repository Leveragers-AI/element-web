/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type AriaRole, type JSX, type Ref, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@vector-im/compound-web";

import { type ViewModel, useViewModel } from "../../../core/viewmodel";

/**
 * Leveragers: delays before reloading an avatar image that failed to load, when there is no other URL to try.
 */
export const AVATAR_RETRY_DELAYS_MS = [1000, 5000];

/**
 * Data provided by the ViewModel to render a room avatar.
 */
export interface RoomAvatarViewSnapshot {
    /**
     * Rendered size of the avatar in CSS units, e.g. `"36px"`.
     */
    size: string;
    /**
     * Display name of the room, used for the initial-letter fallback.
     */
    name: string;
    /**
     * Room ID (or DM user ID) used for consistent hash-colour generation.
     */
    idName?: string;
    /**
     * Priority-ordered list of avatar image URLs to try. The view cycles
     * through them on image load error.
     */
    urls: string[];
    /**
     * Avatar shape – round for regular rooms, square for spaces.
     */
    type: "round" | "square";
    /**
     * Whether the avatar should respond to clicks.
     */
    isClickable: boolean;
    /**
     * Optional additional CSS class names applied to the avatar element.
     */
    className?: string;
    /**
     * Accessible label announced by assistive technologies.
     * Defaults to `"Avatar"`.
     */
    altText?: string;
    /**
     * Browser tooltip shown on hover.
     */
    title?: string;
    /**
     * Tab index forwarded to the avatar element.
     */
    tabIndex?: number;
    /**
     * ARIA role override for the avatar element.
     */
    role?: AriaRole;
    /**
     * When `true`, hides the avatar from the accessibility tree.
     */
    ariaHidden?: boolean;
}

/**
 * Actions the host application can invoke on the room avatar ViewModel.
 */
export interface RoomAvatarViewActions {
    /**
     * Invoked when the user clicks the avatar.
     */
    onClick: () => void;
}

/**
 * Combined ViewModel type accepted by {@link RoomAvatarView}.
 */
export type RoomAvatarViewModel = ViewModel<RoomAvatarViewSnapshot, RoomAvatarViewActions>;

interface RoomAvatarViewProps {
    /**
     * ViewModel providing room avatar state and the click action.
     */
    vm: RoomAvatarViewModel;
    /**
     * Ref forwarded to the underlying avatar element.
     */
    ref?: Ref<HTMLButtonElement | HTMLSpanElement>;
}

/**
 * Renders a room avatar image with initial-letter fallback.
 *
 * Rendering data, styling hooks, and accessibility attributes are supplied
 * through the ViewModel snapshot.
 */
export function RoomAvatarView({ vm, ref }: Readonly<RoomAvatarViewProps>): JSX.Element {
    const {
        name,
        idName,
        urls,
        type,
        size,
        isClickable,
        className,
        altText = "Avatar",
        title,
        tabIndex,
        role,
        ariaHidden,
    } = useViewModel(vm);

    const [urlIndex, setUrlIndex] = useState(0);
    // Leveragers: failures of the last URL so far, and whether a reload of it is pending.
    const [retries, setRetries] = useState(0);
    const [waiting, setWaiting] = useState(false);
    const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    // Reset to the first URL whenever the list changes.
    useEffect(() => {
        setUrlIndex(0);
        setRetries(0);
        setWaiting(false);
        clearTimeout(retryTimer.current);
    }, [urls]);

    useEffect(() => () => clearTimeout(retryTimer.current), []);

    const onError = useCallback(() => {
        // Leveragers: the last URL is reloaded a few times before giving up, since a request can fail only for a
        // moment (media fetched right after start-up, before the service worker that authenticates it is in place).
        if (urlIndex === urls.length - 1 && retries < AVATAR_RETRY_DELAYS_MS.length) {
            setWaiting(true);
            retryTimer.current = setTimeout(() => {
                setRetries((n) => n + 1);
                setWaiting(false);
            }, AVATAR_RETRY_DELAYS_MS[retries]);
            return;
        }
        setUrlIndex((i) => i + 1);
    }, [urlIndex, urls.length, retries]);

    // While a reload is pending the initial letter shows; the image comes back as a new request.
    const src = waiting ? undefined : urls[urlIndex];

    // Avatar's default role="img" is invalid ARIA once it renders as a <button> (onClick set).
    const extraProps: { "role"?: AriaRole; "aria-live"?: "off"; "aria-label"?: string } = {};
    if (role) {
        extraProps.role = role;
    } else if (isClickable) {
        extraProps.role = "button";
        extraProps["aria-live"] = "off";
    } else if (!src) {
        extraProps.role = "presentation";
        extraProps["aria-label"] = undefined;
    }

    return (
        <Avatar
            ref={ref}
            src={src}
            id={idName ?? ""}
            name={name}
            type={type}
            size={size}
            className={className}
            aria-label={altText}
            onError={onError}
            title={title}
            onClick={isClickable ? vm.onClick : undefined}
            tabIndex={tabIndex}
            aria-hidden={ariaHidden}
            data-testid="avatar-img"
            {...extraProps}
        />
    );
}
