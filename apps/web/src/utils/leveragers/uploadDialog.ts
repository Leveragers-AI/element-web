/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Grows the message field of the upload dialog with its text, from its `rows` up to the CSS `max-height`
 * (`_LeveragersUploadDialog.pcss`), after which it scrolls. A height the user set with the resize handle is
 * replaced on the next keystroke.
 */
export function fitCaptionHeight(field: HTMLTextAreaElement | null): void {
    if (!field) return;
    field.style.height = "auto";
    const border = field.offsetHeight - field.clientHeight;
    field.style.height = `${field.scrollHeight + border}px`;
}
