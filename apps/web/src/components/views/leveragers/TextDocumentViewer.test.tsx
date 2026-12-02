/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import { TextDocumentViewer } from "./TextDocumentViewer";
import { HTML_IFRAME_PERMISSIONS, HTML_USERCONTENT_URL, READY_TIMEOUT_MS } from "./IsolatedHtmlFrame";
import { FileDownloader } from "../../../utils/FileDownloader";

const DASHBOARD = "<!doctype html><h1>Pilotage</h1><div id=app></div><script>draw()</script>";

function htmlMedia(html: string, name = "tableau.html"): { name: string; size: number; blob: () => Promise<Blob> } {
    const blob = new Blob([html], { type: "text/html" });
    return { name, size: blob.size, blob: () => Promise.resolve(blob) };
}

/** The app's end of the channel the isolated frame hands over. */
function fakePort(): {
    postMessage: ReturnType<typeof vi.fn>;
    onmessage: ((e: MessageEvent) => void) | null;
    close: () => void;
} {
    return { postMessage: vi.fn(), onmessage: null, close: vi.fn() };
}

/** Gives the frame a window, then posts `ready` from it as a sandboxed frame does. */
function frameReady(frame: HTMLElement, origin = "null"): ReturnType<typeof fakePort> {
    const frameWindow = {};
    Object.defineProperty(frame, "contentWindow", { configurable: true, value: frameWindow });
    const port = fakePort();
    const event = new MessageEvent("message", { data: { type: "ready" }, source: frameWindow as Window, origin });
    Object.defineProperty(event, "ports", { value: [port] });
    act(() => {
        window.dispatchEvent(event);
    });
    return port;
}

describe("TextDocumentViewer, HTML", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("shows a document without code as is, with no notice", async () => {
        render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Rapport</h1><p>Texte</p>")} />);

        const frame = await screen.findByTitle("tableau.html");
        expect(frame).toHaveAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
        // The base goes after the doctype, so the page keeps its standards mode.
        expect(frame.getAttribute("srcdoc")).toMatch(/^<!doctype html><base target="_blank"><h1>/);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("runs a document with code in the isolated frame, and replaces it with a message when it cannot show", async () => {
        const download = vi.spyOn(FileDownloader.prototype, "download").mockResolvedValue(undefined);
        render(<TextDocumentViewer media={htmlMedia(DASHBOARD)} />);

        const frame = await screen.findByTitle("tableau.html");
        expect(frame).toHaveAttribute("sandbox", HTML_IFRAME_PERMISSIONS);
        expect(frame).toHaveAttribute("src", HTML_USERCONTENT_URL);
        expect(screen.queryByText(/internet/)).toBeNull();

        const port = frameReady(frame);
        expect(port.postMessage).toHaveBeenCalledWith({ type: "load", html: DASHBOARD });

        act(() => port.onmessage?.(new MessageEvent("message", { data: { type: "blocked", effect: "page" } })));
        expect(await screen.findByText(/needs content from the internet to show/)).toBeInTheDocument();
        // A half-drawn page would mislead: it is gone.
        expect(screen.queryByTitle("tableau.html")).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Download" }));
        await vi.waitFor(() =>
            expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: "tableau.html" })),
        );
    });

    it("keeps the document when only part of it is missing, with a line above it", async () => {
        render(<TextDocumentViewer media={htmlMedia(DASHBOARD)} />);
        const port = frameReady(await screen.findByTitle("tableau.html"));

        act(() => port.onmessage?.(new MessageEvent("message", { data: { type: "blocked", effect: "partial" } })));
        expect(await screen.findByText(/loads content from the internet/)).toBeInTheDocument();
        expect(screen.getByTitle("tableau.html")).toHaveAttribute("src", HTML_USERCONTENT_URL);
    });

    it("ignores a `ready` that does not come from its own sandboxed frame", async () => {
        render(<TextDocumentViewer media={htmlMedia(DASHBOARD)} />);
        const frame = await screen.findByTitle("tableau.html");

        const port = frameReady(frame, "https://agents.example.org");
        expect(port.postMessage).not.toHaveBeenCalled();
    });

    it("says the document cannot show when the isolated frame never answers", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        render(<TextDocumentViewer media={htmlMedia(DASHBOARD)} />);
        await screen.findByTitle("tableau.html");

        act(() => {
            vi.advanceTimersByTime(READY_TIMEOUT_MS);
        });

        expect(await screen.findByText(/contains scripts, turned off here/)).toBeInTheDocument();
        expect(screen.queryByTitle("tableau.html")).toBeNull();
    });
});
