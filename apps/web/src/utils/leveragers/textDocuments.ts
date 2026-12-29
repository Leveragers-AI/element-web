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

/**
 * Cap on the attachment, in bytes: the whole text stays in memory while the viewer is open. A page is often
 * heavy because its images are written inside it, which the browser copes with far better than that much
 * code or data.
 */
export function maxTextBytes(kind: TextDocumentKind): number {
    return (kind === "html" ? 25 : 5) * 1024 * 1024;
}

/**
 * Whether a page holds too much markup to be shown, whatever its images weigh: laying out that many elements
 * can exhaust the tab's memory, where the same weight in images written inside the page (`data:`) does not.
 */
export function htmlTooHeavy(html: string): boolean {
    const max = maxTextBytes("text");
    return html.length > max && html.replace(/data:[^"'()\s<>]+/g, "").length > max;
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

/** More columns than this is not a table anyone reads: the text is shown instead. */
export const MAX_TABLE_COLUMNS = 200;
/**
 * Cells a table may hold, every row padded to the widest. A 5 MB file of short, full rows stays under it;
 * a file with one very wide row, or records that each bring their own key, would otherwise ask for
 * hundreds of millions of cells and take the tab down.
 */
export const MAX_TABLE_CELLS = 3_000_000;

/** A table ready to show: the column titles, and rows exactly as wide. */
export interface TableData {
    columns: string[];
    rows: string[][];
}

/** What a table builder gives: the table, or `"too_large"` when it would pass the caps. */
export type TableResult = TableData | "too_large";

/**
 * A CSV or TSV file as a table: the first row gives the titles (`columnTitle` names an empty or missing
 * one), and a row longer than the header keeps its extra cells, under a column of their own.
 */
export function csvTable(text: string, columnTitle: (index: number) => string): TableResult {
    const [header = [], ...rows] = parseCsv(text);
    // A loop, not Math.max(...rows): spreading a few hundred thousand rows overflows the stack.
    let width = header.length;
    for (const row of rows) if (row.length > width) width = row.length;
    if (width > MAX_TABLE_COLUMNS || width * rows.length > MAX_TABLE_CELLS) return "too_large";

    const columns = Array.from({ length: width }, (_, i) => header[i]?.trim() || columnTitle(i));
    return { columns, rows: rows.map((row) => columns.map((_, i) => row[i] ?? "")) };
}

/**
 * The list of records worth showing as a table: the document itself if it is one, otherwise the
 * largest such list among its top-level fields. `null` when there is none.
 */
export function jsonRecordList(value: unknown): { path: string; records: Record<string, unknown>[] } | null {
    const candidates: [string, unknown][] = [["", value]];
    if (isRecord(value)) candidates.push(...Object.entries(value));

    let best: { path: string; records: Record<string, unknown>[] } | null = null;
    for (const [path, candidate] of candidates) {
        if (!Array.isArray(candidate) || candidate.length === 0 || !candidate.every(isRecord)) continue;
        if (!best || candidate.length > best.records.length) best = { path, records: candidate };
    }
    return best;
}

/**
 * The records of {@link jsonRecordList} as a table, one column per key in order of appearance; `null`
 * when the document has no list of records, `"too_large"` past the caps.
 */
export function jsonTable(value: unknown): JsonTable | "too_large" | null {
    const best = jsonRecordList(value);
    if (!best) return null;

    const keys = new Set<string>();
    for (const record of best.records) {
        for (const key of Object.keys(record)) {
            keys.add(key);
            if (keys.size > MAX_TABLE_COLUMNS) return "too_large";
        }
    }
    const columns = [...keys];
    if (columns.length * best.records.length > MAX_TABLE_CELLS) return "too_large";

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
 * Policy of the HTML preview, first in its document. Nothing is fetched from anywhere: no image, style,
 * font, media or frame from the internet (each would tell the sender who read the file, from where and
 * when), and no form is sent. It adds to the app's own policy, which the preview inherits.
 */
export const HTML_PREVIEW_CSP =
    "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:; form-action 'none'";

/**
 * Elements a browser may connect for before the policy blocks them: those that load another document, and
 * links (`preconnect`, `dns-prefetch`…), which no policy covers.
 */
const CONNECTING_ELEMENTS = ["link", "meta", "iframe", "frame", "frameset", "object", "embed", "portal", "fencedframe"];
/** One of them written anywhere in a page: without its tag, no reading of the page can create it. */
const CONNECTING_TAG = new RegExp(`<(?:${CONNECTING_ELEMENTS.join("|")})[\\s/>]`, "i");
/** Never shown, and their content is kept as raw text, where a tag could hide. */
const UNSEEN_ELEMENTS = ["script", "noembed", "noframes"];

/** Attributes that make an element load something, and the elements that carry them. */
const RESOURCE_ATTRIBUTES: [selector: string, attribute: string][] = [
    ["img, input, video, audio, source, track, script", "src"],
    ["img, source", "srcset"],
    ["video", "poster"],
    ["link", "href"],
    ["image, use, feImage", "href"],
    ["image, use, feImage", "xlink:href"],
    ["body, table, td, th", "background"],
];
const CSS_FETCH = /url\(\s*['"]?(?!\s*data:)|@import/i;

function loadsSomething(value: string | null): boolean {
    const url = value?.trim();
    return !!url && !url.startsWith("#") && !/^data:/i.test(url);
}

/** The DOCTYPE of a parsed document as written, or nothing: without one the page stays in quirks mode. */
function doctypeOf(doc: Document): string {
    const type = doc.doctype;
    if (!type) return "";
    const publicId = type.publicId ? ` PUBLIC "${type.publicId}"` : "";
    const systemId = type.systemId ? `${type.publicId ? "" : " SYSTEM"} "${type.systemId}"` : "";
    return `<!DOCTYPE ${type.name}${publicId}${systemId}>`;
}

/** An HTML document made ready for the preview frame, and whether some of it will be missing. */
export interface HtmlPreviewSource {
    /** The frame's `srcdoc`: the policy and the link target first, nothing left that connects elsewhere. */
    srcdoc: string;
    /** The document asks for content (images, styles, fonts…) that the policy blocks. */
    blockedContent: boolean;
}

/** The document and the content of its templates, however deep: a template can become a shadow root. */
function rootsOf(root: Document | DocumentFragment): (Document | DocumentFragment)[] {
    const roots = [root];
    for (const each of roots) {
        for (const template of each.querySelectorAll("template")) roots.push(template.content);
    }
    return roots;
}

/** Whether part of a document asks for content that the policy blocks. */
function asksForContent(root: Document | DocumentFragment): boolean {
    return (
        RESOURCE_ATTRIBUTES.some(([selector, attribute]) =>
            Array.from(root.querySelectorAll(selector)).some((element) =>
                loadsSomething(element.getAttribute(attribute)),
            ),
        ) ||
        Array.from(root.querySelectorAll("style")).some((style) => CSS_FETCH.test(style.textContent ?? "")) ||
        Array.from(root.querySelectorAll("[style]")).some((element) =>
            CSS_FETCH.test(element.getAttribute("style") ?? ""),
        )
    );
}

function removeConnections(doc: Document, root: Document | DocumentFragment): void {
    for (const element of root.querySelectorAll([...CONNECTING_ELEMENTS, ...UNSEEN_ELEMENTS].join(","))) {
        element.remove();
    }

    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const comment of comments) (comment as Comment).remove();

    for (const link of root.querySelectorAll("a, area")) {
        link.setAttribute("rel", "noopener noreferrer");
        link.removeAttribute("ping");
    }
    for (const element of root.querySelectorAll("[attributionsrc]")) element.removeAttribute("attributionsrc");
}

/**
 * Prepares an HTML document without code for the preview frame. Parsing with `DOMParser` runs nothing
 * and loads nothing. Everything that could connect elsewhere goes: frames, objects, links, redirects,
 * down to the templates. Links to follow open in a new tab, with no opener and no referrer; the policy
 * (`HTML_PREVIEW_CSP`) and `<base target="_blank">` go first in the head.
 *
 * `null`: a removed element is still written somewhere (in a style, in raw text, or by tags misplaced so
 * that it only appears when the frame reads the page again). The page is then not shown at all.
 */
export function htmlPreviewSource(html: string): HtmlPreviewSource | null {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const roots = rootsOf(doc);
    const blockedContent = roots.some(asksForContent);

    for (const root of roots) removeConnections(doc, root);
    if (CONNECTING_TAG.test(doctypeOf(doc) + doc.documentElement.outerHTML)) return null;

    const policy = doc.createElement("meta");
    policy.setAttribute("http-equiv", "Content-Security-Policy");
    policy.setAttribute("content", HTML_PREVIEW_CSP);
    const base = doc.createElement("base");
    base.setAttribute("target", "_blank");
    doc.head.prepend(policy, base);

    return { srcdoc: doctypeOf(doc) + doc.documentElement.outerHTML, blockedContent };
}

/** The widest an HTML page is laid out to fit it: a page whose content grows with its window stops here. */
export const MAX_HTML_WIDTH = 4096;

/**
 * The width an HTML page needs, from the width its content takes (`content`) and the width it was given
 * (`client`) in a frame `frameWidth` wide; 0 when it fits. The frame's scrollbar is counted in, so the
 * page is not squeezed by it once laid out that wide.
 */
export function neededHtmlWidth(content: number, client: number, frameWidth: number): number {
    if (!(content > client + 1)) return 0;
    const scrollbar = Math.max(0, frameWidth - client);
    return Math.min(MAX_HTML_WIDTH, Math.ceil(content + scrollbar));
}

/** How the preview frame sits in its panel. `width` and `height` `null`: the panel's own. */
export interface HtmlFitLayout {
    width: number | null;
    height: number | null;
    /** 1: real size. */
    scale: number;
    /** The page is wider than the panel, fitted or not. */
    overflow: boolean;
}

/**
 * Fitted, a page wider than its panel is laid out at the width it needs (`needed`), then shrunk to the
 * panel's width and made as tall as the panel once shrunk; otherwise it fills the panel at real size.
 */
export function htmlFitLayout(needed: number, panelWidth: number, panelHeight: number, fit: boolean): HtmlFitLayout {
    const overflow = panelWidth > 0 && needed > panelWidth;
    if (!fit || !overflow) return { width: null, height: null, scale: 1, overflow };
    const scale = panelWidth / needed;
    return { width: needed, height: Math.ceil(panelHeight / scale), scale, overflow };
}
