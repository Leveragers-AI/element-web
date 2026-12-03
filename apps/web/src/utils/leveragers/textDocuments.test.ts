/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import {
    compareCells,
    decodeText,
    highlightLanguage,
    htmlHasScripts,
    isNumericColumn,
    jsonTable,
    numericValue,
    parseCsv,
    textDocumentKind,
    withPreamble,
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
        expect(jsonTable([{ a: 1 }])?.path).toBe("");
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
    it("puts a preamble after the doctype, so the page keeps its standards mode", () => {
        expect(withPreamble("<!DOCTYPE html>\n<html>", "<base>")).toBe("<!DOCTYPE html><base>\n<html>");
        expect(withPreamble("\uFEFF <!doctype html><p>", "<base>")).toBe("\uFEFF <!doctype html><base><p>");
        expect(withPreamble("<p>fragment</p>", "<base>")).toBe("<base><p>fragment</p>");
    });
});
