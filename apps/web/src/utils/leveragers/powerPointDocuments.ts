/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Which attachments the PowerPoint viewer opens (Leveragers). The reader itself lives in its own page
 * (`usercontent/leveragers-pptx`), out of the app's bundle.
 */

/** The whole file is held in memory while open. Decks carry images and videos: more than a Word file. */
export const MAX_POWERPOINT_BYTES = 50 * 1024 * 1024;

const POWERPOINT_MIMETYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** Mimetypes that say nothing about the content: the file name decides for them. A .pptx is a zip. */
const GENERIC_MIMETYPES = new Set(["", "application/octet-stream", "application/zip", "application/x-zip-compressed"]);

/** Whether a file is a PowerPoint deck of the current format (.pptx). The old .ppt has no reader here. */
export function isPowerPointFile(mimetype?: string, name?: string): boolean {
    const type = (mimetype ?? "").split(";")[0].trim().toLowerCase();
    if (type === POWERPOINT_MIMETYPE) return true;
    return GENERIC_MIMETYPES.has(type) && /\.pptx$/i.test(name?.trim() ?? "");
}
