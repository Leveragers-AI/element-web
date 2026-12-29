/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import escapeHtml from "escape-html";

import { MAX_TABLE_COLUMNS } from "./textDocuments";

/**
 * Pipe tables (GitHub Flavored Markdown) for the Markdown document viewer.
 *
 * Element renders Markdown with commonmark.js, which does not know tables: a table written by an agent
 * shows as raw `|` lines. This splits the source into table blocks and the rest, so the caller renders
 * each table itself and hands everything else to the usual renderer.
 */

/**
 * A piece of the source: ordinary Markdown, one table already split into cells, or a table too large to
 * draw, as written.
 */
export type MarkdownSegment =
    | { kind: "markdown"; source: string }
    | { kind: "table"; header: string[]; rows: string[][] }
    | { kind: "oversized"; source: string };

/**
 * Cells the tables of one document may hold together. Every row is padded to its header, so 82 KB of text
 * can ask for forty million cells, which took the tab down; and unlike a CSV, all of them are drawn.
 */
export const MAX_MARKDOWN_TABLE_CELLS = 50_000;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const DELIMITER_CELL = /^\s*:?-+:?\s*$/;

/** Splits one table line into its cells, honouring `\|` escapes and the optional outer pipes. */
export function splitRow(line: string): string[] {
    let text = line.trim();
    if (text.startsWith("|")) text = text.slice(1);
    if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);

    const cells: string[] = [];
    let current = "";
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === "\\" && text[i + 1] === "|") {
            current += "|";
            i++;
        } else if (char === "|") {
            cells.push(current.trim());
            current = "";
        } else {
            current += char;
        }
    }
    cells.push(current.trim());
    return cells;
}

function isDelimiterRow(line: string, columns: number): boolean {
    if (!line.includes("-")) return false;
    const cells = splitRow(line);
    return cells.length === columns && cells.every((cell) => DELIMITER_CELL.test(cell));
}

/**
 * Cuts the source into Markdown and table segments. A table is a header line containing a pipe,
 * immediately followed by a delimiter row with the same number of cells (`|---|:--:|`), then every
 * following line that contains a pipe. Nothing inside a fenced code block is ever read as a table.
 * A table past the caps comes back as `"oversized"`, its cells never built.
 */
export function splitMarkdownTables(source: string): MarkdownSegment[] {
    const lines = source.split("\n");
    const segments: MarkdownSegment[] = [];
    let pending: string[] = [];
    let fence: string | null = null;
    let cells = 0;

    const flush = (): void => {
        if (pending.length) segments.push({ kind: "markdown", source: pending.join("\n") });
        pending = [];
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        const fenceMatch = FENCE.exec(line);
        if (fence) {
            if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null;
            pending.push(line);
            continue;
        }
        if (fenceMatch) {
            fence = fenceMatch[1];
            pending.push(line);
            continue;
        }

        if (line.includes("|") && i + 1 < lines.length) {
            const header = splitRow(line);
            if (header.length > 1 || line.trim().startsWith("|")) {
                if (isDelimiterRow(lines[i + 1], header.length)) {
                    let end = i + 2;
                    while (end < lines.length && lines[end].includes("|") && lines[end].trim() !== "") end++;
                    flush();

                    const size = header.length * (end - i - 1);
                    if (header.length > MAX_TABLE_COLUMNS || cells + size > MAX_MARKDOWN_TABLE_CELLS) {
                        segments.push({ kind: "oversized", source: lines.slice(i, end).join("\n") });
                    } else {
                        cells += size;
                        const rows = lines.slice(i + 2, end).map((row) => {
                            const written = splitRow(row);
                            // GFM: missing cells are empty, extra cells are dropped.
                            return header.map((_, k) => written[k] ?? "");
                        });
                        segments.push({ kind: "table", header, rows });
                    }
                    i = end - 1;
                    continue;
                }
            }
        }

        pending.push(line);
    }
    flush();
    return segments;
}

/**
 * Builds the HTML of a table segment. `renderInline` turns the Markdown of one cell into HTML (bold,
 * links, code…); the result still goes through the caller's sanitizer with the rest of the document.
 * Column alignment (`:--:`) is not carried over: the sanitizer drops the `align` attribute anyway.
 */
export function renderTable(
    segment: Extract<MarkdownSegment, { kind: "table" }>,
    renderInline: (markdown: string) => string,
): string {
    const head = segment.header.map((cell) => `<th>${renderInline(cell)}</th>`).join("");
    const body = segment.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
        .join("");
    return `<table><thead><tr>${head}</tr></thead>${body ? `<tbody>${body}</tbody>` : ""}</table>`;
}

const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FRONT_MATTER_KEY = /^([A-Za-z0-9_-]+)\s*:\s?(.*)$/;

/**
 * Splits off a YAML front matter block (`---` … `---` at the very top, as in every skill file) into
 * its top-level `key: value` fields. Indented lines continue the previous value. Returns null when the
 * document has no front matter, or when the block holds no `key:` line (then it is just a rule).
 */
export function splitFrontMatter(source: string): { fields: [string, string][]; rest: string } | null {
    const match = FRONT_MATTER.exec(source);
    if (!match) return null;

    const fields: [string, string][] = [];
    for (const line of match[1].split(/\r?\n/)) {
        const field = FRONT_MATTER_KEY.exec(line);
        if (field) fields.push([field[1], field[2].trim()]);
        else if (fields.length && line.trim()) {
            const last = fields[fields.length - 1];
            last[1] = `${last[1]} ${line.trim()}`.trim();
        }
    }
    if (!fields.length) return null;
    // Folded / literal markers and surrounding quotes are YAML syntax, not content.
    for (const field of fields) field[1] = field[1].replace(/^[>|][-+]?\s*/, "").replace(/^(["'])(.*)\1$/, "$2");
    return { fields, rest: source.slice(match[0].length) };
}

/** What is too large to draw as a table, shown as written. */
function renderAsText(source: string): string {
    return `<pre><code>${escapeHtml(source)}</code></pre>`;
}

/** The front matter of a document, if any, and the source that follows it. */
function documentParts(source: string): { fields: [string, string][] | null; head: string; rest: string } {
    const frontMatter = splitFrontMatter(source);
    if (!frontMatter) return { fields: null, head: "", rest: source };
    const head = source.slice(0, source.length - frontMatter.rest.length);
    return { fields: frontMatter.fields, head, rest: frontMatter.rest };
}

function tooManyFields(fields: [string, string][] | null): boolean {
    return fields !== null && fields.length * 2 > MAX_MARKDOWN_TABLE_CELLS;
}

/** Whether `renderWithTables` shows part of this document as text, for want of drawing so large a table. */
export function hasOversizedTable(source: string): boolean {
    const { fields, rest } = documentParts(source);
    return tooManyFields(fields) || splitMarkdownTables(rest).some((segment) => segment.kind === "oversized");
}

/**
 * Renders a Markdown document with `toHTML` (Element's commonmark renderer), except its pipe tables,
 * which are built here. A document without tables goes to `toHTML` whole, exactly as before.
 * A front matter block becomes a small key / value table instead of a big setext heading.
 */
export function renderWithTables(source: string, toHTML: (markdown: string) => string): string {
    const { fields, head, rest } = documentParts(source);
    if (!fields) return renderBody(rest, toHTML);
    if (tooManyFields(fields)) return `${renderAsText(head)}\n${renderBody(rest, toHTML)}`;

    const rows = fields.map(([key, value]) => `<tr><th>${toHTML(key)}</th><td>${toHTML(value)}</td></tr>`).join("");
    return `<table><tbody>${rows}</tbody></table>\n${renderBody(rest, toHTML)}`;
}

/** What follows the front matter: only the top of a file can hold one. */
function renderBody(source: string, toHTML: (markdown: string) => string): string {
    const segments = splitMarkdownTables(source);
    if (segments.length === 1 && segments[0].kind === "markdown") return toHTML(source);

    return segments
        .map((segment) => {
            if (segment.kind === "table") return renderTable(segment, toHTML);
            if (segment.kind === "oversized") return renderAsText(segment.source);
            const part = toHTML(segment.source);
            // A one-line paragraph comes back bare from Element's renderer; between tables it is a paragraph.
            return part.trim() && !part.trimStart().startsWith("<") ? `<p>${part}</p>` : part;
        })
        .join("\n");
}
