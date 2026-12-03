/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type DOMNode, type Element as ParserElement } from "html-react-parser";
import { textContent } from "domutils";

import { type RendererMap } from "../../renderer/utils.ts";

/**
 * Leveragers: gives each cell of a message's table the name of its column (`data-label`), so that a narrow
 * conversation can show every row as a card of « column: value » lines (see _LeveragersMessages.pcss).
 */

const isTag = (node: DOMNode, ...names: string[]): node is ParserElement =>
    node.type === "tag" && names.includes(node.tagName.toLowerCase());

/** The table's rows, in order, whether or not they sit in a thead/tbody. */
function rows(table: ParserElement): ParserElement[] {
    return (table.children as DOMNode[]).flatMap((child): DOMNode[] => {
        if (!isTag(child, "tr", "thead", "tbody", "tfoot")) return [];
        if (child.tagName.toLowerCase() === "tr") return [child];
        return (child.children as DOMNode[]).filter((n) => isTag(n, "tr"));
    }) as ParserElement[];
}

/** The cells of a row, each with the index of the first column it covers. */
function cells(row: ParserElement): { cell: ParserElement; column: number }[] {
    let column = 0;
    return (row.children as DOMNode[])
        .filter((node): node is ParserElement => isTag(node, "td", "th"))
        .map((cell) => {
            const at = column;
            column += Math.max(1, Number.parseInt(cell.attribs.colspan ?? "1", 10) || 1);
            return { cell, column: at };
        });
}

/**
 * Sets `data-label` on the table's data cells, from the first row made only of header cells. A table
 * without such a row is left untouched.
 */
export function labelTableCells(table: ParserElement): void {
    const all = rows(table);
    const header = all.find((row) => {
        const list = cells(row);
        return list.length > 0 && list.every(({ cell }) => cell.tagName.toLowerCase() === "th");
    });
    if (!header) return;

    const names = new Map(cells(header).map(({ cell, column }) => [column, textContent(cell).trim()]));
    for (const row of all) {
        if (row === header) continue;
        for (const { cell, column } of cells(row)) {
            const name = names.get(column);
            if (name && cell.tagName.toLowerCase() === "td") cell.attribs["data-label"] = name;
        }
    }
}

/**
 * Labels the cells of tables in place, then lets the table render as usual (returns nothing), so that
 * mentions, links and code in the cells go through the other renderers unchanged.
 */
export const tableLabelsRenderer: RendererMap = {
    table: (table) => {
        labelTableCells(table);
    },
};
