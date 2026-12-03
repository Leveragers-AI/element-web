/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Text attachments the document viewer opens besides PDF and Markdown (Leveragers): JSON, CSV, HTML and
 * plain text or code. Pure helpers, so the viewer component only deals with display.
 */

/** How a text attachment is shown. */
export type TextDocumentKind = "json" | "csv" | "html" | "text";

/** Mimetypes that say nothing about the content: the file name decides for them. */
const GENERIC_MIMETYPES = new Set(["text/plain", "application/octet-stream"]);

const KIND_BY_MIMETYPE: Record<string, TextDocumentKind> = {
    "application/json": "json",
    "text/json": "json",
    "text/csv": "csv",
    "text/tab-separated-values": "csv",
    "application/csv": "csv",
    "text/html": "html",
};

/** Extension (without the dot) to the language highlight.js knows it as; `null` is plain text. */
const TEXT_EXTENSIONS: Record<string, string | null> = {
    txt: null,
    log: null,
    text: null,
    py: "python",
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "javascript",
    ts: "typescript",
    tsx: "typescript",
    mts: "typescript",
    cts: "typescript",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    yaml: "yaml",
    yml: "yaml",
    toml: "ini",
    ini: "ini",
    cfg: "ini",
    env: "bash",
    xml: "xml",
    svg: "xml",
    sql: "sql",
    css: "css",
    scss: "scss",
    go: "go",
    rs: "rust",
    java: "java",
    kt: "kotlin",
    rb: "ruby",
    php: "php",
    c: "c",
    h: "c",
    cpp: "cpp",
    cs: "csharp",
    swift: "swift",
    diff: "diff",
    patch: "diff",
    dockerfile: "dockerfile",
};

const KIND_BY_EXTENSION: Record<string, TextDocumentKind> = {
    json: "json",
    jsonl: "text",
    geojson: "json",
    csv: "csv",
    tsv: "csv",
    html: "html",
    htm: "html",
};

function extensionOf(name?: string): string {
    const lower = (name ?? "").toLowerCase();
    if (lower === "dockerfile") return "dockerfile";
    const dot = lower.lastIndexOf(".");
    return dot === -1 ? "" : lower.slice(dot + 1);
}

/**
 * How the viewer shows a file with this mimetype and name, or `undefined` if it does not open it.
 * A JSON, CSV or HTML mimetype wins; otherwise the extension decides, and any other `text/*` file is
 * shown as text. Images, audio, video, fonts and PDF are never opened here.
 */
export function textDocumentKind(mimetype?: string, name?: string): TextDocumentKind | undefined {
    const base = mimetype?.split(";")[0].trim().toLowerCase();
    if (base && !GENERIC_MIMETYPES.has(base)) {
        if (KIND_BY_MIMETYPE[base]) return KIND_BY_MIMETYPE[base];
        if (base.endsWith("+json")) return "json";
        // Media the viewer can never show as text, whatever the file is called. Exception: many systems
        // label TypeScript files (`.ts`) as MPEG transport streams, `video/mp2t`.
        const typeScript = base === "video/mp2t" && TEXT_EXTENSIONS[extensionOf(name)] === "typescript";
        if (!typeScript && (/^(image|video|audio|font)\//.test(base) || base === "application/pdf")) return undefined;
    }

    // Otherwise the extension decides (`application/x-yaml` for a `.yml`, `text/plain` for a `.csv`…).
    const extension = extensionOf(name);
    if (KIND_BY_EXTENSION[extension]) return KIND_BY_EXTENSION[extension];
    if (extension in TEXT_EXTENSIONS) return "text";
    // Any `text/*` file is text; an unknown binary type (`application/zip`) is not opened.
    if (base?.startsWith("text/")) return "text";
    return undefined;
}

/** The highlight.js language for a file name, or `undefined` for plain text. */
export function highlightLanguage(name?: string): string | undefined {
    return TEXT_EXTENSIONS[extensionOf(name)] ?? undefined;
}

/**
 * Decodes a text file whatever program wrote it: UTF-8, UTF-16 with its byte order mark (Excel's « Unicode
 * text », Windows Notepad), or Windows-1252 for older files that are not valid UTF-8 (a French CSV saved
 * by Excel, a Latin-1 page). Returns `null` for a file that is not text at all.
 */
export function decodeText(bytes: Uint8Array): string | null {
    let text: string;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder("utf-16be").decode(bytes);
    else {
        try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
            text = new TextDecoder("windows-1252").decode(bytes);
        }
    }
    // Text never contains NUL, so a file that does was never text, whatever it was labelled.
    return text.includes("\0") ? null : text;
}

/** Splits CSV or TSV text into rows of cells. The delimiter (`,` `;` or tab) is read from the first line. */
export function parseCsv(text: string): string[][] {
    return splitCsv(text, true) ?? splitCsv(text, false)!;
}

/** `null` when `quotes` is on and a quote is never closed: the file is then read again without quoting. */
function splitCsv(text: string, quotes: boolean): string[][] | null {
    const source = text.replace(/^﻿/, "");
    const firstLine = source.slice(0, source.search(/\r?\n|$/));
    const counts = ([",", ";", "\t"] as const).map(
        (delimiter) => [delimiter, firstLine.split(delimiter).length] as const,
    );
    const delimiter = counts.reduce((best, current) => (current[1] > best[1] ? current : best))[0];

    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;

    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (quoted) {
            if (char === '"' && source[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (char === '"') {
                quoted = false;
            } else {
                cell += char;
            }
        } else if (quotes && char === '"' && cell === "") {
            quoted = true;
        } else if (char === delimiter) {
            row.push(cell);
            cell = "";
        } else if (char === "\n" || char === "\r") {
            if (char === "\r" && source[i + 1] === "\n") i++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        } else {
            cell += char;
        }
    }
    if (quoted) return null;
    if (cell !== "" || row.length) {
        row.push(cell);
        rows.push(row);
    }
    // A trailing blank line is not a row.
    return rows.filter((cells) => cells.length > 1 || cells[0] !== "");
}

/**
 * The number a cell holds, written the French or the English way (`12`, `-3,5`, `1 200 €`, `40 %`,
 * `1,200.50`), or `null` if it is not a number.
 */
export function numericValue(value: string): number | null {
    let digits = value
        .trim()
        .replace(/^([-+]?)[€$£]\s*/, "$1")
        .replace(/\s*[%€$£]$/, "");
    if (!/^[-+]?\d/.test(digits) || !/^[-+]?[\d\s.,]+$/.test(digits)) return null;
    digits = digits.replace(/\s/g, "");
    const comma = digits.lastIndexOf(",");
    const dot = digits.lastIndexOf(".");
    if (comma !== -1 && dot !== -1) {
        // Both separators: the last one is the decimal mark, the other groups thousands.
        digits = comma > dot ? digits.replace(/\./g, "").replace(",", ".") : digits.replace(/,/g, "");
    } else if (comma !== -1) {
        // `3,5` is a decimal; `1,200,000` groups thousands.
        digits = /^[-+]?\d{1,3}(,\d{3}){2,}$/.test(digits) ? digits.replace(/,/g, "") : digits.replace(",", ".");
    } else if ((digits.match(/\./g) ?? []).length > 1) {
        // `1.234.567` groups thousands.
        digits = digits.replace(/\./g, "");
    }
    const number = Number(digits);
    return Number.isFinite(number) ? number : null;
}

/** Whether every non-empty cell of a column reads as a number (`12`, `-3,5`, `40 %`, `1 200 €`). */
export function isNumericColumn(values: string[]): boolean {
    const filled = values.filter((value) => value.trim() !== "");
    return filled.length > 0 && filled.every((value) => numericValue(value) !== null);
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Orders two cells the way a person expects: numbers by value (in a `numeric` column), text
 * alphabetically, empty cells last.
 */
export function compareCells(a: string, b: string, numeric = false): number {
    if (a === b) return 0;
    if (a.trim() === "") return 1;
    if (b.trim() === "") return -1;
    if (numeric) {
        const left = numericValue(a);
        const right = numericValue(b);
        if (left !== null && right !== null && left !== right) return left - right;
    }
    return collator.compare(a, b);
}

/** A list of records found in a JSON document, ready to show as a table. */
export interface JsonTable {
    /** Where the list sits in the document (`opportunites`), or empty for the document itself. */
    path: string;
    columns: string[];
    rows: string[][];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cellText(value: unknown): string {
    if (value === null || value === undefined) return "";
    return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * The list of records worth showing as a table: the document itself if it is one, otherwise the
 * largest such list among its top-level fields. `null` when there is none.
 */
export function jsonTable(value: unknown): JsonTable | null {
    const candidates: [string, unknown][] = [["", value]];
    if (isRecord(value)) candidates.push(...Object.entries(value));

    let best: { path: string; records: Record<string, unknown>[] } | null = null;
    for (const [path, candidate] of candidates) {
        if (!Array.isArray(candidate) || candidate.length === 0 || !candidate.every(isRecord)) continue;
        if (!best || candidate.length > best.records.length) best = { path, records: candidate };
    }
    if (!best) return null;

    const columns: string[] = [];
    for (const record of best.records) {
        for (const key of Object.keys(record)) if (!columns.includes(key)) columns.push(key);
    }
    return {
        path: best.path,
        columns,
        rows: best.records.map((record) => columns.map((column) => cellText(record[column]))),
    };
}

/** `<script type>` values that hold data, not code: the browser never runs them. */
const DATA_SCRIPT_TYPE = /json|template|text\/(?!javascript|ecmascript|jscript|livescript)|x-shader/i;

/**
 * Whether an HTML document has code that the sandboxed preview will not run: script elements, event
 * handler attributes (`onclick`…) or `javascript:` links. The preview then looks incomplete or dead, so
 * the reader is told why and offered the file to open outside the app. Parsing with `DOMParser` runs
 * nothing and loads nothing.
 */
export function htmlHasScripts(html: string): boolean {
    const doc = new DOMParser().parseFromString(html, "text/html");
    for (const script of doc.querySelectorAll("script")) {
        const type = script.getAttribute("type")?.trim() ?? "";
        if (!type || !DATA_SCRIPT_TYPE.test(type)) return true;
    }
    for (const element of doc.querySelectorAll("*")) {
        for (const attribute of element.attributes) {
            const name = attribute.name.toLowerCase();
            if (name.startsWith("on")) return true;
            if (
                (name === "href" || name === "src" || name === "action" || name === "formaction") &&
                /^\s*javascript:/i.test(attribute.value)
            ) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Inserts `preamble` at the start of an HTML document, after its doctype if it has one: anything before
 * the doctype would switch the page to quirks mode and change its layout.
 */
export function withPreamble(html: string, preamble: string): string {
    const doctype = /^\uFEFF?\s*<!doctype[^>]*>/i.exec(html);
    if (!doctype) return preamble + html;
    return doctype[0] + preamble + html.slice(doctype[0].length);
}
