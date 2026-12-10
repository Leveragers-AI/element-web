/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";

/**
 * Leveragers: copying from the messages gives the text as written, without the app around it (client feedback,
 * 2026-12-10).
 *
 * By default the browser puts the selection's HTML on the clipboard wrapped in the timeline's own markup: the
 * timeline is a numbered list, each message one of its items, with the app's background and bubble styles. Pasted
 * into an email, that gives a "1." bullet on a grey background, lines run together, or one number per line of a
 * block. We put two versions on the clipboard instead, and each app takes the one it reads:
 * - plain text (WhatsApp, notes): paragraphs separated by a blank line, list markers written out ("1.", "-"), blocks
 *   with their lines as they are, links followed by their address;
 * - clean HTML (email, documents): bold, italics, links, lists, paragraphs and tables, with no class, style or font
 *   of the app (only a declared encoding and a neutral system font around it, see clipboardHtml)
 *   of the app; a draft written in a block becomes ordinary paragraphs, a real code block stays a plain `<pre>`.
 */

/** Element parts that are not message text (line numbers of code blocks, buttons, "(edited)", avatars of mentions). */
const SKIPPED =
    'button, .mx_EventTile_lineNumbers, .mx_EventTile_edited, [aria-hidden="true"], [hidden], style, script';

/** Elements laid out as a paragraph: a blank line before and after. */
const PARAGRAPHS = new Set(["P", "PRE", "BLOCKQUOTE", "TABLE", "HR", "H1", "H2", "H3", "H4", "H5", "H6", "DETAILS"]);

/** Ancestors kept around a partial selection, so that its list numbers, block lines or table cells stay right. */
const CONTEXT = new Set(["OL", "UL", "PRE", "TABLE", "THEAD", "TBODY", "TR"]);

class PlainTextWriter {
    private text = "";

    public write(s: string, raw: boolean): void {
        if (!s) return;
        if (!raw) {
            s = s.replace(/\s+/g, " ");
            if (this.text === "" || this.text.endsWith("\n")) s = s.replace(/^ /, "");
            if (s === "" || (s === " " && this.text.endsWith(" "))) return;
        }
        this.text += s;
    }

    /** Ends the current line, leaving `count` line breaks (1: next line, 2: a blank line). Never at the start. */
    public breakLines(count: number): void {
        this.text = this.text.replace(/[ \t]+$/, "");
        if (this.text === "") return;
        const current = /\n*$/.exec(this.text)![0].length;
        if (current < count) this.text += "\n".repeat(count - current);
    }

    public toString(): string {
        return this.text
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }
}

function listMarker(item: Element): string {
    const list = item.parentElement;
    if (list?.tagName !== "OL") return "- ";
    const start = Number.parseInt(list.getAttribute("start") ?? "1", 10);
    const index = Array.prototype.filter.call(list.children, (el: Element) => el.tagName === "LI").indexOf(item);
    return `${(Number.isNaN(start) ? 1 : start) + Math.max(index, 0)}. `;
}

function linkSuffix(link: Element): string {
    const href = link.getAttribute("href") ?? "";
    if (!/^(https?:|mailto:)/i.test(href) || /Pill/.test(link.className)) return "";
    const text = (link.textContent ?? "").trim();
    const address = href.replace(/^mailto:/i, "");
    return text && text !== address && !address.includes(text) && !text.includes(address) ? ` (${address})` : "";
}

/** A message sent as plain text: Element shows its line breaks and spaces as they are (`white-space: pre-wrap`). */
function isPlainBody(el: Element): boolean {
    return el.classList.contains("mx_EventTile_body") && !el.classList.contains("markdown-body");
}

/** Whether the text of `el` is shown with its line breaks as they are: in a block, or in a plain text message. */
function keepsLines(el: Element): boolean {
    const body = el.closest(".mx_EventTile_body");
    return (el.tagName !== "PRE" && el.closest("pre") !== null) || (body !== null && body !== el && isPlainBody(body));
}

function writeNode(node: Node, out: PlainTextWriter, inPre: boolean, depth: number): void {
    if (node.nodeType === Node.TEXT_NODE) {
        out.write(node.textContent ?? "", inPre);
        return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        node.childNodes.forEach((child) => writeNode(child, out, inPre, depth));
        return;
    }

    const el = node as Element;
    if (el.matches(SKIPPED)) return;
    const tag = el.tagName;
    const writeChildren = (pre = inPre, level = depth): void =>
        el.childNodes.forEach((child) => writeNode(child, out, pre, level));

    if (inPre && tag !== "BR" && tag !== "IMG") {
        // Inside a block or a plain text message, the lines are already in the text.
        writeChildren();
    } else if (isPlainBody(el)) {
        out.breakLines(1);
        writeChildren(true);
        out.breakLines(1);
    } else if (tag === "BR") {
        out.write("\n", true);
    } else if (tag === "IMG") {
        out.write(el.getAttribute("alt") ?? "", false);
    } else if (tag === "PRE") {
        out.breakLines(2);
        writeChildren(true);
        out.breakLines(2);
    } else if (tag === "OL" || tag === "UL") {
        out.breakLines(depth === 0 ? 2 : 1);
        writeChildren(inPre, depth + 1);
        out.breakLines(depth === 0 ? 2 : 1);
    } else if (tag === "LI" && !el.classList.contains("mx_EventTile")) {
        out.breakLines(1);
        out.write("   ".repeat(Math.max(depth - 1, 0)) + listMarker(el), true);
        writeChildren();
        out.breakLines(1);
    } else if (tag === "TR") {
        out.breakLines(1);
        let first = true;
        el.childNodes.forEach((cell) => {
            if (cell.nodeType === Node.ELEMENT_NODE && /^T[DH]$/.test((cell as Element).tagName)) {
                if (!first) out.write(" | ", true);
                first = false;
            }
            writeNode(cell, out, inPre, depth);
        });
        out.breakLines(1);
    } else if (tag === "A") {
        writeChildren();
        out.write(linkSuffix(el), true);
    } else if (PARAGRAPHS.has(tag)) {
        out.breakLines(2);
        writeChildren();
        out.breakLines(2);
    } else if (tag === "DIV" || tag === "SUMMARY" || tag === "LI") {
        out.breakLines(1);
        writeChildren();
        out.breakLines(1);
    } else {
        writeChildren();
    }
}

/** The plain text of a message (or of a part of one): what the reader sees, with its line breaks. */
export function toPlainText(node: Node): string {
    const out = new PlainTextWriter();
    writeNode(node, out, node instanceof Element && keepsLines(node), 0);
    return out.toString();
}

/** The message bodies in `root`, without those of the quotes shown above a reply. */
export function messageBodies(root: ParentNode): Element[] {
    return Array.from(root.querySelectorAll(".mx_EventTile_body")).filter((body) => !body.closest(".mx_ReplyChain"));
}

/** Formatting kept in the HTML version, and the tag written for it. */
const FORMATTING: Record<string, string> = {
    STRONG: "strong",
    B: "strong",
    EM: "em",
    I: "em",
    U: "u",
    S: "s",
    DEL: "s",
    STRIKE: "s",
    SUB: "sub",
    SUP: "sup",
};

/** Structure kept as is in the HTML version, without any attribute. */
const STRUCTURE = new Set(["P", "BLOCKQUOTE", "UL", "LI", "THEAD", "TBODY", "TR", "TH", "TD", "HR"]);

function escapeHtml(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A block the agent used for a draft (an email, a message to send) rather than for code (`CodeBlock.tsx`). */
function isDraftBlock(pre: Element): boolean {
    return pre.hasAttribute("data-leveragers-draft") || pre.closest(".mx_EventTile_draft") !== null;
}

/** Text whose line breaks are `<br>`, as a paragraph, without the breaks at its ends. */
function linesParagraph(html: string): string {
    return `<p>${html.replace(/^(<br>)+|(<br>)+$/g, "")}</p>`;
}

/**
 * The HTML of a message (or of a part of one), with no class, style or font of the app.
 * `mode`: "lines" keeps the line breaks of the text (draft block, plain text message), "code" is inside a `<pre>`.
 */
function writeHtml(node: Node, mode: "normal" | "lines" | "code"): string {
    if (node.nodeType === Node.TEXT_NODE) {
        const text = escapeHtml(node.textContent ?? "");
        return mode === "lines" ? text.replace(/\n/g, "<br>") : text;
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return "";
    const children = (childMode = mode): string =>
        Array.from(node.childNodes, (child) => writeHtml(child, childMode)).join("");
    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) return children();

    const el = node as Element;
    if (el.matches(SKIPPED)) return "";
    const tag = el.tagName;

    if (tag === "BR") return "<br>";
    if (tag === "IMG") return escapeHtml(el.getAttribute("alt") ?? "");
    if (mode !== "normal") return children();
    if (isPlainBody(el)) return linesParagraph(children("lines"));
    if (tag === "PRE") {
        return isDraftBlock(el)
            ? linesParagraph(children("lines"))
            : `<pre>${children("code").replace(/\n$/, "")}</pre>`;
    }
    if (FORMATTING[tag]) return `<${FORMATTING[tag]}>${children()}</${FORMATTING[tag]}>`;
    if (/^H[1-6]$/.test(tag)) return `<p><strong>${children()}</strong></p>`;
    if (tag === "A") {
        const href = el.getAttribute("href") ?? "";
        const safe = /^(https?:|mailto:)/i.test(href) && !/Pill/.test(el.className);
        return safe ? `<a href="${escapeHtml(href)}">${children()}</a>` : children();
    }
    if (tag === "OL") {
        const start = Number.parseInt(el.getAttribute("start") ?? "1", 10);
        return `<ol${start > 1 ? ` start="${start}"` : ""}>${children()}</ol>`;
    }
    if (tag === "TABLE") return `<table border="1" cellpadding="6" cellspacing="0">${children()}</table>`;
    if (tag === "LI" && el.classList.contains("mx_EventTile")) return `<div>${children()}</div>`;
    if (STRUCTURE.has(tag)) {
        const name = tag.toLowerCase();
        return name === "hr" ? "<hr>" : `<${name}>${children()}</${name}>`;
    }
    return children();
}

/** What a copy puts on the clipboard: the plain text and its HTML version. */
export interface CopiedMessage {
    text: string;
    html: string;
}

/** The plain text and the HTML of a message body (or of a part of one). */
export function toCopiedMessage(node: Node): CopiedMessage {
    const lines = node instanceof Element && keepsLines(node);
    return { text: toPlainText(node), html: writeHtml(node, lines ? "lines" : "normal") };
}

/** Every message body in `root`, one after the other; `null` when there is none. */
function bodiesCopy(root: ParentNode): CopiedMessage | null {
    const bodies = messageBodies(root)
        .map((body) => toCopiedMessage(body))
        .filter((copied) => copied.text);
    if (bodies.length === 0) return null;
    return {
        text: bodies.map((copied) => copied.text).join("\n\n"),
        html: bodies.map((copied) => `<div>${copied.html}</div>`).join(""),
    };
}

/** A neutral system font, so that mail apps that give unstyled HTML their own default (Times) keep a plain look. */
const PASTE_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/**
 * The HTML as it goes on the clipboard: it states its encoding (some apps read undeclared HTML as Latin-1 and break
 * the accents) and a neutral font, with no size or colour.
 */
export function clipboardHtml(html: string): string {
    return `<meta charset="utf-8"><div style="font-family: ${PASTE_FONT}">${html}</div>`;
}

/**
 * Puts both versions on the clipboard (for the Copy button and the context menu, outside a copy event). Falls back
 * to the plain text when there is no HTML version or when the browser cannot write HTML.
 */
export async function copyRichText({ text, html }: CopiedMessage): Promise<boolean> {
    try {
        if (html && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
            await navigator.clipboard.write([
                new ClipboardItem({
                    "text/plain": new Blob([text], { type: "text/plain" }),
                    "text/html": new Blob([clipboardHtml(html)], { type: "text/html" }),
                }),
            ]);
            return true;
        }
    } catch {
        // Some browsers refuse HTML on the clipboard: the plain text below still goes.
    }
    return copyPlainTextToClipboard(text);
}

/**
 * What to copy for the user's selection when it is in the messages, `null` otherwise (composer, any other part of
 * the app, nothing selected), so that the browser's own copy goes on.
 */
export function selectionToCopy(selection: Selection | null): CopiedMessage | null {
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const context = common instanceof Element ? common : common.parentElement;
    if (!context?.closest(".mx_RoomView_MessageList, .mx_EventTile")) return null;
    if (context.closest('input, textarea, [contenteditable="true"]')) return null;

    let fragment: Node = range.cloneContents();
    // A selection that starts inside a list, a block or a table keeps that ancestor around it.
    const holder = context.closest(".mx_EventTile_body")
        ? (context.closest("pre") ??
          (CONTEXT.has(context.tagName) ? context : null) ??
          context.closest(".mx_EventTile_body:not(.markdown-body)"))
        : null;
    if (holder) {
        const wrapper = holder.cloneNode(false) as Element;
        if (holder.tagName === "PRE" && isDraftBlock(holder)) wrapper.setAttribute("data-leveragers-draft", "");
        if (holder.tagName === "OL") {
            const firstItem = (
                range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
            )?.closest("li");
            const items = Array.prototype.filter.call(holder.children, (el: Element) => el.tagName === "LI");
            const start = Number.parseInt(holder.getAttribute("start") ?? "1", 10) || 1;
            wrapper.setAttribute("start", String(start + Math.max(items.indexOf(firstItem), 0)));
        }
        wrapper.appendChild(fragment);
        fragment = wrapper;
    }

    const copied = bodiesCopy(fragment as ParentNode) ?? toCopiedMessage(fragment);
    return copied.text ? copied : null;
}

/** The plain text of the user's selection when it is in the messages, `null` otherwise. */
export function selectionToPlainText(selection: Selection | null): string | null {
    return selectionToCopy(selection)?.text ?? null;
}

/** Puts both versions on the clipboard when the user copies from the messages (keyboard or the browser's menu). */
export function onCopy(event: ClipboardEvent): void {
    if (event.defaultPrevented || !event.clipboardData) return;
    const copied = selectionToCopy(window.getSelection());
    if (copied === null) return;
    event.clipboardData.setData("text/plain", copied.text);
    event.clipboardData.setData("text/html", clipboardHtml(copied.html));
    event.preventDefault();
}

let installed = false;

/** Installs {@link onCopy} once, for the whole app. */
export function installMessageCopy(doc: Document = document): void {
    if (installed) return;
    installed = true;
    doc.addEventListener("copy", onCopy);
}
