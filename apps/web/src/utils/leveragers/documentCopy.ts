/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Leveragers: what the document viewer puts on the clipboard. A table goes as tab-separated text (pastes into
 * columns in Excel, Sheets or Numbers) plus an HTML table (pastes as a table in a mail or a document); code goes as
 * plain text, line by line.
 */

/** What goes on the clipboard: the plain text, and an HTML version when there is one. */
export interface CopyPayload {
    text: string;
    html?: string;
}

/** One cell as a spreadsheet reads it: quoted when it holds a tab, a line break or a quote (Excel convention). */
function tsvCell(cell: string): string {
    return /[\t\n\r"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Rows (titles first) as tab-separated text and as an HTML table. */
export function tablePayload(columns: string[], rows: string[][]): CopyPayload {
    const text = [columns, ...rows].map((row) => row.map(tsvCell).join("\t")).join("\n");
    const head = `<tr>${columns.map((name) => `<th>${escapeHtml(name)}</th>`).join("")}</tr>`;
    const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
    return { text, html: `<table><thead>${head}</thead><tbody>${body}</tbody></table>` };
}

/** One column's values, one per line: pastes as a column, or as a list into a query or a message. */
export function columnPayload(values: string[]): CopyPayload {
    return { text: values.join("\n") };
}

/** The lines `from` to `to` (0-based, both included) of a text. */
export function linesPayload(lines: string[], from: number, to: number): CopyPayload {
    return { text: lines.slice(Math.min(from, to), Math.max(from, to) + 1).join("\n") };
}

/**
 * The lines of a text, whatever its line breaks (Windows, old Mac or Unix). The line break that ends most files
 * does not start one more, empty line.
 */
export function splitLines(text: string): string[] {
    const lines = text.split(/\r\n|\r|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    return lines;
}

/**
 * Cuts highlight.js output into one HTML string per line of the source. A coloured span can cross a line break (a
 * comment over several lines): it is closed at the end of each line and reopened at the start of the next, so each
 * line stands alone. highlight.js only emits escaped text and `<span class="…">` / `</span>`.
 */
export function splitHighlightedLines(html: string): string[] {
    const lines: string[] = [];
    const open: string[] = [];
    let current = "";
    const tokens = html.match(/<span[^>]*>|<\/span>|[^<]+/g) ?? [];
    for (const token of tokens) {
        if (token.startsWith("<span")) {
            open.push(token);
            current += token;
        } else if (token === "</span>") {
            open.pop();
            current += token;
        } else {
            const parts = token.split(/\r\n|\r|\n/);
            parts.forEach((part, index) => {
                if (index > 0) {
                    lines.push(current + "</span>".repeat(open.length));
                    current = open.join("");
                }
                current += part;
            });
        }
    }
    lines.push(current + "</span>".repeat(open.length));
    // Same rule as `splitLines`: a final line break does not make an empty last line.
    const last = lines[lines.length - 1];
    if (lines.length > 1 && /(\r\n|\r|\n)(<\/span>)*$/.test(html) && last.replace(/<[^>]*>/g, "") === "") lines.pop();
    return lines;
}
