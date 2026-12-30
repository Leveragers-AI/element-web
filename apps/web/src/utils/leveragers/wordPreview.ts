/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import JSZip from "jszip";
import { type HElement, type Options, parseAsync, renderDocument } from "docx-preview";

import { htmlPreviewSource } from "./textDocuments";

/**
 * Turns a Word document (.docx) into a page for the viewer's isolated frame (Leveragers).
 *
 * The file is untrusted, and its text ends up in styles, links and drawings. So docx-preview never
 * touches the app's page: it builds its elements in a document of their own, which loads and runs
 * nothing, and the result is written out for a sandboxed frame with no script and no network
 * (`htmlPreviewSource`). Images and embedded fonts are written into the page.
 */

/** Unzipped, the parts of a document may not take more than this: a small zip can hold gigabytes. */
export const MAX_UNZIPPED_BYTES = 300 * 1024 * 1024;

/** Why a document cannot be shown. */
export type WordProblem = "too_large" | "protected" | "unreadable";

export class WordPreviewError extends Error {
    public constructor(public readonly problem: WordProblem) {
        super(`Word document not shown: ${problem}`);
    }
}

export interface WordPreview {
    /** The frame's `srcdoc`. */
    srcdoc: string;
    /** The width the widest page needs, margins around it included, in CSS pixels. */
    width: number;
}

/** Room left on each side of the pages, in CSS pixels. */
const PAGE_MARGIN = 24;
/** An A4 page, for a document that does not say its size. */
const DEFAULT_PAGE_WIDTH = 794;
const DEFAULT_PAGE_HEIGHT = 1123;

/** What an encrypted Office file (and an old .doc) starts with, where a .docx starts like a zip. */
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0];

/** Links a reader may follow; anything else in a document (a script, a local file) stays plain text. */
const SAFE_LINK = /^(https?|mailto|tel):/i;

/** Families that have serifs: without the font on the computer, the text falls back on the same kind. */
const SERIF_FONTS =
    /times|georgia|garamond|cambria|palatino|book antiqua|bookman|century|baskerville|didot|bodoni|constantia|serif|roman|minion/i;
const MONOSPACE_FONTS = /courier|consolas|mono|menlo|lucida console/i;

/** On top of docx-preview's own styles: our margins and a lighter shadow. */
const PAGE_STYLES = `
html { background: #eceef1; }
body { margin: 0; }
/* As wide as its pages: centred in a narrower panel, their left side would be out of reach. */
.docx-wrapper { box-sizing: border-box; width: max-content; min-width: 100%; background: none; padding: ${PAGE_MARGIN}px ${PAGE_MARGIN}px 0; }
.docx-wrapper > section.docx { flex: none; margin-bottom: ${PAGE_MARGIN}px; box-shadow: 0 1px 3px rgb(15 22 39 / 16%); }
.docx a[href] { cursor: pointer; }
`;

/** docx-preview's element factory, in `doc` instead of the app's page. */
function elementFactory(doc: Document): Options["h"] {
    const create = (item: HElement | Node | string): Node => {
        if (typeof item === "string") return doc.createTextNode(item);
        if (item instanceof Node) return item;

        const { ns, tagName, className, style, children, ...props } = item;
        if (tagName === "#comment") return doc.createComment("");
        if (tagName === "#fragment") {
            const fragment = doc.createDocumentFragment();
            for (const child of children ?? []) fragment.appendChild(create(child));
            return fragment;
        }

        // Drawings are <div>s inside paragraphs: read back from the written page, a <div> would end its paragraph.
        const name = tagName === "div" && className !== "docx-wrapper" ? "span" : tagName;
        const element = (ns ? doc.createElementNS(ns, name) : doc.createElement(name)) as HTMLElement;
        if (className) element.setAttribute("class", className);
        if (typeof style === "string") element.setAttribute("style", style);
        else if (style) Object.assign(element.style, style);
        for (const [key, value] of Object.entries(props)) {
            if (value !== undefined) (element as unknown as Record<string, unknown>)[key] = value;
        }
        for (const child of children ?? []) element.appendChild(create(child));
        return element;
    };
    return create;
}

/** `family` with a generic family of the same kind at its end, so a missing font keeps the text's look. */
export function withFallbackFont(family: string): string {
    if (!family.trim() || /\b(sans-serif|serif|monospace)\s*$/.test(family)) return family;
    const generic = MONOSPACE_FONTS.test(family) ? "monospace" : SERIF_FONTS.test(family) ? "serif" : "sans-serif";
    return `${family}, ${generic}`;
}

/**
 * Bullets and signs Word writes with its Symbol and Wingdings fonts, as codes that mean nothing in any
 * other: a computer without those fonts, or a browser that ignores them, shows an empty square.
 */
const SYMBOLS: Record<string, string> = {
    "\uf0b7": "\u2022", // •
    "\uf0a7": "\u25aa", // ▪
    "\uf0d8": "\u27a2", // ➢
    "\uf0fc": "\u2713", // ✓
    "\uf076": "\u2756", // ❖
    "\uf0e0": "\u2192", // →
    "\uf0a8": "\u25fb", // ◻
    "\uf06f": "\u25fb", // ◻
    "\uf0fe": "\u2611", // ☑
    "\uf02d": "\u2013", // –
};
const SYMBOL_CODES = /[\uf02d\uf06f\uf076\uf0a7\uf0a8\uf0b7\uf0d8\uf0e0\uf0fc\uf0fe]/g;

/** `text` with the codes of `SYMBOLS` as characters any font has. */
export function readableSymbols(text: string): string {
    return text.replace(SYMBOL_CODES, (code) => SYMBOLS[code]);
}

function replaceSymbols(root: HTMLElement): void {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const text = walker.currentNode;
        const value = text.nodeValue ?? "";
        const readable = readableSymbols(value);
        if (readable !== value) text.nodeValue = readable;
    }
}

/**
 * The styles carry text of the document (bullets, font names). Written out as HTML, a `</style>` in it
 * would end them and turn the rest into elements: escaped, it stays text.
 */
function closeStyles(root: HTMLElement): void {
    for (const sheet of root.querySelectorAll("style")) {
        sheet.textContent = (sheet.textContent ?? "").replaceAll("</", "<\\/");
    }
}

/** Completes the fonts of the document's styles: declarations, and the theme fonts they refer to. */
function completeFonts(root: HTMLElement): void {
    for (const sheet of root.querySelectorAll("style")) {
        const css = sheet.textContent ?? "";
        // An embedded font's own rule names the font, it does not choose one.
        if (/^\s*@font-face/.test(css)) continue;
        sheet.textContent = css.replace(
            /(font-family|--docx-m(?:ajor|inor)HAnsi-font):\s*([^;}]+);/g,
            (_all, property: string, family: string) => `${property}: ${withFallbackFont(family)};`,
        );
    }
    for (const element of root.querySelectorAll<HTMLElement>("[style*='font-family']")) {
        element.style.fontFamily = withFallbackFont(element.style.fontFamily);
    }
}

/** Keeps the links a reader may follow, and makes those to a place in the document stay in it. */
function prepareLinks(root: HTMLElement): void {
    for (const link of root.querySelectorAll("a")) {
        const target = link.getAttribute("href")?.trim() ?? "";
        if (target.length > 1 && target.startsWith("#")) {
            // The frame's address: a bare « #place » would be read as a place in the app.
            link.setAttribute("href", `about:srcdoc${target}`);
            link.setAttribute("target", "_self");
        } else if (SAFE_LINK.test(target)) {
            link.setAttribute("title", target);
        } else {
            link.removeAttribute("href");
        }
    }
}

/** An image kept outside the document has no content here: its broken frame goes. */
function dropMissingImages(root: HTMLElement): void {
    for (const image of root.querySelectorAll("img")) {
        if (!image.getAttribute("src")?.startsWith("data:")) image.remove();
    }
    for (const image of root.querySelectorAll("svg image")) {
        if (!image.getAttribute("href")?.startsWith("data:")) image.removeAttribute("href");
    }
}

/** Stand for a page number until the pages are laid out: private characters, never in a text. */
const PAGE_MARK = "\ue0a1";
const PAGE_COUNT_MARK = "\ue0a2";

/** The parts of docx-preview's own model used here: it is not typed by the library. */
interface WordElement {
    type?: string;
    text?: string;
    charType?: string;
    fieldRun?: boolean;
    break?: string;
    /** Of the last paragraph of a section: how the section is laid out, and how it starts. */
    sectionProps?: { type?: string };
    props?: { type?: string };
    children?: WordElement[];
}

function pageMark(instruction: string): string | null {
    const code = instruction.trim().split(/\s+/)[0]?.toUpperCase();
    if (code === "PAGE") return PAGE_MARK;
    return code === "NUMPAGES" || code === "SECTIONPAGES" ? PAGE_COUNT_MARK : null;
}

/**
 * Puts a mark where a header or a footer shows a page number. Word keeps there the last number it
 * showed, the same for every page, and other software nothing at all.
 */
function markPageNumbers(container: WordElement): void {
    let field: { instruction: string; shown: boolean } | null = null;
    for (const run of container.children ?? []) {
        if (run.type !== "run") {
            markPageNumbers(run);
            continue;
        }
        for (const child of run.children ?? []) {
            if (child.type === "complexField" && child.charType === "begin") {
                field = { instruction: "", shown: false };
            } else if (field && child.type === "instruction") {
                field.instruction += child.text ?? "";
            } else if (field && child.type === "text") {
                const mark = pageMark(field.instruction);
                if (mark) child.text = field.shown ? "" : mark;
                field.shown = true;
            } else if (field && child.type === "complexField" && child.charType === "end") {
                const mark = pageMark(field.instruction);
                if (mark && !field.shown) {
                    // The run only held the field's codes, which are not shown: now it holds its number.
                    run.fieldRun = false;
                    run.children = [{ type: "text", text: mark }];
                }
                field = null;
            }
        }
    }
}

/**
 * Starts a new page where a section does, unless it is said to follow on the same page. docx-preview
 * only looks at the size of the pages, and one section too late: a landscape page was laid out in portrait.
 */
function breakSections(body: WordElement): void {
    const ends = (body.children ?? []).filter((paragraph) => paragraph.sectionProps);
    for (const [index, paragraph] of ends.entries()) {
        const next = ends[index + 1]?.sectionProps ?? body.props;
        if (next?.type === "continuous") continue;
        const broken = paragraph.children?.some((run) =>
            run.children?.some((child) => child.type === "break" && child.break !== "textWrapping"),
        );
        if (!broken) {
            (paragraph.children ??= []).push({ type: "run", children: [{ type: "break", break: "page" }] });
        }
    }
}

/** Writes the number of each page, as shown here, where its header and footer have a mark. */
function numberPages(pages: HTMLElement[]): void {
    for (const [index, page] of pages.entries()) {
        const walker = page.ownerDocument.createTreeWalker(page, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const text = walker.currentNode;
            if (!text.nodeValue?.includes(PAGE_MARK) && !text.nodeValue?.includes(PAGE_COUNT_MARK)) continue;
            text.nodeValue = text.nodeValue
                .replaceAll(PAGE_MARK, String(index + 1))
                .replaceAll(PAGE_COUNT_MARK, String(pages.length));
        }
    }
}

/**
 * docx-preview skips simple fields (`fldSimple`: « Figure 3 », a reference, a page number) with the text
 * they show. Rewritten as complex fields, which say the same thing, their text is kept.
 */
export function expandSimpleFields(xml: string): string {
    const code = (prefix: string, type: string): string =>
        `<${prefix}r><${prefix}fldChar ${prefix}fldCharType="${type}"/></${prefix}r>`;
    const open = (prefix: string, attributes: string): string => {
        const instruction = /instr\s*=\s*("[^"]*"|'[^']*')/.exec(attributes)?.[1].slice(1, -1) ?? "";
        const text = instruction.replace(/>/g, "&gt;");
        return `${code(prefix, "begin")}<${prefix}r><${prefix}instrText>${text}</${prefix}instrText></${prefix}r>${code(prefix, "separate")}`;
    };
    return xml
        .replace(
            /<(\w+:)?fldSimple\b((?:"[^"]*"|'[^']*'|[^>"'])*?)\/>/g,
            (_all, prefix = "", attributes: string) => open(prefix, attributes) + code(prefix, "end"),
        )
        .replace(/<(\w+:)?fldSimple\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g, (_all, prefix = "", attributes: string) =>
            open(prefix, attributes),
        )
        .replace(/<\/(\w+:)?fldSimple\s*>/g, (_all, prefix = "") => code(prefix, "end"));
}

/** The document as docx-preview reads it whole: the file itself, unless some text in it had to be rewritten. */
async function readable(data: Uint8Array<ArrayBuffer>, zip: JSZip): Promise<Uint8Array> {
    let changed = false;
    for (const file of zip.file(/^word\/[^/]+\.xml$/)) {
        const xml = await file.async("string");
        if (!xml.includes("fldSimple")) continue;
        zip.file(file.name, expandSimpleFields(xml));
        changed = true;
    }
    return changed ? zip.generateAsync({ type: "uint8array", compression: "STORE" }) : data;
}

/**
 * The pages to show. A page break Word wrote down right after one the author asked for makes an empty
 * page between the two: it goes. A page without a size or margins gets those Word gives it.
 */
function preparePages(root: HTMLElement): HTMLElement[] {
    const pages = Array.from(root.querySelectorAll<HTMLElement>("section.docx"));
    const kept = pages.filter((page) => {
        const empty = Array.from(page.querySelectorAll("article")).every(
            (article) => !article.textContent?.trim() && !article.querySelector("img, svg, table"),
        );
        return !empty || pages.length === 1;
    });
    for (const page of pages) if (!kept.includes(page)) page.remove();

    for (const page of kept) {
        page.style.width ||= `${DEFAULT_PAGE_WIDTH}px`;
        page.style.minHeight ||= `${DEFAULT_PAGE_HEIGHT}px`;
        if (!page.style.paddingLeft && !page.style.paddingTop) page.style.padding = "72pt";
    }
    return kept;
}

/** A CSS length written by docx-preview (points) in pixels, or 0. */
function toPixels(length: string): number {
    const value = Number.parseFloat(length);
    if (!Number.isFinite(value)) return 0;
    return length.trim().endsWith("px") ? value : (value * 96) / 72;
}

/** What the parts of the zip say they take once unzipped. */
function unzippedSize(zip: JSZip): number {
    let total = 0;
    zip.forEach((_path, file) => {
        total += (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    });
    return total;
}

export async function wordPreview(data: Uint8Array<ArrayBuffer>): Promise<WordPreview> {
    if (OLE_SIGNATURE.every((byte, index) => data[index] === byte)) throw new WordPreviewError("protected");

    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(data);
    } catch {
        throw new WordPreviewError("unreadable");
    }
    if (unzippedSize(zip) > MAX_UNZIPPED_BYTES) throw new WordPreviewError("too_large");

    const doc = document.implementation.createHTMLDocument("");
    const options: Partial<Options> = {
        h: elementFactory(doc),
        useBase64URL: true,
        // Web pages embedded in a document would come with their own content and scripts.
        renderAltChunks: false,
        // Pages end where Word last ended them, when it wrote it down.
        ignoreLastRenderedPageBreak: false,
    };
    try {
        const word = await parseAsync(await readable(data, zip), options);
        for (const part of word.parts as { rootElement?: WordElement }[]) {
            if (part.rootElement) markPageNumbers(part.rootElement);
        }
        breakSections(word.documentPart.body);
        doc.body.append(...(await renderDocument(word, options)));
    } catch {
        throw new WordPreviewError("unreadable");
    }

    const pages = preparePages(doc.body);
    if (pages.length === 0) throw new WordPreviewError("unreadable");

    numberPages(pages);
    replaceSymbols(doc.body);
    completeFonts(doc.body);
    prepareLinks(doc.body);
    dropMissingImages(doc.body);
    closeStyles(doc.body);
    const styles = doc.createElement("style");
    styles.textContent = PAGE_STYLES;
    doc.body.append(styles);

    const page = htmlPreviewSource(`<!DOCTYPE html>${doc.documentElement.outerHTML}`);
    if (!page) throw new WordPreviewError("unreadable");

    const widest = Math.max(...pages.map((page) => toPixels(page.style.width) || DEFAULT_PAGE_WIDTH));
    return {
        srcdoc: page.srcdoc,
        width: Math.ceil(widest + 2 * PAGE_MARGIN),
    };
}
