/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Leveragers: a browser that blocks the site's storage (Brave with its shield on « block all cookies », or any
 * browser set to block all cookies) refuses every access to `localStorage`, and the app cannot run without it.
 * Before, the page stayed blank. Now we say what is happening and how to fix it, before any other code reads the
 * storage. Plain DOM (neither React nor the translations are loaded at this point), dressed like the install
 * screen (same stylesheet, brand panel and numbered steps).
 */

/** True when the site cannot read or write its own storage. */
export function isStorageBlocked(): boolean {
    try {
        const storage = window.localStorage;
        const key = "lvg_storage_probe";
        storage.setItem(key, "1");
        storage.removeItem(key);
        return false;
    } catch {
        return true;
    }
}

/** Brave exposes `navigator.brave` (its user agent is the same as Chrome's). */
export function isBrave(): boolean {
    return typeof (navigator as Navigator & { brave?: unknown }).brave === "object";
}

export type StorageBlockedLanguage = "fr" | "en";

export function storageBlockedLanguage(
    languages: readonly string[] = navigator.languages ?? [],
): StorageBlockedLanguage {
    const first = languages[0] ?? navigator.language ?? "";
    return first.toLowerCase().startsWith("fr") ? "fr" : "en";
}

interface Step {
    title: string;
    detail?: string;
}

interface Texts {
    heroTitle: string;
    encrypted: string;
    private: string;
    title: string;
    lead: string;
    steps: Step[];
    braveSteps: Step[];
    reload: string;
}

export const STORAGE_BLOCKED_TEXTS: Record<StorageBlockedLanguage, Texts> = {
    fr: {
        heroTitle: "Échangez avec vos agents IA en toute confiance",
        encrypted: "Messages chiffrés de bout en bout",
        private: "Vos données restent confidentielles",
        title: "Votre navigateur bloque ce site",
        lead: "L'application Agents garde votre session et vos réglages sur cet ordinateur. Votre navigateur l'en empêche : il bloque tous les cookies de ce site.",
        steps: [
            {
                title: "Autorisez les cookies pour %(host)s",
                detail: "Dans les réglages de confidentialité de votre navigateur.",
            },
            { title: "Rechargez la page" },
        ],
        braveSteps: [
            { title: "Cliquez sur l'icône du lion", detail: "À droite de la barre d'adresse." },
            { title: "Ne bloquez plus tous les cookies", detail: "Bloquer les cookies intersites suffit." },
            { title: "Rechargez la page" },
        ],
        reload: "Recharger la page",
    },
    en: {
        heroTitle: "Work with your AI agents with full confidence",
        encrypted: "End-to-end encrypted messages",
        private: "Your data stays confidential",
        title: "Your browser is blocking this site",
        lead: "The Agents app keeps your session and settings on this computer. Your browser prevents it: it blocks all cookies for this site.",
        steps: [
            { title: "Allow cookies for %(host)s", detail: "In your browser's privacy settings." },
            { title: "Reload the page" },
        ],
        braveSteps: [
            { title: "Click the lion icon", detail: "To the right of the address bar." },
            { title: "Stop blocking all cookies", detail: "Blocking cross-site cookies is enough." },
            { title: "Reload the page" },
        ],
        reload: "Reload the page",
    },
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** The Leveragers mark, as on the install screen. */
function mark(doc: Document): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "36");
    svg.setAttribute("height", "36");
    svg.setAttribute("viewBox", "0 0 28 28");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Leveragers");
    for (const [d, fill] of [
        [
            "M25.4887 0H2.51132C1.12436 0 0 1.12436 0 2.51132V25.4887C0 26.8756 1.12436 28 2.51132 28H25.4887C26.8756 28 28 26.8756 28 25.4887V2.51132C28 1.12436 26.8756 0 25.4887 0Z",
            "#2CF8E5",
        ],
        [
            "M10.6581 5.47342C11.1541 4.97743 12.0029 5.32902 12.0029 6.03093V20.4271C12.0029 21.1692 12.9333 21.4994 13.4017 20.9243L19.7955 13.0689C20.2639 12.4938 21.1943 12.8253 21.1943 13.5662V21.9866C21.1943 22.4223 20.8415 22.7752 20.4058 22.7752H7.35569C6.91998 22.7752 6.56714 22.4223 6.56714 21.9866V10.7849C6.56714 10.6041 6.62992 10.4283 6.74419 10.2876L10.6581 5.47342Z",
            "#0A082B",
        ],
        [
            "M19.2042 9.68116C20.4345 9.68116 21.4318 8.68386 21.4318 7.45362C21.4318 6.22338 20.4345 5.22607 19.2042 5.22607C17.974 5.22607 16.9767 6.22338 16.9767 7.45362C16.9767 8.68386 17.974 9.68116 19.2042 9.68116Z",
            "#0A082B",
        ],
    ]) {
        const path = doc.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", fill);
        svg.append(path);
    }
    return svg;
}

/** The install screen's shield and lock icons. */
function icon(doc: Document, paths: string[]): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, "svg");
    for (const [name, value] of Object.entries({
        "width": "16",
        "height": "16",
        "viewBox": "0 0 24 24",
        "fill": "none",
        "stroke": "currentColor",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
    })) {
        svg.setAttribute(name, value);
    }
    for (const d of paths) {
        const path = doc.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        svg.append(path);
    }
    return svg;
}

const SHIELD = [
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
    "m9 12 2 2 4-4",
];
const LOCK = ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z", "M7 11V7a5 5 0 0 1 10 0v4"];

function element<K extends keyof HTMLElementTagNameMap>(
    doc: Document,
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

/** Replaces the page with the explanation, in the install screen's look. */
export async function showStorageBlocked(doc: Document = document): Promise<void> {
    const texts = STORAGE_BLOCKED_TEXTS[storageBlockedLanguage()];
    const host = doc.location?.host || "agents.leveragers.com";

    try {
        const { installScreenCss } = await import(
            /* webpackChunkName: "leveragers-install-styles" */
            "./installScreenStyles"
        );
        const style = doc.createElement("style");
        style.textContent = installScreenCss;
        doc.head.append(style);
    } catch {
        // without the stylesheet the text still says what to do
    }

    const screen = element(doc, "div", "lvgInstall");
    screen.setAttribute("role", "alert");
    screen.setAttribute("aria-labelledby", "lvgI-title");

    const brand = element(doc, "aside", "lvgI-brand");
    const lockup = element(doc, "div", "lvgI-lockup");
    const names = element(doc, "div");
    names.append(element(doc, "p", "lvgI-name lvgI-display", "Agents"), element(doc, "p", "lvgI-by", "by Leveragers"));
    lockup.append(mark(doc), names);
    const pitch = element(doc, "div", "lvgI-pitch");
    pitch.append(element(doc, "h2", undefined, texts.heroTitle));
    const promises = element(doc, "ul");
    for (const [paths, text] of [
        [SHIELD, texts.encrypted],
        [LOCK, texts.private],
    ] as const) {
        const item = element(doc, "li");
        item.append(icon(doc, [...paths]), text);
        promises.append(item);
    }
    brand.append(lockup, pitch, promises);

    const content = element(doc, "section", "lvgI-content");
    const title = element(doc, "h1", undefined, texts.title);
    title.id = "lvgI-title";
    const steps = element(doc, "ol", "lvgI-steps");
    (isBrave() ? texts.braveSteps : texts.steps).forEach((step, index) => {
        const item = element(doc, "li");
        const body = element(doc, "div");
        body.append(element(doc, "strong", undefined, step.title.replace("%(host)s", host)));
        if (step.detail) body.append(element(doc, "span", "lvgI-d", step.detail));
        item.append(element(doc, "span", "lvgI-n", String(index + 1)), body);
        steps.append(item);
    });
    const actions = element(doc, "div", "lvgI-actions");
    const reload = element(doc, "button", "lvgI-btn lvgI-btn-primary", texts.reload);
    reload.type = "button";
    reload.addEventListener("click", () => doc.location.reload());
    actions.append(reload);
    content.append(title, element(doc, "p", "lvgI-lead", texts.lead), steps, actions);

    const main = element(doc, "main", "lvgI-main");
    main.append(content);
    screen.append(brand, main);

    doc.body.replaceChildren(screen);
    doc.body.style.removeProperty("height");
}
