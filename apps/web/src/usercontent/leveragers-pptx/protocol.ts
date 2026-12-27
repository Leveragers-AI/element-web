/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type PdfHostMessage, type PdfUsercontentMessage, parsePdfUsercontentMessage } from "../pdf/protocol";

/**
 * The protocol between the app and the PowerPoint page: the PDF viewer's, plus one message. Each message
 * is parsed before use, on both sides.
 */
export type PptxHostMessage = PdfHostMessage;

export type PptxUsercontentMessage =
    | PdfUsercontentMessage
    /** Something in the deck could not be drawn: what is shown is not the whole deck. */
    | { type: "partial" };

/** Parse a message received by the app; `undefined` if malformed. */
export function parsePptxUsercontentMessage(data: unknown): PptxUsercontentMessage | undefined {
    if (typeof data === "object" && data !== null && (data as { type?: unknown }).type === "partial") {
        return { type: "partial" };
    }
    return parsePdfUsercontentMessage(data);
}
