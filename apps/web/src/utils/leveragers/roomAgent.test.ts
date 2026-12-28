/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";

import {
    ARRIVAL_FORGOTTEN_MS,
    ARRIVAL_TIMEOUT_MS,
    askForAgent,
    readAgentOffer,
    readRoomAgent,
    roomAgentContent,
} from "./roomAgent";

const ME = "@camille:chat.example";
const MAIN = "@camille.main:chat.example";
const HIBIKI = "@camille.hibiki:chat.example";
const NOW = 1_800_000_000_000;

const LIST = {
    v: 1,
    users: [ME],
    create: true,
    agents: [
        { name: "hibiki", label: "Hibiki", mxid: HIBIKI, description: "Site web" },
        { name: "main", label: "Nagomi", mxid: MAIN },
    ],
};

interface Setup {
    list?: unknown;
    writer?: string;
    child?: Record<string, unknown>;
    childSender?: string;
    /** Age of the choice in ms. */
    age?: number;
    /** Same, as the browser counts it: a stored event looks new again. */
    localAge?: number;
    members?: Record<string, string>;
}

function setup({ list = LIST, writer = MAIN, child, childSender = ME, age = 0, localAge = age, members = {} }: Setup) {
    const event = (content: unknown, sender: string): MatrixEvent =>
        ({
            getContent: () => content,
            getSender: () => sender,
            getTs: () => NOW - age,
            localTimestamp: NOW - localAge,
        }) as MatrixEvent;
    const client: any = {
        getSafeUserId: () => ME,
        getRooms: () => [space],
        sendStateEvent: vi.fn().mockResolvedValue({}),
    };
    const space: any = {
        roomId: "!space",
        client,
        isSpaceRoom: () => true,
        currentState: {
            getStateEvents: (type: string, key: string) => {
                if (type === "com.leveragers.agents") return event(list, writer);
                return type === "m.space.child" && key === "!room" && child ? event(child, childSender) : null;
            },
        },
    };
    const all = Object.entries({ [ME]: "join", ...members }).map(([userId, membership]) => ({ userId, membership }));
    const room: any = {
        roomId: "!room",
        client,
        isSpaceRoom: () => false,
        getMember: (id: string) => all.find(({ userId }) => userId === id) ?? null,
        currentState: { getMembers: () => all },
    };
    return { space: space as Room, room: room as Room, client };
}

const read = (options: Setup) => readRoomAgent(setup(options).room, NOW);
const asked = (value: Record<string, unknown>) => ({
    "via": ["chat.example"],
    "com.leveragers.agent": { v: 1, ...value },
});

describe("readAgentOffer", () => {
    it("lists the agents, the main one first", () => {
        const offer = readAgentOffer(setup({}).space)!;
        expect(offer.agents.map((agent) => agent.label)).toEqual(["Nagomi", "Hibiki"]);
        expect(offer.main.name).toBe("main");
        expect(offer.agents[1].description).toBe("Site web");
    });

    it("sorts the other agents by the name shown, whatever the order of the server", () => {
        const labels = ["Veille", "écriture", "Agent 10", "Finance", "Agent 2", "Dev"];
        const others = labels.map((label, i) => ({ name: `a${i}`, label, mxid: `@camille.a${i}:chat.example` }));
        const offer = readAgentOffer(setup({ list: { ...LIST, agents: [...others, LIST.agents[1]] } }).space)!;
        expect(offer.agents.map((agent) => agent.label)).toEqual([
            "Nagomi",
            "Agent 2",
            "Agent 10",
            "Dev",
            "écriture",
            "Finance",
            "Veille",
        ]);
        expect(offer.canCreate).toBe(true);
    });

    it.each([
        ["there is no list", { list: undefined, writer: "" }],
        ["somebody else wrote it", { writer: HIBIKI }],
        ["it is for another person", { list: { ...LIST, users: ["@lea:chat.example"] } }],
        ["its version is unknown", { list: { ...LIST, v: 2 } }],
        ["the main agent is not in it", { list: { ...LIST, agents: [LIST.agents[0]] } }],
        ["the agents are not a list", { list: { ...LIST, agents: "hibiki" } }],
    ])("is nothing when %s", (_case, options) => {
        expect(readAgentOffer(setup(options).space)).toBeUndefined();
    });

    it("skips broken and repeated entries", () => {
        const agents = [
            null,
            3,
            { name: "x" },
            { mxid: "@y:z" },
            LIST.agents[1],
            { ...LIST.agents[1], label: "Copie" },
        ];
        expect(readAgentOffer(setup({ list: { ...LIST, agents } }).space)!.agents).toHaveLength(1);
    });
});

describe("roomAgentContent", () => {
    it("writes the choice", () => {
        expect(roomAgentContent({ name: "hibiki" })).toEqual({ "com.leveragers.agent": { v: 1, name: "hibiki" } });
        expect(roomAgentContent({ new: true })).toEqual({ "com.leveragers.agent": { v: 1, new: true } });
        expect(roomAgentContent({ new: true }, true)).toEqual({
            "com.leveragers.agent": { v: 1, new: true, unnamed: true },
        });
    });
});

describe("readRoomAgent", () => {
    it("says nothing of a room created without a choice, or by somebody else", () => {
        expect(read({})).toBeUndefined();
        expect(read({ child: { via: ["chat.example"] } })).toBeUndefined();
        expect(read({ child: asked({ name: "hibiki" }), childSender: MAIN })).toBeUndefined();
    });

    it("follows an agent from its request to its arrival", () => {
        const child = asked({ name: "hibiki" });
        expect(read({ child })).toMatchObject({
            status: "arriving",
            agent: { name: "hibiki" },
            nextIn: ARRIVAL_TIMEOUT_MS,
        });
        expect(read({ child, age: ARRIVAL_TIMEOUT_MS })).toMatchObject({ status: "missing" });
        expect(read({ child, age: ARRIVAL_FORGOTTEN_MS })).toBeUndefined();
        expect(read({ child, members: { [HIBIKI]: "join" } })).toMatchObject({
            status: "here",
            agent: { name: "hibiki" },
        });
    });

    it("does not take an old event read back from storage for a new one", () => {
        expect(read({ child: asked({ name: "hibiki" }), age: ARRIVAL_FORGOTTEN_MS, localAge: 0 })).toBeUndefined();
    });

    it("counts from the browser's own clock when the server's is ahead", () => {
        expect(read({ child: asked({ name: "hibiki" }), age: -60_000, localAge: ARRIVAL_TIMEOUT_MS })?.status).toBe(
            "missing",
        );
    });

    it("never closes a room somebody left or is in", () => {
        const child = asked({ name: "hibiki" });
        expect(read({ child, members: { [HIBIKI]: "leave" } })).toBeUndefined();
        expect(read({ child, members: { "@lea:chat.example": "join" } })).toBeUndefined();
    });

    it("names the agent that is there, whoever was asked for", () => {
        const child = asked({ name: "hibiki" });
        expect(read({ child, members: { [MAIN]: "join" } })).toMatchObject({ status: "here", agent: { name: "main" } });
        expect(read({ child, members: { [MAIN]: "join", [HIBIKI]: "join" } })?.agent.name).toBe("hibiki");
    });

    it("waits for the main agent to create a new one, then for the new one", () => {
        const child = asked({ new: true });
        expect(read({ child })).toMatchObject({ status: "arriving", creating: true, agent: { name: "main" } });
        expect(read({ child, members: { [MAIN]: "join" } })).toMatchObject({ status: "here", creating: true });
        expect(read({ child, members: { [MAIN]: "join", [HIBIKI]: "join" } })).toMatchObject({
            creating: false,
            agent: { name: "hibiki" },
        });
    });

    it("says nothing of an agent that is no longer in the list", () => {
        expect(read({ child: asked({ name: "parti" }) })).toBeUndefined();
    });
});

describe("askForAgent", () => {
    it("keeps the rest of the event and dates the request", async () => {
        const { space, client } = setup({ child: { ...asked({ name: "hibiki" }), suggested: false } });
        await askForAgent(space, "!room", { name: "main" });
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            "!space",
            "m.space.child",
            {
                "via": ["chat.example"],
                "suggested": false,
                "com.leveragers.agent": { v: 1, name: "main", at: expect.any(Number) },
            },
            "!room",
        );
    });

    it("still says that the room has no name", async () => {
        const { space, client } = setup({ child: asked({ new: true, unnamed: true }) });
        await askForAgent(space, "!room", { new: true });
        expect(client.sendStateEvent.mock.calls[0][2]["com.leveragers.agent"]).toMatchObject({
            new: true,
            unnamed: true,
        });
    });
});
