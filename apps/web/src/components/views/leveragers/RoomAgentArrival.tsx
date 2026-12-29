/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@vector-im/compound-web";
import { EventType, type MatrixEvent, type Room, RoomStateEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../languageHandler";
import { Action } from "../../../dispatcher/actions";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { useTypedEventEmitter } from "../../../hooks/useEventEmitter";
import {
    type AgentChoice,
    askForAgent,
    readRoomAgent,
    type RoomAgent,
    SPACE_AGENTS_EVENT,
} from "../../../utils/leveragers/roomAgent";
import FileDropTarget from "../../structures/FileDropTarget";
import { AgentAvatar } from "./AgentChoiceField";

/** Where the agent chosen for this room is, followed as it joins; undefined for a room created without a choice. */
export function useRoomAgent(room: Room | undefined): RoomAgent | undefined {
    const [, refresh] = useReducer((count: number) => count + 1, 0);
    useTypedEventEmitter(room?.client, RoomStateEvent.Events, (event: MatrixEvent) => {
        const type = event.getType();
        const mine = type === EventType.RoomMember && event.getRoomId() === room?.roomId;
        const asked = type === EventType.SpaceChild && event.getStateKey() === room?.roomId;
        if (mine || asked || type === SPACE_AGENTS_EVENT) refresh();
    });

    const found = room && readRoomAgent(room);
    const { status, nextIn } = found ?? {};
    useEffect(() => {
        if (nextIn === undefined) return;
        const timer = window.setTimeout(refresh, nextIn + 50);
        return () => window.clearTimeout(timer);
    }, [status, nextIn]);
    return found;
}

function Missing({ found, room }: { found: RoomAgent; room: Room }): JSX.Element {
    const [busy, setBusy] = useState(false);
    const { agent, creating, offer, space } = found;
    const ask = async (choice: AgentChoice): Promise<void> => {
        setBusy(true);
        try {
            await askForAgent(space, room.roomId, choice);
        } catch (e) {
            logger.error("Could not ask for the agent again", e);
        }
        setBusy(false);
    };
    return (
        <div className="mx_LeveragersRoomAgent" role="alert">
            <AgentAvatar agent={agent} space={space} size={80} />
            <h2>{_t("leveragers_room_agent|missing_title", { agent: agent.label })}</h2>
            <p>{_t("leveragers_room_agent|missing_detail")}</p>
            <div className="mx_LeveragersRoomAgent_actions">
                <Button size="md" disabled={busy} onClick={() => ask(creating ? { new: true } : { name: agent.name })}>
                    {_t("action|retry")}
                </Button>
                {!agent.main && (
                    <Button size="md" kind="secondary" disabled={busy} onClick={() => ask({ name: offer.main.name })}>
                        {_t("leveragers_room_agent|continue_with", { agent: offer.main.label })}
                    </Button>
                )}
            </div>
        </div>
    );
}

/** Leveragers: the start of a room created with a chosen agent, instead of Element's "You created this room". */
export function RoomAgentIntro({ found, room }: { found: RoomAgent; room: Room }): JSX.Element {
    const { status, agent, creating, space } = found;
    if (status === "missing") return <Missing found={found} room={room} />;
    let line: ReactNode = _t("leveragers_room_agent|answers_here", { agent: agent.label });
    if (status === "arriving") line = <Arriving found={found} />;
    else if (creating) line = _t("leveragers_room_agent|creating_here", { agent: agent.label });
    return (
        <div className="mx_LeveragersRoomAgent">
            <AgentAvatar agent={agent} space={space} size={80} />
            <h2>{room.name}</h2>
            <p role="status">{line}</p>
        </div>
    );
}

function Arriving({ found }: { found: RoomAgent }): JSX.Element {
    return (
        <>
            {_t("leveragers_room_agent|arriving", { agent: found.agent.label })}
            <span className="mx_LeveragersRoomAgent_dots" aria-hidden>
                <i />
                <i />
                <i />
            </span>
        </>
    );
}

/** Whether the chosen agent is still awaited: nothing written or sent before it joins would ever reach it. */
function useAwaitingAgent(room: Room): boolean {
    const found = useRoomAgent(room);
    return !!found && found.status !== "here";
}

/**
 * Leveragers: a file dropped on the conversation goes through a door of its own, closed as long as the message bar is.
 * The drop is refused rather than ignored: the browser would leave the app to open the file.
 */
export function RoomAgentDropTarget({ room, parent }: { room: Room; parent: HTMLElement | null }): JSX.Element | null {
    const closed = useAwaitingAgent(room);
    useEffect(() => {
        if (!closed || !parent) return;
        const refuse = (ev: DragEvent): void => {
            ev.preventDefault();
            if (ev.dataTransfer) ev.dataTransfer.dropEffect = "none";
        };
        parent.addEventListener("dragover", refuse);
        parent.addEventListener("drop", refuse);
        return () => {
            parent.removeEventListener("dragover", refuse);
            parent.removeEventListener("drop", refuse);
        };
    }, [closed, parent]);
    return closed ? null : <FileDropTarget parent={parent} />;
}

/**
 * Leveragers: keeps the message bar closed until the chosen agent is in the room. The room is encrypted and its history
 * starts for each member when they join: what is written before the agent is there would never reach it.
 */
export function RoomAgentGate({ room, children }: { room: Room; children: ReactNode }): JSX.Element {
    const found = useRoomAgent(room);
    const closed = !!found && found.status !== "here";
    const wasClosed = useRef<string>(undefined);
    useEffect(() => {
        if (!closed && wasClosed.current === room.roomId) defaultDispatcher.fire(Action.FocusSendMessageComposer);
        wasClosed.current = closed ? room.roomId : undefined;
    }, [closed, room.roomId]);

    if (!closed) return <>{children}</>;
    let line = _t("leveragers_room_agent|arriving_bar", { agent: found.agent.label });
    if (found.status === "missing") {
        line = found.agent.main
            ? _t("leveragers_room_agent|missing_bar_main")
            : _t("leveragers_room_agent|missing_bar");
    }
    return (
        <div className="mx_MessageComposer mx_LeveragersRoomAgent_bar">
            <div className="mx_MessageComposer_wrapper">
                <div className="mx_MessageComposer_row">{line}</div>
            </div>
        </div>
    );
}
