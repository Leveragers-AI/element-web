/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect, afterEach } from "vitest";

import SdkConfig from "../../SdkConfig";
import { hideNewLoginToast } from "./newLoginToast";

describe("hideNewLoginToast", () => {
    afterEach(() => {
        SdkConfig.reset();
    });

    it("keeps Element's toast when the option is absent", () => {
        expect(hideNewLoginToast()).toBe(false);
    });

    it("keeps Element's toast when the option is false", () => {
        SdkConfig.put({ leveragers_hide_new_login_toast: false });
        expect(hideNewLoginToast()).toBe(false);
    });

    it("hides the toast when the option is true", () => {
        SdkConfig.put({ leveragers_hide_new_login_toast: true });
        expect(hideNewLoginToast()).toBe(true);
    });
});
