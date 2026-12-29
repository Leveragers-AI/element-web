/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "test-utils-rtl";

import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { closeRoomList, withRoomList } from "../../../utils/leveragers/roomListDrawer";
import { RoomListColumn, RoomListDrawer, SidePanelOpen } from "./RoomListDrawer";

describe("RoomListDrawer", () => {
    let narrow: boolean;
    let medium: boolean;
    let onChange: Set<() => void>;

    const setNarrow = (value: boolean): void =>
        act(() => {
            narrow = value;
            onChange.forEach((listener) => listener());
        });
    const viewRoom = (extra = {}): void =>
        act(() => defaultDispatcher.dispatch({ action: Action.ViewRoom, room_id: "!r:x", ...extra }, true));
    const show = (): HTMLElement => screen.getByRole("button", { name: "Show conversations" });
    const isOpen = (): boolean => screen.queryByRole("button", { name: "Hide conversations" }) !== null;
    const renderBoth = (): ReturnType<typeof render> => {
        const list = <button>A room</button>;
        return render(
            <>
                <div data-testid="column">
                    <RoomListColumn>{list}</RoomListColumn>
                </div>
                <RoomListDrawer roomList={list}>
                    <input aria-label="Message" />
                </RoomListDrawer>
            </>,
        );
    };

    beforeEach(() => {
        narrow = true;
        medium = false;
        onChange = new Set();
        vi.spyOn(window, "matchMedia").mockImplementation(
            (query) =>
                ({
                    get matches() {
                        return narrow || (medium && query.includes("1099"));
                    },
                    addEventListener: (_: string, listener: () => void) => onChange.add(listener),
                    removeEventListener: (_: string, listener: () => void) => onChange.delete(listener),
                }) as unknown as MediaQueryList,
        );
    });

    afterEach(() => {
        act(() => closeRoomList());
        vi.restoreAllMocks();
    });

    it("leaves the list in its column on a wide window", () => {
        narrow = false;
        renderBoth();
        expect(screen.getByTestId("column")).toHaveTextContent("A room");
        expect(screen.getAllByText("A room")).toHaveLength(1);
        expect(screen.queryByRole("button", { name: "Show conversations" })).toBeNull();
    });

    it("gives the column up on a medium window while a panel is open on the right", () => {
        narrow = false;
        medium = true;
        renderBoth();
        expect(screen.getByTestId("column")).toHaveTextContent("A room");
        const panel = render(<SidePanelOpen />);
        expect(screen.getByTestId("column")).toBeEmptyDOMElement();
        expect(show()).toBeInTheDocument();
        panel.unmount();
        expect(screen.getByTestId("column")).toHaveTextContent("A room");
        expect(screen.queryByRole("button", { name: "Show conversations" })).toBeNull();
    });

    it("opens the list over the conversation, which is then out of reach", () => {
        const { container } = renderBoth();
        expect(screen.getByTestId("column")).toBeEmptyDOMElement();
        const drawer = container.querySelector(".mx_LeveragersRoomListDrawer")!;
        const room = container.querySelector(".mx_RoomView_wrapper")!;
        expect(drawer).toHaveAttribute("inert");
        expect(room).not.toHaveAttribute("inert");

        fireEvent.click(show());
        expect(isOpen()).toBe(true);
        expect(drawer).not.toHaveAttribute("inert");
        expect(room).toHaveAttribute("inert");

        fireEvent.click(screen.getByRole("button", { name: "Hide conversations" }));
        expect(isOpen()).toBe(false);
    });

    it("closes once a room is chosen, not when a space is switched", () => {
        renderBoth();
        fireEvent.click(show());
        viewRoom({ context_switch: true });
        expect(isOpen()).toBe(true);
        viewRoom();
        expect(isOpen()).toBe(false);
    });

    it("closes with the veil or Escape and gives the focus back to the button", () => {
        const { container } = renderBoth();
        fireEvent.click(show());
        fireEvent.click(container.querySelector(".mx_LeveragersRoomListDrawer_veil")!);
        expect(isOpen()).toBe(false);
        expect(show()).toHaveFocus();

        fireEvent.click(show());
        fireEvent.keyDown(screen.getByText("A room"), { key: "Escape" });
        expect(isOpen()).toBe(false);
        expect(show()).toHaveFocus();
    });

    it("closes with Escape from the space bar, which opened it", () => {
        const bar = document.body.appendChild(document.createElement("div"));
        bar.className = "mx_SpacePanel";
        const space = bar.appendChild(document.createElement("button"));
        renderBoth();
        fireEvent.click(show());
        fireEvent.keyDown(space, { key: "Escape" });
        expect(isOpen()).toBe(false);
        bar.remove();
    });

    it("stays open when Escape closes something opened from the list", () => {
        renderBoth();
        const menu = document.body.appendChild(document.createElement("button"));
        fireEvent.click(show());
        fireEvent.keyDown(menu, { key: "Escape" });
        expect(isOpen()).toBe(true);
        menu.remove();
    });

    it("starts closed again after the window was wide", () => {
        renderBoth();
        fireEvent.click(show());
        setNarrow(false);
        expect(screen.getByTestId("column")).toHaveTextContent("A room");
        setNarrow(true);
        expect(isOpen()).toBe(false);
    });

    it("opens from the space bar: the selected space toggles it, another space is activated first", () => {
        renderBoth();
        const activate = vi.fn();
        act(() => withRoomList(true, activate)());
        expect(isOpen()).toBe(true);
        act(() => withRoomList(true, activate)());
        expect(isOpen()).toBe(false);
        expect(activate).not.toHaveBeenCalled();

        act(() => withRoomList(false, activate)());
        expect(activate).toHaveBeenCalledTimes(1);
        expect(isOpen()).toBe(true);
    });

    it("leaves the space bar as it is on a wide window", () => {
        narrow = false;
        renderBoth();
        const activate = vi.fn();
        withRoomList(true, activate)();
        expect(activate).toHaveBeenCalledTimes(1);
        setNarrow(true);
        expect(isOpen()).toBe(false);
    });
});
