/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MESSAGES, signInPageHtml, wireSignInForm } from "./signInScreen";
import { findServer, PRO_SERVER, readLastEmail, rememberEmail } from "./frontDoor";

vi.mock("./frontDoor", async (importOriginal) => {
    const original = await importOriginal<typeof import("./frontDoor")>();
    return { ...original, findServer: vi.fn() };
});

const FRONT_DOOR = "https://front.example";
const BASE = "https://agents.example/";

describe("signInPageHtml", () => {
    const html = signInPageHtml(BASE);

    it("is the chat page, without its script", () => {
        expect(html).toContain('<html lang="fr">');
        expect(html).toContain('<h2 id="title">Connexion</h2>');
        expect(html).toContain('<span id="email-label">E-mail</span>');
        expect(html).toContain('placeholder="prenom.nom@entreprise.com"');
        expect(html).toContain(">Continuer</button>");
        expect(html).toContain("Connexion chiffrée et sécurisée");
        expect(html).not.toContain("<script");
    });

    it("takes every font from this site, none from the chat server", () => {
        const urls = [...html.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
        expect(urls).toHaveLength(18);
        for (const url of urls) {
            expect(url.startsWith(BASE)).toBe(true);
            expect(url).not.toContain("/_leveragers/");
        }
    });
});

describe("wireSignInForm", () => {
    let startSignIn: ReturnType<typeof vi.fn>;

    const field = (): HTMLInputElement => document.getElementById("email") as HTMLInputElement;
    const button = (): HTMLButtonElement => document.getElementById("submit") as HTMLButtonElement;
    const errorText = (): string | null => {
        const error = document.getElementById("error")!;
        return error.hidden ? null : error.textContent;
    };

    function show(): void {
        const page = new DOMParser().parseFromString(signInPageHtml(BASE), "text/html");
        document.body.innerHTML = page.body.innerHTML;
        wireSignInForm(document, FRONT_DOOR, startSignIn as never);
    }

    async function submit(value: string): Promise<void> {
        field().value = value;
        const form = document.getElementById("login") as HTMLFormElement;
        form.dispatchEvent(new Event("submit", { cancelable: true }));
        // The mocked lookups resolve at once: one turn of the event loop settles the submit.
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    beforeEach(() => {
        startSignIn = vi.fn().mockResolvedValue(true);
    });

    afterEach(() => {
        // eslint-disable-next-line unicorn/no-document-cookie -- the cookie under test
        document.cookie = "lvg_last_email=; Max-Age=0; Path=/";
        vi.mocked(findServer).mockReset();
        document.body.innerHTML = "";
    });

    it("starts at rest like the chat page: field focused, button « Continuer », no message", () => {
        show();
        expect(document.activeElement).toBe(field());
        expect(field().value).toBe("");
        expect(button().textContent).toBe("Continuer");
        expect(button().disabled).toBe(false);
        expect(errorText()).toBeNull();
    });

    it("pre-fills the last input", () => {
        rememberEmail("jo@acme.example");
        show();
        expect(field().value).toBe("jo@acme.example");
    });

    it("asks for the field when it is empty, without looking anything up", async () => {
        show();
        await submit("   ");
        expect(errorText()).toBe(MESSAGES.empty);
        expect(findServer).not.toHaveBeenCalled();
        expect(button().disabled).toBe(false);
    });

    it("starts the sign-in on the server found, with the trimmed email, busy like the chat page", async () => {
        vi.mocked(findServer).mockResolvedValue({ server: "acme.leveragers.com" });
        show();
        await submit("  jo@acme.example ");
        expect(findServer).toHaveBeenCalledWith("jo@acme.example", FRONT_DOOR);
        expect(startSignIn).toHaveBeenCalledWith("acme.leveragers.com", "jo@acme.example");
        expect(readLastEmail()).toBe("jo@acme.example");
        expect(errorText()).toBeNull();
        expect(button().disabled).toBe(true);
        expect(button().classList.contains("busy")).toBe(true);
        expect(button().textContent).toBe("Connexion…");
        expect(field().readOnly).toBe(true);
    });

    it("starts the sign-in on the pro server without a hint for a username, and remembers it", async () => {
        vi.mocked(findServer).mockResolvedValue({ server: PRO_SERVER });
        show();
        await submit(" apple-review ");
        expect(startSignIn).toHaveBeenCalledWith(PRO_SERVER, undefined);
        expect(readLastEmail()).toBe("apple-review");
    });

    it("shows the chat page's message for a malformed address", async () => {
        vi.mocked(findServer).mockResolvedValue({ error: "invalid_email" });
        show();
        await submit("jo@");
        expect(errorText()).toBe("Cette adresse e-mail n'est pas valide.");
        expect(startSignIn).not.toHaveBeenCalled();
        expect(readLastEmail()).toBe("");
        expect(button().disabled).toBe(false);
        expect(button().textContent).toBe("Continuer");
    });

    it("says to try again and keeps the email when the front door fails", async () => {
        vi.mocked(findServer).mockResolvedValue({ error: "front_door" });
        show();
        await submit("jo@acme.example");
        expect(errorText()).toBe("Connexion impossible pour le moment. Vérifiez votre connexion et réessayez.");
        expect(field().value).toBe("jo@acme.example");
        expect(field().readOnly).toBe(false);
        expect(button().disabled).toBe(false);
        expect(startSignIn).not.toHaveBeenCalled();
    });

    it("shows the chat page's message for too many attempts", async () => {
        vi.mocked(findServer).mockResolvedValue({ error: "rate_limited" });
        show();
        await submit("jo@acme.example");
        expect(errorText()).toBe("Trop de tentatives. Patientez quelques minutes puis réessayez.");
    });

    it("shows the chat page's message when the sign-in cannot start on the server", async () => {
        vi.mocked(findServer).mockResolvedValue({ server: "acme.leveragers.com" });
        startSignIn.mockRejectedValue(new Error("down"));
        show();
        await submit("jo@acme.example");
        expect(errorText()).toBe("Connexion impossible. Réessayez dans un instant.");
        expect(button().disabled).toBe(false);
    });
});
