/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Page « installez l'app mobile » (Leveragers), où l'app web envoie les téléphones.
 *
 * Aucun lien d'installation ni adresse de fichier dans ce dépôt public : la page renvoie à l'app mobile
 * que l'équipe Leveragers a transmise, et invite à nous contacter sinon.
 */

export type PageLanguage = "fr" | "en";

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
        intro1: "La ",
        intro_link: "version web",
        intro2: " ne fonctionne ",
        intro3: "pas",
        intro4: " sur téléphone : utilisez l'app mobile.",
        step1: "Ouvrez l'app mobile Agents",
        step1_body:
            "Celle que l'équipe Leveragers vous a transmise. Si ce n'est pas le cas, contactez-nous pour y avoir accès.",
        step2: "Connectez-vous dans l'app",
        step2_body: "Avec l'adresse e-mail associée à votre compte.",
    },
    en: {
        title: "Agents by Leveragers",
        intro1: "The ",
        intro_link: "web version",
        intro2: " does ",
        intro3: "not",
        intro4: " work on phones, please use the mobile app.",
        step1: "Open the Agents mobile app",
        step1_body: "The one the Leveragers team sent you. If you don't have it, contact us to get access.",
        step2: "Sign in in the app",
        step2_body: "With the email address linked to your account.",
    },
};
