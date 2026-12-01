/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import { renderWithTables, splitFrontMatter, splitMarkdownTables, splitRow } from "./markdownTables";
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
});
