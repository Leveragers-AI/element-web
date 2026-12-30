/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type FileContent, type MediaEventContent } from "matrix-js-sdk/src/types";

import { type MediaEventHelper } from "../MediaEventHelper";
import {
    decodeText,
    htmlHasScripts,
    htmlPreviewSource,
    htmlTooHeavy,
    maxTextBytes,
    textDocumentKind,
} from "./textDocuments";

/** Whether a file has to be read before knowing if the viewer can show it: an HTML page, which may hold code. */
export function mustReadBeforeOpening(mxEvent: MatrixEvent): boolean {
    const content = mxEvent.getContent<MediaEventContent & FileContent>();
    return textDocumentKind(content.info?.mimetype, content.filename || content.body) === "html";
}

/**
 * Whether the viewer would show this HTML page, rather than a message saying why it cannot: a page with
 * code never runs here (see `TextDocumentViewer`), one that is too heavy is not laid out, whatever size its
 * sender declared, and one that could reach the internet is refused. Such a page is downloaded instead of opening a panel with nothing to read.
 */
export async function viewerShowsHtml(blob: Blob): Promise<boolean> {
    if (blob.size > maxTextBytes("html")) return false;
    const text = decodeText(new Uint8Array(await blob.arrayBuffer()));
    return text !== null && !htmlTooHeavy(text) && !htmlHasScripts(text) && htmlPreviewSource(text) !== null;
}

let lastRead: { mxEvent: MatrixEvent; helper: MediaEventHelper } | undefined;

/** Keeps the file just read for the viewer about to open, so it is not downloaded twice. Only the last one. */
export function keepForViewer(mxEvent: MatrixEvent, helper: MediaEventHelper): void {
    lastRead = { mxEvent, helper };
}

/** The file read for this event by the click that opened the viewer, if any. */
export function readForViewer(mxEvent: MatrixEvent): MediaEventHelper | undefined {
    return lastRead?.mxEvent === mxEvent ? lastRead.helper : undefined;
}

let lastOpening = 0;

/** Marks a click on a document. The function it returns says whether it is still the last one clicked. */
export function startOpening(): () => boolean {
    const opening = ++lastOpening;
    return () => opening === lastOpening;
}
