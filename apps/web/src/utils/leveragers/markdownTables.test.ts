/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import {
    hasOversizedTable,
    MAX_MARKDOWN_TABLE_CELLS,
    renderWithTables,
    splitFrontMatter,
    splitMarkdownTables,
    splitRow,
} from "./markdownTables";
import { renderMarkdown } from "../renderMarkdown";

describe("markdownTables", () => {
    it("splits a row, with or without the outer pipes, and keeps escaped pipes", () => {
        expect(splitRow("| a | b |")).toEqual(["a", "b"]);
        expect(splitRow("a | b")).toEqual(["a", "b"]);
        expect(splitRow("| a \\| b | c |")).toEqual(["a | b", "c"]);
    });

    it("finds a table between paragraphs", () => {
        const segments = splitMarkdownTables("Intro\n\n| A | B |\n|---|:-:|\n| 1 | 2 |\n| 3 |\n\nFin");
        expect(segments).toEqual([
            { kind: "markdown", source: "Intro\n" },
            {
                kind: "table",
                header: ["A", "B"],
                rows: [
                    ["1", "2"],
                    ["3", ""],
                ],
            },
            { kind: "markdown", source: "\nFin" },
        ]);
    });

    it("leaves a pipe line without a delimiter row alone", () => {
        expect(splitMarkdownTables("a | b\nc | d")).toEqual([{ kind: "markdown", source: "a | b\nc | d" }]);
    });

    it("never reads a table inside a fenced code block", () => {
        const source = "```\n| A | B |\n|---|---|\n```";
        expect(splitMarkdownTables(source)).toEqual([{ kind: "markdown", source }]);
    });

    it("hands a document without tables to the renderer whole", () => {
        const toHTML = vi.fn((markdown: string) => `<x>${markdown}</x>`);
        expect(renderWithTables("# Titre\n\ntexte", toHTML)).toBe("<x># Titre\n\ntexte</x>");
        expect(toHTML).toHaveBeenCalledTimes(1);
    });

    it("reads a skill's front matter as fields, folding continued lines", () => {
        expect(splitFrontMatter("---\nname: cr\ndescription: >\n  Rédige le CR.\n  Use when...\n---\n# Titre")).toEqual(
            {
                fields: [
                    ["name", "cr"],
                    ["description", "Rédige le CR. Use when..."],
                ],
                rest: "# Titre",
            },
        );
        expect(splitFrontMatter("Texte\n---\nname: x\n---")).toBeNull();
        expect(splitFrontMatter("---\nrien\n---\nTexte")).toBeNull();
    });

    it("shows the front matter as a key / value table, not as a heading", () => {
        const html = renderMarkdown('---\nname: compte-rendu\ndescription: "Rédige le CR"\n---\n\n# Compte rendu');
        expect(html).toContain("<table><tbody><tr><th>name</th><td>compte-rendu</td></tr>");
        expect(html).toContain("<td>Rédige le CR</td>");
        expect(html).toContain("<h1>Compte rendu</h1>");
        expect(html).not.toContain("<h2>");
    });

    it("renders tables in a Markdown document, with Markdown in the cells, sanitized", () => {
        const html = renderMarkdown(
            "Voici :\n\n| Étape | Qui |\n|---|---|\n| **Cadrage** | <script>x</script> |\n\nFin.",
        );
        expect(html).toContain("<table><thead><tr><th>Étape</th><th>Qui</th></tr></thead>");
        expect(html).toContain("<td><strong>Cadrage</strong></td>");
        expect(html).toContain("<p>Voici :</p>");
        expect(html).not.toContain("<script>");
    });

    describe("a table too large to draw", () => {
        const table = (columns: number, rows: number, row = "|"): string =>
            `${"|a".repeat(columns)}|\n${"|-".repeat(columns)}|\n${`${row}\n`.repeat(rows)}`;

        it("shows a small file that asks for millions of cells as text", () => {
            // 82 KB: forty thousand lines of one character, each padded to a thousand cells.
            const toHTML = vi.fn((markdown: string) => markdown.trim());
            const html = renderWithTables(`Avant\n\n${table(1000, 40_000)}\nAprès`, toHTML);
            expect(html).toContain("<pre><code>|a|a");
            expect(html).not.toContain("<table>");
            expect(html).toContain("<p>Avant</p>");
            expect(html).toContain("<p>Après</p>");
            expect(toHTML).toHaveBeenCalledTimes(2);
        });

        it("counts the cells of all the tables of a file", () => {
            const half = table(10, MAX_MARKDOWN_TABLE_CELLS / 20 - 1);
            const kinds = splitMarkdownTables(`${half}\n${half}\n${table(2, 1)}`).map((segment) => segment.kind);
            expect(kinds.filter((kind) => kind === "table")).toHaveLength(2);
            expect(kinds.filter((kind) => kind === "oversized")).toHaveLength(1);
        });

        it("leaves tables out of the count when they are left as text", () => {
            const kinds = splitMarkdownTables(`${table(1000, 40_000)}\n${table(2, 1)}`).map((segment) => segment.kind);
            expect(kinds.filter((kind) => kind !== "markdown")).toEqual(["oversized", "table"]);
        });

        it("shows its text as written, never as HTML", () => {
            const html = renderMarkdown(table(300, 1, "| <img src=x> & |"));
            expect(html).toContain("| &lt;img src=x&gt; &amp; |");
        });

        it("does the same for a front matter with too many fields, or repeated thousands of times", () => {
            const fields = `---\n${"a: b\n".repeat(MAX_MARKDOWN_TABLE_CELLS)}---\nTexte`;
            expect(renderWithTables(fields, (markdown) => markdown)).toMatch(/^<pre><code>---\na: b/);
            const repeated = "---\na: b\n---\n".repeat(20_000);
            expect(() => renderWithTables(repeated, (markdown) => markdown)).not.toThrow();
        });

        it("says so to the viewer", () => {
            expect(hasOversizedTable(table(1000, 40_000))).toBe(true);
            expect(hasOversizedTable(table(5, 100))).toBe(false);
            expect(hasOversizedTable("# Titre")).toBe(false);
        });
    });
});
