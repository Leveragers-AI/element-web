/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { columnPayload, linesPayload, splitHighlightedLines, splitLines, tablePayload } from "./documentCopy";

describe("tablePayload", () => {
    it("writes tab-separated text with the titles first", () => {
        const { text } = tablePayload(
            ["id", "ville"],
            [
                ["1", "Lyon"],
                ["2", "Annecy"],
            ],
        );
        expect(text).toBe("id\tville\n1\tLyon\n2\tAnnecy");
    });

    it("quotes a cell holding a tab, a line break or a quote", () => {
        const { text } = tablePayload(["a"], [["x\ty"], ['dit "oui"'], ["deux\nlignes"]]);
        expect(text).toBe('a\n"x\ty"\n"dit ""oui"""\n"deux\nlignes"');
    });

    it("escapes the HTML table", () => {
        const { html } = tablePayload(["<b>"], [["A & B"]]);
        expect(html).toBe(
            "<table><thead><tr><th>&lt;b&gt;</th></tr></thead><tbody><tr><td>A &amp; B</td></tr></tbody></table>",
        );
    });
});

describe("columnPayload and linesPayload", () => {
    it("puts one value per line", () => {
        expect(columnPayload(["a", "b"]).text).toBe("a\nb");
    });

    it("takes a range of lines in either direction", () => {
        const lines = ["l1", "l2", "l3", "l4"];
        expect(linesPayload(lines, 1, 2).text).toBe("l2\nl3");
        expect(linesPayload(lines, 2, 1).text).toBe("l2\nl3");
    });

    it("splits Windows, Mac and Unix line breaks", () => {
        expect(splitLines("a\r\nb\rc\nd")).toEqual(["a", "b", "c", "d"]);
    });

    it("does not count the line break that ends a file as one more line", () => {
        expect(splitLines("a\nb\n")).toEqual(["a", "b"]);
        expect(splitLines("a\n\n")).toEqual(["a", ""]);
        expect(splitHighlightedLines('<span class="k">a</span>\n')).toEqual(['<span class="k">a</span>']);
        expect(splitHighlightedLines('<span class="c">a\n</span>')).toEqual(['<span class="c">a</span>']);
    });
});

describe("splitHighlightedLines", () => {
    it("keeps one line per source line", () => {
        expect(splitHighlightedLines('<span class="k">select</span> 1\nfrom t')).toEqual([
            '<span class="k">select</span> 1',
            "from t",
        ]);
    });

    it("closes and reopens a span that crosses a line break", () => {
        expect(splitHighlightedLines('a <span class="c">/* un\ndeux */</span> b')).toEqual([
            'a <span class="c">/* un</span>',
            '<span class="c">deux */</span> b',
        ]);
    });

    it("handles nested spans and empty lines", () => {
        const html = '<span class="s"><span class="e">x\n\ny</span></span>';
        expect(splitHighlightedLines(html)).toEqual([
            '<span class="s"><span class="e">x</span></span>',
            '<span class="s"><span class="e"></span></span>',
            '<span class="s"><span class="e">y</span></span>',
        ]);
    });
});
