/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { parsePptxUsercontentMessage } from "./protocol";

describe("parsePptxUsercontentMessage", () => {
    it("accepts its own message, without anything added to it", () => {
        expect(parsePptxUsercontentMessage({ type: "partial", extra: "x" })).toEqual({ type: "partial" });
    });

    it("accepts the PDF viewer's messages", () => {
        expect(parsePptxUsercontentMessage({ type: "loaded", pageCount: 12, page: 1 })).toEqual({
            type: "loaded",
            pageCount: 12,
            page: 1,
        });
    });

    it.each([undefined, null, "partial", {}, { type: "load" }, { type: "page", page: 0 }])("rejects %j", (value) => {
        expect(parsePptxUsercontentMessage(value)).toBeUndefined();
    });
});
