/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import { WordDocumentViewer } from "./WordDocumentViewer";
import { MAX_WORD_BYTES } from "../../../utils/leveragers/wordDocuments";
import { wordPreview, WordPreviewError } from "../../../utils/leveragers/wordPreview";
import { FileDownloader } from "../../../utils/FileDownloader";

vi.mock("../../../utils/leveragers/wordPreview", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/leveragers/wordPreview")>()),
    wordPreview: vi.fn(),
}));

const media = (size = 3): { name: string; size: number; blob: () => Promise<Blob> } => ({
    name: "compte-rendu.docx",
    size,
    blob: vi.fn().mockResolvedValue(new Blob(["abc"])),
});

describe("WordDocumentViewer", () => {
    beforeEach(() => {
        vi.mocked(wordPreview).mockReset().mockResolvedValue({ srcdoc: "<p>Bonjour</p>", width: 842 });
    });

    it("shows the pages in a frame with no scripts and no origin", async () => {
        render(<WordDocumentViewer media={media()} />);

        const frame = await screen.findByTitle("compte-rendu.docx");
        // No script, no access to the app; the page a link opens is an ordinary one.
        expect(frame).toHaveAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
        expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
        expect(frame).toHaveAttribute("srcdoc", "<p>Bonjour</p>");
    });

    it("says that a protected document has to be downloaded, and downloads it", async () => {
        vi.mocked(wordPreview).mockRejectedValue(new WordPreviewError("protected"));
        const download = vi.spyOn(FileDownloader.prototype, "download").mockResolvedValue();
        render(<WordDocumentViewer media={media()} />);

        expect(await screen.findByText(/protected by a password/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Download" }));
        expect(download).toHaveBeenCalledWith({ blob: expect.any(Blob), name: "compte-rendu.docx" });
    });

    it("does not fetch a document over the limit", async () => {
        const heavy = media(MAX_WORD_BYTES + 1);
        render(<WordDocumentViewer media={heavy} />);

        expect(await screen.findByText(/larger than 25 MB/)).toBeInTheDocument();
        expect(heavy.blob).not.toHaveBeenCalled();
    });
});
