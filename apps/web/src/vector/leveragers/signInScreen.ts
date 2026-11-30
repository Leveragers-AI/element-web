/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Email screen (Leveragers): what a signed-out app shows instead of Element's welcome and sign-in
 * pages. It IS chat.leveragers.com's "email first" sign-in page (`signInPage.html`, markup and CSS
 * copied as is), drawn in a full-window iframe so that its CSS, fonts, zoom and media queries apply
 * exactly as on the server and none of Element's styles reach it. Only the submit differs: the
 * front door picks the chat server for the email (`frontDoor.ts`), then Element's own sign-in starts
 * on that server with the email as `login_hint`; a username (no "@") goes to the pro server without
 * a hint. Texts in French only, like that page.
 */

import pageHtml from "./signInPage.html?raw";
import interLatin from "../../../res/fonts/Leveragers/chat/inter-latin-bec94a4d.woff2";
import interLatinExt from "../../../res/fonts/Leveragers/chat/inter-latin-ext-367ba69a.woff2";
import monaSansLatin from "../../../res/fonts/Leveragers/chat/mona-sans-latin-066213a5.woff2";
import monaSansLatinExt from "../../../res/fonts/Leveragers/chat/mona-sans-latin-ext-97918769.woff2";
import soraLatin from "../../../res/fonts/Leveragers/chat/sora-latin-a3354b18.woff2";
import soraLatinExt from "../../../res/fonts/Leveragers/chat/sora-latin-ext-cc102732.woff2";
import { findServer, isUsername, readLastEmail, rememberEmail } from "./frontDoor";

/** Starts Element's sign-in on `server`, with `loginHint` if given; `false` when it could not start. */
export type StartSignIn = (server: string, loginHint?: string) => Promise<boolean>;

/**
 * The chat page's own texts (`MESSAGES` of login-email.html, password sign-in on), and ours where it
 * has no equivalent (it has no front door).
 */
export const MESSAGES = {
    empty: "Renseignez votre adresse e-mail professionnelle ou votre identifiant.",
    invalid: "Cette adresse e-mail n'est pas valide.",
    tooMany: "Trop de tentatives. Patientez quelques minutes puis réessayez.",
    failed: "Connexion impossible. Réessayez dans un instant.",
    frontDoor: "Connexion impossible pour le moment. Vérifiez votre connexion et réessayez.",
};

/** The button's texts on the chat page: at rest, and while the sign-in leaves. */
const CONTINUE = "Continuer";
const BUSY = "Connexion…";

/** The page's fonts (its fonts.css), by file name: the build's copies of the server's files. */
const FONT_URLS: Record<string, string> = {
    "inter-latin-bec94a4d": interLatin,
    "inter-latin-ext-367ba69a": interLatinExt,
    "mona-sans-latin-066213a5": monaSansLatin,
    "mona-sans-latin-ext-97918769": monaSansLatinExt,
    "sora-latin-a3354b18": soraLatin,
    "sora-latin-ext-cc102732": soraLatinExt,
};

/** The page, its font addresses (`/_leveragers/assets/fonts/<file>.woff2` on the server) on this site. */
export function signInPageHtml(base: string = document.baseURI): string {
    return pageHtml.replace(/\/_leveragers\/assets\/fonts\/([a-z0-9-]+)\.woff2/g, (match: string, name: string) =>
        FONT_URLS[name] ? new URL(FONT_URLS[name], base).href : match,
    );
}

/**
 * Gives the page's form its behaviour. `doc` holds the page's markup (`#login`, `#email`, `#submit`,
 * `#error`); the error and busy states are the chat page's (`showError`, `setBusy`).
 */
export function wireSignInForm(doc: Document, frontDoorUrl: string, startSignIn: StartSignIn): void {
    const form = doc.getElementById("login") as HTMLFormElement;
    const input = doc.getElementById("email") as HTMLInputElement;
    const submit = doc.getElementById("submit") as HTMLButtonElement;
    const error = doc.getElementById("error")!;
    let busy = false;

    const showError = (text: string | null): void => {
        error.textContent = text ?? "";
        error.hidden = !text;
    };
    const setBusy = (on: boolean): void => {
        busy = on;
        submit.disabled = on;
        submit.classList.toggle("busy", on);
        submit.textContent = on ? BUSY : CONTINUE;
        input.readOnly = on;
    };

    input.value = readLastEmail();
    setBusy(false);
    input.focus();
    // Back from the sign-in page, the browser may restore this page as it was left: busy.
    window.addEventListener("pageshow", (e) => {
        if (e.persisted) setBusy(false);
    });

    const run = async (typed: string): Promise<void> => {
        showError(null);
        setBusy(true);
        const found = await findServer(typed, frontDoorUrl);
        if ("error" in found) {
            if (found.error !== "invalid_email") rememberEmail(typed);
            if (found.error === "invalid_email") showError(MESSAGES.invalid);
            else if (found.error === "rate_limited") showError(MESSAGES.tooMany);
            else showError(MESSAGES.frontDoor);
            setBusy(false);
            return;
        }
        rememberEmail(typed);
        let started = false;
        try {
            started = await startSignIn(found.server, isUsername(typed) ? undefined : typed);
        } catch {
            started = false;
        }
        // On success the browser is leaving for the sign-in page: stay busy until it goes.
        if (!started) {
            showError(MESSAGES.failed);
            setBusy(false);
        }
    };

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (busy) return;
        const typed = input.value.trim();
        if (!typed) {
            showError(MESSAGES.empty);
            return;
        }
        void run(typed);
    });
}

const FRAME_CSS = `
.lvgSignIn{position:fixed;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;display:block;z-index:1999;background:#fff}
@media (prefers-color-scheme:dark){.lvgSignIn{background:#020617}}
`;

let shown = false;

/**
 * Shows the screen over the page, once (below the install screen). It stays until the browser
 * leaves for the sign-in page: a signed-out app has nothing else to show.
 */
export function renderSignInScreen(frontDoorUrl: string, startSignIn: StartSignIn): void {
    if (shown) return;
    shown = true;
    const style = document.createElement("style");
    style.textContent = FRAME_CSS;
    document.head.appendChild(style);
    const frame = document.createElement("iframe");
    frame.className = "lvgSignIn";
    frame.title = "Connexion";
    let wired: Document | null = null;
    // A browser may first report the frame's empty starting document: wire the page's own.
    frame.addEventListener("load", () => {
        const doc = frame.contentDocument;
        if (!doc || doc === wired || !doc.getElementById("login")) return;
        wired = doc;
        wireSignInForm(doc, frontDoorUrl, startSignIn);
    });
    frame.srcdoc = signInPageHtml();
    document.body.appendChild(frame);
}
