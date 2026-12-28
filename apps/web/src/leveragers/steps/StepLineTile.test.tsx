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

import { StepLineTile, StepLineWaitingTile } from "./StepLineTile";
import { agentAtWorkIn } from "./AgentAtWork";
import { stepLinesOf } from "./StepLines";

const SHORT = "Je relis le devis";
const LONG = "Je compare les prix des trois fournisseurs avec ceux de l'an dernier";

describe("<StepLineTile />", () => {
    let room: Room;
    let say: (text: string | undefined) => void;
    const onShown = vi.fn();
    const onHidden = vi.fn();
    const agentContinues = vi.fn<() => boolean>();

    beforeEach(() => {
        vi.useFakeTimers();
        agentContinues.mockReturnValue(false);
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
        render(<StepLineTile room={room} agentContinues={agentContinues} onShown={onShown} onHidden={onHidden} />);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    const shown = (): string | undefined =>
        screen.queryByRole("status")?.querySelector(":scope > :not([aria-hidden])")?.textContent ?? undefined;
    const leaving = (): Element | null => document.querySelector(".mx_StepLineTile_sentence_leaving");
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

    it("keeps the same dots in front of the sentences, without reading them aloud", () => {
        const dots = (): Element | null => document.querySelector(".mx_StepLineTile_dots + [role='status']");
        const wave = (): Element | null => document.querySelector(".mx_StepLineTile_dots");
        say(SHORT);
        const before = wave();
        expect(dots()).not.toBeNull();
        expect(before).toHaveAttribute("aria-hidden", "true");
        // Nothing to replace: the first sentence comes at once, beside them.
        expect(leaving()).toBeNull();
        say(LONG);
        wait(10_000);
        expect(shown()).toBe(LONG);
        // Not drawn again: their wave goes on.
        expect(wave()).toBe(before);
    });

    it("shows the sentence of the moment from the first drawing of a room that is opened again", () => {
        say(SHORT);
        cleanup();
        const drawn: (string | undefined)[] = [];
        render(
            <Profiler id="tile" onRender={() => drawn.push(shown())}>
                <StepLineTile room={room} agentContinues={agentContinues} onShown={onShown} onHidden={onHidden} />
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
        expect(leaving()?.textContent).toBe(SHORT);
        expect(leaving()).toHaveAttribute("aria-hidden", "true");
        expect(screen.getByRole("status").textContent).not.toContain("J'ouvre");
    });

    it("says how long the job has lasted, after a minute", () => {
        vi.spyOn(agentAtWorkIn(room), "getSince").mockReturnValue(Date.now());
        const elapsed = (): string | undefined => document.querySelector(".mx_StepLineTile_elapsed")?.textContent;
        say(SHORT);
        wait(59_999);
        expect(elapsed()).toBeUndefined();
        wait(1);
        expect(elapsed()).toBe("1 min");
        say(LONG);
        wait(60_000);
        expect(elapsed()).toBe("2 min");
        // Not read aloud each minute.
        expect(screen.getByRole("status")).toHaveTextContent(LONG);
        expect(screen.getByRole("status")).not.toHaveTextContent("min");
    });

    it("stands where the next message of the agent will come: without the avatar below its last one", () => {
        const avatar = (): Element | null => document.querySelector(".mx_StepLineTile_avatar");
        say(SHORT);
        expect(avatar()).not.toBeNull();
        cleanup();
        agentContinues.mockReturnValue(true);
        render(<StepLineTile room={room} agentContinues={agentContinues} onShown={onShown} onHidden={onHidden} />);
        expect(shown()).toBe(SHORT);
        expect(avatar()).toBeNull();
        // Its last message is no longer recent: the next one will have the avatar.
        agentContinues.mockReturnValue(false);
        wait(10_000);
        say(LONG);
        expect(avatar()).not.toBeNull();
        cleanup();
        render(<StepLineWaitingTile room={room} continues={false} label="Nova écrit…" />);
        expect(avatar()).not.toBeNull();
        expect(screen.getByRole("img", { name: "Nova écrit…" }).querySelector(".mx_StepLineTile_dots")).not.toBeNull();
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
