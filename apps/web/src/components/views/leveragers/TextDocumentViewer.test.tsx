/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import { TextDocumentViewer } from "./TextDocumentViewer";
import { FileDownloader } from "../../../utils/FileDownloader";

const DASHBOARD = "<!doctype html><h1>Pilotage</h1><div id=app></div><script>draw()</script>";

function htmlMedia(html: string, name = "tableau.html"): { name: string; size: number; blob: () => Promise<Blob> } {
    const blob = new Blob([html], { type: "text/html" });
    return { name, size: blob.size, blob: () => Promise.resolve(blob) };
}

describe("TextDocumentViewer, HTML", () => {
    it("shows a document without code as is, with no notice", async () => {
        render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Rapport</h1><p>Texte</p>")} />);

        const frame = await screen.findByTitle("tableau.html");
        expect(frame).toHaveAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
        // The base goes after the doctype, so the page keeps its standards mode.
        expect(frame.getAttribute("srcdoc")).toMatch(/^<!doctype html><base target="_blank"><h1>/);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("never runs a document with code: a message replaces it, with the file to download", async () => {
        const download = vi.spyOn(FileDownloader.prototype, "download").mockResolvedValue(undefined);
        render(<TextDocumentViewer media={htmlMedia(DASHBOARD)} />);

        expect(await screen.findByText(/contains scripts, turned off here/)).toBeInTheDocument();
        expect(document.querySelector("iframe")).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Download" }));
        await vi.waitFor(() =>
            expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: "tableau.html" })),
        );
        download.mockRestore();
    });
});
