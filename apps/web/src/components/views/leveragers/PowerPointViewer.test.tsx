/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import { POWERPOINT_IFRAME_PERMISSIONS, POWERPOINT_USERCONTENT_URL, PowerPointViewer } from "./PowerPointViewer";
import { type DocumentMedia } from "../../../@types/document-viewer";
import { MAX_POWERPOINT_BYTES } from "../../../utils/leveragers/powerPointDocuments";

const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]);
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1]);

function media(body: Uint8Array<ArrayBuffer> = ZIP, size?: number): DocumentMedia {
    return { uri: "mxc://example.org/a", name: "bilan.pptx", size, blob: vi.fn(async () => new Blob([body])) };
}

interface FakePage {
    port: { postMessage: ReturnType<typeof vi.fn>; onmessage: ((event: MessageEvent) => void) | null };
    ready: (origin?: string, source?: object) => void;
    says: (data: unknown) => void;
}

/** The page inside the iframe: a window to check messages against, and the port it hands over. */
function attachPage(): FakePage {
    const contentWindow = {};
    Object.defineProperty(screen.getByTitle("bilan.pptx"), "contentWindow", {
        configurable: true,
        value: contentWindow,
    });
    const port = { postMessage: vi.fn(), onmessage: null as ((event: MessageEvent) => void) | null, close: vi.fn() };
    return {
        port,
        ready: (origin = "null", source = contentWindow) => {
            const event = new MessageEvent("message", { data: { type: "ready" }, source: source as Window, origin });
            Object.defineProperty(event, "ports", { value: [port] });
            act(() => {
                window.dispatchEvent(event);
            });
        },
        says: (data) =>
            act(() => {
                port.onmessage?.(new MessageEvent("message", { data }));
            }),
    };
}

describe("PowerPointViewer", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("draws in a page with an opaque origin", () => {
        render(<PowerPointViewer media={media()} />);

        const iframe = screen.getByTitle("bilan.pptx");
        expect(iframe.getAttribute("src")).toBe(POWERPOINT_USERCONTENT_URL);
        expect(iframe).toHaveAttribute("sandbox", POWERPOINT_IFRAME_PERMISSIONS);
        expect(POWERPOINT_IFRAME_PERMISSIONS.split(" ")).not.toContain("allow-same-origin");
    });

    it("hands the file only to its own page", async () => {
        const file = media();
        render(<PowerPointViewer media={file} />);
        const page = attachPage();

        page.ready("https://example.org");
        page.ready("null", {});
        expect(file.blob).not.toHaveBeenCalled();

        page.ready();
        await waitFor(() => expect(page.port.postMessage).toHaveBeenCalledTimes(1));
        const [message, transfer] = page.port.postMessage.mock.calls[0];
        expect(message.type).toBe("load");
        expect(transfer).toEqual([message.data]);
    });

    it("follows the page, and goes to the one typed", async () => {
        render(<PowerPointViewer media={media()} />);
        const page = attachPage();
        page.ready();
        await waitFor(() => expect(page.port.postMessage).toHaveBeenCalled());
        page.says({ type: "loaded", pageCount: 5, page: 1 });
        page.says({ type: "page", page: 3 });
        const box = screen.getByDisplayValue("3");

        page.port.postMessage.mockClear();
        await userEvent.clear(box);
        await userEvent.type(box, "9{Enter}");
        expect(page.port.postMessage).not.toHaveBeenCalled();
        expect(box).toHaveValue("3");

        await userEvent.clear(box);
        await userEvent.type(box, "5{Enter}");
        expect(page.port.postMessage).toHaveBeenCalledWith({ type: "go_to_page", page: 5 });
    });

    it("says when something in the deck is not shown", async () => {
        render(<PowerPointViewer media={media()} />);
        const page = attachPage();
        page.ready();
        await waitFor(() => expect(page.port.postMessage).toHaveBeenCalled());
        page.says({ type: "loaded", pageCount: 5, page: 1 });
        expect(screen.queryByText(/Some parts of this presentation/)).toBeNull();

        page.says({ type: "partial" });
        expect(screen.getByText(/Some parts of this presentation/)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
        expect(screen.getByTitle("bilan.pptx")).not.toHaveAttribute("hidden");
    });

    it.each([
        ["protected by a password", OLE, undefined, /protected by a password/],
        ["that is something else", new TextEncoder().encode("bonjour"), undefined, /cannot be shown here/],
        ["too large", ZIP, MAX_POWERPOINT_BYTES + 1, /50/],
    ])("offers the download of a file %s, without sending it to the page", async (_, body, size, text) => {
        render(<PowerPointViewer media={media(body, size)} />);
        const page = attachPage();
        page.ready();

        expect(await screen.findByText(text)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
        expect(page.port.postMessage).not.toHaveBeenCalled();
    });

    it("offers the download when the page could not read the deck", async () => {
        render(<PowerPointViewer media={media()} />);
        const page = attachPage();
        page.ready();
        await waitFor(() => expect(page.port.postMessage).toHaveBeenCalled());
        page.says({ type: "error", message: "boom" });

        expect(screen.getByText(/cannot be shown here/)).toBeInTheDocument();
    });
});
