/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Which attachments the Word viewer opens (Leveragers). Apart from `wordPreview.ts`, so that the reader
 * itself (docx-preview) stays out of the bundle until someone opens a Word file.
 */

/** The whole file is held in memory while open, its images written into the page. */
export const MAX_WORD_BYTES = 25 * 1024 * 1024;

const WORD_MIMETYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Mimetypes that say nothing about the content: the file name decides for them. A .docx is a zip. */
const GENERIC_MIMETYPES = new Set(["", "application/octet-stream", "application/zip", "application/x-zip-compressed"]);

/** Whether a file is a Word document of the current format (.docx). The old .doc has no reader here. */
export function isWordFile(mimetype?: string, name?: string): boolean {
    const type = (mimetype ?? "").split(";")[0].trim().toLowerCase();
    if (type === WORD_MIMETYPE) return true;
    return GENERIC_MIMETYPES.has(type) && /\.docx$/i.test(name?.trim() ?? "");
}
