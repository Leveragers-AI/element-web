/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import { HTML_MEASURE_SANDBOX, HTML_PREVIEW_SANDBOX, TextDocumentViewer } from "./TextDocumentViewer";
import { HTML_PREVIEW_CSP } from "../../../utils/leveragers/textDocuments";
import { FileDownloader } from "../../../utils/FileDownloader";

const DASHBOARD = "<!doctype html><h1>Pilotage</h1><div id=app></div><script>draw()</script>";

function htmlMedia(html: string, name = "tableau.html"): { name: string; size: number; blob: () => Promise<Blob> } {
    const blob = new Blob([html], { type: "text/html" });
    return { name, size: blob.size, blob: () => Promise.resolve(blob) };
}

describe("TextDocumentViewer, HTML", () => {
    it("shows a document without code in a frame with no scripts, no origin and no network", async () => {
        render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Rapport</h1><p>Texte</p>")} />);

        const frame = await screen.findByTitle("tableau.html");
        // Exactly this: never allow-scripts, allow-same-origin, allow-forms or allow-popups-to-escape-sandbox.
        expect(HTML_PREVIEW_SANDBOX).toBe("allow-popups");
        expect(frame).toHaveAttribute("sandbox", "allow-popups");
        expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
        // The policy comes first, after the doctype, so nothing the document asks for is ever fetched.
        expect(frame.getAttribute("srcdoc")).toMatch(
            /^<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="([^"]*)"><base target="_blank">/,
        );
        expect(frame.getAttribute("srcdoc")).toContain(`content="${HTML_PREVIEW_CSP}"`);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("measures the page in a hidden frame that runs nothing, fetches nothing and cannot be reached", async () => {
        const { container } = render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Rapport</h1>")} />);
        const frame = await screen.findByTitle("tableau.html");

        const measure = container.querySelector<HTMLIFrameElement>(".mx_LeveragersTextViewer_htmlMeasure")!;
        // Exactly this: the app reads its layout, and it gets nothing else (no scripts, popups or forms).
        expect(HTML_MEASURE_SANDBOX).toBe("allow-same-origin");
        expect(measure).toHaveAttribute("sandbox", "allow-same-origin");
        // The same document as the shown frame, so the same policy first: nothing is fetched.
        expect(measure.getAttribute("srcdoc")).toBe(frame.getAttribute("srcdoc"));
        expect(measure).toHaveAttribute("referrerpolicy", "no-referrer");
        expect(measure).toHaveAttribute("aria-hidden", "true");
        expect(measure).toHaveAttribute("tabindex", "-1");
        expect(measure).toHaveAttribute("inert");
        expect(measure).toHaveAttribute("title", "measure");
    });

    it("shrinks a page wider than the panel to its width, and shows its real size when asked", async () => {
        const { container } = render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Tableau</h1>")} />);
        const frame = await screen.findByTitle("tableau.html");
        expect(screen.queryByRole("group", { name: "Zoom" })).toBeNull();

        // An 800 x 600 panel; the page needs 1440 px, with a 15 px scrollbar.
        const stage = container.querySelector<HTMLElement>(".mx_LeveragersTextViewer_htmlStage")!;
        Object.defineProperty(stage, "clientWidth", { value: 800 });
        Object.defineProperty(stage, "clientHeight", { value: 600 });
        const measure = container.querySelector<HTMLIFrameElement>(".mx_LeveragersTextViewer_htmlMeasure")!;
        Object.defineProperty(measure, "clientWidth", { value: 800 });
        Object.defineProperty(measure, "contentDocument", {
            value: { documentElement: { scrollWidth: 1440, clientWidth: 785 }, body: { scrollWidth: 1440 } },
        });
        act(() => {
            fireEvent.load(measure);
        });

        expect(await screen.findByRole("group", { name: "Zoom" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Fit · 55%" })).toHaveAttribute("aria-pressed", "true");
        expect(frame.style.width).toBe("1455px");
        expect(frame.style.transform).toBe(`scale(${800 / 1455})`);
        // The shown frame keeps its sandbox: the measure needs nothing from it.
        expect(frame).toHaveAttribute("sandbox", HTML_PREVIEW_SANDBOX);

        await userEvent.click(screen.getByRole("button", { name: "100%" }));
        expect(frame.style.transform).toBe("");
        expect(frame.style.width).toBe("");
        // Still offered, to go back.
        expect(screen.getByRole("button", { name: "Fit · 55%" })).toHaveAttribute("aria-pressed", "false");
    });

    it("strips frames from the document and says when internet content is blocked", async () => {
        render(
            <TextDocumentViewer
                media={htmlMedia(
                    '<h1>Lettre</h1><img src="https://tracker.example/p.gif"><iframe src="https://tracker.example/f"></iframe>',
                )}
            />,
        );

        const frame = await screen.findByTitle("tableau.html");
        expect(frame.getAttribute("srcdoc")).not.toContain("<iframe");
        expect(screen.getByRole("status")).toHaveTextContent(/loads content from the internet/);
        expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
    });

    it("refuses a document that hides a frame, and offers the file", async () => {
        render(
            <TextDocumentViewer
                media={htmlMedia(
                    '<style>/* <iframe src="https://tracker.example/f"></iframe> */</style><h1>Lettre</h1>',
                )}
            />,
        );

        expect(await screen.findByText(/cannot be shown safely/)).toBeInTheDocument();
        expect(document.querySelector("iframe")).toBeNull();
        expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
    });

    it("shows a page heavy with images, without its code view", async () => {
        const image = `<img src="data:image/png;base64,${"A".repeat(6 * 1024 * 1024)}">`;
        const { unmount } = render(<TextDocumentViewer media={htmlMedia(`<!doctype html><h1>Photos</h1>${image}`)} />);
        await vi.waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
        expect(screen.queryByRole("button", { name: "Code" })).toBeNull();
        unmount();

        render(<TextDocumentViewer media={htmlMedia("<!doctype html><h1>Photos</h1>")} />);
        expect(await screen.findByRole("button", { name: "Code" })).toBeInTheDocument();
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

function textMedia(text: string, name: string): { name: string; size: number; blob: () => Promise<Blob> } {
    const blob = new Blob([text]);
    return { name, size: blob.size, blob: () => Promise.resolve(blob) };
}

describe("TextDocumentViewer, tables", () => {
    it("opens a JSON on its tree, and says when its records are too many columns for a table", async () => {
        const records = Array.from({ length: 300 }, (_, i) => ({ [`jour-${i}`]: i }));
        render(<TextDocumentViewer media={textMedia(JSON.stringify(records), "serie.json")} />);

        expect(await screen.findByRole("button", { name: "Tree", pressed: true })).toBeInTheDocument();
        expect(screen.queryByText(/Too large to show as a table/)).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Table" }));
        expect(await screen.findByText(/Too large to show as a table/)).toBeInTheDocument();
        expect(document.querySelector("table")).toBeNull();
    });

    it("shows a CSV with one very wide row as text, with a notice", async () => {
        render(<TextDocumentViewer media={textMedia("a,b\n1,2\n" + ",".repeat(5000) + "\n", "export.csv")} />);

        expect(await screen.findByText(/Too large to show as a table/)).toBeInTheDocument();
        expect(document.querySelector("table")).toBeNull();
    });

    it("shows an ordinary CSV as a table", async () => {
        render(<TextDocumentViewer media={textMedia("ville;montant\nLyon;1 200\nNice;80\n", "chantiers.csv")} />);

        expect(await screen.findByRole("columnheader", { name: /montant/ })).toBeInTheDocument();
        expect(screen.getByText("2 rows, 2 columns")).toBeInTheDocument();
    });
});
