/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";
import { type Room } from "matrix-js-sdk/src/matrix";

import { extract, RoomSearchResults, shortDate } from "./RoomSearchResults";
import { type RoomSearch, type RoomSearchState } from "../../../utils/leveragers/roomSearch";
import { SDKContext } from "../../../contexts/SDKContext";
import { type SDKContextClass } from "../../../contexts/SDKContextClass";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";

vi.mock("../avatars/MemberAvatar", () => ({ default: () => null }));

const TS = new Date(2025, 9, 5, 9).getTime();

describe("<RoomSearchResults />", () => {
    const room = { roomId: "!r", getMember: () => ({ name: "Kimi" }) } as unknown as Room;
    const search = { more: vi.fn(), select: vi.fn() };
    const hide = vi.fn();
    const base: RoomSearchState = {
        term: "lenoir",
        status: "done",
        results: [
            { id: "$2", sender: "@kimi:s", ts: TS, text: "", file: "Devis-Lenoir.pdf" },
            { id: "$1", sender: "@kimi:s", ts: TS, text: "Mme Lenoir a signé" },
        ],
        readBackTo: TS,
        unreadable: 0,
    };
    const show = (state: Partial<RoomSearchState> = {}) =>
        render(
            <SDKContext.Provider value={{ rightPanelStore: { hide } } as unknown as SDKContextClass}>
                <RoomSearchResults room={room} search={search as unknown as RoomSearch} state={{ ...base, ...state }} />
            </SDKContext.Provider>,
        );
    let dispatch: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
        document.querySelector(".mx_RoomView_body")?.remove();
    });

    it("lists the results with the word marked, and tells where the reading ended", () => {
        const { container } = show();
        expect(screen.getByRole("heading")).toHaveTextContent("2 results");
        expect([...container.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["Lenoir", "Lenoir"]);
        expect(screen.getByText(/Start of the conversation/)).toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("2 results");
    });

    it("shows the message in the conversation and stays open", () => {
        show();
        fireEvent.click(screen.getAllByRole("button")[1]);
        expect(search.select).toHaveBeenCalledWith("$1");
        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: "!r", event_id: "$1", highlighted: true }),
        );
        expect(hide).not.toHaveBeenCalled();
    });

    it("makes way for the conversation when there is no room for both", () => {
        const body = document.createElement("div");
        body.className = "mx_RoomView_body";
        Object.defineProperty(body, "clientWidth", { value: 200 });
        document.body.append(body);
        show();
        fireEvent.click(screen.getAllByRole("button")[0]);
        expect(hide).toHaveBeenCalledWith("!r");
    });

    it("offers to look further, or to resume", () => {
        const { unmount } = show({ status: "paused" });
        fireEvent.click(screen.getByRole("button", { name: "Search further" }));
        unmount();
        show({ status: "cut", results: [], readBackTo: undefined });
        expect(screen.getByText("Connection lost. The search could not start.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Resume the search" }));
        expect(search.more).toHaveBeenCalledTimes(2);
    });

    it("only says that everything was read when it was", () => {
        const { unmount } = show({ results: [] });
        expect(screen.getByText("No message with “lenoir”")).toBeInTheDocument();
        expect(screen.getByText(/The whole conversation was read/)).toBeInTheDocument();
        unmount();
        show({ results: [], unreadable: 3 });
        expect(screen.queryByText(/The whole conversation was read/)).toBeNull();
        expect(screen.getByText("3 messages can't be read on this computer.")).toBeInTheDocument();
    });

    it("cuts a long beginning before the word", () => {
        const text = `${"mot ".repeat(40)}Lenoir\nfin`;
        expect(extract(text, "lenoir")).toMatch(/^… mot .*Lenoir fin$/);
        expect(extract(text, "lenoir").length).toBeLessThan(70);
        expect(extract("Bonjour\n\nLenoir", "lenoir")).toBe("Bonjour Lenoir");
    });

    it("dates a message by the hour today, by the day before", () => {
        const now = new Date(2026, 11, 27, 18);
        expect(shortDate(new Date(2026, 11, 27, 9, 5).getTime(), now)).toMatch(/9:05/);
        expect(shortDate(new Date(2026, 11, 18).getTime(), now)).toMatch(/Dec 18/);
        expect(shortDate(TS, now)).toMatch(/2025/);
    });
});
