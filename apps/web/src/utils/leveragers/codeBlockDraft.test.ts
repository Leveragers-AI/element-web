/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { type Element as ParserElement, htmlToDOM } from "html-react-parser";

import { blockLanguage, isDraftCodeBlock, isDraftText } from "./codeBlockDraft";

const EMAIL = `Objet : CODIR du vendredi 12 décembre

Messieurs,

Le CODIR se tient désormais chaque vendredi à 9 h. Depuis septembre, nous avons perdu du temps.
Chaque directeur présentera :
1. Ses résultats de la semaine
2. Trois à cinq actions
3. Les indicateurs qu'il suit
4. Ce qu'il attend des autres

Une règle : pas d'actions sans responsable.
Arthur`;

const PYTHON = `def total(rows):
    return sum(row["amount"] for row in rows if row.get("status") == "paid")`;

const TERMINAL = `$ npm test
> element-web@1.12.36 test /home/agent/element-web
PASS src/utils/leveragers/codeBlockDraft.test.ts (6 tests)
Tests: 6 passed, 6 total`;

function pre(html: string): ParserElement {
    return htmlToDOM(html)[0] as ParserElement;
}

describe("codeBlockDraft", () => {
    it("reads the announced language", () => {
        expect(blockLanguage("language-Python")).toBe("python");
        expect(blockLanguage("hljs language-md")).toBe("md");
        expect(blockLanguage("language-")).toBeUndefined();
        expect(blockLanguage(undefined)).toBeUndefined();
    });

    it("lets the announced language decide", () => {
        for (const language of ["text", "txt", "plain", "plaintext", "markdown", "md", "email", "mail"]) {
            expect(isDraftText(PYTHON, language)).toBe(true);
        }
        expect(isDraftText(EMAIL, "python")).toBe(false);
        expect(isDraftText(EMAIL, "json")).toBe(false);
    });

    it("takes prose without a language for a draft", () => {
        expect(isDraftText(EMAIL, undefined)).toBe(true);
        expect(isDraftText("Bonjour Fodé, merci pour ton retour.", undefined)).toBe(true);
        expect(isDraftText("", undefined)).toBe(true);
    });

    it("keeps indented text and terminal output without a language as code", () => {
        expect(isDraftText(PYTHON, undefined)).toBe(false);
        expect(isDraftText("Bonjour\n\tindenté", undefined)).toBe(false);
        // No indented line, but symbols well over 2 %.
        expect(isDraftText("x = {a: [1, 2]}; y = x || $z", undefined)).toBe(false);
        expect(isDraftText(TERMINAL, undefined)).toBe(false);
    });

    it("takes a listing without symbols nor indentation for prose, as the iOS app does", () => {
        // Same rule as iOS: no indented line and barely any symbol. Announce `text` or a language to keep it as code.
        expect(isDraftText("total 24\ndrwxr-xr-x 4 arnaud staff 128 Dec 3 11:20 notes", undefined)).toBe(true);
    });

    it("counts symbols over the non-blank characters only, up to 2 %", () => {
        // 1 symbol in 50 visible characters (2 %): still a draft; 2 in 50 (4 %): code.
        expect(isDraftText(`${"a".repeat(49)}(${" ".repeat(200)}`, undefined)).toBe(true);
        expect(isDraftText(`${"a".repeat(48)}()`, undefined)).toBe(false);
    });

    it("reads a message's <pre>, with or without a language", () => {
        expect(isDraftCodeBlock(pre('<pre><code class="language-email">Bonjour</code></pre>'), "Bonjour")).toBe(true);
        expect(isDraftCodeBlock(pre('<pre><code class="language-python">x = 1</code></pre>'), "x = 1")).toBe(false);
        expect(isDraftCodeBlock(pre("<pre><code>Bonjour à tous</code></pre>"), "Bonjour à tous")).toBe(true);
        expect(isDraftCodeBlock(pre("<pre>  indenté</pre>"), "  indenté")).toBe(false);
    });
});
