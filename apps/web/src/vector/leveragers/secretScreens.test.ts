/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { BLOCKED_SELECTORS, SECRET_SCREENS } from "./secretScreens";

const SRC = path.resolve(import.meta.dirname, "../..");
const SHARED = path.resolve(SRC, "../../../packages/shared-components/src");

/** What a component that asks for or shows a secret itself, not through another one, looks like in the source. */
const SHOWS_A_SECRET = new RegExp(
    [
        String.raw`type=(?:"password"|\{[^}]*"password")`,
        String.raw`<Password(?:Input|Control)\b`,
        String.raw`<MFAInput\b`,
        String.raw`>\s*\{[\w.?]*(?:encodedPrivateKey|[rR]ecoveryKey|[aA]ccessToken\(\))\}`,
        String.raw`name="registrationTokenField"`,
        String.raw`placeholder="EsT`,
    ].join("|"),
);

function componentsShowingASecret(dir: string): string[] {
    return fs
        .readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\./.test(file))
        .filter((file) => SHOWS_A_SECRET.test(fs.readFileSync(path.join(dir, file), "utf8")))
        .map((file) => file.replaceAll(path.sep, "/"));
}

describe("the screens a replay never shows", () => {
    // A new Element brings a new screen with a secret: this fails until it is listed. It reads the whole source.
    it("lists every component that asks for or shows a secret", () => {
        const listed = SECRET_SCREENS.flatMap(({ files }) => files);
        const found = componentsShowingASecret(SRC);
        expect(found.filter((file) => !listed.includes(file))).toEqual([]);
        expect(componentsShowingASecret(SHARED)).toEqual([]);
    }, 60_000);

    // The list above compares files: a file may draw several screens, and one could go unnoticed.
    it("keeps each of these out", () => {
        expect(SECRET_SCREENS.map(({ selector }) => selector)).toEqual([
            'input[type="password"]',
            ".mx_InteractiveAuthEntryComponents_passwordSection",
            ".mx_InteractiveAuthEntryComponents_msisdnWrapper",
            ".mx_InteractiveAuthEntryComponents_registrationTokenSection",
            ".mx_LeveragersIdentity_form",
            ".mx_AccessSecretStorageDialog_primaryContainer",
            ".mx_RestoreKeyBackupDialog_primaryContainer",
            ".mx_KeyPanel",
            ".mx_KeyForm",
            ".mx_CreateSecretStorageDialog_primaryContainer",
            ".mx_CreateSecretStorageDialog_passPhraseContainer",
            ".mx_E2eKeysDialog_inputTable",
            ".mx_LeveragersNotice_secret",
            ".mx_HelpUserSettingsTab_accessTokenDetails ~ *",
            ".mx_LoginWithQR",
            ".mx_QRCode",
        ]);
    });

    // Element renames a class: this fails until the list follows.
    it.each(SECRET_SCREENS.flatMap(({ selector, files }) => files.map((file) => [selector, file])))(
        "%s is still in %s",
        (selector, file) => {
            const source = fs.readFileSync(path.join(SRC, file), "utf8");
            const names = selector.match(/mx_\w+/g) ?? ['type="password"'];
            expect(names.filter((name) => !source.includes(name))).toEqual([]);
        },
    );

    // One selector the browser refuses would leave every screen of the list visible.
    it("only uses selectors every browser reads", () => {
        for (const selector of BLOCKED_SELECTORS) {
            expect(() => document.createElement("div").matches(selector)).not.toThrow();
            expect(selector).not.toContain(":has(");
        }
    });

    it("covers a field whose password is shown (its type is then text)", () => {
        const form = document.createElement("div");
        form.innerHTML = `<form class="mx_KeyForm"><input type="text" /></form><input type="text" autocomplete="new-password" />`;
        const inputs = [...form.querySelectorAll("input")];
        expect(inputs.every((input) => input.closest(BLOCKED_SELECTORS.join(",")))).toBe(true);
    });
});
