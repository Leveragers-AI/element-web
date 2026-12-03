/*
Copyright 2024 New Vector Ltd.
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import "./index.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";

import { fetchAppLinks, pageLanguage, platformOrder, renderStoreLinks, TEXTS } from "./agentsApps.ts";

// Leveragers: the page sends phones to the Agents apps (agentsApps.ts), not to Element's.

function onBackToWebClick(event: MouseEvent): void {
    event.preventDefault();
    sessionStorage.setItem("skip_mobile_redirect", "true");
    window.location.href = "../";
}

async function initPage(): Promise<void> {
    const language = pageLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]);
    const texts = TEXTS[language];
    document.documentElement.lang = language;
    document.title = texts.title;
    for (const element of document.querySelectorAll<HTMLElement>("[data-t]")) {
        element.textContent = texts[element.dataset.t!] ?? element.textContent;
    }

    document.getElementById("back_to_web_button")!.onclick = onBackToWebClick;

    const links = await fetchAppLinks();
    renderStoreLinks(document.getElementById("store_links")!, links, platformOrder(navigator.userAgent), texts);
}

void initPage();
