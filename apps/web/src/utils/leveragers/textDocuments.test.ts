/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    compareCells,
    highlightLanguage,
    isNumericColumn,
    jsonTable,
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

    it("recognises numeric columns and sorts numbers by value, empty cells last", () => {
        expect(isNumericColumn(["12", "1 200 €", "-3,5", "40 %", ""])).toBe(true);
        expect(isNumericColumn(["12", "Lyon"])).toBe(false);
        expect(["10", "", "9", "100"].sort(compareCells)).toEqual(["9", "10", "100", ""]);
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
});
