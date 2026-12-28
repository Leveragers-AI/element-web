/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { flushPromises, getMockClientWithEventEmitter, mkEvent, mkSpace, mockClientMethodsUser } from "test-utils";

import CreateRoomDialog from "./CreateRoomDialog";

const ME = "@alice:server.org";
const MAIN = "@alice.main:server.org";

describe("<CreateRoomDialog /> with the agents of the space", () => {
    let client: MatrixClient;
    beforeEach(() => {
        client = getMockClientWithEventEmitter({
            ...mockClientMethodsUser(ME),
            getDomain: vi.fn().mockReturnValue("server.org"),
            getClientWellKnown: vi.fn().mockReturnValue({}),
            doesServerForceEncryptionForPreset: vi.fn().mockResolvedValue(false),
        }) as unknown as MatrixClient;
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function open(names?: string[], create = true) {
        const space = mkSpace(client, "!space:server.org");
        space.getMember = vi.fn().mockReturnValue(null);
        space.loadMembersIfNeeded = vi.fn().mockResolvedValue(true);
        const list = mkEvent({
            event: true,
            type: "com.leveragers.agents",
            room: space.roomId,
            user: MAIN,
            skey: "",
            content: {
                v: 1,
                users: [ME],
                create,
                agents: names?.map((name) => ({ name, label: name, mxid: `@alice.${name}:server.org` })),
            },
        });
        space.currentState.getStateEvents = vi.fn((type: string) =>
            names && type === "com.leveragers.agents" ? list : null,
        ) as any;
        const onFinished = vi.fn();
        render(<CreateRoomDialog parentSpace={space} onFinished={onFinished} />);
        await flushPromises();
        return onFinished;
    }

    const submit = async (label: string) => {
        fireEvent.click(screen.getByRole("button", { name: label }));
        await flushPromises();
    };

    it("is Element's window when the server lists no agent", async () => {
        const onFinished = await open();
        expect(screen.queryByText("With which agent?")).toBeNull();
        expect(screen.getByLabelText("Topic (optional)")).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sales" } });
        await submit("Create room");
        expect(onFinished.mock.calls[0][1]).not.toHaveProperty("spaceChildContent");
    });

    it("chooses the main agent unless told otherwise", async () => {
        const onFinished = await open(["hibiki", "main"]);
        expect(screen.getAllByRole("radio")[0]).toBeChecked();
        expect(screen.queryByLabelText("Topic (optional)")).toBeNull();
        fireEvent.change(screen.getByLabelText("Room name"), { target: { value: "Sales" } });
        await submit("Create room");
        expect(onFinished).toHaveBeenCalledWith(
            true,
            expect.objectContaining({
                name: "Sales",
                spaceChildContent: { "com.leveragers.agent": { v: 1, name: "main" } },
            }),
        );
    });

    it("creates the room with the chosen agent", async () => {
        const onFinished = await open(["main", "hibiki"]);
        fireEvent.change(screen.getByLabelText("Room name"), { target: { value: "Website" } });
        fireEvent.click(screen.getByRole("radio", { name: "hibiki" }));
        await submit("Create room");
        expect(onFinished.mock.calls[0][1].spaceChildContent).toEqual({
            "com.leveragers.agent": { v: 1, name: "hibiki" },
        });
    });

    it("asks for a name, except for the room of a new agent", async () => {
        const onFinished = await open(["main", "hibiki"]);
        await submit("Create room");
        expect(onFinished).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("radio", { name: /Create a new agent/ }));
        await submit("Continue");
        expect(onFinished).toHaveBeenCalledWith(
            true,
            expect.objectContaining({
                name: "New agent",
                spaceChildContent: { "com.leveragers.agent": { v: 1, new: true, unnamed: true } },
            }),
        );
    });

    it("asks nothing when there is a single agent, but offers to create another", async () => {
        const onFinished = await open(["main"]);
        expect(screen.queryByRole("radio")).toBeNull();
        await submit("Create a new agent instead");
        expect(onFinished.mock.calls[0][1].spaceChildContent["com.leveragers.agent"].new).toBe(true);
    });

    it("does not offer to create an agent when the server does not allow it", async () => {
        await open(["main", "hibiki"], false);
        expect(screen.queryByText("Create a new agent")).toBeNull();
        expect(screen.getAllByRole("radio")).toHaveLength(2);
    });

    it("searches a long list, and always shows the chosen agent", async () => {
        const onFinished = await open(["main", "hibiki", "kaname", "Comptabilité", "juridique", "veille", "support"]);
        const search = screen.getByRole("searchbox");
        fireEvent.change(search, { target: { value: "comptabilite" } });
        // The result, the chosen agent, a new agent.
        expect(screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
            expect.stringContaining("Comptabilité"),
            expect.stringContaining("Main agent"),
            expect.stringContaining("Create a new agent"),
        ]);
        fireEvent.keyDown(search, { key: "Enter" });
        await flushPromises();
        expect(onFinished).not.toHaveBeenCalled();
        expect(screen.getByRole("radio", { name: "Comptabilité" })).toBeChecked();
        fireEvent.change(search, { target: { value: "zzz" } });
        expect(screen.getByText("No agent with that name.")).toBeInTheDocument();
        expect(screen.getByRole("radio", { name: "Comptabilité" })).toBeInTheDocument();
    });

    it("shows the chosen agent again once the search is cleared", async () => {
        await open(["main", "hibiki", "kaname", "juridique", "veille", "support", "Comptabilité"]);
        const list = document.querySelector<HTMLElement>(".mx_LeveragersAgentChoice_list")!;
        const box = (top: number, height: number): DOMRect => ({ top, height, bottom: top + height }) as DOMRect;
        list.getBoundingClientRect = () => box(100, 270);
        Object.defineProperty(list, "clientHeight", { value: 270 });
        const search = screen.getByRole("searchbox");
        fireEvent.change(search, { target: { value: "compta" } });
        const radio = screen.getByRole("radio", { name: "Comptabilité" });
        fireEvent.click(radio);
        radio.closest("label")!.getBoundingClientRect = () => box(460, 60);
        fireEvent.change(search, { target: { value: "" } });
        expect(list.scrollTop).toBe(255);
    });
});
