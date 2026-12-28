/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import JSZip from "jszip";

import { HTML_PREVIEW_CSP } from "./textDocuments";
import { expandSimpleFields, readableSymbols, withFallbackFont, wordPreview } from "./wordPreview";

const NS =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A4 = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>';
const LANDSCAPE =
    '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>';

const paragraph = (text: string): string => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

/** A Word document with `body`; `parts` adds files, `rels` the relations of the body to them. */
async function docx(
    body: string,
    { rels = "", parts = {}, section = A4 }: { rels?: string; parts?: Record<string, string>; section?: string } = {},
): Promise<Uint8Array<ArrayBuffer>> {
    const zip = new JSZip();
    zip.file(
        "[Content_Types].xml",
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
    );
    zip.file(
        "_rels/.rels",
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    );
    zip.file(
        "word/_rels/document.xml.rels",
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    );
    zip.file(
        "word/document.xml",
        `<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr>${section}</w:sectPr></w:body></w:document>`,
    );
    for (const [name, content] of Object.entries(parts)) zip.file(name, content);
    return zip.generateAsync({ type: "uint8array" }) as Promise<Uint8Array<ArrayBuffer>>;
}

/** The page shown, read back. */
async function shown(data: Uint8Array<ArrayBuffer>): Promise<{ page: Document; pages: HTMLElement[]; width: number }> {
    const { srcdoc, width } = await wordPreview(data);
    const page = new DOMParser().parseFromString(srcdoc, "text/html");
    return { page, width, pages: Array.from(page.querySelectorAll<HTMLElement>("section.docx")) };
}

describe("wordPreview", () => {
    it("shows the text in a page that runs nothing and fetches nothing", async () => {
        const { srcdoc, width } = await wordPreview(await docx(paragraph("Compte-rendu de décembre")));

        expect(srcdoc).toContain("Compte-rendu de décembre");
        // The policy comes first, before anything the document asks for.
        expect(srcdoc).toMatch(/^<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy"/i);
        expect(srcdoc).toContain(`content="${HTML_PREVIEW_CSP}"`);
        // An A4 page (794 px) and 24 px on each side.
        expect(width).toBe(842);
    });

    it("keeps a picture inside its paragraph, with the text around it", async () => {
        const drawing =
            '<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="952500" cy="952500"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
        const run = (inside: string): string => `<w:r>${inside}</w:r>`;
        const { pages } = await shown(
            await docx(
                `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run("<w:t>Avant</w:t>")}${run(drawing)}${run("<w:t>Après</w:t>")}</w:p>`,
            ),
        );
        const paragraphs = pages[0].querySelectorAll("p");
        expect(paragraphs).toHaveLength(1);
        expect(paragraphs[0].textContent).toBe("AvantAprès");
        expect(paragraphs[0].style.textAlign).toBe("center");
        expect(paragraphs[0].querySelector<HTMLElement>("span > span")!.style.width).not.toBe("");
    });

    it("leaves the app's own page alone", async () => {
        const before = document.documentElement.outerHTML;
        await wordPreview(await docx(paragraph("Texte")));
        expect(document.documentElement.outerHTML).toBe(before);
    });

    it("keeps web and mail links, and makes any other plain text", async () => {
        const link = (id: string, text: string): string =>
            `<w:p><w:hyperlink r:id="${id}"><w:r><w:t>${text}</w:t></w:r></w:hyperlink></w:p>`;
        const targets = {
            web: "https://example.org/",
            mail: "mailto:contact@example.org",
            script: "javascript:alert(1)",
            file: "file:///etc/passwd",
        };
        const { page } = await shown(
            await docx(
                Object.keys(targets)
                    .map((id) => link(id, id))
                    .join("") +
                    '<w:p><w:hyperlink w:anchor="fin"><w:r><w:t>place</w:t></w:r></w:hyperlink></w:p><w:p><w:bookmarkStart w:id="0" w:name="fin"/><w:r><w:t>Fin</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>',
                {
                    rels: Object.entries(targets)
                        .map(
                            ([id, target]) =>
                                `<Relationship Id="${id}" Type="${REL}/hyperlink" Target="${target}" TargetMode="External"/>`,
                        )
                        .join(""),
                },
            ),
        );
        const links = Object.fromEntries(Array.from(page.querySelectorAll("a"), (a) => [a.textContent, a]));

        expect(links.web.getAttribute("href")).toBe("https://example.org/");
        expect(links.web.getAttribute("rel")).toContain("noopener");
        expect(links.mail.getAttribute("href")).toBe("mailto:contact@example.org");
        expect(links.script.hasAttribute("href")).toBe(false);
        expect(links.file.hasAttribute("href")).toBe(false);
        expect(links.place.getAttribute("href")).toBe("about:srcdoc#fin");
        expect(links.place.getAttribute("target")).toBe("_self");
    });

    it("keeps text that looks like HTML as text, in the page and in its styles", async () => {
        const attack = "&lt;/style&gt;&lt;img src=x onerror=alert(1)&gt;";
        const { page } = await shown(
            await docx(
                paragraph("&lt;script&gt;alert(1)&lt;/script&gt;") +
                    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Puce</w:t></w:r></w:p>',
                {
                    rels: `<Relationship Id="n" Type="${REL}/numbering" Target="numbering.xml"/>`,
                    parts: {
                        "word/numbering.xml": `<?xml version="1.0"?><w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="${attack}"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
                    },
                },
            ),
        );

        expect(page.querySelector("script, img")).toBeNull();
        expect(page.body.textContent).toContain("<script>alert(1)</script>");
    });

    it("numbers the pages, and follows the document's own page breaks", async () => {
        const field = (code: string): string =>
            `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>9</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
        const { pages } = await shown(
            await docx(paragraph("Un") + pageBreak + paragraph("Deux"), {
                section: `<w:footerReference w:type="default" r:id="f"/>${A4}`,
                rels: `<Relationship Id="f" Type="${REL}/footer" Target="footer1.xml"/>`,
                parts: {
                    "word/footer1.xml": `<?xml version="1.0"?><w:ftr ${NS}><w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r>${field("PAGE")}<w:r><w:t xml:space="preserve"> sur </w:t></w:r>${field("NUMPAGES")}</w:p></w:ftr>`,
                },
            }),
        );

        expect(pages.map((page) => page.querySelector("footer")?.textContent)).toEqual([
            "Page 1 sur 2",
            "Page 2 sur 2",
        ]);
    });

    it("lays out a landscape section on pages of its own", async () => {
        const { pages, width } = await shown(
            await docx(
                paragraph("Portrait") + `<w:p><w:pPr><w:sectPr>${A4}</w:sectPr></w:pPr></w:p>` + paragraph("Paysage"),
                { section: LANDSCAPE },
            ),
        );

        expect(pages.map((page) => [page.textContent?.includes("Paysage"), page.style.width])).toEqual([
            [false, "595.3pt"],
            [true, "841.9pt"],
        ]);
        expect(width).toBe(1171);
    });

    it("says why a file cannot be shown", async () => {
        const bytes = (...values: number[]): Uint8Array<ArrayBuffer> => new Uint8Array(values);
        // A file with a password, or an old .doc.
        await expect(wordPreview(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1))).rejects.toMatchObject({ problem: "protected" });
        await expect(wordPreview(bytes())).rejects.toMatchObject({ problem: "unreadable" });
        await expect(wordPreview(bytes(1, 2, 3))).rejects.toMatchObject({ problem: "unreadable" });
        const zip = new JSZip().file("notes.txt", "rien");
        await expect(
            wordPreview((await zip.generateAsync({ type: "uint8array" })) as Uint8Array<ArrayBuffer>),
        ).rejects.toMatchObject({ problem: "unreadable" });
    });
});

describe("expandSimpleFields", () => {
    it("keeps the text a simple field shows", () => {
        const xml = expandSimpleFields('<w:fldSimple w:instr=" SEQ Figure "><w:r><w:t>7</w:t></w:r></w:fldSimple>');
        expect(xml).not.toContain("fldSimple");
        expect(xml).toContain("<w:instrText> SEQ Figure </w:instrText>");
        expect(xml).toContain("<w:r><w:t>7</w:t></w:r>");
        expect(xml.match(/fldCharType="(begin|separate|end)"/g)).toHaveLength(3);
    });

    it("closes a field that shows nothing", () => {
        const xml = expandSimpleFields('<w:fldSimple w:instr="PAGE"/><w:t>suite</w:t>');
        expect(xml.match(/fldCharType="(begin|separate|end)"/g)).toHaveLength(3);
        expect(xml.endsWith("<w:t>suite</w:t>")).toBe(true);
    });
});

describe("withFallbackFont", () => {
    it.each([
        ["Calibri", "Calibri, sans-serif"],
        ["Cambria", "Cambria, serif"],
        ["Consolas", "Consolas, monospace"],
        ["Arial, sans-serif", "Arial, sans-serif"],
        ["", ""],
    ])("completes %s", (family, expected) => {
        expect(withFallbackFont(family)).toBe(expected);
    });
});

describe("readableSymbols", () => {
    it("turns Word's own bullet codes into characters any font has", () => {
        expect(readableSymbols("\uf0b7 un \uf0fc deux")).toBe("• un ✓ deux");
        expect(readableSymbols("texte")).toBe("texte");
    });
});
