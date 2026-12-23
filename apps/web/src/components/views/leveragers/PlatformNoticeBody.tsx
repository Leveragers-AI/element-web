/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type CSSProperties, type JSX, type ReactNode, useId } from "react";
import classNames from "classnames";

import { type IBodyProps } from "../messages/IBodyProps";
import { TextualBodyFactory } from "../messages/TextualBodyFactory";
import { _t } from "../../../languageHandler";
import { formatFullDateNoDayNoTime, formatTime } from "../../../DateUtils";
import { useSettingValue } from "../../../hooks/useSettings";
import { appHue, type PlatformNotice, readPlatformNotice } from "../../../utils/leveragers/platformNotice";
import { AppIcon, NoticeIcon, type NoticeIconName } from "./PlatformNoticeIcons";

interface CardProps {
    icon: ReactNode;
    /** Tints the icon: an app's own hue, or one of our two tones. */
    hue?: number;
    tone?: "blue" | "amber";
    /** Where the message comes from, above what it is about: the person did not expect it. */
    context?: ReactNode;
    title: string;
    detail?: string;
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

const strong = (sub: string): JSX.Element => <strong>{sub}</strong>;
const icon = (name: NoticeIconName): JSX.Element => <NoticeIcon name={name} />;

function useLimitDetail(notice: PlatformNotice, sentAt: number, agent: string): string | undefined {
    const twelveHour = useSettingValue("showTwelveHourTimestamps");
    if (notice.kind !== "usage_limit") return undefined;

    const sentences: string[] = [];
    if (notice.resetsAt) {
        const date = new Date(notice.resetsAt);
        const day = formatFullDateNoDayNoTime(date);
        const time = formatTime(date, twelveHour);
        sentences.push(
            day === formatFullDateNoDayNoTime(new Date(sentAt))
                ? _t("leveragers_notice|usage_limit_time", { time })
                : _t("leveragers_notice|usage_limit_date", { day, time }),
        );
    }
    if (notice.willResume) sentences.push(_t("leveragers_notice|usage_limit_resume", { agent }));
    return sentences.join(" ") || undefined;
}

function NoticeCard({ notice, mxEvent }: Pick<IBodyProps, "mxEvent"> & { notice: PlatformNotice }): JSX.Element {
    const agent = mxEvent.sender?.name || _t("leveragers_notice|your_agent");
    const limitDetail = useLimitDetail(notice, mxEvent.getTs(), agent);

    switch (notice.kind) {
        case "app_shared":
            return (
                <Card
                    icon={<AppIcon title={notice.title} description={notice.description} />}
                    hue={appHue(notice.app)}
                    context={_t("leveragers_notice|app_shared", { name: notice.by }, { strong })}
                    title={notice.title}
                    detail={notice.description}
                    action={{ label: _t("leveragers_notice|app_open"), url: notice.url }}
                />
            );
        case "skill_shared":
            return (
                <Card
                    icon={icon("skill")}
                    tone="blue"
                    context={_t("leveragers_notice|skill_shared", { name: notice.by }, { strong })}
                    title={notice.title}
                    detail={_t("leveragers_notice|skill_detail")}
                    action={{ label: _t("leveragers_notice|skill_open"), url: notice.url }}
                />
            );
        case "key_request":
            return (
                <Card
                    icon={icon("lock")}
                    context={_t("leveragers_notice|key_request", { service: notice.service, agent }, { strong })}
                    title={_t("leveragers_notice|key_title", { service: notice.service })}
                    detail={
                        notice.minutes
                            ? _t("leveragers_notice|key_detail_minutes", { minutes: notice.minutes })
                            : _t("leveragers_notice|key_detail")
                    }
                    action={{ label: _t("leveragers_notice|key_add"), url: notice.url }}
                />
            );
        case "usage_limit":
            return (
                <Card
                    icon={icon("clock")}
                    tone="amber"
                    title={_t("leveragers_notice|usage_limit")}
                    detail={limitDetail}
                />
            );
        case "file_partial":
            return (
                <Card
                    icon={icon("file")}
                    tone="amber"
                    title={_t("leveragers_notice|file_partial")}
                    detail={_t("leveragers_notice|file_partial_detail")}
                />
            );
        case "message_unread":
            return (
                <Card
                    icon={icon("message")}
                    tone="amber"
                    title={_t("leveragers_notice|message_unread", { agent })}
                    detail={_t("leveragers_notice|message_unread_detail")}
                />
            );
        case "message_failed":
            return (
                <Card
                    icon={icon("message")}
                    tone="amber"
                    title={_t("leveragers_notice|message_failed")}
                    detail={_t("leveragers_notice|message_failed_detail")}
                />
            );
    }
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
