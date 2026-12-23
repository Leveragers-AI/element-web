/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type CSSProperties, type JSX, type ReactNode, useId } from "react";
import classNames from "classnames";
import { type MatrixEvent, RoomStateEvent } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { type IBodyProps } from "../messages/IBodyProps";
import { TextualBodyFactory } from "../messages/TextualBodyFactory";
import { _t } from "../../../languageHandler";
import { formatFullDateNoDayNoTime, formatTime } from "../../../DateUtils";
import { useMatrixClientContext } from "../../../contexts/MatrixClientContext";
import { useTypedEventEmitterState } from "../../../hooks/useEventEmitter";
import { useSettingValue } from "../../../hooks/useSettings";
import { appHue, type PlatformNotice, readPlatformNotice } from "../../../utils/leveragers/platformNotice";
import { AppIcon, NoticeIcon, type NoticeIconName } from "./PlatformNoticeIcons";

interface CardProps {
    icon: ReactNode;
    /** Tints the icon: an app's own hue, or one of our tones. */
    hue?: number;
    tone?: "blue" | "amber" | "green";
    /** Where the message comes from, above what it is about: the person did not expect it. */
    context?: ReactNode;
    title: string;
    detail?: ReactNode;
    action?: { label: string; url: string };
}

function Card({ icon, hue, tone, context, title, detail, action }: CardProps): JSX.Element {
    const titleId = useId();
    return (
        <div className={classNames("mx_LeveragersNotice mx_EventTile_content", { mx_LeveragersNotice_wide: !!action })}>
            {context && <p className="mx_LeveragersNotice_context">{context}</p>}
            <div className="mx_LeveragersNotice_row">
                <span
                    className={classNames("mx_LeveragersNotice_icon", tone && `mx_LeveragersNotice_icon_${tone}`, {
                        mx_LeveragersNotice_icon_app: hue !== undefined,
                    })}
                    style={hue === undefined ? undefined : ({ "--lvg-hue": hue } as CSSProperties)}
                >
                    {icon}
                </span>
                <div className="mx_LeveragersNotice_text">
                    <div className="mx_LeveragersNotice_title" id={titleId}>
                        {title}
                    </div>
                    {detail && <div className="mx_LeveragersNotice_detail">{detail}</div>}
                </div>
                {action && (
                    <a
                        className="mx_LeveragersNotice_action"
                        href={action.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-describedby={titleId}
                    >
                        {action.label}
                    </a>
                )}
            </div>
        </div>
    );
}

const PRESENT: string[] = [KnownMembership.Join, KnownMembership.Invite];

type Look = Pick<CardProps, "icon" | "hue" | "tone">;
type Wording = Omit<CardProps, keyof Look>;

const strong = (sub: string): JSX.Element => <strong>{sub}</strong>;

function look(notice: PlatformNotice): Look {
    const icon = (name: NoticeIconName): JSX.Element => <NoticeIcon name={name} />;
    switch (notice.kind) {
        case "app_shared":
            return {
                icon: <AppIcon title={notice.title} description={notice.description} />,
                hue: appHue(notice.app),
            };
        case "skill_shared":
            return { icon: icon("skill"), tone: "blue" };
        case "key_request":
            return { icon: icon("lock") };
        case "connect_request":
            return { icon: icon("plug") };
        case "integration_broken":
        case "claude_login":
            return { icon: icon("unplug"), tone: "amber" };
        case "usage_limit":
            return { icon: icon("clock"), tone: "amber" };
        case "claude_restored":
        case "usage_restored":
            return { icon: icon("check"), tone: "green" };
        case "message_held":
            return { icon: icon("hourglass"), tone: "amber" };
        case "message_unread":
        case "message_failed":
            return { icon: icon("message"), tone: "amber" };
    }
}

/** The card as the person it is about reads it. */
function wording(notice: PlatformNotice, agent: string, resetsAt?: ResetTime): Wording {
    switch (notice.kind) {
        case "app_shared":
            return {
                context: _t("leveragers_notice|app_shared", { name: notice.by }, { strong }),
                title: notice.title,
                detail: notice.description,
                action: { label: _t("leveragers_notice|app_open"), url: notice.url },
            };
        case "skill_shared":
            return {
                context: _t("leveragers_notice|skill_shared", { name: notice.by }, { strong }),
                title: notice.title,
                detail: _t("leveragers_notice|skill_detail"),
                action: { label: _t("leveragers_notice|skill_open"), url: notice.url },
            };
        case "key_request":
            return {
                context: _t("leveragers_notice|key_request", { service: notice.service, agent }, { strong }),
                title: _t("leveragers_notice|key_title", { service: notice.service }),
                detail: notice.minutes
                    ? _t("leveragers_notice|key_detail_minutes", { minutes: notice.minutes })
                    : _t("leveragers_notice|key_detail"),
                action: { label: _t("leveragers_notice|key_add"), url: notice.url },
            };
        case "connect_request":
            return {
                context: _t("leveragers_notice|connect_request", { service: notice.service, agent }, { strong }),
                title: _t("leveragers_notice|connect_title", { service: notice.service }),
                detail: notice.minutes && _t("leveragers_notice|connect_detail_minutes", { minutes: notice.minutes }),
                action: { label: _t("leveragers_notice|connect"), url: notice.url },
            };
        case "integration_broken":
            return {
                title: _t("leveragers_notice|integration_broken", { service: notice.service }),
                detail: (
                    <>
                        {notice.account && <div>{notice.account}</div>}
                        {_t("leveragers_notice|integration_broken_detail")}
                    </>
                ),
                action: { label: _t("leveragers_notice|reconnect"), url: notice.url },
            };
        case "claude_login":
            return {
                title: _t("leveragers_notice|claude_login"),
                detail: _t("leveragers_notice|claude_login_detail"),
                action: { label: _t("leveragers_notice|reconnect"), url: notice.url },
            };
        case "usage_limit":
            return {
                title: _t("leveragers_notice|usage_limit"),
                detail: sentences(
                    resetsAt &&
                        (resetsAt.day
                            ? _t("leveragers_notice|usage_limit_date", { day: resetsAt.day, time: resetsAt.time })
                            : _t("leveragers_notice|usage_limit_time", { time: resetsAt.time })),
                    notice.willResume && _t("leveragers_notice|usage_limit_resume", { agent }),
                ),
            };
        case "claude_restored":
            return {
                title: _t("leveragers_notice|claude_restored"),
                detail: _t("leveragers_notice|claude_restored_detail"),
            };
        case "usage_restored":
            return {
                title: _t("leveragers_notice|usage_restored", { agent }),
                detail: _t("leveragers_notice|usage_restored_detail"),
            };
        case "message_held": {
            const byLimit = notice.reason === "limit";
            return {
                title: _t("leveragers_notice|message_held"),
                detail: byLimit
                    ? _t("leveragers_notice|message_held_limit")
                    : _t("leveragers_notice|message_held_claude"),
                action:
                    byLimit || !notice.url ? undefined : { label: _t("leveragers_notice|reconnect"), url: notice.url },
            };
        }
        case "message_unread":
            return {
                title: _t("leveragers_notice|message_unread", { agent }),
                detail: _t("leveragers_notice|message_unread_detail"),
            };
        case "message_failed":
            return {
                title: _t("leveragers_notice|message_failed"),
                detail: _t("leveragers_notice|message_failed_detail"),
            };
    }
}

/** The same card for the other people of the room: what happened to whom, and nothing for them to do. */
function wordingForOthers(notice: PlatformNotice, agent: string, person: string | null, resetsAt?: ResetTime): Wording {
    const name = person ?? _t("leveragers_notice|a_member");
    const of = whose(person);
    // "a member" may open the sentence; a name is kept as its owner writes it
    const start = (title: string): string => (person ? title : title.charAt(0).toUpperCase() + title.slice(1));

    switch (notice.kind) {
        case "app_shared":
            return {
                context: _t("leveragers_notice|app_shared_member", { name: notice.by, person: name }, { strong }),
                title: notice.title,
                detail: notice.description,
            };
        case "skill_shared":
            return {
                context: _t("leveragers_notice|skill_shared_member", { name: notice.by, person: name }, { strong }),
                title: notice.title,
            };
        case "key_request":
            return { title: _t("leveragers_notice|key_request_member", { service: notice.service, agent, of }) };
        case "connect_request":
            return { title: _t("leveragers_notice|connect_request_member", { service: notice.service, agent, of }) };
        case "integration_broken":
            // Not the account: it is the person's own address
            return {
                title: start(_t("leveragers_notice|integration_broken_member", { service: notice.service, of })),
                detail: _t("leveragers_notice|integration_broken_member_detail"),
            };
        case "claude_login":
            return {
                title: start(_t("leveragers_notice|claude_login_member", { of })),
                detail: _t("leveragers_notice|claude_login_member_detail"),
            };
        case "usage_limit":
            return {
                title: start(_t("leveragers_notice|usage_limit_member", { name })),
                detail: sentences(
                    resetsAt &&
                        (resetsAt.day
                            ? _t("leveragers_notice|usage_limit_member_date", {
                                  day: resetsAt.day,
                                  time: resetsAt.time,
                              })
                            : _t("leveragers_notice|usage_limit_member_time", { time: resetsAt.time })),
                    notice.willResume && _t("leveragers_notice|usage_limit_member_resume", { agent }),
                ),
            };
        case "claude_restored":
            return {
                title: start(_t("leveragers_notice|claude_restored_member", { of })),
                detail: _t("leveragers_notice|claude_restored_member_detail"),
            };
        case "usage_restored":
            return {
                title: _t("leveragers_notice|usage_restored_member", { agent, name }),
                detail: _t("leveragers_notice|usage_restored_member_detail"),
            };
        case "message_held":
            return {
                title: start(_t("leveragers_notice|message_held_member", { of })),
                detail:
                    notice.reason === "limit"
                        ? _t("leveragers_notice|message_held_member_limit")
                        : _t("leveragers_notice|message_held_member_claude"),
            };
        case "message_unread":
            return { title: _t("leveragers_notice|message_unread_member", { agent, of }) };
        case "message_failed":
            return { title: start(_t("leveragers_notice|message_failed_member", { of })) };
    }
}

/** "de Léa", "d'Arnaud", "d'un membre" in French; "Léa's", "a member's" in English. */
function whose(person: string | null): string {
    if (!person) return _t("leveragers_notice|of_member");
    const plain = person.normalize("NFD").replace(/\p{M}/gu, "");
    return /^([aeiouhœæ]|y[^aeiou])/i.test(plain)
        ? _t("leveragers_notice|of_name_vowel", { name: person })
        : _t("leveragers_notice|of_name", { name: person });
}

const sentences = (...parts: Array<string | false | undefined>): string | undefined =>
    parts.filter(Boolean).join(" ") || undefined;

interface ResetTime {
    time: string;
    /** When it is not the day the message was sent. */
    day?: string;
}

function useResetTime(notice: PlatformNotice, sentAt: number): ResetTime | undefined {
    const twelveHour = useSettingValue("showTwelveHourTimestamps");
    if (notice.kind !== "usage_limit" || !notice.resetsAt) return undefined;
    const date = new Date(notice.resetsAt);
    const day = formatFullDateNoDayNoTime(date);
    return {
        time: formatTime(date, twelveHour),
        day: day === formatFullDateNoDayNoTime(new Date(sentAt)) ? undefined : day,
    };
}

/**
 * Who a message is about, when it is someone else than the reader: the name they have in the room, null when they are
 * not in it (or have no name). Undefined when the message speaks to the reader.
 */
function useOtherPerson(mxEvent: MatrixEvent, userId?: string): string | null | undefined {
    const client = useMatrixClientContext();
    const isOther = !!userId && userId !== client.getUserId();
    const room = isOther ? client.getRoom(mxEvent.getRoomId()) : null;
    // Members load after the timeline
    const name = useTypedEventEmitterState(room?.currentState, RoomStateEvent.Members, () => {
        const member = userId && room?.getMember(userId);
        if (!member || member.name === userId || !PRESENT.includes(member.membership!)) return null;
        return withShortId(member.name, userId, client.getDomain());
    });
    return isOther ? name : undefined;
}

/** "Léa (@lea:example.org)", the name of someone who shares it with another member, is "Léa (@lea)" on that server. */
function withShortId(name: string, userId: string, ownServer: string | null): string {
    const suffix = ` (${userId})`;
    const username = userId.split(":")[0];
    return name.endsWith(suffix) && userId === `${username}:${ownServer}`
        ? `${name.slice(0, -suffix.length)} (${username})`
        : name;
}

function NoticeCard({ notice, mxEvent }: Pick<IBodyProps, "mxEvent"> & { notice: PlatformNotice }): JSX.Element {
    const { sender } = mxEvent;
    // Without a name, `name` is the Matrix id
    const agent = (sender?.name !== sender?.userId && sender?.name) || _t("leveragers_notice|your_agent");
    const resetsAt = useResetTime(notice, mxEvent.getTs());
    const person = useOtherPerson(mxEvent, notice.for);
    const words =
        person === undefined ? wording(notice, agent, resetsAt) : wordingForOthers(notice, agent, person, resetsAt);
    return <Card {...look(notice)} {...words} />;
}

/**
 * Leveragers: a message the platform posts in a conversation shows as a card saying where it comes from, when the
 * server attached its facts to it; any other message keeps Element's text body.
 */
export function PlatformNoticeBody(props: IBodyProps): JSX.Element {
    const plain = props.forExport || props.editState;
    const notice = plain ? null : readPlatformNotice(props.mxEvent.getContent());
    return notice ? <NoticeCard mxEvent={props.mxEvent} notice={notice} /> : <TextualBodyFactory {...props} />;
}
