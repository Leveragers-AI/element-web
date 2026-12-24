/*
Copyright 2026 Leveragers
SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import { deviceStorage } from "./LeveragersStorage";

describe("Element device storage", () => {
    it("isolates old and new enrolments including legacy values and property access", () => {
        localStorage.setItem("mx_user_id", "legacy");
        const a = deviceStorage(localStorage, "a");
        const b = deviceStorage(localStorage, "b");
        a.setItem("mx_user_id", "alice");
        b.mx_user_id = "bob";
        expect(a.mx_user_id).toBe("alice");
        expect(b.getItem("mx_user_id")).toBe("bob");
        expect(Object.keys(b)).toEqual(["mx_user_id"]);
        expect(b.key(0)).toBe("mx_user_id");
        b.clear();
        expect(b.length).toBe(0);
        expect(a.getItem("mx_user_id")).toBe("alice");
        expect(localStorage.getItem("mx_user_id")).toBe("legacy");
        a.setItem("react_sdk_session_lock_ping", "lock");
        expect(b.getItem("react_sdk_session_lock_ping")).toBe("lock");
        a.clear();
        localStorage.removeItem("react_sdk_session_lock_ping");
        localStorage.removeItem("mx_user_id");
    });
});
