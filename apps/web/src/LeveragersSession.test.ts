/*
Copyright 2026 Leveragers
SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act, screen } from "test-utils-rtl";

import { renderSessionScreen } from "./vector/leveragers/SessionScreen";

import { matchesDevice, prepareSession, unified } from "./LeveragersSession";

describe("Leveragers browser profile", () => {
    it("leaves ordinary deployments alone", async () => {
        expect(unified()).toBe(false);
        expect(await prepareSession(false, vi.fn(), vi.fn())).toBe(true);
    });

    it("requires the same provisioned user and the same web device", () => {
        const session = {
            portal: "https://portal.test",
            revision: "a",
            csrfToken: "x",
            devices: [{ mxid: "@a:chat", device: "one" }],
        };
        expect(matchesDevice(session, "@a:chat", "one")).toBe(true);
        expect(matchesDevice(session, "@a:chat", "two")).toBe(false);
        expect(matchesDevice(session, "@b:chat", "one")).toBe(false);
        expect(matchesDevice(session, null, null)).toBe(false);
    });

    it.each([
        ["signedOut", "Signed out of Leveragers", "Sign in to Leveragers"],
        ["pending", "Signing out of other applications…", "Retry"],
        ["unavailable", "Session unavailable", "Retry"],
    ] as const)("shows only the appropriate action for %s", (state, title, label) => {
        const action = vi.fn();
        try {
            act(() => renderSessionScreen(state, action));
            expect(screen.getByRole("img", { name: "Leveragers" })).toBeVisible();
            expect(screen.getByRole("heading", { name: title })).toHaveFocus();
            expect(screen.getByRole("button")).toHaveAccessibleName(label);
            expect(screen.queryByText(/encryption keys without a backup/)).toBeNull();
            expect(action).not.toHaveBeenCalled();
            screen.getByRole("button").click();
            expect(action).toHaveBeenCalledOnce();
        } finally {
            document.body.replaceChildren();
        }
    });

    it("blocks a different profile before restoring local history", async () => {
        const marker = document.createElement("meta");
        marker.name = "pool-session";
        marker.content = "unified";
        document.head.append(marker);
        localStorage.setItem("mx_user_id", "@a:chat");
        const stop = vi.fn();
        const clear = vi.fn();
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(Response.json({ revision: "new", csrfToken: "new", devices: [] })),
        );
        try {
            document.body.textContent = "Previous account";
            await act(async () => {
                expect(await prepareSession(false, stop, clear)).toBe(false);
            });
            expect(document.body.textContent).not.toContain("Previous account");
            expect(screen.getByRole("main", { name: "Your session has ended" })).toBeVisible();
            expect(screen.getByRole("button", { name: "Remove this device" })).toHaveAccessibleDescription(
                /encryption keys without a backup/,
            );
            expect(stop).toHaveBeenCalledOnce();
            expect(clear).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
            marker.remove();
            localStorage.removeItem("mx_user_id");
            document.body.replaceChildren();
        }
    });
});
