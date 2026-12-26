/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type makeFetchTransport } from "@sentry/browser";

/*
 * Leveragers: the last thing between the page and Sentry. Everything the page sends (errors, console lines, timings,
 * replays) goes through `scrubbingTransport`, which takes out what opens an account: tokens, passwords, sign-in codes
 * and links, recovery keys, API keys. What describes a person (names, emails, message text) stays, on purpose. The
 * screens that show a secret are not recorded at all (`secretScreens.ts`): this is the net under them.
 */

type TransportOptions = Parameters<typeof makeFetchTransport>[0];
export type Transport = ReturnType<typeof makeFetchTransport>;
export type Envelope = Parameters<Transport["send"]>[0];

/** What stands where a secret was. */
export const HIDDEN = "[secret]";

/** Names that always mean a secret, even glued to their neighbours. */
const PASSWORD_NAMES = [
    "(?:new[_-]?|db[_-]?|current[_-]?)?(?:password|passwd|pwd|passphrase|passcode)",
    "codes? secrets?",
    "mots? de passe",
    "mdp",
    "x?[_-]?api[_-]?key",
].join("|");

/** Names that always mean a secret, as words of their own. */
const KEY_NAMES = [
    "(?:mx_)?(?:access|refresh|id|login|scalar|auth|openid|csrf|session)[_-]?token",
    "(?:client|shared)[_-]?secret",
    "(?:mx_)?(?:recovery|private|pickle|secret|backup|encryption|decryption)[_-]?key",
    "cl(?:é|e|ef) (?:de récupération|secrète|privée|api|d'api)",
    "encoded[_-]?private[_-]?key",
    "one[_-]?time[_-]?(?:code|password)",
    "otp",
].join("|");

/** Names of a field or a parameter whose value opens an account. */
const SECRET_NAMES = `${PASSWORD_NAMES}|${KEY_NAMES}|secret`;

/** Names of ordinary things too: what follows is hidden only when nobody could have made it up. */
const OPAQUE_NAMES = "secrets?|tokens?|jetons?|keys?|cl[ée]s?";
/** The same, for a sign-in code: it may be a plain number. */
const CODE_NAMES =
    "codes?(?: de (?:vérification|connexion|sécurité|confirmation))?|(?:sign-in|verification|security) codes?";

/** The same, for names too ordinary outside of an address. */
const ADDRESS_NAMES = "code|state|token|key|sig|signature|ticket|sid|nonce|session|user_code|device_code|jwt|auth";

/** Characters of base58, which recovery keys are written in. */
const B58 = "[1-9A-HJ-NP-Za-km-z]";

/** What stands between a name and its value: quotes, Markdown, a colon, "est". */
const BETWEEN = "[\\\\\"'`*_]{0,4}\\s{0,3}(?:[:=]|est(?!\\p{L})|is(?!\\p{L}))?[\\s\\\\\"'`*_«:=]{0,6}";

/**
 * A name, then a value that may be a secret: `$1` what comes before the value, `$2` or `$3` a name that always means one,
 * `$4` the name of a sign-in code, `$5` the value.
 * The room list shows the texts of a message without spaces between them: `$2` counts glued to its neighbours.
 */
const named = (between: string): RegExp =>
    new RegExp(
        `((?:(${PASSWORD_NAMES})` +
            `|(?<![\\p{L}\\p{N}])(?:(${KEY_NAMES}|(?:bearer|basic)(?=\\s))|(${CODE_NAMES})|${OPAQUE_NAMES})(?![\\p{L}\\p{N}]))${between})` +
            `([^\\s"'\\\\\`,;<>\\])}|.:/?&=][^\\s"'\\\\\`,;<>]{3,199})`,
        "giu",
    );
/** The same after a few words, as people write: "Mot de passe Axonaut : …", "le code pour le portail est …". */
const FAR = "(?![\\p{L}\\p{N}])[^\\n:=\"\\[\\]<>]{1,90}?(?:[:=]|\\s(?:(?:c['’])?est|is)\\s)[\\s\\\\\"'`*_«:=]{0,6}";
const NAMED = [named(BETWEEN), named(FAR)];
/** The name of a room, an event or a person, which the console often prints after "key". */
const MATRIX_NAME = /^(?:[!$][\w-]{43}|[!$@][\w.=/+-]+:[\w-]+(?:\.[\w-]+)+)/;
/** The rest of a longer value. */
const VALUE = /[^\s"'\\`,;<>]*/y;

/** Whether a word after a name of `SECRET_NAMES` is a secret, not the rest of a sentence ("mot de passe oublié"). */
function looksLikePassword(word: string): boolean {
    if (word.includes(HIDDEN)) return true;
    const value = word.replace(/[.,;:!?)\]}»*_]+$/u, "");
    // A code of a few figures, or a word nobody would say.
    if (/^\d{4,}$/.test(value)) return true;
    return (
        value.length >= 6 && ((/\d/.test(value) && /\p{L}/u.test(value)) || /[!@#$%^&*+=~]|\p{Ll}\p{Lu}/u.test(value))
    );
}

/** Whether a word after a name of `OPAQUE_NAMES` was drawn at random: letters and digits mixed. */
function looksDrawn(word: string): boolean {
    if (word.includes("://")) return false;
    const value = word.replace(/[.,;:!?)\]}»*_]+$/u, "");
    const changes = value.match(/\d(?=\p{L})|\p{L}(?=\d)/gu)?.length ?? 0;
    return (value.length >= 10 && changes >= 3) || (value.length >= 24 && changes >= 1);
}

const SIGN_IN_CODE = /^\d{6,8}(?!\d)/;

/**
 * The values their name has given away on this page, to hide them where they come back without it: the label of a button,
 * the preview of a message. The last 100, in memory only.
 */
const givenAway = new Set<string>();
/** The same, the longest first: a password being typed is there with its beginnings. */
let longestFirst: string[] = [];

function remember(value: string): void {
    // A short number or a plain word would be hidden in every text of the page.
    if (
        givenAway.has(value) ||
        value.length < 8 ||
        !/\d/.test(value) ||
        !/\p{L}/u.test(value) ||
        value.includes(HIDDEN)
    )
        return;
    givenAway.add(value);
    if (givenAway.size > 100) givenAway.delete(givenAway.values().next().value!);
    longestFirst = [...givenAway].sort((a, b) => b.length - a.length);
}

/** `text` without the secrets that a name gives away, the name being in it or at the end of what comes `before`. */
function hideNamed(text: string, before = ""): string {
    return NAMED.reduce((out, pattern) => hideNamedBy(pattern, out, before), text);
}

function hideNamedBy(pattern: RegExp, text: string, before: string): string {
    const start = before ? before.length + 1 : 0;
    const whole = before ? `${before} ${text}` : text;
    const names = new RegExp(pattern);
    let out = "";
    let done = start;
    for (let match = names.exec(whole); match; match = names.exec(whole)) {
        const { index, 1: name, 4: code, 5: value } = match;
        const at = index + name.length;
        // The value may hold the next name, when their texts are glued together.
        names.lastIndex = at;
        // Before `done`: a name inside a value already hidden, whose own value may go further.
        if (at < start || at + value.length <= done || (!match[2] && !match[3] && MATRIX_NAME.test(value))) continue;
        // "Mot de passe oublié, code postal : 75001": figures after another clause are about something else.
        if (/^\d+\D?$/.test(value) && !/[\s-]/.test(code ?? "") && /[,.;!?]\s/.test(name)) {
            names.lastIndex = index + 1;
            continue;
        }
        if (
            !(match[2] || match[3] ? looksLikePassword(value) : looksDrawn(value) || (code && SIGN_IN_CODE.test(value)))
        ) {
            // The next name may stand between this one and the value.
            names.lastIndex = index + 1;
            continue;
        }
        // "Mot de passeLune2025!", not the "PasswordLogin" of a class.
        if (/[\p{L}\p{N}]$/u.test(name) && !/^[\p{Lu}\d][^\d]*\d.*[^\p{L}\p{N}_-]/u.test(value)) continue;
        VALUE.lastIndex = at;
        const found = VALUE.exec(whole)![0];
        // The full stop of the sentence is not hidden; another sign may belong to the password.
        const end = at + found.length - (found.endsWith(".") ? 1 : 0);
        if (at >= done) out += whole.slice(done, at) + HIDDEN;
        done = end;
        remember(whole.slice(at, end));
    }
    return out + whole.slice(done);
}

/** The end of a text, on one line. */
const endOf = (text: string): string => text.trimEnd().slice(-160).replace(/\s+/g, " ").trim();

/** The first word of a text, the only one a name drawn before that text can be about. */
const FIRST_WORD = /^[\s\\"'`*_«:=]*(?:(?:est|is)\s+)?([^\s"'\\`,;<>]{4,})/iu;

/**
 * The end of what the page shows before `node`, enough for a name, without the blank texts between two blocks nor the
 * line numbers of a block of code.
 */
function shownBefore(node: Node): string {
    const texts = document.createTreeWalker(node.getRootNode(), NodeFilter.SHOW_TEXT);
    texts.currentNode = node;
    let shown = "";
    for (let i = 0; i < 100 && shown.length < 160 && texts.previousNode(); i++) {
        const text = texts.currentNode.textContent!;
        if (!/^[\d\s]*$/.test(text)) shown = `${endOf(text)} ${shown}`.trim();
    }
    return shown;
}

/**
 * The text of an element as a replay may show it: the same, unless it is a password or a key whose name is drawn just
 * before, in another text (`<strong>Password:</strong> …`), which nothing says once recorded. Called for each text of
 * the page while it is recorded.
 */
export function hideNamedSecret(text: string, parent?: Element | null): string {
    // The recorder gives the element without documenting it. If it stops, a name before the text would go unseen: hide
    // every text, which nobody can miss in a replay.
    if (parent === undefined) return HIDDEN;
    const word = FIRST_WORD.exec(text)?.[1];
    if (!parent || !word || !(looksLikePassword(word) || looksDrawn(word))) return text;
    for (const node of parent.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || node.textContent !== text) continue;
        const hidden = hideNamed(text, shownBefore(node) + (parent.closest("td, dd") ? " :" : ""));
        if (hidden !== text) return hidden;
    }
    return text;
}

/** Each rule keeps its groups `$1` and `$2` and hides the rest. */
const RULES: readonly RegExp[] = [
    // ?loginToken=…, #code=…&state=…, and the same inside an encoded address (%3FloginToken%3D…).
    new RegExp(`((?:^|[?&#;]|%3F|%26|%23)(?:${SECRET_NAMES}|${ADDRESS_NAMES})(?:=|%3D))()[^\\s"'<>&#]{4,}`, "giu"),
    // A quoted value: {"access_token":"…"}, printed once or twice (escaped quotes).
    new RegExp(
        `((?<![\\p{L}\\p{N}])(?:${SECRET_NAMES})\\\\*["']?\\s{0,3}[:=]\\s{0,3}(\\\\*["']))(?:(?!\\2)(?:\\\\.|.)){1,2000}`,
        "giu",
    ),
    /(:\/\/[^\s/:@"'<>]{1,200}:)()[^\s/@"'<>]{1,200}(?=@)/g,
    // A sign-in code as Claude gives it (<code>#<state>), then a one-time link (https://…/page#<token>).
    /(?<![\w./~+%=-])()()[\w.~+%=-]{20,}#[\w.~+%=-]{20,}/g,
    /((?:\/|%2F)[\w.-]{0,200}(?:#|%23))()[\w-]{24,}(?![\w/-])/gi,
    // Recovery keys: twelve groups of four, whatever separates them, from the fifth group typed on.
    new RegExp(
        `(?<!${B58})()()Es${B58}{2}(?:[\\s\\u00a0\\u200b-\\u200d\\u2060\\ufeff]*${B58}{4}){4,11}(?!${B58})`,
        "g",
    ),
    // The same without its beginning, being erased from the start: eight groups of four, one digit at least.
    new RegExp(`(?<!${B58})()()(?=[^\\n]{0,60}\\d)${B58}{1,4}(?:[ \\u00a0]${B58}{4}){7,11}(?!${B58})`, "g"),
    // Exported keys and private keys.
    /()()-----BEGIN [A-Z0-9 ]{0,40}(?:PRIVATE KEY|MEGOLM SESSION DATA)-----[\s\S]*?(?:-----END [A-Z0-9 ]{1,60}-----|$)/g,
    // Keys that say what they are.
    /(\b)()(?:sk-(?:ant-|proj-)?[\w-]{16,}|(?:gh[pousr]_|github_pat_|glpat-|(?:sk|rk)_live_|whsec_|ntn_|npm_|hf_|xox[a-z]-|xapp-|AIza|ya29\.)[\w-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{12,16}|sy[tr]_\w{10,}|m[ac]t_\w{10,}|eyJ[\w-]{10,}\.[\w-]{4,}\.[\w-]{8,})/g,
    /(https:\/\/hooks\.slack\.com\/services\/)()[\w/-]{10,}/g,
    // A link that connects an account to an agent.
    /(connect\.composio\.dev\/link\/)()[\w-]{6,}/g,
];

/** An image or a font written in the page: long, and nothing to read in it. */
const DATA_ADDRESS = /^data:[\w.+-]+\/[\w.+-]+;base64,/;

/** Names of the fields hidden whole, whatever their value. */
const SECRET_FIELD = new RegExp(`^(?:${SECRET_NAMES}|authorization|(?:set-)?cookies?)$`, "iu");

/**
 * `text` without the secrets it holds. `liveSecrets`: those of the session, which nothing in their form gives away
 * (an access token may look like a plain word).
 */
export function scrubText(text: string, liveSecrets: readonly string[] = []): string {
    if (DATA_ADDRESS.test(text)) return text;
    let out = text;
    for (const secret of liveSecrets) out = out.replaceAll(secret, HIDDEN);
    for (const rule of RULES) out = out.replace(rule, `$1$2${HIDDEN}`);
    out = hideNamed(out);
    for (const secret of longestFirst) out = out.replaceAll(secret, HIDDEN);
    return out;
}

/** The styles of the page, copied in every recording: large, and never a secret. */
const STYLES = new Set(["_cssText", "class", "style"]);

/** A copy of `value` without the secrets it holds, in its texts and in its fields. */
export function scrubValue(value: unknown, liveSecrets: readonly string[] = []): unknown {
    if (typeof value === "string") return scrubText(value, liveSecrets);
    if (Array.isArray(value)) {
        return value.map((item, i) => {
            // The words of a console line come one by one: `console.log("password", …)`.
            const before: unknown = value[i - 1];
            const clean = scrubValue(item, liveSecrets);
            return typeof clean === "string" && typeof before === "string" ? hideNamed(clean, endOf(before)) : clean;
        });
    }
    if (typeof value !== "object" || value === null || "isStyle" in value) return value;
    return Object.fromEntries(
        Object.entries(value).map(([name, field]) => {
            if (field === null || field === undefined || STYLES.has(name)) return [name, field];
            return [name, SECRET_FIELD.test(name) ? HIDDEN : scrubValue(field, liveSecrets)];
        }),
    );
}

/** The recording of a replay: a line for its header, then its events, which the replay leaves readable for us. */
async function scrubRecording(recording: string, liveSecrets: readonly string[]): Promise<string | Uint8Array> {
    const end = recording.indexOf("\n") + 1;
    const events = JSON.stringify(scrubValue(JSON.parse(recording.slice(end)), liveSecrets));
    if (typeof CompressionStream === "undefined") return recording.slice(0, end) + events;
    const compressed = await new Response(
        new Blob([events]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer();
    return new Uint8Array(await new Blob([recording.slice(0, end), compressed]).arrayBuffer());
}

type Item = [{ type: string; length?: number }, unknown];

/** The same item without its secrets, or nothing when it cannot be read: what is not read does not leave. */
async function scrubItem([header, payload]: Item, liveSecrets: readonly string[]): Promise<Item | undefined> {
    if (header.type === "replay_recording") {
        if (typeof payload !== "string") return undefined;
        const recording = await scrubRecording(payload, liveSecrets);
        const length = typeof recording === "string" ? new TextEncoder().encode(recording).length : recording.length;
        return [{ ...header, length }, recording];
    }
    if (typeof payload !== "object" || payload === null || ArrayBuffer.isView(payload)) return undefined;
    // Through JSON first, as it will be sent: a `toJSON` could write a secret after us.
    return [header, scrubValue(JSON.parse(JSON.stringify(payload)), liveSecrets)];
}

type Header = { dsn?: string; trace?: { public_key?: string } };

/**
 * The first line of an envelope. The key of the Sentry project stays there even when somebody wrote it in a message,
 * where it is taken for a secret: it is public, and nothing would arrive any more without it.
 */
function scrubHeader(header: Header, liveSecrets: readonly string[]): Header {
    const clean = scrubValue(header, liveSecrets) as Header;
    if (header.dsn) clean.dsn = header.dsn;
    if (header.trace) clean.trace = { ...clean.trace, public_key: header.trace.public_key };
    return clean;
}

/**
 * A Sentry transport that sends nothing before taking the secrets out of it. `liveSecrets` is read at each send: the
 * tokens of the session change while the page is open. Never throws: what fails is not sent, and nobody is told.
 */
export function scrubbingTransport(
    liveSecrets: () => readonly string[],
    makeTransport: (options: TransportOptions) => Transport,
): (options: TransportOptions) => Transport {
    return (options) => {
        const transport = makeTransport(options);
        return {
            flush: (timeout) => transport.flush(timeout),
            send: async (envelope) => {
                try {
                    const secrets = liveSecrets();
                    const [header, items] = envelope as unknown as [Header, Item[]];
                    const scrubbed = await Promise.all(items.map((item) => scrubItem(item, secrets)));
                    const kept = scrubbed.filter((item) => item !== undefined);
                    if (kept.length === 0) return {};
                    return await transport.send([scrubHeader(header, secrets), kept] as unknown as Envelope);
                } catch {
                    return {};
                }
            },
        };
    };
}
