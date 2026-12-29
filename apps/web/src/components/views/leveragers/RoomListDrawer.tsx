/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type PropsWithChildren, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import SidebarIcon from "@vector-im/compound-design-tokens/assets/web/icons/sidebar";
import { Panel } from "@element-hq/web-shared-components";

import { _t } from "../../../languageHandler";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { type ViewRoomPayload } from "../../../dispatcher/payloads/ViewRoomPayload";
import {
    closeRoomList,
    sidePanelOpened,
    toggleRoomList,
    useNarrowWindow,
    useRoomListOpen,
} from "../../../utils/leveragers/roomListDrawer";

/** The room list in its usual column; nothing there on a narrow window, where RoomListDrawer has it. */
export function RoomListColumn({ children }: PropsWithChildren): JSX.Element | null {
    return useNarrowWindow() ? null : <>{children}</>;
}

/** Rendered beside a panel open on the right: with it, the room list gives its column up sooner. */
export function SidePanelOpen(): null {
    // Before the screen is painted, so that the conversation is never seen squeezed between the two.
    useLayoutEffect(() => sidePanelOpened(), []);
    return null;
}

/** The conversation's column. On a narrow window its edge cannot be dragged: the list beside it is hidden. */
export function RoomPanel({ children }: PropsWithChildren): JSX.Element {
    return (
        <Panel className="mx_LeftPanel_panel" disabled={useNarrowWindow()}>
            {children}
        </Panel>
    );
}

/**
 * The conversation and, on a narrow window, the button that opens the room list over it (Leveragers).
 * The button keeps its place when the list is open, so the same tap closes it.
 */
export function RoomListDrawer({ roomList, children }: PropsWithChildren<{ roomList: ReactNode }>): JSX.Element {
    const narrow = useNarrowWindow();
    const open = useRoomListOpen() && narrow;
    const drawer = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);

    const dismiss = (): void => {
        closeRoomList();
        button.current?.focus();
    };

    useEffect(() => {
        if (!narrow) return;
        const dispatcherRef = defaultDispatcher.register((payload) => {
            // Switching space also opens a room (context_switch), but there the list is what the person came for.
            if (payload.action === Action.ViewRoom && !(payload as ViewRoomPayload).context_switch) closeRoomList();
        });
        return () => {
            defaultDispatcher.unregister(dispatcherRef);
            // A wider window has its column back: coming back to a narrow one starts closed.
            closeRoomList();
        };
    }, [narrow]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (ev: KeyboardEvent): void => {
            // A menu or a dialog opened from the list closes first: its focus is outside the drawer.
            // The space bar stays beside the drawer and opens it.
            const target = ev.target as Element;
            const ours =
                target === document.body ||
                target === button.current ||
                drawer.current?.contains(target) ||
                target.closest(".mx_SpacePanel");
            if (ev.key !== "Escape" || ev.defaultPrevented || !ours) return;
            ev.preventDefault();
            closeRoomList();
            button.current?.focus();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [open]);

    const label = open ? _t("leveragers_drawer|hide") : _t("leveragers_drawer|show");

    return (
        <>
            {narrow && (
                <>
                    <button
                        ref={button}
                        type="button"
                        className="mx_LeveragersRoomListDrawer_button"
                        aria-label={label}
                        title={label}
                        aria-expanded={open}
                        aria-controls="mx_LeveragersRoomListDrawer"
                        onClick={toggleRoomList}
                    >
                        <SidebarIcon aria-hidden={true} />
                    </button>
                    <div
                        ref={drawer}
                        id="mx_LeveragersRoomListDrawer"
                        className="mx_LeveragersRoomListDrawer"
                        data-open={open}
                        inert={!open}
                    >
                        {roomList}
                    </div>
                    {/* From the keyboard, Escape and the button above close the list */}
                    {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events */}
                    <div className="mx_LeveragersRoomListDrawer_veil" data-open={open} onClick={dismiss} />
                </>
            )}
            <div className="mx_RoomView_wrapper" inert={open}>
                {children}
            </div>
        </>
    );
}
