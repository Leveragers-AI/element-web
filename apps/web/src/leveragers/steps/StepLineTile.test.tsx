/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Room } from "matrix-js-sdk/src/matrix";
import { act, cleanup, render, screen } from "test-utils-rtl";
import { createTestClient, mkStubRoom } from "test-utils";

import { StepLineTile } from "./StepLineTile";
import { stepLinesOf } from "./StepLines";

const SHORT = "Je relis le devis";
const LONG = "Je compare les prix des trois fournisseurs avec ceux de l'an dernier";

describe("<StepLineTile />", () => {
    let room: Room;
    let say: (text: string | undefined) => void;
    const onShown = vi.fn();
    const onHidden = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        room = mkStubRoom("!room:chat.example", "Room", createTestClient());
        const steps = stepLinesOf(room);
        let text: string | undefined;
        let changed = (): void => {};
        vi.spyOn(steps, "getText").mockImplementation(() => text);
        vi.spyOn(steps, "watch").mockImplementation((listener) => {
            changed = listener;
            return () => {};
        });
        say = (next) =>
            act(() => {
                text = next;
                changed();
            });
        render(<StepLineTile room={room} onShown={onShown} onHidden={onHidden} />);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    const shown = (): string | undefined =>
        screen.queryByRole("status")?.querySelector(":scope > :not([aria-hidden])")?.textContent ?? undefined;
    const wait = (ms: number): void =>
        act(() => {
            vi.advanceTimersByTime(ms);
        });

    it("draws nothing without a sentence", () => {
        expect(screen.queryByRole("status")).toBeNull();
        expect(screen.queryByRole("listitem")).toBeNull();
    });

    it("shows the first sentence at once, in a status region", () => {
        say(SHORT);
        expect(shown()).toBe(SHORT);
    });

    it("shows the sentence of the moment from the first drawing of a room that is opened again", () => {
        say(SHORT);
        cleanup();
        const drawn: (string | undefined)[] = [];
        render(
            <Profiler id="tile" onRender={() => drawn.push(shown())}>
                <StepLineTile room={room} onShown={onShown} onHidden={onHidden} />
            </Profiler>,
        );
        expect(drawn[0]).toBe(SHORT);
    });

    it("leaves a sentence the time to be read, then shows only the latest", () => {
        say(SHORT);
        wait(1000);
        say("J'ouvre le dossier");
        wait(1000);
        say(LONG);
        wait(199);
        expect(shown()).toBe(SHORT);
        wait(1);
        expect(shown()).toBe(LONG);
        // The one that leaves is no longer read aloud.
        expect(screen.getByText(SHORT)).toHaveAttribute("aria-hidden", "true");
        expect(screen.queryByText("J'ouvre le dossier")).toBeNull();
    });

    it("keeps the same dots moving from one sentence to the next", () => {
        say(SHORT);
        const dots = document.querySelector(".mx_StepLineTile_dots");
        expect(dots).not.toBeNull();
        say(LONG);
        wait(10_000);
        expect(shown()).toBe(LONG);
        expect(document.querySelector(".mx_StepLineTile_dots")).toBe(dots);
    });

    it("leaves a long sentence longer", () => {
        say(LONG);
        say(SHORT);
        wait(900 + 45 * LONG.length - 1);
        expect(shown()).toBe(LONG);
        wait(1);
        expect(shown()).toBe(SHORT);
    });

    it("goes at once, with the sentence that was waiting", () => {
        say(SHORT);
        say(LONG);
        say(undefined);
        expect(screen.queryByRole("status")).toBeNull();
        expect(onHidden).toHaveBeenCalledOnce();
        wait(10_000);
        expect(screen.queryByRole("status")).toBeNull();
        say(LONG);
        expect(shown()).toBe(LONG);
    });
});
