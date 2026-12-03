/*
Copyright 2026 Element Creations Ltd.
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { waitFor } from "@testing-library/dom";

describe("mobile guide page", () => {
    beforeAll(async () => {
        document.body.innerHTML = `
            <a id="back_to_web_button" href="../" data-t="intro_link">version web</a>
            <h1 data-t="step1">Ouvrez l'app mobile Agents</h1>
            <p id="step1_description" data-t="step1_body"></p>`;
        await import("./index.ts");
    });

    beforeEach(() => {
        sessionStorage.clear();
    });

    it("sends the visitor to the app the team sent them, without any install link", () => {
        expect(document.getElementById("step1_description")?.textContent).toMatch(/Leveragers/);
        expect(document.querySelector("a[href^='http']")).toBeNull();
    });

    it("lets the visitor go on to the web app, which then stops sending them here", async () => {
        const link = document.getElementById("back_to_web_button")!;
        await waitFor(() => expect(link.onclick).toBeTruthy());
        link.click();
        expect(sessionStorage.getItem("skip_mobile_redirect")).toBe("true");
    });
});
