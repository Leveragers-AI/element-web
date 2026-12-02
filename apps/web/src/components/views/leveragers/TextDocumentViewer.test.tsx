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

function htmlMedia(html: string, name = "tableau.html"): { name: string; size: number; blob: () => Promise<Blob> } {
    const blob = new Blob([html], { type: "text/html" });
    return { name, size: blob.size, blob: () => Promise.resolve(blob) };
}

describe("TextDocumentViewer, HTML", () => {
    it("says when the document's scripts are off, and offers the file", async () => {
        const download = vi.spyOn(FileDownloader.prototype, "download").mockResolvedValue(undefined);
        render(<TextDocumentViewer media={htmlMedia("<h1>Pilotage</h1><script>draw()</script>")} />);

        const notice = await screen.findByText(/contains scripts, turned off here/);
        expect(notice.closest(".mx_LeveragersTextViewer_scriptsNotice")).toHaveAttribute("role", "status");
        expect(screen.getByTitle("tableau.html")).toHaveAttribute(
            "sandbox",
            "allow-popups allow-popups-to-escape-sandbox",
        );

        await userEvent.click(screen.getByRole("button", { name: "Download" }));
        await vi.waitFor(() =>
            expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: "tableau.html" })),
        );
    });

    it("stays quiet for a document without code", async () => {
        render(<TextDocumentViewer media={htmlMedia("<h1>Rapport</h1><p>Texte</p>")} />);

        await screen.findByTitle("tableau.html");
        expect(screen.queryByText(/contains scripts/)).toBeNull();
    });
});
