/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { inflateSync } from "node:zlib";

import {
    HIDDEN,
    hideNamedSecret,
    scrubbingTransport,
    scrubText,
    scrubValue,
    type Envelope,
    type Transport,
} from "./secretScrub";
import Markdown from "../../Markdown";

const TOKEN = "kJ8sPq2vXw7LmN4bTz9RcY6hDf3GaE1u";
const RECOVERY_KEY = "EsTR mwqJ JoXZ 8dKN F8hP 9tw6 V2fD 5nYq Sb7e Kc3G Lx4H uR9M";

// The filter remembers a value its name gave away: each case has its own, or an earlier one would make it pass.
let drawn = 1000;
const aPassword = (): string => `Soleil${++drawn}!x`;
const aKey = (): string => `Xk${++drawn}Q9aBc12dZ`;
/** A case of a table: the text with a value of its own, and that value. */
const named = (text: (value: string) => string, value: string): [string, string] => [text(value), value];

describe("scrubText", () => {
    it.each([
        ["loginToken of a sign-in address", `https://a.example/?loginToken=${TOKEN}#/room/!r:s`],
        ["code and state of a sign-in address", `https://a.example/?code=${TOKEN}&state=${TOKEN}`],
        ["code in a fragment", `https://a.example/#code=${TOKEN}&state=${TOKEN}`],
        ["query alone, as a span attribute", `?code=${TOKEN}`],
        ["query without its question mark", `state=${TOKEN}&code=${TOKEN}`],
        ["access token of a media address", `https://a.example/_matrix/media/v3/download/s/m?access_token=${TOKEN}`],
        ["an address inside an address", `https://a.example/?redirectUrl=https%3A%2F%2Fb%2F%3FloginToken%3D${TOKEN}`],
        ["one-time link with a token after #", `Ouvrir le formulaire : https://forms.example/saisie#${TOKEN}${TOKEN}`],
        ["one-time link with a token parameter", `https://forms.example/invite?token=${TOKEN}`],
        ["Authorization header", `Authorization: Bearer ${TOKEN}`],
        ["bearer alone", `fetch with Bearer ${TOKEN}`],
        ["basic", `authorization: Basic ${TOKEN}==`],
        ["object printed on a line", `{"access_token":"${TOKEN}","device_id":"ABC"}`],
        ["object printed twice", `{\\"refresh_token\\":\\"${TOKEN}\\"}`],
        ["field: value", `accessToken: ${TOKEN}`],
        ["a password in a sentence", `Le mot de passe : ${TOKEN}`],
        ["a password said in a sentence", `Le mot de passe est ${TOKEN} pour l'instant`],
        ["a password with an assignment", `DB_PASSWORD=${TOKEN}`],
        ["a token after its name", `Voici le token : ${TOKEN}`],
        ["a sign-in code pasted for an agent", `${TOKEN}#${TOKEN}`],
        ["a password with a quote in it", `{"password":"a\\"${TOKEN}"}`],
        ["a password in an address", `postgres://user:${TOKEN}@db.example/x`],
        ["an API key", `voici sk-ant-api03-${TOKEN}`],
        ["a GitHub key", `ghp_${TOKEN}${TOKEN}`],
        ["a JWT", `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3In0.${TOKEN}`],
        ["a private key", `-----BEGIN OPENSSH PRIVATE KEY-----\n${TOKEN}\n-----END OPENSSH PRIVATE KEY-----`],
    ])("hides %s", (_, text) => {
        const out = scrubText(text);
        expect(out).not.toContain(TOKEN);
        expect(out).toContain(HIDDEN);
    });

    it.each([
        ["with spaces", RECOVERY_KEY],
        ["glued", RECOVERY_KEY.replaceAll(" ", "")],
        ["on two lines", RECOVERY_KEY.replace(" V2fD", "\nV2fD")],
        ["still being typed", RECOVERY_KEY.slice(0, 34)],
        ["being erased from its beginning", RECOVERY_KEY.slice(7)],
    ])("hides a recovery key %s", (_, key) => {
        const out = scrubText(`ma clé ${key} voilà`);
        expect(out).toBe(`ma clé ${HIDDEN} voilà`);
    });

    // The answers of an agent, and what people type: French names, Markdown, no punctuation.
    it.each([
        named((v) => `Mot de passe : ${v}`, aPassword()),
        named((v) => `**Mot de passe :** ${v}`, aPassword()),
        named((v) => `mot de passe ${v}`, aPassword()),
        named((v) => `MDP=${v}`, aPassword()),
        ["Le mot de passe est 482913", "482913"],
        named((v) => `Clé : ${v}`, aKey()),
        named((v) => `ton jeton : \`${v}\``, aKey()),
        named((v) => `api_key: \`${v}\``, aKey()),
        named((v) => `data: {"access_token":"${v}"}`, aKey()),
        ['password: "abcDEF#key=zzz9 tail99"', "abcDEF"],
        ['password: "abcDEF#key=zzz9 tail99"', "tail99"],
        ["password: abcDEF#key=zzz9", "abcDEF"],
        [`!login ${TOKEN}#${TOKEN}${TOKEN}`, TOKEN],
        [`code: ${TOKEN}#${TOKEN}`, TOKEN],
        [`/saisie#${TOKEN}${TOKEN}`, TOKEN],
        [`%2Fsaisie%23${TOKEN}${TOKEN}`, TOKEN],
    ])("hides the value in: %s", (text, secret) => {
        const out = scrubText(text);
        expect(out).not.toContain(secret);
        expect(out).toContain(HIDDEN);
    });

    // The room list shows the start of a message with all its texts glued together.
    it("hides every value of a message glued in one line", () => {
        const preview = "Atlas: Mot de passe : Soleil2024!abcapi_key: Xk7Q9aBc12dZMot de passeLune2025!xyz";
        expect(scrubText(preview)).not.toMatch(/Soleil2024|Xk7Q9|Lune2025/);
        expect(scrubText(`password password: ${aPassword()}`)).toBe(`password password: ${HIDDEN}`);
    });

    // Ends within the time any test has.
    it("is never slow, even on a text made to slow it down", () => {
        for (const piece of ["mdp", "password:", "key: ", "aA1", " ", "/", "a#", "Es12 ", 'password\\"']) {
            expect(scrubText(piece.repeat(30_000))).toBeTypeOf("string");
            expect(scrubText(`password: ${piece.repeat(30_000)}`)).toBeTypeOf("string");
        }
    });

    it("hides a very long value to its end", () => {
        expect(scrubText(`mot de passe : ${"aB1".repeat(500)} fin`)).toBe(`mot de passe : ${HIDDEN} fin`);
    });

    // A name, a few words, then the sign.
    it.each([
        named((v) => `Mot de passe Axonaut : ${v}`, aPassword()),
        named((v) => `Mot de passe temporaire : ${v}`, aPassword()),
        named((v) => `Mot de passe du Wi-Fi : ${v}`, aPassword()),
        named((v) => `Le mot de passe de ton compte est ${v}`, aPassword()),
        named((v) => `Le mot de passe pour le portail, c'est ${v}`, aPassword()),
        named((v) => `Your password for the portal is ${v}`, aPassword()),
        named((v) => `Voici la clé API que tu dois coller dans les réglages : ${v}`, aKey()),
        named((v) => `Jeton à donner à l'équipe : ${v}`, aKey()),
        ["Votre code de connexion à Claude est : 482913", "482913"],
        named((v) => `Code secret : ${v}`, aPassword()),
        named((v) => `pwd: ${v}`, aPassword()),
        ["Mot de passe de la salle : 4829", "4829"],
        ["Mot de passe : 48291", "48291"],
        ["https://connect.composio.dev/link/lk_a1B2c3D4", "lk_a1B2c3D4"],
        // A sign of punctuation, or the dot of an address, between a full name and its figures.
        ["Votre code de connexion, valable 10 minutes, est 482913", "482913"],
        ["Code de connexion pour axonaut.com : 482913", "482913"],
        ["Voici ton code de vérification, à saisir sur la page : 482913", "482913"],
        ["Mot de passe pour app.axonaut.com : 739155", "739155"],
        // Written like the name of a person or of an event, but named as a secret.
        ["Mot de passe : @Soleil2024:x.fr", "Soleil2024"],
        ["api_key: $aB3daB3daB3daB3daB3daB3daB3daB3daB3daB3dxY9", "aB3daB3d"],
    ])("hides the value a few words after its name: %s", (text, secret) => {
        const out = scrubText(text);
        expect(out).not.toContain(secret);
        expect(out).toContain(HIDDEN);
    });

    it.each([
        "Le mot de passe a changé hier. Réunion à 14:30 avec l'équipe : tout va bien",
        "Pour le mot de passe, écris à Camille : elle répond vite",
        "La clé de la réussite est la régularité, disait-elle : 3 séances par semaine",
        "Mot de passe oublié : contactez le support avant 2027",
        "La clé du projet est prête, version 2.4.1 : à relire",
        "The key point of the meeting is budget: 12000 euros for 2027",
        "Your password is required. Next step: open the report",
        "Le code couleur de la charte est bleu : voir la page 12",
        "Le jeton de présence des administrateurs est fixé : 1200 euros",
        "Secret des affaires : clause 14, page 3",
    ])("leaves an ordinary sentence whole: %s", (text) => {
        expect(scrubText(text)).toBe(text);
    });

    it("does not read the images written in the page, which are long", () => {
        const image = "data:image/png;base64,iVBORmdpA1b2C3+d4/saisie";
        expect(scrubText(image)).toBe(image);
    });

    it("hides a short sign-in code", () => {
        expect(scrubText("Votre code de connexion est 482913.")).toBe(`Votre code de connexion est ${HIDDEN}.`);
    });

    it("hides the live secrets of the session, whatever their form", () => {
        expect(scrubText("before s3cr3t-of-server after", ["s3cr3t-of-server"])).toBe(`before ${HIDDEN} after`);
    });

    it.each([
        "Bonjour Camille Durand, camille.durand@example.com, le rapport est prêt",
        "https://agents.example/#/room/!AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg:chat.example/$event-id-0123456789",
        "Est-ce que cette note vous va ? Esta casa es muy bonita.",
        "Mot de passe oublié ? Le mot de passe est incorrect, le code postal est 75001",
        "Le mot de passe : demain, avec Camille. Secret : gardé",
        "Point clé : rapport-2026.pdf, le jeton est validé, code couleur : FAF8F4",
        "Clé de lecture : https://agents.example/rapport",
        "Chiffres clés : +12,5%/an, 1250000 clients. Chiffre clé : 1250000",
        "Mots-clés : Orion2026, devis, livraison-2026-12-24. Point clé : 2026-12-24",
        // What the app itself writes: classes, functions, addresses.
        "div.mx_BasicMessageComposer > div.mx_BasicMessageComposer_input",
        'input#mx_Field_2[type="password"][name="passwordField"]',
        "SecurityManager: getSecretStorageKey request for secret `org.matrix.msc3814`",
        "https://chat.example/_matrix/client/unstable/org.matrix.msc3814.v1/dehydrated_device",
        // The names of rooms, events and people in the console, whatever comes before them.
        "Sharing keys for room: !pUdtTlYtbrwdlg_CSf9GvWlg_MTixRKw9WKujBfQojk",
        "Missing key for event $Zk4T8aQe35dMpUdtTlYtbrwdlg_CSf9GvWlg_MTixRKw",
        "secret for: !AbC1dE2fG3:chat.example, key of @u-4f3a9c1b2d:chat.example",
        "PasswordLogin2024, un mot de passePartout, a basic setup for 2 people",
        "[400] M_BAD_JSON (https://chat.example/_matrix/client/v3/rooms/!r%3As/send/m.room.message/m123.4)",
        "curve25519:hvk5YQpRZqBBYzMuY8LxG4sJ2wQ0aFzq7n0b3cD4eFg",
    ])("leaves what is not a secret: %s", (text) => {
        expect(scrubText(text)).toBe(text);
    });
});

// Markdown draws a name and its value in two texts of the page: each one alone says nothing.
describe("hideNamedSecret", () => {
    /** Every text of the page, as a replay records it. */
    function recorded(html: string): string {
        document.body.innerHTML = `<div>${html}</div>`;
        const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let out = "";
        while (texts.nextNode())
            out += hideNamedSecret(texts.currentNode.textContent!, texts.currentNode.parentElement);
        return out;
    }

    it.each([
        ["bold name", "<p><strong>Password:</strong> Soleil2024!x et la suite</p>", " et la suite"],
        ["bold name, French", "<p><strong>Mot de passe</strong> : Soleil2024!x</p>", "Mot de passe"],
        ["inline code", "<p>api_key: <code>Xk7Q9aBc12dZ</code></p>", "api_key"],
        ["inline code, French", "<li>Jeton : <code>Xk7Q9aBc12dZ</code></li>", "Jeton"],
        ["a header", "<p>Authorization: Bearer <code>Xk7Q9aBc12dZ</code></p>", "Bearer"],
        ["two cells of a table", "<table><tr><td>Mot de passe</td><td>Soleil2024!x</td></tr></table>", "Mot"],
        ["a sign-in code", "<p>Code de connexion : <strong>482913</strong></p>", "Code"],
        ["a few words", "<p>Mot de passe Axonaut : <code>Soleil2024!x</code></p>", "Axonaut"],
        [
            "a sentence, then a block",
            "<p>Voici la clé API que tu dois coller dans les réglages :</p><pre><code>Xk7Q9aBc12dZ</code></pre>",
            "réglages",
        ],
        [
            "a block of code with its line numbers",
            '<p>Password:</p><pre><span class="mx_EventTile_lineNumbers"><span>1</span>\n<span>2</span></span><code>Soleil2024!x\n</code></pre>',
            "Password",
        ],
        ["a row of a table", "<table><tr><td>Mot de passe Axonaut</td><td>Soleil2024!x</td></tr></table>", "Axonaut"],
        ["a list of definitions", "<dl><dt>Mot de passe du Wi-Fi</dt><dd>Soleil2024!x</dd></dl>", "Wi-Fi"],
    ])("hides the value and only it: %s", (_, html, kept) => {
        const out = recorded(html);
        expect(out).toContain(HIDDEN);
        expect(out).toContain(kept);
        expect(out).not.toMatch(/Soleil2024|Xk7Q9|482913/);
    });

    // As messages are written: Element's own conversion leaves a line end between two blocks.
    it.each([
        ["a block of code", "Mot de passe :\n\n```\nTerre2028!abc\n```"],
        ["a second paragraph", "Mot de passe :\n\nTerre2028!abc"],
        ["a list under its name", "**Mot de passe**\n\n- Terre2028!abc"],
        ["a list in a list", "- Identifiant : camille\n- Clé API :\n    - `Xk7Q9aBc12dZ`"],
        ["a quotation", "Voici la clé :\n\n> Xk7Q9aBc12dZ"],
    ])("hides the value written in %s", (_, markdown) => {
        const html = new Markdown(markdown).toHTML();
        expect(html).toContain("\n");
        const out = recorded(html);
        expect(out).toContain(HIDDEN);
        expect(out).not.toMatch(/Terre2028|Xk7Q9/);
    });

    it("looks past the blank texts of a page, however many", () => {
        expect(recorded(`<p>Password:</p>${"\n   <span> \n </span>".repeat(8)}<p>Terre2028!abc</p>`)).not.toContain(
            "Terre",
        );
    });

    it("hides it everywhere once its name has given it away", () => {
        expect(scrubText("Copier Venus2027!abc")).toBe("Copier Venus2027!abc");
        recorded("<p>Password: <code>Venus2027!abc</code></p>");
        expect(scrubText("Copier Venus2027!abc")).toBe(`Copier ${HIDDEN}`);
        // Typed letter by letter: its beginnings are known too, the whole is hidden all the same.
        for (let end = 6; end <= 14; end++) scrubText(`mot de passe : ${"Saturne2028!xy".slice(0, end)}`);
        expect(scrubText("Copier Saturne2028!xy")).toBe(`Copier ${HIDDEN}`);
        // Too ordinary to be hidden in every text of the page.
        recorded("<p>Code de connexion : <code>739155</code></p><p>Password: <code>JavaScript</code></p>");
        expect(scrubText("salon 739155, en JavaScript")).toBe("salon 739155, en JavaScript");
    });

    // Without the element that holds it, a text says nothing of what comes before.
    it("hides everything when the library no longer gives the element", () => {
        expect(hideNamedSecret("Bonjour Camille")).toBe(HIDDEN);
        expect(hideNamedSecret("Bonjour Camille", null)).toBe("Bonjour Camille");
    });

    it("hides it when the name and the value are two texts of one element", () => {
        document.body.innerHTML = "<p></p>";
        const p = document.querySelector("p")!;
        p.append("Password: ", "Soleil2024!x");
        expect(hideNamedSecret("Password: ", p)).toBe("Password: ");
        expect(hideNamedSecret("Soleil2024!x", p)).toBe(HIDDEN);
    });

    it.each([
        "<p><strong>Mot de passe</strong> oublié ?</p>",
        "<p><strong>Password:</strong> à demander à Camille</p>",
        "<p><strong>Points clés :</strong> livraison jeudi, budget 2026</p>",
        "<p><strong>Chiffres clés :</strong></p>\n<ul><li>1250000 clients</li><li>+12,5%/an</li></ul>",
        "<p><strong>Orion</strong> Soleil2024!x</p>",
    ])("leaves what is not a secret: %s", (html) => {
        const out = recorded(html);
        expect(out).toBe(document.body.textContent);
    });
});

describe("scrubValue", () => {
    it("leaves the styles of the page as they are", () => {
        const style = { type: 3, isStyle: true, textContent: '[type="password"] { --mdp: aB1cD2eF3; }' };
        expect(scrubValue(style)).toEqual(style);
    });

    it("reads a line of the console in one piece, as it was written", () => {
        expect(scrubValue(["password", aPassword(), "ligne utile"])).toEqual(["password", HIDDEN, "ligne utile"]);
    });

    it("hides a secret field whatever its value, and keeps the rest", () => {
        const input = {
            user: { id: "@camille:chat.example", name: "Camille Durand", email: "camille@example.com" },
            breadcrumbs: [{ data: { arguments: [{ accessToken: "x", mx_pickle_key: "y", recovery_key: { a: 1 } }] } }],
            tags: { http_status: 429 },
        };
        expect(scrubValue(input)).toEqual({
            ...input,
            breadcrumbs: [
                { data: { arguments: [{ accessToken: HIDDEN, mx_pickle_key: HIDDEN, recovery_key: HIDDEN }] } },
            ],
        });
    });
});

describe("scrubbingTransport", () => {
    const send = vi.fn<Transport["send"]>().mockResolvedValue({ statusCode: 200 });
    const inner: Transport = { send, flush: vi.fn().mockResolvedValue(true) };
    const transport = scrubbingTransport(
        () => ["live-token-of-the-session"],
        () => inner,
    )({ url: "https://sentry.example/api/1/envelope/", recordDroppedEvent: vi.fn() });

    /** What a recording holds once received: its header line and its events. */
    function readRecording(payload: Uint8Array): { header: string; events: unknown } {
        const end = payload.indexOf(10);
        return {
            header: new TextDecoder().decode(payload.slice(0, end)),
            events: JSON.parse(inflateSync(payload.slice(end + 1)).toString()),
        };
    }

    it("scrubs an event, its envelope header included", async () => {
        const envelope = [
            { event_id: "a", trace: { transaction: `/?loginToken=${TOKEN}` } },
            [[{ type: "event" }, { message: "Bonjour live-token-of-the-session" }]],
        ] as unknown as Envelope;
        await transport.send(envelope);
        expect(send).toHaveBeenLastCalledWith([
            { event_id: "a", trace: { transaction: `/?loginToken=${HIDDEN}` } },
            [[{ type: "event" }, { message: `Bonjour ${HIDDEN}` }]],
        ]);
    });

    it("scrubs a recording, then compresses it, with its length", async () => {
        const events = [
            { type: 4, data: { href: `https://a.example/?loginToken=${TOKEN}` } },
            {
                type: 3,
                data: {
                    texts: [
                        { id: 1, value: "Bonjour Camille" },
                        { id: 2, value: RECOVERY_KEY },
                    ],
                },
            },
        ];
        const envelope = [
            { event_id: "a" },
            [[{ type: "replay_recording", length: 1 }, `{"segment_id":0}\n${JSON.stringify(events)}`]],
        ] as unknown as Envelope;
        await transport.send(envelope);
        const [header, payload] = send.mock.lastCall![0][1][0] as unknown as [{ length: number }, Uint8Array];
        expect(header.length).toBe(payload.length);
        expect(readRecording(payload)).toEqual({
            header: '{"segment_id":0}',
            events: [
                { type: 4, data: { href: `https://a.example/?loginToken=${HIDDEN}` } },
                {
                    type: 3,
                    data: {
                        texts: [
                            { id: 1, value: "Bonjour Camille" },
                            { id: 2, value: HIDDEN },
                        ],
                    },
                },
            ],
        });
    });

    it("drops what it cannot read: a file, a recording already compressed", async () => {
        send.mockClear();
        const envelope = [
            { event_id: "a" },
            [
                [{ type: "attachment", length: 3, filename: "x" }, "abc"],
                [{ type: "replay_recording", length: 2 }, new Uint8Array([1, 2])],
            ],
        ] as unknown as Envelope;
        await transport.send(envelope);
        expect(send).not.toHaveBeenCalled();
    });

    it("says nothing when it fails", async () => {
        send.mockClear();
        const loop: Record<string, unknown> = {};
        loop.self = loop;
        const envelope = [{ event_id: "a" }, [[{ type: "event" }, loop]]] as unknown as Envelope;
        await expect(transport.send(envelope)).resolves.toEqual({});
        expect(send).not.toHaveBeenCalled();
    });
});
