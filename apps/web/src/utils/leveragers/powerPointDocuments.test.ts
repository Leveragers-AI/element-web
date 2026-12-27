/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { isPowerPointFile } from "./powerPointDocuments";

const POWERPOINT = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

describe("isPowerPointFile", () => {
    it.each([
        [POWERPOINT, "bilan.pptx"],
        [POWERPOINT, "sans extension"],
        [`${POWERPOINT}; charset=binary`, undefined],
        ["application/octet-stream", "Bilan.PPTX"],
        ["application/zip", "bilan.pptx"],
        [undefined, "bilan.pptx "],
    ])("accepts %s, %s", (mimetype, name) => {
        expect(isPowerPointFile(mimetype, name)).toBe(true);
    });

    it.each([
        ["application/vnd.ms-powerpoint", "ancien.ppt"],
        ["application/zip", "archive.zip"],
        ["application/octet-stream", "ancien.ppt"],
        ["text/plain", "notes.pptx"],
        ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "compte-rendu.docx"],
        [undefined, undefined],
    ])("leaves %s, %s", (mimetype, name) => {
        expect(isPowerPointFile(mimetype, name)).toBe(false);
    });
});
