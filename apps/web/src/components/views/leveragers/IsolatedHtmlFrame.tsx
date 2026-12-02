/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useRef } from "react";

import {
    type BlockedEffect,
    type HtmlHostMessage,
    parseHtmlUsercontentMessage,
} from "../../../usercontent/leveragers-html/htmlUsercontent";

/** Served relative to the app; see the webpack config. */
export const HTML_USERCONTENT_URL = "usercontent/leveragers-html/";

/** No `allow-same-origin`: the frame gets an opaque origin. Popups let document links open new tabs. */
export const HTML_IFRAME_PERMISSIONS = "allow-scripts allow-popups allow-popups-to-escape-sandbox";

/** Past this, the page is taken as missing (a server without it) and the document is shown without code. */
export const READY_TIMEOUT_MS = 10_000;

interface Props {
    html: string;
    title: string;
    /**
     * The document tried to load something from the internet and was stopped: `page` when it cannot
     * show properly, `partial` when only part of it is missing.
     */
    onBlocked: (effect: BlockedEffect) => void;
    /** The isolated page did not answer; the caller falls back to the preview without code. */
    onUnavailable: () => void;
}

/**
 * An HTML document with its scripts running, isolated from the app and from the network (see
 * `src/usercontent/leveragers-html/`). Same handshake as Element's PDF viewer: the frame posts `ready`
 * with one end of a MessageChannel, and only a message from this frame's window, with the `"null"`
 * origin a sandboxed frame has, is taken.
 */
export function IsolatedHtmlFrame({ html, title, onBlocked, onUnavailable }: Props): JSX.Element {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    // The callbacks change on every render of the parent; the frame must not reload for that.
    const callbacks = useRef({ onBlocked, onUnavailable });
    callbacks.current = { onBlocked, onUnavailable };

    useEffect(() => {
        const iframe = iframeRef.current;
        if (!iframe) return;

        let disposed = false;
        let port: MessagePort | undefined;

        const timeout = window.setTimeout(() => {
            if (!disposed && !port) callbacks.current.onUnavailable();
        }, READY_TIMEOUT_MS);

        const onWindowMessage = (event: MessageEvent): void => {
            if (disposed || event.source !== iframe.contentWindow || event.origin !== "null") return;

            const received = event.ports[0];
            if (parseHtmlUsercontentMessage(event.data)?.type !== "ready" || !received) return;
            // A second `ready` means the frame reloaded itself; it does not get the document again.
            if (port) return;

            port = received;
            window.clearTimeout(timeout);
            received.onmessage = (message: MessageEvent): void => {
                const parsed = parseHtmlUsercontentMessage(message.data);
                if (!disposed && parsed?.type === "blocked") callbacks.current.onBlocked(parsed.effect);
            };
            const load: HtmlHostMessage = { type: "load", html };
            received.postMessage(load);
        };

        // Listen before setting `src` so `ready` cannot be missed.
        window.addEventListener("message", onWindowMessage);
        iframe.src = HTML_USERCONTENT_URL;

        return () => {
            disposed = true;
            window.clearTimeout(timeout);
            window.removeEventListener("message", onWindowMessage);
            port?.close();
        };
    }, [html]);

    return (
        <iframe
            ref={iframeRef}
            className="mx_LeveragersTextViewer_html"
            title={title}
            sandbox={HTML_IFRAME_PERMISSIONS}
            referrerPolicy="no-referrer"
        />
    );
}
