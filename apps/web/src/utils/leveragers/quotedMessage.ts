/*
Copyright 2027 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import { formatSeconds } from "../../DateUtils";
import { _t } from "../../languageHandler";
import { MessagePreviewStore } from "../../stores/message-preview";
import { isVoiceMessage } from "../EventUtils";
import { stripPlainReply } from "../Reply";

/** A quoted message, on one line. */
export interface QuotedMessage {
    kind: "text" | "file" | "photo" | "voice" | "deleted";
    text: string;
}

/** More than the widest line can show. */
const MAX_LENGTH = 300;

/** Two blocks of a message must not stick together once on the same line. */
const BREAKS = "br, hr, p, div, li, tr, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6, summary";

function oneLine(text: string): string {
    return text.replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH);
}

/** The text of an HTML message. The parsed document is never shown: nothing in it runs or loads. */
function textOfHtml(html: string): string {
    const { body } = new DOMParser().parseFromString(html, "text/html");
    body.querySelectorAll("mx-reply, script, style").forEach((el) => el.remove());
    body.querySelectorAll("[data-mx-spoiler]").forEach((el) => el.replaceChildren("•••"));
    body.querySelectorAll("img").forEach((el) => el.replaceWith(el.alt));
    body.querySelectorAll(BREAKS).forEach((el) => el.after(" "));
    return body.textContent ?? "";
}

/**
 * What a reply shows of the message it answers, on one line. Null when one line cannot say it: the caller then keeps
 * Element's own quote.
 */
export function readQuotedMessage(event: MatrixEvent): QuotedMessage | null {
    if (event.isRedacted()) return { kind: "deleted", text: _t("timeline|self_redaction") };
    if (!event.messageVisibility().visible) return null;
    // Not decrypted yet: one line already, so that the conversation does not move when the text arrives
    if (event.getType() === EventType.RoomMessageEncrypted) return { kind: "text", text: "…" };

    const content = event.getContent();
    const named = (kind: QuotedMessage["kind"], text: unknown): QuotedMessage | null =>
        typeof text === "string" && oneLine(text) ? { kind, text: oneLine(text) } : null;

    if (event.getType() === EventType.RoomMessage && !event.isDecryptionFailure()) {
        switch (content.msgtype) {
            case MsgType.File:
            case MsgType.Video:
                return named("file", content.filename || content.body);
            case MsgType.Audio: {
                if (!isVoiceMessage(event)) return named("file", content.filename || content.body);
                const duration = content["org.matrix.msc1767.audio"]?.duration ?? content.info?.duration;
                if (!(duration > 0)) return { kind: "voice", text: _t("leveragers_reply|voice") };
                const time = formatSeconds(Math.round(duration / 1000)).replace(/^0/, "");
                return { kind: "voice", text: _t("leveragers_reply|voice_duration", { time }) };
            }
            case MsgType.Image: {
                // A caption comes with the name of the file beside it
                const hasCaption = content.filename && content.filename !== content.body;
                return (
                    (hasCaption && named("photo", content.body)) || {
                        kind: "photo",
                        text: _t("leveragers_reply|photo"),
                    }
                );
            }
            case MsgType.Text:
            case MsgType.Notice: {
                const isHtml =
                    content.format === "org.matrix.custom.html" && typeof content.formatted_body === "string";
                const body = typeof content.body === "string" ? content.body : "";
                return named("text", isHtml ? textOfHtml(content.formatted_body) : stripPlainReply(body));
            }
        }
    }
    return named("text", MessagePreviewStore.instance.generatePreviewForEvent(event));
}
