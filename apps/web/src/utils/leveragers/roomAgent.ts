/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type ISendEventResponse, EventType, type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { isMainAgentOf } from "../../vector/leveragers/clientMonitoring";

/**
 * Leveragers: choosing who answers in a room when creating it. Our server publishes the person's agents in their Space
 * (`SPACE_AGENTS_EVENT`); the choice is written in the event that adds the room to the Space (`ROOM_AGENT_KEY`), the one
 * our server already waits for to send an agent in. Without the list, nothing changes: the main agent comes.
 * The format of both is in LEVERAGERS.md.
 */

/** State of the person's Space, empty state key: the agents that can be chosen. */
export const SPACE_AGENTS_EVENT = "com.leveragers.agents";
/** Key added to the `m.space.child` of a room: who the person asked for. */
export const ROOM_AGENT_KEY = "com.leveragers.agent";

/** Past this, an agent that has not joined is said to be missing. */
export const ARRIVAL_TIMEOUT_MS = 30_000;
/** Past this, the room is an ordinary one again: nobody stays in front of a closed message bar. */
export const ARRIVAL_FORGOTTEN_MS = 600_000;

export interface SpaceAgent {
    name: string;
    label: string;
    mxid: string;
    main: boolean;
    description?: string;
}

export interface AgentOffer {
    /** The main agent first, then the others in alphabetical order. Never empty. */
    agents: SpaceAgent[];
    main: SpaceAgent;
    /** Whether a room can be opened to create a new agent. */
    canCreate: boolean;
}

/** An agent of the list by its name, or a new one to create with the main agent. */
export type AgentChoice = { name: string } | { new: true };

export const isNewAgent = (choice: AgentChoice | undefined): choice is { new: true } => !!choice && "new" in choice;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The agents our server lists in this Space for the person, or undefined when there is nothing to choose from. */
export function readAgentOffer(space: Room | undefined): AgentOffer | undefined {
    if (!space) return undefined;
    const me = space.client.getSafeUserId();
    const event = space.currentState.getStateEvents(SPACE_AGENTS_EVENT, "");
    const content = event?.getContent();
    if (content?.v !== 1 || !isMainAgentOf(me, event?.getSender())) return undefined;
    if (!Array.isArray(content.users) || !content.users.includes(me) || !Array.isArray(content.agents))
        return undefined;

    const agents: SpaceAgent[] = [];
    for (const entry of content.agents) {
        const name = text(entry?.name);
        const mxid = text(entry?.mxid);
        if (!name || !mxid || agents.some((agent) => agent.name === name)) continue;
        agents.push({
            name,
            mxid,
            label: text(entry.label) || name,
            main: mxid === event?.getSender(),
            description: text(entry.description) || undefined,
        });
    }
    const main = agents.find((agent) => agent.main);
    if (!main) return undefined;
    const others = agents
        .filter((agent) => agent !== main)
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return { agents: [main, ...others], main, canCreate: content.create === true };
}

/**
 * What to add to the `m.space.child` of a room for this choice. `unnamed`: the person left the name empty, the room is
 * to take the name of the new agent.
 */
export function roomAgentContent(choice: AgentChoice, unnamed = false): Record<string, unknown> {
    if (isNewAgent(choice)) return { [ROOM_AGENT_KEY]: { v: 1, new: true, ...(unnamed && { unnamed: true }) } };
    return { [ROOM_AGENT_KEY]: { v: 1, name: choice.name } };
}

/** Where the agent of a room is. `asked`: who the person chose. `creating`: the main agent is there to create a new one. */
export interface RoomAgent {
    status: "arriving" | "missing" | "here";
    agent: SpaceAgent;
    creating: boolean;
    offer: AgentOffer;
    space: Room;
    /** When the status changes by itself, in ms from now. */
    nextIn?: number;
}

function askedIn(space: Room, roomId: string): { event: MatrixEvent; choice: AgentChoice; asked?: string } | undefined {
    const event = space.currentState.getStateEvents(EventType.SpaceChild, roomId);
    const asked = event?.getContent()[ROOM_AGENT_KEY];
    if (!event || !asked || event.getSender() !== space.client.getSafeUserId()) return undefined;
    if (asked.new === true) return { event, choice: { new: true } };
    const name = text(asked.name);
    return name ? { event, choice: { name } } : undefined;
}

/** The agent of a room created with a choice, or undefined for any other room. */
export function readRoomAgent(room: Room, now = Date.now()): RoomAgent | undefined {
    for (const space of room.client.getRooms()) {
        if (!space.isSpaceRoom()) continue;
        const found = askedIn(space, room.roomId);
        const offer = found && readAgentOffer(space);
        if (!offer) continue;

        const { event, choice } = found;
        const creating = isNewAgent(choice);
        const wanted = creating ? offer.main : offer.agents.find((agent) => agent.name === choice.name);

        const joined = offer.agents.filter(({ mxid }) => room.getMember(mxid)?.membership === KnownMembership.Join);
        // While a room changes hands both agents are in it: the one asked for, or the one that was just created.
        const agent = (!creating && joined.find((a) => a === wanted)) || joined.find((a) => !a.main) || joined[0];
        if (agent) return { status: "here", agent, creating: creating && agent.main, offer, space };

        // Somebody else is there or was there: whatever happened since, this is no longer an arrival.
        const me = room.client.getSafeUserId();
        const others = room.currentState.getMembers().filter((member) => member.userId !== me);
        if (!wanted || others.some((member) => member.membership !== KnownMembership.Invite)) return undefined;

        // A state event read back from the browser's storage looks new again, and the clock of the computer may be
        // wrong: the older of the two ages is the right one.
        const age = Math.max(0, now - event.getTs(), now - event.localTimestamp);
        if (age >= ARRIVAL_FORGOTTEN_MS) return undefined;
        const missing = age >= ARRIVAL_TIMEOUT_MS;
        const nextIn = (missing ? ARRIVAL_FORGOTTEN_MS : ARRIVAL_TIMEOUT_MS) - age;
        return { status: missing ? "missing" : "arriving", agent: wanted, creating, offer, space, nextIn };
    }
    return undefined;
}

/** Ask for an agent again, or for another one, in a room already in the Space. */
export function askForAgent(space: Room, roomId: string, choice: AgentChoice): Promise<ISendEventResponse> {
    const content = { ...space.currentState.getStateEvents(EventType.SpaceChild, roomId)?.getContent() };
    const { [ROOM_AGENT_KEY]: asked, ...child } = content as Record<string, any>;
    const next = roomAgentContent(choice, asked?.unnamed === true)[ROOM_AGENT_KEY] as Record<string, unknown>;
    // The server drops a state event identical to the current one: the date makes each request a new one.
    return space.client.sendStateEvent(
        space.roomId,
        EventType.SpaceChild,
        { ...child, [ROOM_AGENT_KEY]: { ...next, at: Date.now() } } as any,
        roomId,
    );
}
