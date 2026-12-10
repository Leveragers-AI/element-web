/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
    clipboardHtml,
    copyRichText,
    onCopy,
    selectionToCopy,
    selectionToPlainText,
    toCopiedMessage,
    toPlainText,
} from "./messageCopy";

/** A timeline as Element renders it: a list of tiles, each with a sender name, a timestamp and a body. */
function timeline(...bodies: string[]): HTMLElement {
    const list = document.createElement("ol");
    list.className = "mx_RoomView_MessageList";
    list.innerHTML = bodies
        .map(
            (body) =>
                `<li class="mx_EventTile"><div class="mx_DisambiguatedProfile">Kimi</div>` +
                `<a class="mx_MessageTimestamp">11:41</a><div class="mx_MTextBody">${body}</div></li>`,
        )
        .join("");
    document.body.appendChild(list);
    return list;
}

const html = (inner: string): string => `<div class="mx_EventTile_body markdown-body translate">${inner}</div>`;

function select(start: Node, startOffset: number, end: Node, endOffset: number): Selection {
    const range = document.createRange();
    range.setStart(start, startOffset);
    range.setEnd(end, endOffset);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
}

function selectAll(node: Node): Selection {
    return select(node, 0, node, node.childNodes.length);
}

function bodyOf(list: HTMLElement, index = 0): Element {
    return list.querySelectorAll(".mx_EventTile_body")[index];
}

afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.innerHTML = "";
});

describe("toPlainText", () => {
    it("keeps paragraphs apart and line breaks inside a paragraph", () => {
        const list = timeline(
            html("<p>Bonjour Marc,</p>\n<p>Merci pour ton retour.<br />\nJe te propose jeudi 10h.</p>\n<p>Olivier</p>"),
        );
        expect(toPlainText(bodyOf(list))).toBe(
            "Bonjour Marc,\n\nMerci pour ton retour.\nJe te propose jeudi 10h.\n\nOlivier",
        );
    });

    it("writes the list numbers and bullets out, nested lists indented", () => {
        const list = timeline(
            html(
                '<p>À faire</p><ol start="3"><li>Relancer Marc</li><li>Devis<ul><li>prix</li><li>délais</li></ul></li></ol>',
            ),
        );
        expect(toPlainText(bodyOf(list))).toBe("À faire\n\n3. Relancer Marc\n4. Devis\n   - prix\n   - délais");
    });

    it("keeps a list marker on the line of its item's text when the items are paragraphs", () => {
        const list = timeline(
            html(
                "<ol>\n<li>\n<p>Premier point</p>\n</li>\n<li>\n<p>Second point</p>\n<ul><li>détail</li></ul></li>\n</ol>",
            ),
        );
        expect(toPlainText(bodyOf(list))).toBe("1. Premier point\n\n2. Second point\n\n   - détail");
    });

    it("keeps the indentation of the first line of a block", () => {
        const list = timeline(html("<pre><code>    retrait\nsuite\n</code></pre>"));
        expect(toPlainText(bodyOf(list))).toBe("    retrait\nsuite");
    });

    it("keeps the lines of a block, without its line numbers or its copy button", () => {
        const list = timeline(
            html(
                '<p>Brouillon :</p><div class="mx_EventTile_pre_container"><pre>' +
                    '<span class="mx_EventTile_lineNumbers"><span>1</span><span>2</span><span>3</span></span>' +
                    "<div><code>Bonjour Marc,\n\n  Merci.\n</code></div></pre>" +
                    '<button class="mx_EventTile_copyButton">Copier</button></div>',
            ),
        );
        expect(toPlainText(bodyOf(list))).toBe("Brouillon :\n\nBonjour Marc,\n\n  Merci.");
    });

    it("keeps the line breaks of a message sent as plain text", () => {
        const list = timeline('<div class="mx_EventTile_body translate">Bonjour Marc,\n\nMerci.\n  Olivier</div>');
        expect(toPlainText(bodyOf(list))).toBe("Bonjour Marc,\n\nMerci.\n  Olivier");
    });

    it("joins the lines of a paragraph that has no line break, as the app shows it", () => {
        const list = timeline(html("<p>une\nseule   ligne</p>"));
        expect(toPlainText(bodyOf(list))).toBe("une seule ligne");
    });

    it("adds the address after a link whose text is not the address, not after a mention", () => {
        const list = timeline(
            html(
                '<p><a href="https://exemple.fr/devis">le devis</a>, <a href="https://exemple.fr">https://exemple.fr</a>, ' +
                    '<a class="mx_Pill mx_UserPill" href="https://matrix.to/#/@kimi:localhost">' +
                    '<span aria-hidden="true">K</span>Kimi</a></p>',
            ),
        );
        expect(toPlainText(bodyOf(list))).toBe("le devis (https://exemple.fr/devis), https://exemple.fr, Kimi");
    });

    it("writes a table one row per line", () => {
        const list = timeline(
            html(
                "<table><thead><tr><th>Nom</th><th>Prix</th></tr></thead><tbody><tr><td>A</td><td>10 €</td></tr></tbody></table>",
            ),
        );
        expect(toPlainText(bodyOf(list))).toBe("Nom | Prix\nA | 10 €");
    });
});

describe("selectionToPlainText", () => {
    it("copies only the message texts of a selection over several messages, a blank line between them", () => {
        const list = timeline(html("<p>Premier</p>"), html("<p>Second<br>message</p>"));
        expect(selectionToPlainText(selectAll(list))).toBe("Premier\n\nSecond\nmessage");
    });

    it("leaves out the quote shown above a reply", () => {
        const list = timeline(
            `<blockquote class="mx_ReplyChain">${html("<p>message cité</p>")}</blockquote>${html("<p>la réponse</p>")}`,
            html("<p>suite</p>"),
        );
        expect(selectionToPlainText(selectAll(list))).toBe("la réponse\n\nsuite");
    });

    it("never numbers the messages themselves", () => {
        const list = timeline(html("<p>texte</p>"));
        const tile = list.querySelector(".mx_EventTile")!;
        expect(selectionToPlainText(select(tile, 0, tile, 2))).toBe("Kimi\n11:41");
    });

    it("keeps the numbers of the items selected in the middle of a list", () => {
        const list = timeline(html("<ol><li>un</li><li>deux</li><li>trois</li></ol>"));
        const items = list.querySelectorAll("li li");
        expect(selectionToPlainText(select(items[1].firstChild!, 0, items[2].firstChild!, 5))).toBe(
            "2. deux\n3. trois",
        );
    });

    it("keeps the numbers of a list the selection starts in the middle of, when it goes on after the list", () => {
        const list = timeline(html('<ol start="4"><li>un</li><li>deux</li><li>trois</li></ol><p>fin</p>'));
        const items = list.querySelectorAll("li li");
        const end = list.querySelector("p")!.firstChild!;
        const copied = selectionToCopy(select(items[1].firstChild!, 0, end, 3))!;
        expect(copied.text).toBe("5. deux\n6. trois\n\nfin");
        expect(copied.html).toBe('<ol start="5"><li>deux</li><li>trois</li></ol><p>fin</p>');
    });

    it("keeps the table around rows or cells selected in it", () => {
        const list = timeline(
            html("<table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>"),
        );
        const cells = list.querySelectorAll("td");
        const copied = selectionToCopy(select(cells[0].firstChild!, 0, cells[3].firstChild!, 1))!;
        expect(copied.text).toBe("A | B\nC | D");
        expect(copied.html).toBe(
            '<table border="1" cellpadding="6" cellspacing="0"><tbody><tr><td>A</td><td>B</td></tr>' +
                "<tr><td>C</td><td>D</td></tr></tbody></table>",
        );
        expect(selectionToCopy(select(cells[0].firstChild!, 0, cells[1].firstChild!, 1))!.html).toBe(
            '<table border="1" cellpadding="6" cellspacing="0"><tbody><tr><td>A</td><td>B</td></tr></tbody></table>',
        );
    });

    it("keeps the lines of a part of a block", () => {
        const list = timeline(html("<pre><code>ligne 1\nligne 2\nligne 3</code></pre>"));
        const text = list.querySelector("code")!.firstChild!;
        expect(selectionToPlainText(select(text, 8, text, 23))).toBe("ligne 2\nligne 3");
    });

    it("keeps the lines of a part of a plain text message", () => {
        const list = timeline('<div class="mx_EventTile_body translate">un\ndeux\ntrois</div>');
        const text = bodyOf(list).firstChild!;
        expect(selectionToPlainText(select(text, 3, text, 13))).toBe("deux\ntrois");
    });

    it("leaves a selection outside the messages, or an empty one, to the browser", () => {
        const composer = document.createElement("div");
        composer.textContent = "brouillon";
        document.body.appendChild(composer);
        expect(selectionToPlainText(selectAll(composer))).toBeNull();
        expect(selectionToPlainText(window.getSelection())).toBeNull();
        const list = timeline(html("<p>texte</p>"));
        const text = list.querySelector("p")!.firstChild!;
        expect(selectionToPlainText(select(text, 2, text, 2))).toBeNull();
    });
});

describe("the HTML version", () => {
    const htmlOf = (inner: string): string => toCopiedMessage(bodyOf(timeline(html(inner)))).html;

    it("keeps bold, italics, underline, strikethrough and links, with no class or style of the app", () => {
        expect(
            htmlOf(
                '<p class="x" style="color:red"><strong>Gras</strong>, <em>italique</em>, <u>souligné</u>, ' +
                    '<del>barré</del>, <a href="https://exemple.fr" class="y">lien</a>, <code>npm run</code></p>',
            ),
        ).toBe(
            "<p><strong>Gras</strong>, <em>italique</em>, <u>souligné</u>, <s>barré</s>, " +
                '<a href="https://exemple.fr">lien</a>, npm run</p>',
        );
    });

    it("writes titles as bold paragraphs and keeps lists, their start and their nesting", () => {
        expect(htmlOf('<h2>Titre</h2><ol start="3"><li>un<ul><li>a</li></ul></li><li>deux</li></ol>')).toBe(
            '<p><strong>Titre</strong></p><ol start="3"><li>un<ul><li>a</li></ul></li><li>deux</li></ol>',
        );
        expect(htmlOf('<ol start="0"><li>zéro</li></ol>')).toBe('<ol start="0"><li>zéro</li></ol>');
    });

    it("turns a draft block into an ordinary paragraph, and keeps a code block as a bare block", () => {
        expect(
            htmlOf(
                '<div class="mx_EventTile_pre_container mx_EventTile_draft"><pre><code>Bonjour,\n\nMerci.\n</code></pre>' +
                    "<button>Copier</button></div>",
            ),
        ).toBe("<p>Bonjour,<br><br>Merci.</p>");
        expect(
            htmlOf(
                '<div class="mx_EventTile_pre_container"><pre><span class="mx_EventTile_lineNumbers"><span>1</span></span>' +
                    '<code class="language-python"><span class="hljs-built_in">print</span>(1)\n</code></pre></div>',
            ),
        ).toBe("<pre>print(1)</pre>");
    });

    it("keeps the line breaks of a message sent as plain text, and escapes its text", () => {
        const list = timeline('<div class="mx_EventTile_body translate"></div>');
        bodyOf(list).textContent = "Bonjour <b>&\nMerci";
        expect(toCopiedMessage(bodyOf(list)).html).toBe("<p>Bonjour &lt;b&gt;&amp;<br>Merci</p>");
    });

    it("drops links that are not web or email addresses, and mentions", () => {
        expect(
            htmlOf(
                '<p><a href="javascript:alert(1)">piège</a> <a class="mx_Pill" href="https://matrix.to/#/@k:l">Kimi</a></p>',
            ),
        ).toBe("<p>piège Kimi</p>");
    });

    it("writes tables with a simple border and no style", () => {
        expect(htmlOf('<table class="t"><tbody><tr><td data-label="Nom">A</td></tr></tbody></table>')).toBe(
            '<table border="1" cellpadding="6" cellspacing="0"><tbody><tr><td>A</td></tr></tbody></table>',
        );
    });

    it("puts each selected message in its own block, without the conversation's list", () => {
        const list = timeline(html("<p>Premier</p>"), html("<p><strong>Second</strong></p>"));
        const copied = selectionToCopy(selectAll(list))!;
        expect(copied.html).toBe("<div><p>Premier</p></div><div><p><strong>Second</strong></p></div>");
        expect(copied.html).not.toMatch(/<ol|<li|class=|style=/);
    });

    it("keeps a part of a draft block as a paragraph", () => {
        const list = timeline(
            html(
                '<div class="mx_EventTile_pre_container mx_EventTile_draft"><pre><code>un\ndeux\ntrois</code></pre></div>',
            ),
        );
        const text = list.querySelector("code")!.firstChild!;
        expect(selectionToCopy(select(text, 3, text, 13))).toEqual({
            text: "deux\ntrois",
            html: "<p>deux<br>trois</p>",
        });
    });
});

describe("clipboardHtml", () => {
    it("declares the encoding and adds no font, size or colour", () => {
        expect(clipboardHtml("<p>Bien à toi</p>")).toBe('<meta charset="utf-8"><p>Bien à toi</p>');
    });
});

describe("copyRichText", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("puts the text and its HTML on the clipboard", async () => {
        const write = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
        vi.stubGlobal(
            "ClipboardItem",
            class {
                public constructor(public readonly items: Record<string, Blob>) {}
            },
        );
        expect(await copyRichText({ text: "Bonjour", html: "<p>Bonjour</p>" })).toBe(true);
        const [item] = write.mock.calls[0][0];
        expect(Object.keys(item.items)).toEqual(["text/plain", "text/html"]);
        expect(await item.items["text/html"].text()).toBe(clipboardHtml("<p>Bonjour</p>"));
    });

    it("falls back to the plain text when the browser refuses HTML", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { write: vi.fn().mockRejectedValue(new Error("no")), writeText } });
        vi.stubGlobal("ClipboardItem", class {});
        expect(await copyRichText({ text: "Bonjour", html: "<p>Bonjour</p>" })).toBe(true);
        expect(writeText).toHaveBeenCalledWith("Bonjour");
    });
});

describe("onCopy", () => {
    function copyEvent(): { event: ClipboardEvent; setData: ReturnType<typeof vi.fn> } {
        const setData = vi.fn();
        const event = new Event("copy", { cancelable: true }) as ClipboardEvent;
        Object.defineProperty(event, "clipboardData", { value: { setData } });
        return { event, setData };
    }

    it("puts only plain text on the clipboard when copying from the messages", () => {
        const list = timeline(html("<ol><li>Relancer Marc</li><li>Envoyer le devis</li></ol>"));
        selectAll(bodyOf(list));
        const { event, setData } = copyEvent();
        onCopy(event);
        expect(setData).toHaveBeenCalledTimes(2);
        expect(setData).toHaveBeenCalledWith("text/plain", "1. Relancer Marc\n2. Envoyer le devis");
        expect(setData).toHaveBeenCalledWith(
            "text/html",
            clipboardHtml("<ol><li>Relancer Marc</li><li>Envoyer le devis</li></ol>"),
        );
        expect(event.defaultPrevented).toBe(true);
    });

    it("lets the browser copy anything else", () => {
        const field = document.createElement("p");
        field.textContent = "ailleurs";
        document.body.appendChild(field);
        selectAll(field);
        const { event, setData } = copyEvent();
        onCopy(event);
        expect(setData).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });
});
