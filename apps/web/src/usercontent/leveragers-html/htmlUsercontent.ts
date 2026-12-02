/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Leveragers: shows an HTML attachment that has code, with its scripts running, the way Element shows
 * PDFs (see `docs/usercontent.md`). This page is served by the app but embedded in a sandboxed iframe
 * without `allow-same-origin`, so it has an opaque origin: nothing in it can read the app's storage,
 * session or DOM. The document itself goes one frame deeper, in an `srcdoc` iframe that inherits this
 * page's policy: its own scripts and inline handlers run, but no request leaves the machine (no fetch,
 * no remote script, style, image or font, no form). When the policy blocks something, the app is told,
 * so it can say why the document may look incomplete.
 *
 * Protocol: this page posts `ready` to the app, addressed to the origin it was served by, with one end
 * of a MessageChannel. The app sends `load` with the document over it; this page answers `loaded` once
 * the document has loaded, and `blocked` the first time the policy blocks something.
 */

/** Messages the app sends to this page. */
export type HtmlHostMessage = { type: "load"; html: string };

/** Messages this page sends to the app. */
export type HtmlUsercontentMessage = { type: "ready" } | { type: "loaded" } | { type: "blocked" };

/** Cap on the document, the same as the text viewer's (5 MB of text). */
export const MAX_HTML_CHARS = 5 * 1024 * 1024;

/** What the watcher inside the document posts to this page when the policy blocks something. */
export const BLOCKED_SIGNAL = "io.leveragers.html.blocked";

/**
 * Applied from script once this page's own bundle has loaded (`'self'` means nothing for an opaque
 * origin), and inherited by the document's frame. Code written in the document runs; nothing is
 * fetched from anywhere.
 */
export const DOCUMENT_CONTENT_SECURITY_POLICY = [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval' data: blob:",
    "style-src 'unsafe-inline' data: blob:",
    "img-src data: blob:",
    "font-src data: blob:",
    "media-src data: blob:",
    "connect-src 'none'",
    "form-action 'none'",
].join("; ");

/**
 * Goes in front of the document: links open in a new tab rather than inside the frame, and a listener
 * reports what the policy blocks. It is the document's first script, so it hears about the rest.
 */
const PREAMBLE =
    '<base target="_blank">' +
    "<script>document.addEventListener(" +
    `"securitypolicyviolation",function(){try{parent.postMessage(${JSON.stringify(BLOCKED_SIGNAL)},"*")}catch(e){}}` +
    ");</script>";

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** Parse a message received by this page; `undefined` if malformed. */
export function parseHtmlHostMessage(data: unknown): HtmlHostMessage | undefined {
    if (!isRecord(data) || data.type !== "load") return;
    if (typeof data.html !== "string" || data.html.length > MAX_HTML_CHARS) return;
    return { type: "load", html: data.html };
}

/** Parse a message received by the app; `undefined` if malformed. */
export function parseHtmlUsercontentMessage(data: unknown): HtmlUsercontentMessage | undefined {
    if (!isRecord(data)) return;
    if (data.type === "ready" || data.type === "loaded" || data.type === "blocked") return { type: data.type };
}

/**
 * Inserts `preamble` at the start of the document, after its doctype if it has one: anything before the
 * doctype would switch the page to quirks mode and change its layout.
 */
export function withPreamble(html: string, preamble: string): string {
    const doctype = /^﻿?\s*<!doctype[^>]*>/i.exec(html);
    if (!doctype) return preamble + html;
    return doctype[0] + preamble + html.slice(doctype[0].length);
}

/** The document's frame source: the preamble, then the document. */
export function documentSource(html: string): string {
    return withPreamble(html, PREAMBLE);
}

export function installContentSecurityPolicy(document: Document): void {
    const meta = document.createElement("meta");
    meta.httpEquiv = "Content-Security-Policy";
    meta.content = DOCUMENT_CONTENT_SECURITY_POLICY;
    document.head.append(meta);
}

/** Lock the page down, then wait for the app to send a document. One page shows one document. */
export function startHtmlUsercontent(win: Window = window): void {
    installContentSecurityPolicy(win.document);

    // Opened directly rather than embedded.
    if (win.parent === win) return;

    const frame = win.document.getElementById("document") as HTMLIFrameElement | null;
    if (!frame) throw new Error("HTML usercontent markup is missing");

    const { port1: port, port2 } = new MessageChannel();
    const post = (message: HtmlUsercontentMessage): void => port.postMessage(message);
    let started = false;
    let blocked = false;

    port.onmessage = (event: MessageEvent): void => {
        const message = parseHtmlHostMessage(event.data);
        if (!message || started) return;
        started = true;
        frame.addEventListener("load", () => post({ type: "loaded" }), { once: true });
        frame.srcdoc = documentSource(message.html);
    };

    // Only the document's own frame reports, and only once: the app needs to know, not to count.
    win.addEventListener("message", (event: MessageEvent): void => {
        if (blocked || event.source !== frame.contentWindow || event.data !== BLOCKED_SIGNAL) return;
        blocked = true;
        post({ type: "blocked" });
    });

    win.addEventListener("pagehide", () => port.close());

    // Only the origin this page was served by may receive the port.
    const ready: HtmlUsercontentMessage = { type: "ready" };
    win.parent.postMessage(ready, win.location.origin, [port2]);
}
