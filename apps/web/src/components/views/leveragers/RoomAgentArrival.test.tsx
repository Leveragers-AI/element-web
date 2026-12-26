/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import { type Room } from "matrix-js-sdk/src/matrix";

import { RoomAgentGate, RoomAgentIntro } from "./RoomAgentArrival";
import * as roomAgent from "../../../utils/leveragers/roomAgent";

vi.mock("../avatars/BaseAvatar", () => ({ default: () => null }));

const agent = (name: string, label: string, main = false): roomAgent.SpaceAgent => ({
    name,
    label,
    main,
    mxid: `@${name}:s`,
});
const main = agent("main", "Nagomi", true);
const hibiki = agent("hibiki", "Hibiki");

describe("the arrival of the chosen agent", () => {
    const room = { roomId: "!room", name: "Website", client: undefined } as unknown as Room;
    const space = { roomId: "!space", getMember: () => null } as unknown as Room;
    const offer = { agents: [main, hibiki], main, canCreate: true };
    const found = (value: Partial<roomAgent.RoomAgent>): roomAgent.RoomAgent => ({
        status: "here",
        agent: hibiki,
        creating: false,
        offer,
        space,
        ...value,
    });
    let read: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        read = vi.spyOn(roomAgent, "readRoomAgent");
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const gate = () => render(<RoomAgentGate room={room}>message bar</RoomAgentGate>);

    it("leaves the message bar alone in any other room", () => {
        read.mockReturnValue(undefined);
        gate();
        expect(screen.getByText("message bar")).toBeInTheDocument();
    });

    it("closes the message bar until the agent is there, then says when it is missing", () => {
        vi.useFakeTimers();
        read.mockReturnValue(found({ status: "arriving", nextIn: 1000 }));
        gate();
        expect(screen.queryByText("message bar")).toBeNull();
        expect(screen.getByText("Hibiki is on the way…")).toBeInTheDocument();
        read.mockReturnValue(found({ status: "missing", nextIn: 1000 }));
        act(() => void vi.advanceTimersByTime(1100));
        expect(screen.getByText("Choose who answers you")).toBeInTheDocument();
        read.mockReturnValue(undefined);
        act(() => void vi.advanceTimersByTime(1100));
        expect(screen.getByText("message bar")).toBeInTheDocument();
    });

    it("says who answers in the room", () => {
        const { rerender } = render(<RoomAgentIntro room={room} found={found({})} />);
        expect(screen.getByText("Hibiki answers you in this room.")).toBeInTheDocument();
        rerender(<RoomAgentIntro room={room} found={found({ agent: main, creating: true })} />);
        expect(screen.getByText("Nagomi asks you a few questions to create your new agent.")).toBeInTheDocument();
    });

    it("offers to ask again, or to continue with the main agent", async () => {
        const ask = vi.spyOn(roomAgent, "askForAgent").mockResolvedValue({ event_id: "$e" });
        render(<RoomAgentIntro room={room} found={found({ status: "missing" })} />);
        await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Retry" })));
        expect(ask).toHaveBeenLastCalledWith(space, "!room", { name: "hibiki" });
        await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Continue with Nagomi" })));
        expect(ask).toHaveBeenLastCalledWith(space, "!room", { name: "main" });
    });

    it("only offers to ask again for the main agent", () => {
        render(<RoomAgentIntro room={room} found={found({ status: "missing", agent: main })} />);
        expect(screen.getAllByRole("button")).toHaveLength(1);
    });
});
