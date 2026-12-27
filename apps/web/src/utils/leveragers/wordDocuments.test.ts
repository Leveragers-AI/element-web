/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { isWordFile } from "./wordDocuments";

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("isWordFile", () => {
    it.each([
        [WORD, "compte-rendu.docx"],
        [WORD, "sans extension"],
        [`${WORD}; charset=binary`, undefined],
        ["application/octet-stream", "Compte-rendu.DOCX"],
        ["application/zip", "compte-rendu.docx"],
        [undefined, "compte-rendu.docx"],
    ])("accepts %s, %s", (mimetype, name) => {
        expect(isWordFile(mimetype, name)).toBe(true);
    });

    it.each([
        ["application/msword", "ancien.doc"],
        ["application/zip", "archive.zip"],
        ["application/octet-stream", "ancien.doc"],
        ["text/plain", "notes.docx"],
        ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "ventes.xlsx"],
        [undefined, undefined],
    ])("leaves %s, %s", (mimetype, name) => {
        expect(isWordFile(mimetype, name)).toBe(false);
    });
});
