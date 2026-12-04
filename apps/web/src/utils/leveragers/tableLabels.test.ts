/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { type Element as ParserElement, htmlToDOM } from "html-react-parser";

import { labelTableCells } from "./tableLabels";

function labels(html: string): (string | undefined)[][] {
    const table = htmlToDOM(html)[0] as ParserElement;
    labelTableCells(table);
    const out: (string | undefined)[][] = [];
    const visit = (node: ParserElement): void => {
        if (node.tagName === "tr") out.push([]);
        if (node.tagName === "td") out[out.length - 1].push(node.attribs["data-label"]);
        for (const child of node.children) if (child.type === "tag") visit(child as ParserElement);
    };
    visit(table);
    return out.filter((row) => row.length > 0);
}

describe("labelTableCells", () => {
    it("names each data cell after its column", () => {
        expect(
            labels(
                "<table><thead><tr><th>Agent</th><th> Statut </th></tr></thead>" +
                    "<tbody><tr><td>Kimi</td><td>Actif</td></tr><tr><td>Notes</td><td><b>En</b> pause</td></tr></tbody></table>",
            ),
        ).toEqual([
            ["Agent", "Statut"],
            ["Agent", "Statut"],
        ]);
    });

    it("follows colspan", () => {
        expect(
            labels('<table><tr><th>A</th><th>B</th><th>C</th></tr><tr><td colspan="2">x</td><td>y</td></tr></table>'),
        ).toEqual([["A", "C"]]);
    });

    it("leaves a table without a header row alone", () => {
        expect(labels("<table><tr><td>a</td><td>b</td></tr></table>")).toEqual([[undefined, undefined]]);
    });
});
