/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";

/** Leveragers: the platform cards' pictograms (Lucide outlines, and the app families of Mission Control). */
const ICONS = {
    skill: (
        <path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" />
    ),
    lock: (
        <>
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </>
    ),
    file: (
        <>
            <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
            <path d="M14 2v4a2 2 0 0 0 2 2h4M12 12v3M12 18h.01" />
        </>
    ),
    message: (
        <>
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <path d="M12 7v3M12 13h.01" />
        </>
    ),
    clock: (
        <>
            <circle cx="12" cy="12" r="10" />
            <path d="M12 6v6l4 2" />
        </>
    ),
};

/** One pictogram per family of app, guessed from its title, then its description. The order matters. */
const FAMILIES: Array<{ words: RegExp; shape: ReactNode }> = [
    {
        words: /tableau de bord|dashboard|kpi|objectif|statisti|usage|indicateur|mission control/,
        shape: (
            <>
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M7.5 16v-4M12 16V8M16.5 16v-6" />
            </>
        ),
    },
    {
        words: /courbe|tresorerie|prevision|vente|chiffre d.affaires|satisfaction|evolution/,
        shape: <path d="M3 20h18M4 16l5-6 4 3 7-8" />,
    },
    {
        words: /planning|agenda|calendrier|conge|reservation|rendez|horaire|semaine/,
        shape: (
            <>
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M3 10h18M8 3v4M16 3v4" />
            </>
        ),
    },
    {
        words: /lecture|livre|bibliotheque/,
        shape: (
            <path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
        ),
    },
    {
        words: /carte|tournee|itineraire|adresse|magasin|agence/,
        shape: (
            <>
                <path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z" />
                <circle cx="12" cy="9.5" r="2.5" />
            </>
        ),
    },
    {
        words: /formulaire|inscription|devis|questionnaire|demande|sondage|calculat/,
        shape: (
            <>
                <rect x="5" y="3" width="14" height="18" rx="3" />
                <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
            </>
        ),
    },
    {
        words: /recrutement|candidat|pipeline|ticket|onboarding|prospect|kanban|projet/,
        shape: (
            <>
                <rect x="3" y="4" width="5" height="16" rx="1.5" />
                <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
                <rect x="16" y="4" width="5" height="7" rx="1.5" />
            </>
        ),
    },
    {
        words: /facture|stock|inventaire|annuaire|liste|tableau|frais|catalogue|contrat/,
        shape: (
            <>
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <path d="M3 9.5h18M3 14.5h18M9 9.5V20" />
            </>
        ),
    },
    {
        words: /discussion|chat|messag|conversation/,
        shape: <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-4 3.5V17H6a2 2 0 0 1-2-2z" />,
    },
    {
        words: /veille|presse|note|page|documentation|connaissance|guide|blog|article/,
        shape: (
            <>
                <path d="M7 3h7l4 4v14H7z" />
                <path d="M14 3v4h4M10 12h5M10 16h5" />
            </>
        ),
    },
];

/** A browser window: the app that fits no family. */
const ANY_APP = (
    <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M3 9h18M6.5 6.5h.01M9 6.5h.01" />
    </>
);

function appShape(title: string, description = ""): ReactNode {
    for (const value of [title, description]) {
        const plain = value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
        const family = FAMILIES.find(({ words }) => words.test(plain));
        if (family) return family.shape;
    }
    return ANY_APP;
}

function Drawing({ children }: { children: ReactNode }): JSX.Element {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

export type NoticeIconName = keyof typeof ICONS;

export function NoticeIcon({ name }: { name: NoticeIconName }): JSX.Element {
    return <Drawing>{ICONS[name]}</Drawing>;
}

export function AppIcon({ title, description }: { title: string; description?: string }): JSX.Element {
    return <Drawing>{appShape(title, description)}</Drawing>;
}
