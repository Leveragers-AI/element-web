/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type DOMNode, type Element as ParserElement } from "html-react-parser";

/**
 * Leveragers: tells a « draft » (prose an agent wrote for the reader to send: an email, a message) from
 * code, in a ``` block. A draft is shown in the messages' font and read like a message; code keeps its
 * fixed-width font. Same rule as the iOS app (Leveragers-AI/element-x-ios, PR #11), so a block looks the
 * same on every device.
 */

/** Languages that announce prose rather than code. */
const DRAFT_LANGUAGES = new Set(["text", "txt", "plain", "plaintext", "markdown", "md", "email", "mail"]);

/** Characters that are much more frequent in code than in prose. */
const CODE_SYMBOLS = new Set("{}[]()<>=;$|\\/_*#`~^&");

/** Above this share of code symbols among the non-blank characters, a block without a language is code. */
const CODE_SYMBOL_RATIO = 0.02;

/** The language a block announces (`language-xxx` on its `code`), lower-case, or `undefined`. */
export function blockLanguage(className: string | undefined): string | undefined {
    for (const name of className?.split(/\s+/) ?? []) {
        if (name.startsWith("language-") && name.length > "language-".length) {
            return name.slice("language-".length).toLowerCase();
        }
    }
    return undefined;
}

/**
 * Whether a code block is a draft. With a language, the language decides. Without one, the text does:
 * an indented line (two spaces or a tab) or more than 2 % of code symbols means code, so that terminal
 * output and unlabelled code keep their alignment.
 */
export function isDraftText(text: string, language: string | undefined): boolean {
    if (language !== undefined) return DRAFT_LANGUAGES.has(language);

    if (/^(?: {2}|\t)/m.test(text)) return false;

    let visible = 0;
    let symbols = 0;
    for (const char of text) {
        if (/\s/.test(char)) continue;
        visible++;
        if (CODE_SYMBOLS.has(char)) symbols++;
    }
    return visible === 0 || symbols / visible <= CODE_SYMBOL_RATIO;
}

/** Whether the parsed `<pre>` of a message is a draft (see {@link isDraftText}). */
export function isDraftCodeBlock(preNode: ParserElement, text: string): boolean {
    const code = (preNode.children as DOMNode[]).find(
        (child): child is ParserElement => child.type === "tag" && child.tagName.toUpperCase() === "CODE",
    );
    return isDraftText(text, blockLanguage(code?.attribs.class));
}
