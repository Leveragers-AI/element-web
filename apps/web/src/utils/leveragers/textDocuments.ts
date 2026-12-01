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
        // Media the viewer can never show as text, whatever the file is called.
        if (/^(image|video|audio|font)\//.test(base) || base === "application/pdf") return undefined;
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

/** Splits CSV or TSV text into rows of cells. The delimiter (`,` `;` or tab) is read from the first line. */
export function parseCsv(text: string): string[][] {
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
        } else if (char === '"' && cell === "") {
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
    if (cell !== "" || row.length) {
        row.push(cell);
        rows.push(row);
    }
    // A trailing blank line is not a row.
    return rows.filter((cells) => cells.length > 1 || cells[0] !== "");
}

/** Whether every non-empty cell of a column reads as a number (`12`, `-3,5`, `40 %`, `1 200 €`). */
export function isNumericColumn(values: string[]): boolean {
    const filled = values.filter((value) => value.trim() !== "");
    return filled.length > 0 && filled.every((value) => /^[-+]?[\d\s  ]*[.,]?\d+\s*[%€$£]?$/.test(value.trim()));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Orders two cells the way a person expects: numbers by value, text alphabetically, empty cells last. */
export function compareCells(a: string, b: string): number {
    if (a === b) return 0;
    if (a.trim() === "") return 1;
    if (b.trim() === "") return -1;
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
