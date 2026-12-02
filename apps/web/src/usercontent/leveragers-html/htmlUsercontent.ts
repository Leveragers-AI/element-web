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
 * the document has loaded, and `blocked` when the policy blocks something: `page` when the document
 * cannot show properly (code or data it needed while loading), `partial` when only part of it is
 * missing (a font, an image, a style, or something asked for later, after a click).
 */

/** Messages the app sends to this page. */
export type HtmlHostMessage = { type: "load"; html: string };

/** What a block does to the document: it cannot show properly, or only part of it is missing. */
export type BlockedEffect = "page" | "partial";

/** Messages this page sends to the app. */
export type HtmlUsercontentMessage =
    | { type: "ready" }
    | { type: "loaded" }
    | { type: "blocked"; effect: BlockedEffect };

/** Cap on the document, the same as the text viewer's (5 MB of text). */
export const MAX_HTML_CHARS = 5 * 1024 * 1024;

/** What the watcher inside the document posts to this page, with the directive that blocked. */
export const BLOCKED_SIGNAL = "io.leveragers.html.blocked";

/**
 * Directives whose blocks take away the document's code or data: the page is then likely empty or
 * wrong (a chart without its library, a table without its data). Others (`img-src`, `font-src`,
 * `style-src`, `media-src`) only take away its looks.
 */
const CONTENT_DIRECTIVE = /^(script-src|connect-src|worker-src|frame-src|child-src|object-src|default-src)/;

/** A block this long after the document loaded follows a click or a timer: the page itself showed. */
export const LATE_BLOCK_MS = 3000;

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
    `"securitypolicyviolation",function(e){try{parent.postMessage({s:${JSON.stringify(BLOCKED_SIGNAL)},d:String(e.effectiveDirective)},"*")}catch(x){}}` +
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
    if (data.type === "ready" || data.type === "loaded") return { type: data.type };
    if (data.type === "blocked" && (data.effect === "page" || data.effect === "partial")) {
        return { type: "blocked", effect: data.effect };
    }
}

/**
 * What a block does to the document, from the directive that blocked and the time since the document
 * loaded (`undefined` while it is still loading).
 */
export function blockedEffect(directive: string, sinceLoad: number | undefined): BlockedEffect {
    if (!CONTENT_DIRECTIVE.test(directive)) return "partial";
    return sinceLoad === undefined || sinceLoad < LATE_BLOCK_MS ? "page" : "partial";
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
    let loadedAt: number | undefined;
    const reported = new Set<BlockedEffect>();

    port.onmessage = (event: MessageEvent): void => {
        const message = parseHtmlHostMessage(event.data);
        if (!message || started) return;
        started = true;
        frame.addEventListener(
            "load",
            () => {
                loadedAt = Date.now();
                post({ type: "loaded" });
            },
            { once: true },
        );
        frame.srcdoc = documentSource(message.html);
    };

    // Only the document's own frame reports, each effect once: the app needs to know, not to count.
    win.addEventListener("message", (event: MessageEvent): void => {
        if (event.source !== frame.contentWindow || !isRecord(event.data)) return;
        const { s: signal, d: directive } = event.data;
        if (signal !== BLOCKED_SIGNAL || typeof directive !== "string") return;
        const effect = blockedEffect(directive, loadedAt === undefined ? undefined : Date.now() - loadedAt);
        if (reported.has(effect)) return;
        reported.add(effect);
        post({ type: "blocked", effect });
    });

    win.addEventListener("pagehide", () => port.close());

    // Only the origin this page was served by may receive the port.
    const ready: HtmlUsercontentMessage = { type: "ready" };
    win.parent.postMessage(ready, win.location.origin, [port2]);
}
