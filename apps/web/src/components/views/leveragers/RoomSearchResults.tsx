/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useContext, useSyncExternalStore } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import DocumentIcon from "@vector-im/compound-design-tokens/assets/web/icons/document";
import SearchIcon from "@vector-im/compound-design-tokens/assets/web/icons/search";

import { _t } from "../../../languageHandler";
import { getUserLanguage } from "../../../i18n/settings";
import { SDKContext } from "../../../contexts/SDKContext";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { type ViewRoomPayload } from "../../../dispatcher/payloads/ViewRoomPayload";
import MemberAvatar from "../avatars/MemberAvatar";
import {
    findWords,
    type FoundMessage,
    getRoomSearch,
    type RoomSearch,
    type RoomSearchState,
} from "../../../utils/leveragers/roomSearch";
import { highlightInConversation } from "../../../utils/leveragers/searchHighlight";
import { memberName } from "../../../utils/leveragers/memberName";

/** Under this width, the conversation is hidden or unreadable next to the results. */
const ROOM_FOR_BOTH = 400;
/** The word shows within the first lines of an extract: a longer beginning is cut. */
const LEAD = 70;

const firstOfMonth = (date: Date, text: string): string =>
    getUserLanguage().startsWith("fr") && date.getDate() === 1 ? text.replace(/\b1\b/, "1er") : text;

/** "14:02" today, "18 déc." this year, "18 déc. 2025" before. */
export function shortDate(ts: number, now = new Date()): string {
    const date = new Date(ts);
    if (date.toDateString() === now.toDateString()) {
        return new Intl.DateTimeFormat(getUserLanguage(), { hour: "2-digit", minute: "2-digit" }).format(date);
    }
    const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
    return firstOfMonth(
        date,
        new Intl.DateTimeFormat(getUserLanguage(), { day: "numeric", month: "short", year }).format(date),
    );
}

function longDate(ts: number): string {
    const date = new Date(ts);
    const format = new Intl.DateTimeFormat(getUserLanguage(), { day: "numeric", month: "long", year: "numeric" });
    return firstOfMonth(date, format.format(date)).replace(/ /g, "\u00a0");
}

/** The part of a message around the searched word, on one line. */
export function extract(text: string, term: string): string {
    const line = text.replace(/\s*\n+\s*/g, " ");
    const at = findWords(line, term)[0]?.[0] ?? 0;
    if (at < LEAD) return line;
    const start = line.lastIndexOf(" ", at - 45) + 1;
    return `… ${line.slice(start).replace(/^[^\p{L}\d]+/u, "")}`;
}

function Marked({ text, term }: { text: string; term: string }): JSX.Element {
    const parts: ReactNode[] = [];
    let last = 0;
    for (const [start, end] of findWords(text, term)) {
        parts.push(text.slice(last, start), <mark key={start}>{text.slice(start, end)}</mark>);
        last = end;
    }
    return (
        <>
            {parts}
            {text.slice(last)}
        </>
    );
}

function Result({
    message,
    room,
    term,
    current,
    onOpen,
}: {
    message: FoundMessage;
    room: Room;
    term: string;
    current: boolean;
    onOpen: () => void;
}): JSX.Element {
    const member = room.getMember(message.sender);
    const inName = !!message.file && findWords(message.file, term).length > 0;
    return (
        <li>
            <button
                type="button"
                className="mx_LeveragersRoomSearch_result"
                aria-current={current || undefined}
                onClick={onOpen}
            >
                <MemberAvatar member={member} fallbackUserId={message.sender} size="32px" hideTitle aria-hidden />
                <span className="mx_LeveragersRoomSearch_content">
                    <span className="mx_LeveragersRoomSearch_head">
                        <span className="mx_LeveragersRoomSearch_name">{memberName(member) ?? message.sender}</span>
                        <time dateTime={new Date(message.ts).toISOString()}>{shortDate(message.ts)}</time>
                    </span>
                    {message.file && (
                        <span className="mx_LeveragersRoomSearch_file">
                            <DocumentIcon width="20px" height="20px" aria-hidden />
                            <span>
                                <Marked text={message.file} term={term} />
                            </span>
                        </span>
                    )}
                    {message.text && !(inName && findWords(message.text, term).length === 0) && (
                        <span className="mx_LeveragersRoomSearch_extract">
                            <Marked text={extract(message.text, term)} term={term} />
                        </span>
                    )}
                </span>
            </button>
        </li>
    );
}

const Dots = (): JSX.Element => (
    <span className="mx_LeveragersRoomSearch_dots" aria-hidden>
        <i />
        <i />
        <i />
    </span>
);

function End({ state, search }: { state: RoomSearchState; search: RoomSearch }): JSX.Element | null {
    const { status, results, readBackTo, unreadable } = state;
    if (status === "idle" || status === "reading") return null;
    const date = readBackTo === undefined ? undefined : longDate(readBackTo);
    const missing = unreadable > 0 && (
        <p>
            {_t("leveragers_room_search|unreadable", {
                count: unreadable,
                number: new Intl.NumberFormat(getUserLanguage()).format(unreadable),
            })}
        </p>
    );

    if (status === "done") {
        if (!results.length || !date)
            return missing ? <div className="mx_LeveragersRoomSearch_end">{missing}</div> : null;
        return (
            <div className="mx_LeveragersRoomSearch_end">
                <p>{_t("leveragers_room_search|beginning", { date })}</p>
                {missing}
            </div>
        );
    }
    const cut = status === "cut";
    return (
        <div className="mx_LeveragersRoomSearch_end" data-cut={cut || undefined}>
            <p>
                {cut
                    ? date
                        ? _t("leveragers_room_search|cut", { date })
                        : _t("leveragers_room_search|cut_before_start")
                    : _t("leveragers_room_search|read_until", { date: date ?? "" })}
            </p>
            {missing}
            <button type="button" className="mx_LeveragersRoomSearch_more" onClick={() => search.more()}>
                {cut ? _t("leveragers_room_search|resume") : _t("leveragers_room_search|search_further")}
            </button>
        </div>
    );
}

/** The search of this room, and what it has found so far. */
export function useRoomSearch(client: MatrixClient, room: Room): [RoomSearch, RoomSearchState] {
    const search = getRoomSearch(client, room);
    return [search, useSyncExternalStore(search.subscribe, search.getState)];
}

/**
 * Leveragers: what the search found, in the right panel, next to the conversation (variant C chosen by Arnaud,
 * 2026-12-27). A click shows the message in the conversation, the list stays.
 */
export function RoomSearchResults({
    room,
    search,
    state,
}: {
    room: Room;
    search: RoomSearch;
    state: RoomSearchState;
}): JSX.Element {
    const { rightPanelStore } = useContext(SDKContext);
    const { term, status, results, selected } = state;
    const reading = status === "reading";
    const count = results.length;
    const none = status === "done" && !count;

    const open = (message: FoundMessage): void => {
        search.select(message.id);
        const conversation = document.querySelector(".mx_RoomView_body");
        if (conversation && conversation.clientWidth < ROOM_FOR_BOTH) rightPanelStore.hide(room.roomId);
        defaultDispatcher.dispatch<ViewRoomPayload>({
            action: Action.ViewRoom,
            room_id: room.roomId,
            event_id: message.id,
            highlighted: true,
            metricsTrigger: undefined, // room doesn't change
        });
        highlightInConversation(message.id, term);
    };

    const found = _t("leveragers_room_search|count", { count });
    return (
        <section className="mx_LeveragersRoomSearch" aria-label={_t("leveragers_room_search|results")}>
            <span className="mx_LeveragersRoomSearch_live" role="status">
                {reading ? "" : count ? found : _t("leveragers_room_search|none")}
            </span>
            {none ? (
                <div className="mx_LeveragersRoomSearch_none">
                    <SearchIcon width="28px" height="28px" aria-hidden />
                    <h2>{_t("leveragers_room_search|none_title", { term: term.trim() })}</h2>
                    {state.readBackTo !== undefined && !state.unreadable && (
                        <p>{_t("leveragers_room_search|none_description", { date: longDate(state.readBackTo) })}</p>
                    )}
                </div>
            ) : (
                <>
                    <h2 className="mx_LeveragersRoomSearch_count">
                        {count
                            ? found
                            : reading
                              ? _t("leveragers_room_search|searching")
                              : _t("leveragers_room_search|none_yet")}
                        {reading && <Dots />}
                    </h2>
                    <ul>
                        {results.map((message) => (
                            <Result
                                key={message.id}
                                message={message}
                                room={room}
                                term={term}
                                current={message.id === selected}
                                onOpen={() => open(message)}
                            />
                        ))}
                    </ul>
                </>
            )}
            <End state={state} search={search} />
        </section>
    );
}
