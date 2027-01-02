/*
Copyright 2027 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import { readQuotedMessage } from "./quotedMessage";

const read = (content: object, type = "m.room.message"): ReturnType<typeof readQuotedMessage> =>
    readQuotedMessage(new MatrixEvent({ type, content, event_id: "$e", sender: "@a:b.org", room_id: "!r:b.org" }));
const html = (source: string): object => ({
    msgtype: "m.text",
    body: "**source**",
    format: "org.matrix.custom.html",
    formatted_body: source,
});

describe("readQuotedMessage", () => {
    it.each([
        ["<h3>Title</h3><p>One <strong>two</strong></p><ul><li>a</li><li>b</li></ul>", "Title One two a b"],
        ["<table><tr><td>A</td><td>B</td></tr></table>", "A B"],
        ["<mx-reply><blockquote>older</blockquote></mx-reply>Answer<br>here", "Answer here"],
        ["The end is <span data-mx-spoiler>Bob did it</span>", "The end is •••"],
        ["<script>alert(1)</script><style>p{}</style>5 &lt; 6", "5 < 6"],
        ['Well done <img data-mx-emoticon alt=":tada:">', "Well done :tada:"],
    ])("puts %s on one line", (source, text) => {
        expect(read(html(source))).toEqual({ kind: "text", text });
    });

    it("reads a plain message without the quote older apps put in it", () => {
        expect(read({ msgtype: "m.text", body: "> <@a:b.org> older\n\nOne\n\n two" })?.text).toBe("One two");
        expect(read({ msgtype: "m.text", body: "x".repeat(5000) })?.text).toHaveLength(300);
    });

    it("says what an attachment is", () => {
        expect(read({ msgtype: "m.file", body: "Here it is", filename: "report.pdf" })).toEqual({
            kind: "file",
            text: "report.pdf",
        });
        expect(read({ msgtype: "m.image", body: "IMG_1.jpg" })).toEqual({ kind: "photo", text: "Photo" });
        expect(read({ msgtype: "m.image", body: "The plan", filename: "IMG_1.jpg" })?.text).toBe("The plan");
        const voice = { "msgtype": "m.audio", "body": "Voice message", "org.matrix.msc3245.voice": {} };
        expect(read({ ...voice, info: { duration: 42000 } })).toEqual({ kind: "voice", text: "Voice message, 0:42" });
        expect(read(voice)?.text).toBe("Voice message");
        expect(read({ msgtype: "m.audio", body: "song.mp3" })).toEqual({ kind: "file", text: "song.mp3" });
    });

    it("keeps one line before the message is decrypted", () => {
        expect(read({ algorithm: "m.megolm.v1.aes-sha2" }, "m.room.encrypted")).toEqual({ kind: "text", text: "…" });
    });

    it("leaves what it cannot say to Element's quote", () => {
        expect(read({ msgtype: "m.text" })).toBeNull();
        expect(read({ topic: "x" }, "m.room.topic")).toBeNull();
    });
});
