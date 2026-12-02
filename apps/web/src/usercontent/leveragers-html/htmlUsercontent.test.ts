/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";

import {
    BLOCKED_SIGNAL,
    DOCUMENT_CONTENT_SECURITY_POLICY,
    documentSource,
    MAX_HTML_CHARS,
    parseHtmlHostMessage,
    parseHtmlUsercontentMessage,
    startHtmlUsercontent,
    withPreamble,
} from "./htmlUsercontent";

/** The next `blocked` message on a port, or `undefined` if none comes (`loaded` depends on the frame loading). */
function nextBlocked(port: MessagePort): Promise<unknown> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(undefined), 200);
        port.onmessage = (event: MessageEvent): void => {
            if ((event.data as { type?: string })?.type === "loaded") return;
            clearTimeout(timer);
            resolve(event.data);
        };
    });
}

/** This page as embedded: its markup, a parent to talk to, and the listeners it registers. */
function embeddedPage(): {
    win: Window;
    frame: HTMLIFrameElement;
    parentPost: ReturnType<typeof vi.fn>;
    listeners: Record<string, (event: Event) => void>;
} {
    document.head.innerHTML = "";
    document.body.innerHTML = '<iframe id="document"></iframe>';
    const frame = document.getElementById("document") as HTMLIFrameElement;
    const parentPost = vi.fn();
    const listeners: Record<string, (event: Event) => void> = {};
    const win = {
        document,
        parent: { postMessage: parentPost },
        location: { origin: "https://agents.example.org" },
        addEventListener: (type: string, listener: (event: Event) => void) => (listeners[type] = listener),
    } as unknown as Window;
    return { win, frame, parentPost, listeners };
}

describe("HTML usercontent", () => {
    it("checks every message before use", () => {
        expect(parseHtmlHostMessage({ type: "load", html: "<p>x</p>" })).toEqual({ type: "load", html: "<p>x</p>" });
        expect(parseHtmlHostMessage({ type: "load", html: 3 })).toBeUndefined();
        expect(parseHtmlHostMessage({ type: "load", html: "x".repeat(MAX_HTML_CHARS + 1) })).toBeUndefined();
        expect(parseHtmlHostMessage({ type: "go" })).toBeUndefined();
        expect(parseHtmlHostMessage(null)).toBeUndefined();

        expect(parseHtmlUsercontentMessage({ type: "blocked", extra: 1 })).toEqual({ type: "blocked" });
        expect(parseHtmlUsercontentMessage({ type: "loaded" })).toEqual({ type: "loaded" });
        expect(parseHtmlUsercontentMessage({ type: "error" })).toBeUndefined();
        expect(parseHtmlUsercontentMessage("ready")).toBeUndefined();
    });

    it("puts the preamble after the doctype, so the page keeps its standards mode", () => {
        expect(withPreamble("<!DOCTYPE html>\n<html>", "<base>")).toBe("<!DOCTYPE html><base>\n<html>");
        expect(withPreamble("﻿ <!doctype html><p>", "<base>")).toBe("﻿ <!doctype html><base><p>");
        expect(withPreamble("<p>fragment</p>", "<base>")).toBe("<base><p>fragment</p>");
        expect(documentSource("<!doctype html><p>x</p>")).toContain(BLOCKED_SIGNAL);
    });

    it("never lets the document reach the network, and lets its own code run", () => {
        expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
        expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain("connect-src 'none'");
        expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain("form-action 'none'");
        expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain("script-src 'unsafe-inline'");
        expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
    });

    it("locks the page, hands its port to the app's origin, shows one document and reports blocking once", async () => {
        const { win, frame, parentPost, listeners } = embeddedPage();
        startHtmlUsercontent(win);

        const meta = document.head.querySelector('meta[http-equiv="Content-Security-Policy"]');
        expect(meta?.getAttribute("content")).toBe(DOCUMENT_CONTENT_SECURITY_POLICY);
        expect(parentPost).toHaveBeenCalledTimes(1);
        const [ready, targetOrigin, transfer] = parentPost.mock.calls[0];
        expect(ready).toEqual({ type: "ready" });
        expect(targetOrigin).toBe("https://agents.example.org");
        expect(transfer).toHaveLength(1);
        const app: MessagePort = transfer[0];

        app.postMessage({ type: "load", html: "<!doctype html><p>un</p>" });
        await vi.waitFor(() => expect(frame.srcdoc).toContain("<p>un</p>"));
        // A second document is refused: one page shows one document.
        app.postMessage({ type: "load", html: "<p>deux</p>" });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(frame.srcdoc).not.toContain("deux");

        const fromDocument = new MessageEvent("message", { data: BLOCKED_SIGNAL });
        Object.defineProperty(fromDocument, "source", { value: frame.contentWindow });
        const received = nextBlocked(app);
        listeners.message(fromDocument);
        expect(await received).toEqual({ type: "blocked" });

        const again = nextBlocked(app);
        listeners.message(fromDocument);
        const stranger = new MessageEvent("message", { data: BLOCKED_SIGNAL });
        listeners.message(stranger);
        expect(await again).toBeUndefined();
    });
});
