/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type IContent } from "matrix-js-sdk/src/matrix";

/**
 * Leveragers: what the platform attaches to a message it posts in a conversation (an app someone shares, a key to
 * add, a usage limit…), next to `msgtype`, `body` and `formatted_body`, which keep the whole text for the apps that
 * do not draw the card. The wording lives here, in the person's language; the server only sends the facts.
 */
export const NOTICE_KEY = "com.leveragers.notice";

export type PlatformNotice = {
    /** In a room several people share, the Matrix id of the one the message is about; absent, it is the reader. */
    for?: string;
} & (
    | { kind: "app_shared"; by: string; app: string; title: string; description?: string; url: string }
    | { kind: "skill_shared"; by: string; title: string; url: string }
    | { kind: "key_request"; service: string; minutes?: number; url: string }
    | { kind: "connect_request"; service: string; minutes?: number; url: string }
    | { kind: "integration_broken"; service: string; account?: string; url: string }
    | { kind: "claude_login"; url: string }
    | { kind: "usage_limit"; resetsAt?: number; willResume: boolean }
    | { kind: "claude_restored" }
    | { kind: "usage_restored" }
    | { kind: "message_held"; reason: "limit" | "claude_login"; url?: string }
    | { kind: "message_unread" }
    | { kind: "message_failed" }
    | { kind: "secret"; title: string; value: string; expiresAt: number }
);

/**
 * A card looks like it comes from the platform: its button only ever leads to ours. Anyone can publish an app on
 * leveragers.app: only the card of a shared app leads there.
 */
const PLATFORM_DOMAINS = ["leveragers.com"];
const APP_DOMAINS = [...PLATFORM_DOMAINS, "leveragers.app"];

function trustedUrl(value: unknown, domains: string[]): string | null {
    // `new URL()` repairs a backslash or a space; the phone apps refuse them, and a message must look the same everywhere
    if (typeof value !== "string" || /[\\\s]/.test(value) || !URL.canParse(value)) return null;
    const { protocol, hostname, username, password } = new URL(value);
    if (protocol !== "https:" || username || password) return null;
    return domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`)) ? value : null;
}

const MAX_SECRET_TITLE = 120;
const MAX_SECRET_VALUE = 4096;

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim()) || undefined;
const positive = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
const wholeMinutes = (value: unknown): number | undefined => {
    const minutes = positive(value);
    return minutes && Math.ceil(minutes);
};

/** A moment a date can hold, in whole milliseconds. */
const moment = (value: unknown): number | undefined => {
    const time = positive(value);
    return time && new Date(time).getTime() === time ? time : undefined;
};

/** The facts of a platform message, or null when it has none, or not all of them: it then shows as its text. */
export function readPlatformNotice(content: IContent): PlatformNotice | null {
    const data = content[NOTICE_KEY];
    if (!data || typeof data !== "object") return null;
    const person = text(data.for);
    // Saying "you" to the wrong person is worse than showing the text
    if (data.for !== undefined && !person) return null;
    const notice = readFacts(data);
    return notice && { ...notice, for: person };
}

function readFacts(data: Record<string, unknown>): PlatformNotice | null {
    const by = text(data.by);
    const title = text(data.title);
    const service = text(data.service);
    const url = trustedUrl(data.url, data.kind === "app_shared" ? APP_DOMAINS : PLATFORM_DOMAINS);

    switch (data.kind) {
        case "app_shared":
            if (!by || !title || !url) return null;
            return {
                kind: data.kind,
                by,
                title,
                url,
                app: text(data.app) ?? title,
                description: text(data.description),
            };
        case "skill_shared":
            return by && title && url ? { kind: data.kind, by, title, url } : null;
        case "key_request":
        case "connect_request":
            return service && url ? { kind: data.kind, service, url, minutes: wholeMinutes(data.minutes) } : null;
        case "integration_broken":
            return service && url ? { kind: data.kind, service, url, account: text(data.account) } : null;
        case "claude_login":
            return url ? { kind: data.kind, url } : null;
        case "usage_limit":
            return { kind: data.kind, resetsAt: positive(data.resets_at), willResume: data.will_resume === true };
        case "message_held":
            if (data.reason !== "limit" && data.reason !== "claude_login") return null;
            if (data.url !== undefined && !url) return null;
            return { kind: data.kind, reason: data.reason, url: url ?? undefined };
        case "claude_restored":
        case "usage_restored":
        case "message_unread":
        case "message_failed":
            return { kind: data.kind };
        case "secret": {
            const { value } = data;
            const expiresAt = moment(data.expires_at);
            if (!title || title.length > MAX_SECRET_TITLE || !expiresAt) return null;
            // As it was sent: a space or a line break at either end is part of the secret
            if (typeof value !== "string" || !value || value.length > MAX_SECRET_VALUE) return null;
            return { kind: data.kind, title, value, expiresAt };
        }
        default:
            return null;
    }
}

/** What may leave the conversation (a forwarded message, an export): a secret stays behind, its text goes alone. */
export function withoutSecret(content: IContent): IContent {
    if (content[NOTICE_KEY]?.kind !== "secret") return content;
    const { [NOTICE_KEY]: _, ...rest } = content;
    return rest;
}

/** Same hues and same hash as the Applications page of Mission Control: an app keeps its colour everywhere. */
const HUES = [255, 285, 320, 350, 180, 210];

export function appHue(name: string): number {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
    return HUES[Math.abs(hash) % HUES.length];
}
