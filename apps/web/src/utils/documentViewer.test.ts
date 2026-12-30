/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { EventType, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import {
    documentMediaForEvent,
    documentMediaForFile,
    documentViewerForEvent,
    documentViewerForFile,
    openDocumentViewer,
    openDocumentViewerForFile,
    renewViewer,
} from "./documentViewer";
import { type MediaEventHelper } from "./MediaEventHelper";
import defaultDispatcher from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";

function mkFileEvent(body: string, info?: Record<string, unknown>): MatrixEvent {
    return new MatrixEvent({
        room_id: "!room:example.org",
        sender: "@user:example.org",
        type: EventType.RoomMessage,
        content: { body, msgtype: MsgType.File, url: `mxc://example.org/${body}`, info },
    });
}

describe("documentViewerForEvent", () => {
    it("offers nothing for a file no viewer can open", () => {
        expect(documentViewerForEvent(mkFileEvent("archive.zip", { mimetype: "application/zip" }))).toBeUndefined();
    });

    it("picks the PDF viewer for a PDF", () => {
        const mxEvent = mkFileEvent("spec.pdf", { mimetype: "application/pdf" });

        const viewer = documentViewerForEvent(mxEvent);

        expect(viewer?.openLabel()).toBe("Open PDF");
        expect(viewer?.Component).toBeDefined();
    });

    it("picks the Markdown viewer for a Markdown file", () => {
        const mxEvent = mkFileEvent("README.md", { mimetype: "text/markdown" });

        const viewer = documentViewerForEvent(mxEvent);

        expect(viewer?.openLabel()).toBe("Open Markdown");
        expect(viewer?.Component).toBeDefined();
    });
});

describe("documentViewerForFile", () => {
    it("offers nothing for a file no viewer can open", () => {
        expect(documentViewerForFile({ mimetype: "application/zip", name: "archive.zip" })).toBeUndefined();
    });

    it("picks the PDF viewer for a PDF", () => {
        expect(documentViewerForFile({ mimetype: "application/pdf" })?.openLabel()).toBe("Open PDF");
    });

    // Leveragers: PowerPoint decks, but not the old .ppt.
    it("picks the PowerPoint viewer for a .pptx", () => {
        const viewer = documentViewerForFile({ mimetype: "application/octet-stream", name: "bilan.pptx" });
        expect(viewer).toBeDefined();
        expect(
            documentViewerForFile({ mimetype: "application/vnd.ms-powerpoint", name: "ancien.ppt" }),
        ).toBeUndefined();
    });

    // Leveragers: Word documents, but not the old .doc, nor any other zip.
    it("picks the Word viewer for a .docx", () => {
        const viewer = documentViewerForFile({ mimetype: "application/octet-stream", name: "compte-rendu.docx" });
        expect(viewer?.openLabel()).toBe("Open document");
        expect(documentViewerForFile({ mimetype: "application/msword", name: "ancien.doc" })).toBeUndefined();
    });

    // Leveragers: text attachments (JSON, CSV, HTML, text and code) open in the text viewer.
    it("picks the text viewer for JSON, CSV and plain text", () => {
        for (const file of [
            { mimetype: "application/json", name: "export.json" },
            { mimetype: "text/csv", name: "chantiers.csv" },
            { mimetype: "text/plain", name: "notes.txt" },
        ]) {
            expect(documentViewerForFile(file)?.openLabel()).toBe("Open document");
        }
    });

    it("picks the Markdown viewer for a Markdown file, going by its name when the mimetype is generic", () => {
        expect(documentViewerForFile({ mimetype: "text/plain", name: "README.md" })?.openLabel()).toBe("Open Markdown");
    });
});

/** A MediaEventHelper that does not need a logged-in client behind it. */
function mkHelper(blob = new Blob(["%PDF-1.7\n"], { type: "application/pdf" })): MediaEventHelper {
    return {
        media: { srcMxc: "mxc://example.org/spec.pdf" },
        fileName: "spec.pdf",
        sourceBlob: { value: Promise.resolve(blob) },
    } as unknown as MediaEventHelper;
}

describe("documentMediaForEvent", () => {
    it("returns nothing for a file no viewer can open", () => {
        expect(documentMediaForEvent(mkFileEvent("archive.zip", { mimetype: "application/zip" }))).toBeUndefined();
    });

    it("keys on the MXC URI and defers to the helper for the bytes", async () => {
        const blob = new Blob(["%PDF-1.7\n"], { type: "application/pdf" });
        const media = documentMediaForEvent(mkFileEvent("spec.pdf", { mimetype: "application/pdf" }), mkHelper(blob));

        expect(media).toMatchObject({ uri: "mxc://example.org/spec.pdf", name: "spec.pdf" });
        // The helper decrypts behind `sourceBlob`, so the viewer gets plaintext either way.
        await expect(media!.blob()).resolves.toBe(blob);
    });

    it("passes on the declared size so a viewer can refuse a file before downloading it", () => {
        const media = documentMediaForEvent(
            mkFileEvent("spec.pdf", { mimetype: "application/pdf", size: 1234 }),
            mkHelper(),
        );

        expect(media?.size).toBe(1234);
    });

    it.each([undefined, "1234", -1, Number.NaN, Number.POSITIVE_INFINITY])(
        "leaves the size unset when the sender declared %s",
        (size) => {
            const media = documentMediaForEvent(
                mkFileEvent("spec.pdf", { mimetype: "application/pdf", size }),
                mkHelper(),
            );

            expect(media?.size).toBeUndefined();
        },
    );
});

describe("documentMediaForFile", () => {
    it("returns nothing for a file no viewer can open", () => {
        expect(documentMediaForFile({ mimetype: "application/zip", blob: vi.fn() })).toBeUndefined();
    });

    it("hands the file's own blob function to the viewer, with no MXC URI to key on", () => {
        const blob = vi.fn(() => Promise.resolve(new Blob()));

        const media = documentMediaForFile({ mimetype: "application/pdf", name: "spec.pdf", blob });

        expect(media).toEqual({ name: "spec.pdf", blob });
        // Not fetched until the viewer asks for it.
        expect(blob).not.toHaveBeenCalled();
    });
});

describe("renewViewer", () => {
    it("loads the viewer again, for every document of that kind", () => {
        const viewer = documentViewerForFile({ mimetype: "text/markdown", name: "a.md" })!;
        const failed = viewer.Component;

        renewViewer(viewer);

        const renewed = documentViewerForFile({ mimetype: "text/markdown", name: "b.md" })!.Component;
        expect(renewed).not.toBe(failed);
        // Renewed as often as needed.
        renewViewer(viewer);
        expect(viewer.Component).not.toBe(renewed);
    });
});

describe("openDocumentViewer", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("dispatches the open action for the event", () => {
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        const mxEvent = mkFileEvent("README.md", { mimetype: "text/markdown" });

        openDocumentViewer(mxEvent);

        expect(dispatch).toHaveBeenCalledWith({ action: Action.OpenDocumentViewer, event: mxEvent });
    });

    it("dispatches the open action for a file", () => {
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        const file = { mimetype: "application/pdf", name: "spec.pdf", blob: vi.fn() };

        openDocumentViewerForFile(file);

        expect(dispatch).toHaveBeenCalledWith({ action: Action.OpenDocumentViewer, file });
    });
});
