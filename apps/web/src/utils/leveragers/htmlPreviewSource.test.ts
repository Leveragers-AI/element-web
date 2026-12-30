/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// jsdom reads HTML as browsers do, down to templates and misplaced tags, which is the point here.
// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { HTML_PREVIEW_CSP, htmlPreviewSource } from "./textDocuments";

const T = "https://tracker.example";

/** The page made for the frame, without our own policy, or null when it is refused. */
const page = (html: string): string | null => htmlPreviewSource(html)?.srcdoc.replace(HTML_PREVIEW_CSP, "") ?? null;

describe("htmlPreviewSource, what a browser connects to before the policy applies", () => {
    it.each([
        ["an early connection", `<link rel="preconnect" href="${T}/"><p>Texte</p>`],
        ["a name looked up in advance", `<link rel="dns-prefetch" href="${T}/"><p>Texte</p>`],
        ["a page prepared in advance", `<p>Texte</p><link rel="prerender" href="${T}/">`],
        ["a style sheet", `<link rel="stylesheet" href="${T}/a.css"><p>Texte</p>`],
        [
            "a frame in a shadow root",
            `<div><template shadowrootmode="open"><p>Texte</p><iframe src="${T}/f"></iframe></template></div>`,
        ],
        [
            "a link two templates deep",
            `<p>Texte</p><template><template><link rel="preconnect" href="${T}/"></template></template>`,
        ],
        ["a frame in a comment", `<!-- <iframe src="${T}/f"></iframe> --><p>Texte</p>`],
        ["a frame in fallback text", `<noembed><iframe src="${T}/f"></iframe></noembed><p>Texte</p>`],
        ["a frame without scripts", `<noscript><iframe src="${T}/f"></iframe></noscript><p>Texte</p>`],
        ["a frame in data", `<script type="application/json">"<iframe src='${T}/f'>"</script><p>Texte</p>`],
        [
            "an address told of a click or a view",
            `<img alt="" attributionsrc="${T}/v"><p>Texte</p><a ping="${T}/p">x</a>`,
        ],
        ["a redirect", `<meta http-equiv="refresh" content="0;url=${T}/r"><p>Texte</p>`],
        [
            "links looked up in advance",
            `<meta http-equiv="x-dns-prefetch-control" content="on"><p>Texte</p><!-- ${T} -->`,
        ],
    ])("takes out %s, and keeps the text", (_what, html) => {
        const result = page(html);
        expect(result).toContain("<p>Texte</p>");
        expect(result).not.toContain("tracker.example");
        expect(result).not.toMatch(/dns-prefetch/);
    });

    it.each([
        [
            "a frame that only appears when the page is read a second time",
            `<form><math><mtext></form><form><mglyph><style></math><iframe src="${T}/x"></iframe></style></mglyph></form></mtext></math></form>`,
        ],
        ["a frame written in a style", `<style>/* <iframe src="${T}/x"></iframe> */</style><p>Texte</p>`],
        ["a link in raw text", `<xmp><link rel="preconnect" href="${T}/"></xmp>`],
    ])("refuses %s", (_what, html) => {
        expect(page(html)).toBeNull();
    });

    it("keeps the styles of the document, and the content of a shadow root", () => {
        expect(page("<style>h1{color:red}</style><h1>Titre</h1>")).toContain("<style>h1{color:red}</style>");
        const shadow = page('<div><template shadowrootmode="open"><h1>Titre</h1></template></div>')!;
        expect(shadow).toContain('<template shadowrootmode="open"><h1>Titre</h1></template>');
    });

    it("says when a shadow root asks for content the policy blocks", () => {
        const html = `<div><template shadowrootmode="open"><img src="${T}/p.gif"></template></div>`;
        expect(htmlPreviewSource(html)?.blockedContent).toBe(true);
    });

    it("shows a page that writes about HTML, or draws with SVG in its styles", () => {
        const html =
            "<style>i{background:url(\"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0'/></svg>\")}</style>" +
            "<p>La balise &lt;iframe src=x&gt; et <link-card>une carte</link-card></p>";
        expect(page(html)).toContain("&lt;iframe src=x&gt;");
    });
});
