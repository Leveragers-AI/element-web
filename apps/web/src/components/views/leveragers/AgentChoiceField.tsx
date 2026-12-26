/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";
import PlusIcon from "@vector-im/compound-design-tokens/assets/web/icons/plus";
import SearchIcon from "@vector-im/compound-design-tokens/assets/web/icons/search";
import { type Room } from "matrix-js-sdk/src/matrix";

import { _t } from "../../../languageHandler";
import { mediaFromMxc } from "../../../customisations/Media";
import BaseAvatar from "../avatars/BaseAvatar";
import AccessibleButton from "../elements/AccessibleButton";
import { type AgentChoice, type AgentOffer, isNewAgent, type SpaceAgent } from "../../../utils/leveragers/roomAgent";

/** Beyond this many agents, a search field comes above the list. */
const SEARCH_FROM = 7;

/** The picture of an agent, taken from its membership of the Space: agents are members of it. */
export function AgentAvatar({ agent, space, size }: { agent: SpaceAgent; space: Room; size: number }): JSX.Element {
    const mxc = space.getMember(agent.mxid)?.getMxcAvatarUrl();
    const url = mxc ? mediaFromMxc(mxc, space.client).getSquareThumbnailHttp(size) : null;
    return <BaseAvatar name={agent.label} idName={agent.mxid} url={url} size={`${size}px`} aria-hidden />;
}

const fold = (value: string): string => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

interface Props {
    offer: AgentOffer;
    space: Room;
    value: AgentChoice;
    onChange: (choice: AgentChoice) => void;
    /** With a single agent there is no list to choose from: go straight to creating one. */
    onCreateAgent: () => void;
}

/** Leveragers: who answers in the room about to be created, inside Element's "Create a room" window. */
export function AgentChoiceField({ offer, space, value, onChange, onCreateAgent }: Props): JSX.Element | null {
    const id = useId();
    const [query, setQuery] = useState("");
    const list = useRef<HTMLDivElement>(null);
    // Back to the whole list after a search: the agent picked in the results may be far down.
    useLayoutEffect(() => {
        if (query) return;
        const chosen = list.current?.querySelector<HTMLElement>("label:has(input:checked)");
        if (!list.current || !chosen) return;
        const { top, bottom } = list.current.getBoundingClientRect();
        const row = chosen.getBoundingClientRect();
        if (row.top < top || row.bottom > bottom)
            list.current.scrollTop += row.top - top - (list.current.clientHeight - row.height) / 2;
    }, [query]);
    // The pictures come with the members of the Space, which are only loaded when needed.
    const [, setMembersLoaded] = useState(false);
    useEffect(() => {
        let gone = false;
        void space
            .loadMembersIfNeeded()
            .then(() => !gone && setMembersLoaded(true))
            .catch(() => {});
        return () => {
            gone = true;
        };
    }, [space]);

    const { agents, main, canCreate } = offer;
    if (agents.length === 1) {
        if (!canCreate) return null;
        return (
            <div className="mx_LeveragersAgentChoice_single">
                <AccessibleButton kind="link_inline" onClick={onCreateAgent}>
                    {_t("leveragers_room_agent|create_instead")}
                </AccessibleButton>
            </div>
        );
    }

    const isChecked = (agent: SpaceAgent): boolean => !isNewAgent(value) && value.name === agent.name;
    const wanted = fold(query.trim());
    // The chosen agent stays in sight whatever is searched, after the results: the room is created with it.
    const matches = agents.filter((agent) => fold(`${agent.label} ${agent.description ?? ""}`).includes(wanted));
    const shown = [...matches, ...agents.filter((agent) => isChecked(agent) && !matches.includes(agent))];

    const option = (
        key: string,
        checked: boolean,
        picture: JSX.Element,
        label: string,
        detail?: string,
    ): JSX.Element => (
        <label key={key} className="mx_LeveragersAgentChoice_option">
            <input
                type="radio"
                name={`${id}-agent`}
                checked={checked}
                onChange={() => onChange(key === "new" ? { new: true } : { name: key.slice("agent:".length) })}
            />
            {picture}
            <span className="mx_LeveragersAgentChoice_text">
                <span className="mx_LeveragersAgentChoice_label">{label}</span>
                {detail && <span className="mx_LeveragersAgentChoice_detail">{detail}</span>}
            </span>
            <span className="mx_LeveragersAgentChoice_check" aria-hidden>
                <CheckIcon width="16" height="16" />
            </span>
        </label>
    );

    return (
        <>
            {isNewAgent(value) && (
                <p className="mx_LeveragersAgentChoice_hint">{_t("leveragers_room_agent|name_optional")}</p>
            )}
            <fieldset className="mx_LeveragersAgentChoice">
                <legend>{_t("leveragers_room_agent|legend")}</legend>
                {agents.length >= SEARCH_FROM && (
                    <div className="mx_LeveragersAgentChoice_search mx_no_textinput">
                        <SearchIcon width="20" height="20" aria-hidden />
                        <input
                            type="search"
                            autoComplete="off"
                            aria-label={_t("leveragers_room_agent|search")}
                            placeholder={_t("leveragers_room_agent|search")}
                            value={query}
                            onChange={(ev) => setQuery(ev.target.value)}
                            // Enter creates the room everywhere else in this window: not from a search.
                            onKeyDown={(ev: KeyboardEvent) => {
                                if (ev.key !== "Enter") return;
                                ev.preventDefault();
                                ev.stopPropagation();
                                if (wanted && matches.length === 1) onChange({ name: matches[0].name });
                            }}
                        />
                    </div>
                )}
                <div className="mx_LeveragersAgentChoice_box">
                    <div
                        ref={list}
                        className={classNames("mx_LeveragersAgentChoice_list", {
                            mx_LeveragersAgentChoice_list_searching: wanted,
                        })}
                    >
                        {matches.length === 0 && (
                            <p className="mx_LeveragersAgentChoice_none" role="status">
                                {_t("leveragers_room_agent|no_match")}
                            </p>
                        )}
                        {shown.map((agent) =>
                            option(
                                `agent:${agent.name}`,
                                isChecked(agent),
                                <AgentAvatar agent={agent} space={space} size={40} />,
                                agent.label,
                                agent.description ?? (agent.main ? _t("leveragers_room_agent|main_agent") : undefined),
                            ),
                        )}
                    </div>
                    {canCreate &&
                        option(
                            "new",
                            isNewAgent(value),
                            <span className="mx_LeveragersAgentChoice_plus" aria-hidden>
                                <PlusIcon width="22" height="22" />
                            </span>,
                            _t("leveragers_room_agent|create"),
                            _t("leveragers_room_agent|create_detail", { agent: main.label }),
                        )}
                </div>
            </fieldset>
        </>
    );
}
