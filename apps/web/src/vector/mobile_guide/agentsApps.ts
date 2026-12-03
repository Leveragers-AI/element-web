/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Page « installez l'app mobile » (Leveragers), où l'app web envoie les téléphones.
 *
 * Les liens d'installation viennent du fichier que nos apps lisent déjà pour leurs mises à jour
 * (porte d'entrée login.leveragers.com) : la page suit le fichier, sans lien écrit en dur. Fichier
 * illisible, ou plateforme sans adresse https : « bientôt disponible » au lieu du bouton.
 */

/** The update file of the Agents apps, readable from https://agents.leveragers.com (CORS). */
export const APPS_FILE_URL = "https://login.leveragers.com/app/agents.json";

/** Past this, the file is taken as unreadable. */
export const APPS_FILE_TIMEOUT_MS = 8000;

export type Platform = "ios" | "android";
export const PLATFORMS: readonly Platform[] = ["ios", "android"];

/** Install link of each platform that has a valid one. */
export type AppLinks = Partial<Record<Platform, string>>;

export type PageLanguage = "fr" | "en";

function field(value: unknown, key: string): unknown {
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The platform's `update_url` from the update file, only when it is an https address. */
function updateUrl(file: unknown, platform: Platform): string | undefined {
    const url = field(field(file, platform), "update_url");
    if (typeof url !== "string") return undefined;
    try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" ? parsed.href : undefined;
    } catch {
        return undefined;
    }
}

/** The install links found in the update file (`{"v":1,"ios":{"update_url":…},"android":{…}}`). */
export function appLinks(file: unknown): AppLinks {
    const links: AppLinks = {};
    for (const platform of PLATFORMS) {
        const url = updateUrl(file, platform);
        if (url) links[platform] = url;
    }
    return links;
}

/** Reads the update file; any failure (network, CORS, status, timeout, content) gives no link. */
export async function fetchAppLinks(
    fetchImpl: typeof fetch = fetch,
    timeoutMs: number = APPS_FILE_TIMEOUT_MS,
): Promise<AppLinks> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchImpl(APPS_FILE_URL, { signal: controller.signal });
        if (!response.ok) return {};
        return appLinks(await response.json());
    } catch {
        return {};
    } finally {
        clearTimeout(timer);
    }
}

/** The visitor's platform first: Android for an Android user agent, the iPhone otherwise. */
export function platformOrder(userAgent: string): Platform[] {
    return /Android/.test(userAgent) ? ["android", "ios"] : ["ios", "android"];
}

/**
 * French or English, the first of the browser's languages that is one of them, English otherwise: what
 * the app's install screen shows too, its texts existing in these two languages only.
 */
export function pageLanguage(languages: readonly string[]): PageLanguage {
    for (const language of languages) {
        const base = language.toLowerCase().split("-")[0];
        if (base === "fr" || base === "en") return base;
    }
    return "en";
}

export const TEXTS: Record<PageLanguage, Record<string, string>> = {
    fr: {
        title: "Agents by Leveragers",
        header: "Rejoignez vos agents.",
        intro1: "Le ",
        intro_link: "site web",
        intro2: " ne fonctionne ",
        intro3: "pas",
        intro4: " sur téléphone : installez l'app.",
        step1: "Installez l'app Agents",
        step2: "Connectez-vous dans l'app",
        step2_body: "Avec votre adresse e-mail professionnelle.",
        ios: "Installer sur iPhone",
        android: "Installer sur Android",
        ios_soon: "iPhone : bientôt disponible.",
        android_soon: "Android : bientôt disponible.",
    },
    en: {
        title: "Agents by Leveragers",
        header: "Join your agents.",
        intro1: "The ",
        intro_link: "web app",
        intro2: " does ",
        intro3: "not",
        intro4: " work on phones, please install the app.",
        step1: "Install the Agents app",
        step2: "Sign in in the app",
        step2_body: "With your work email address.",
        ios: "Install on iPhone",
        android: "Install on Android",
        ios_soon: "iPhone: coming soon.",
        android_soon: "Android: coming soon.",
    },
};

/**
 * Fills the store links: a button per platform that has a link, the visitor's first; a « coming soon »
 * line for one without. Text only (`textContent`), and links from the file only when they are https.
 */
export function renderStoreLinks(
    container: HTMLElement,
    links: AppLinks,
    order: readonly Platform[],
    texts: Record<string, string>,
): void {
    container.replaceChildren();
    for (const platform of order) {
        const url = links[platform];
        if (url) {
            const button = document.createElement("a");
            button.className = "mx_Button";
            button.id = `${platform}_link`;
            button.href = url;
            button.target = "_blank";
            button.rel = "noopener noreferrer";
            button.textContent = texts[platform];
            container.append(button);
        } else {
            const soon = document.createElement("p");
            soon.className = "mx_ComingSoon";
            soon.id = `${platform}_soon`;
            soon.textContent = texts[`${platform}_soon`];
            container.append(soon);
        }
    }
}
