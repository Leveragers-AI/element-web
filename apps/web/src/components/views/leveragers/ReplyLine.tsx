/*
Copyright 2027 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type MouseEvent, type ReactNode, useEffect, useReducer, useState } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import DeleteIcon from "@vector-im/compound-design-tokens/assets/web/icons/delete";
import MicOnIcon from "@vector-im/compound-design-tokens/assets/web/icons/mic-on";

import { useMatrixClientContext } from "../../../contexts/MatrixClientContext";
import { Action } from "../../../dispatcher/actions";
import dis from "../../../dispatcher/dispatcher";
import { type ViewRoomPayload } from "../../../dispatcher/payloads/ViewRoomPayload";
import { useMediaVisible } from "../../../hooks/useMediaVisible";
import { _t } from "../../../languageHandler";
import { memberName } from "../../../utils/leveragers/memberName";
import { type QuotedMessage, readQuotedMessage } from "../../../utils/leveragers/quotedMessage";
import { MediaEventHelper } from "../../../utils/MediaEventHelper";
import { type RoomPermalinkCreator } from "../../../utils/permalinks/Permalinks";
import { MatrixEventContentChangeListener } from "../../../viewmodels/room/timeline/event-tile/EventPreviewUtils";

/** The quoted photo, as small as the line. Nothing when it must stay hidden, or cannot be had. */
function Thumbnail({ mxEvent }: { mxEvent: MatrixEvent }): JSX.Element | null {
    const [visible] = useMediaVisible(mxEvent);
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!visible) return;
        let current = true;
        const helper = new MediaEventHelper(mxEvent);
        helper.thumbnailUrl.value
            .then(async (thumbnail) => thumbnail ?? (await helper.sourceUrl.value))
            .then(
                (found) => (current ? setUrl(found) : helper.destroy()),
                () => undefined,
            );
        return () => {
            current = false;
            setUrl(null);
            helper.destroy();
        };
    }, [mxEvent, visible]);

    if (!url) return null;
    return <img className="mx_LeveragersReplyLine_photo" src={url} alt="" onError={() => setUrl(null)} />;
}

function Sign({ quoted, mxEvent }: { quoted: QuotedMessage; mxEvent: MatrixEvent }): JSX.Element | null {
    switch (quoted.kind) {
        case "file": {
            const extension = quoted.text.split(".").pop()!.toLowerCase();
            return <span className="mx_LeveragersReplyLine_file" data-extension={extension} />;
        }
        case "photo":
            return <Thumbnail mxEvent={mxEvent} />;
        case "voice":
            return <MicOnIcon width={16} height={16} />;
        case "deleted":
            return <DeleteIcon width={16} height={16} />;
        default:
            return null;
    }
}

interface Props {
    mxEvent: MatrixEvent;
    permalinkCreator?: RoomPermalinkCreator;
    toggleExpandedQuote: () => void;
    /** Element's own quote, for a message that does not fit on one line. */
    children: ReactNode;
}

/**
 * Leveragers: the message a reply answers, on one line in its bubble. A click goes to it. Its author is named only
 * when that says something: several people in the room, or the reader quoted.
 */
export function ReplyLine({ mxEvent, permalinkCreator, toggleExpandedQuote, children }: Props): JSX.Element {
    const client = useMatrixClientContext();
    const room = client.getRoom(mxEvent.getRoomId());
    const [, refresh] = useReducer((count: number) => count + 1, 0);

    useEffect(() => {
        const listener = new MatrixEventContentChangeListener();
        listener.setEvent(mxEvent, refresh, room ?? undefined);
        return () => listener.teardown();
    }, [mxEvent, room]);

    const quoted = readQuotedMessage(mxEvent);
    if (!quoted) return <>{children}</>;

    const eventId = mxEvent.getId()!;
    const isMine = mxEvent.getSender() === client.getUserId();
    const name = isMine ? _t("leveragers_reply|you") : (memberName(mxEvent.sender) ?? mxEvent.getSender() ?? "");
    const isNamed = isMine || (room?.getInvitedAndJoinedMemberCount() ?? 0) > 2;

    const onClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        // As in Element's quote: shift and a click unfold it
        if (ev.shiftKey) return toggleExpandedQuote();
        dis.dispatch<ViewRoomPayload>({
            action: Action.ViewRoom,
            event_id: eventId,
            highlighted: true,
            room_id: mxEvent.getRoomId(),
            metricsTrigger: undefined,
        });
    };

    return (
        <a
            className="mx_LeveragersReplyLine"
            href={permalinkCreator?.forEvent(eventId) ?? "#"}
            aria-label={_t("leveragers_reply|show", { name, text: quoted.text })}
            title={quoted.text}
            onClick={onClick}
        >
            {isNamed && <strong>{name}</strong>}
            <Sign quoted={quoted} mxEvent={mxEvent} />
            <span className="mx_LeveragersReplyLine_text">{quoted.text}</span>
        </a>
    );
}
