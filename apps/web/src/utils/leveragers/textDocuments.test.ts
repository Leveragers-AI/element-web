/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import {
    compareCells,
    csvTable,
    decodeText,
    highlightLanguage,
    HTML_PREVIEW_CSP,
    htmlFitLayout,
    htmlHasScripts,
    htmlPreviewSource,
    isNumericColumn,
    jsonRecordList,
    jsonTable,
    MAX_HTML_WIDTH,
    neededHtmlWidth,
    MAX_TABLE_CELLS,
    MAX_TABLE_COLUMNS,
    numericValue,
    parseCsv,
    textDocumentKind,
} from "./textDocuments";

describe("textDocuments", () => {
    it("picks the kind from a specific mimetype, else from the extension", () => {
        expect(textDocumentKind("application/json", "export")).toBe("json");
        expect(textDocumentKind("application/ld+json")).toBe("json");
        expect(textDocumentKind("text/csv; charset=utf-8", "x")).toBe("csv");
        expect(textDocumentKind("text/html", "rapport.html")).toBe("html");
        expect(textDocumentKind("application/octet-stream", "chantiers.csv")).toBe("csv");
        expect(textDocumentKind("text/plain", "export.json")).toBe("json");
        expect(textDocumentKind(undefined, "script.py")).toBe("text");
        expect(textDocumentKind("application/x-yaml", "config.yml")).toBe("text");
        expect(textDocumentKind("text/x-log", "serveur")).toBe("text");
        // TypeScript files are often labelled as MPEG transport streams.
        expect(textDocumentKind("video/mp2t", "script.ts")).toBe("text");
        expect(textDocumentKind("video/mp2t", "film.m2ts")).toBeUndefined();
    });

    it("decodes UTF-8, UTF-16 and old Windows files, and refuses binaries", () => {
        expect(decodeText(new TextEncoder().encode("réunion à Nice"))).toBe("réunion à Nice");
        // Excel's French CSV: Windows-1252, not valid UTF-8.
        expect(decodeText(new Uint8Array([0x72, 0xe9, 0x75, 0x6e, 0x69, 0x6f, 0x6e, 0x20, 0x80]))).toBe("réunion €");
        // UTF-16 little endian with its byte order mark.
        expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0xe9, 0x00]))).toBe("aé");
        expect(decodeText(new Uint8Array([0xfe, 0xff, 0x00, 0x61, 0x00, 0xe9]))).toBe("aé");
        expect(decodeText(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toBeNull();
    });

    it("never opens media, PDF or unknown binaries", () => {
        expect(textDocumentKind("image/png", "photo.json")).toBeUndefined();
        expect(textDocumentKind("application/pdf", "doc.txt")).toBeUndefined();
        expect(textDocumentKind("application/zip", "archive.zip")).toBeUndefined();
        expect(textDocumentKind("application/octet-stream", "programme.exe")).toBeUndefined();
        expect(textDocumentKind(undefined, "sans-extension")).toBeUndefined();
    });

    it("knows the highlight.js language of common files", () => {
        expect(highlightLanguage("app.ts")).toBe("typescript");
        expect(highlightLanguage("Dockerfile")).toBe("dockerfile");
        expect(highlightLanguage("notes.txt")).toBeUndefined();
    });

    it("parses CSV with quotes, CRLF and the delimiter of the first line", () => {
        expect(parseCsv('nom,ville\r\n"Dupont, Jean","Lyon ""centre"""\r\n')).toEqual([
            ["nom", "ville"],
            ["Dupont, Jean", 'Lyon "centre"'],
        ]);
        expect(parseCsv("﻿a;b\n1;2")).toEqual([
            ["a", "b"],
            ["1", "2"],
        ]);
        expect(parseCsv("a\tb\n1\t2\n\n")).toEqual([
            ["a", "b"],
            ["1", "2"],
        ]);
    });

    it("reads a quote that is never closed as a plain character instead of swallowing the file", () => {
        expect(parseCsv('a,b\n1,"pas fermé\n2,3\n')).toEqual([
            ["a", "b"],
            ["1", '"pas fermé'],
            ["2", "3"],
        ]);
    });

    it("recognises numeric columns and sorts numbers by value, empty cells last", () => {
        expect(isNumericColumn(["12", "1 200 €", "-3,5", "40 %", ""])).toBe(true);
        expect(isNumericColumn(["12", "Lyon"])).toBe(false);
        expect(["10", "", "9", "100"].sort((a, b) => compareCells(a, b))).toEqual(["9", "10", "100", ""]);
    });

    it("reads numbers written the French or the English way", () => {
        expect(numericValue("3,5")).toBe(3.5);
        expect(numericValue("1 200,50 €")).toBe(1200.5);
        expect(numericValue("1\u202f200")).toBe(1200);
        expect(numericValue("-1 500,00")).toBe(-1500);
        expect(numericValue("1,200,000")).toBe(1200000);
        expect(numericValue("1,234.56")).toBe(1234.56);
        expect(numericValue("1.234,56")).toBe(1234.56);
        expect(numericValue("40 %")).toBe(40);
        expect(numericValue("2026-10-12")).toBeNull();
        expect(numericValue("Lyon")).toBeNull();
        expect(numericValue("")).toBeNull();
        const amounts = ["3,5", "3,25", "-2", "1 200", "999", "", "10 %"];
        expect(amounts.sort((a, b) => compareCells(a, b, true))).toEqual([
            "-2",
            "3,25",
            "3,5",
            "10 %",
            "999",
            "1 200",
            "",
        ]);
    });

    it("finds the largest list of records in a JSON document", () => {
        const table = jsonTable({
            total: 2,
            tags: ["a", "b"],
            opportunites: [
                { id: 1, client: "Martin" },
                { id: 2, montant: 5000, contact: { nom: "Léa" } },
            ],
        });
        expect(table).toEqual({
            path: "opportunites",
            columns: ["id", "client", "montant", "contact"],
            rows: [
                ["1", "Martin", "", ""],
                ["2", "", "5000", '{"nom":"Léa"}'],
            ],
        });
        expect(jsonTable([{ a: 1 }])).toMatchObject({ path: "" });
        expect(jsonTable({ a: [1, 2] })).toBeNull();
    });

    it("spots the code an HTML preview will not run", () => {
        expect(htmlHasScripts("<h1>Rapport</h1><table><tr><td>1</td></tr></table>")).toBe(false);
        expect(htmlHasScripts("<body><script>draw()</script></body>")).toBe(true);
        expect(htmlHasScripts('<script src="https://cdn.example.com/chart.js"></script>')).toBe(true);
        expect(htmlHasScripts('<script type="module">import "./a.js"</script>')).toBe(true);
        expect(htmlHasScripts('<script type="text/javascript">x()</script>')).toBe(true);
        expect(htmlHasScripts('<button onclick="go()">Go</button>')).toBe(true);
        expect(htmlHasScripts('<img src="x.png" ONERROR="go()">')).toBe(true);
        expect(htmlHasScripts('<a href=" javascript:go()">Go</a>')).toBe(true);
        // Data blocks are never run: nothing is missing from the preview.
        expect(htmlHasScripts('<script type="application/json">{"a": 1}</script>')).toBe(false);
        expect(htmlHasScripts('<script type="application/ld+json">{}</script>')).toBe(false);
        expect(htmlHasScripts('<script type="text/template"><p>x</p></script>')).toBe(false);
        // A word that only looks like code, in text or in an ordinary attribute.
        expect(htmlHasScripts('<p>Le script de relance</p><a href="https://example.com/javascript:">lien</a>')).toBe(
            false,
        );
    });

    describe("htmlPreviewSource", () => {
        const parse = (srcdoc: string): Document => new DOMParser().parseFromString(srcdoc, "text/html");

        it("puts the policy that fetches nothing, then the link target, first in the head", () => {
            const doc = parse(htmlPreviewSource("<!doctype html><title>R</title><h1>Rapport</h1>")!.srcdoc);
            const [policy, base] = Array.from(doc.head.children);
            expect(policy.tagName).toBe("META");
            expect(policy.getAttribute("http-equiv")).toBe("Content-Security-Policy");
            expect(policy.getAttribute("content")).toBe(HTML_PREVIEW_CSP);
            expect(HTML_PREVIEW_CSP).toMatch(/^default-src 'none';/);
            expect(base.outerHTML).toBe('<base target="_blank">');
            expect(doc.querySelector("h1")?.textContent).toBe("Rapport");
        });

        it("keeps the doctype as written, and adds none to a page without one", () => {
            expect(htmlPreviewSource("<!DOCTYPE html><p>x</p>")!.srcdoc).toMatch(/^<!DOCTYPE html><html><head><meta /);
            expect(htmlPreviewSource("<p>x</p>")!.srcdoc).toMatch(/^<html><head><meta /);
        });

        it("removes frames, objects and refresh redirects, which would reach their address", () => {
            const { srcdoc } = htmlPreviewSource(
                '<meta http-equiv="Refresh" content="0;url=https://tracker.example/r">' +
                    '<iframe src="https://tracker.example/f"></iframe><object data="https://tracker.example/o"></object>' +
                    '<embed src="https://tracker.example/e"><frameset><frame src="https://tracker.example/fr"></frameset><p>Texte</p>',
            )!;
            expect(srcdoc).not.toContain("tracker.example");
            expect(parse(srcdoc).querySelector("iframe, object, embed, frame, frameset")).toBeNull();
        });

        it("opens links with no opener and no referrer, and drops their pings", () => {
            const doc = parse(
                htmlPreviewSource('<a href="https://example.org" rel="opener" ping="https://tracker.example/p">x</a>')!
                    .srcdoc,
            );
            const link = doc.querySelector("a")!;
            expect(link.getAttribute("rel")).toBe("noopener noreferrer");
            expect(link.hasAttribute("ping")).toBe(false);
        });

        it("says when the document asks for content the policy blocks", () => {
            expect(htmlPreviewSource("<h1>Rapport</h1><img src='data:image/png;base64,AA=='>")!.blockedContent).toBe(
                false,
            );
            for (const html of [
                '<img src="https://tracker.example/p.gif">',
                '<img srcset="logo.png 2x">',
                '<link rel="stylesheet" href="https://fonts.example/css">',
                "<style>@import url(https://fonts.example/css);</style>",
                '<div style="background: url(https://tracker.example/bg)"></div>',
                '<video poster="https://tracker.example/v.jpg"></video>',
            ]) {
                expect(htmlPreviewSource(html)!.blockedContent).toBe(true);
            }
        });
    });

    describe("table caps", () => {
        const title = (i: number): string => `Column ${i + 1}`;

        it("reads a long, narrow CSV, past where a spread of its rows overflowed the stack", () => {
            const table = csvTable("a,b\n" + "1,2\n".repeat(300_000), title);
            expect(table).not.toBe("too_large");
            expect((table as Exclude<typeof table, "too_large">).rows).toHaveLength(300_000);
        });

        it("gives up on a CSV too wide or too large once padded, instead of building it", () => {
            expect(csvTable("a\n" + ",".repeat(MAX_TABLE_COLUMNS) + "\n", title)).toBe("too_large");
            const header = Array.from({ length: MAX_TABLE_COLUMNS }, (_, i) => `c${i}`).join(",");
            const rows = Math.ceil(MAX_TABLE_CELLS / MAX_TABLE_COLUMNS) + 1;
            expect(csvTable(header + "\n" + "x\n".repeat(rows), title)).toBe("too_large");
            expect(csvTable("a,b\n1\n", title)).toEqual({ columns: ["a", "b"], rows: [["1", ""]] });
        });

        it("gives up on records that each bring their own key, without comparing every key with every other", () => {
            const records = Array.from({ length: 50_000 }, (_, i) => ({ [`2026-01-${i}`]: i }));
            expect(jsonRecordList(records)?.records).toHaveLength(50_000);
            expect(jsonTable(records)).toBe("too_large");
            expect(jsonTable({ data: [{ a: 1 }, { b: 2 }] })).toEqual({
                path: "data",
                columns: ["a", "b"],
                rows: [
                    ["1", ""],
                    ["", "2"],
                ],
            });
        });

        it("gives up on a list of records too long for its columns", () => {
            const wide = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));
            const records = Array.from({ length: Math.ceil(MAX_TABLE_CELLS / 100) + 1 }, () => wide);
            expect(jsonTable(records)).toBe("too_large");
        });
    });

    describe("HTML page wider than its panel", () => {
        it("needs the width its content takes, scrollbar included, and nothing when it fits", () => {
            // A dashboard with a minimum width of 1440 px, in an 800 px frame with a 15 px scrollbar.
            expect(neededHtmlWidth(1440, 785, 800)).toBe(1455);
            expect(neededHtmlWidth(800, 800, 800)).toBe(0);
            expect(neededHtmlWidth(801, 800, 800)).toBe(0);
            // A page that grows with its window stops somewhere.
            expect(neededHtmlWidth(99_999, 800, 800)).toBe(MAX_HTML_WIDTH);
        });

        it("lays it out at that width and shrinks it to the panel, or leaves it at real size", () => {
            expect(htmlFitLayout(1600, 800, 600, true)).toEqual({
                width: 1600,
                height: 1200,
                scale: 0.5,
                overflow: true,
            });
            expect(htmlFitLayout(1600, 800, 600, false)).toEqual({
                width: null,
                height: null,
                scale: 1,
                overflow: true,
            });
            expect(htmlFitLayout(0, 800, 600, true)).toEqual({ width: null, height: null, scale: 1, overflow: false });
            expect(htmlFitLayout(700, 800, 600, true)).toEqual({
                width: null,
                height: null,
                scale: 1,
                overflow: false,
            });
            // Not laid out yet: nothing to fit.
            expect(htmlFitLayout(1600, 0, 0, true)).toEqual({ width: null, height: null, scale: 1, overflow: false });
        });
    });
});
