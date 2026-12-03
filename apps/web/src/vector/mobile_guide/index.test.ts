/*
Copyright 2026 Element Creations Ltd.
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { waitFor } from "@testing-library/dom";
import fetchMock from "@fetch-mock/vitest";

import { APPS_FILE_URL } from "./agentsApps";

describe("mobile guide page", () => {
    beforeAll(async () => {
        document.body.innerHTML = `
            <p id="header_title" data-t="header">Rejoignez vos agents.</p>
            <a id="back_to_web_button" href="../" data-t="intro_link">site web</a>
            <h1 data-t="step1">Installez l'app Agents</h1>
            <div id="store_links"></div>`;
        fetchMock.get(APPS_FILE_URL, {
            v: 1,
            ios: { update_url: "https://testflight.apple.com/join/zMWdSWBu" },
            android: { min_build: 0 },
        });
        await import("./index.ts");
    });

    beforeEach(() => {
        sessionStorage.clear();
    });

    it("shows the iPhone button from the update file, and « bientôt disponible » for Android", async () => {
        await waitFor(() =>
            expect(document.getElementById("ios_link")?.getAttribute("href")).toBe(
                "https://testflight.apple.com/join/zMWdSWBu",
            ),
        );
        expect(document.getElementById("android_link")).toBeNull();
        expect(document.getElementById("android_soon")).not.toBeNull();
    });

    it("lets the visitor go on to the web app, which then stops sending them here", async () => {
        const link = document.getElementById("back_to_web_button")!;
        await waitFor(() => expect(link.onclick).toBeTruthy());
        link.click();
        expect(sessionStorage.getItem("skip_mobile_redirect")).toBe("true");
    });
});
