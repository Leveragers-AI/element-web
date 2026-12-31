/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";

import { VoiceRecorderBar } from "./VoiceRecorderBar";
import { type VoiceMessageRecording } from "../../../audio/VoiceMessageRecording";
import { PlaybackState } from "../../../audio/Playback";

type Props = ComponentProps<typeof VoiceRecorderBar>;

describe("<VoiceRecorderBar />", () => {
    let props: Props;
    let playback: { currentState: PlaybackState; toggle: () => void };

    beforeEach(() => {
        playback = {
            currentState: PlaybackState.Stopped,
            toggle: vi.fn(),
            on: vi.fn(),
            off: vi.fn(),
            prepare: vi.fn().mockResolvedValue(undefined),
            liveData: { onUpdate: vi.fn() },
            timeSeconds: 0,
            durationSeconds: 12.4,
        } as unknown as typeof playback;
        props = {
            recorder: {
                amplitudes: [0.1, 0.2, 0.3],
                durationSeconds: 3.7,
                getPlayback: () => playback,
            } as unknown as VoiceMessageRecording,
            phase: "recording",
            resuming: false,
            onDelete: vi.fn(),
            onPause: vi.fn(),
            onResume: vi.fn(),
            onSend: vi.fn(),
        };
    });

    const show = (more: Partial<Props> = {}): ReturnType<typeof render> =>
        render(<VoiceRecorderBar {...props} {...more} />);

    it("pauses, then goes on", () => {
        const { rerender } = show();
        expect(screen.getByText("0:03")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Pause" }));
        expect(props.onPause).toHaveBeenCalledTimes(1);

        rerender(<VoiceRecorderBar {...props} phase="paused" />);
        expect(screen.getByText("0:12")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Listen" }));
        expect(playback.toggle).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "Resume recording" }));
        expect(props.onResume).toHaveBeenCalledTimes(1);
    });

    it("does not resume on the second click of a double click on pause", () => {
        show({ phase: "paused" });
        fireEvent.click(screen.getByRole("button", { name: "Resume recording" }), { detail: 2 });
        expect(props.onResume).not.toHaveBeenCalled();
    });

    it("cannot go on once it has ended", () => {
        show({ phase: "ended" });
        expect(screen.queryByRole("button", { name: "Resume recording" })).toBeNull();
        expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    });

    it("says that it was not sent, and that it is being sent", () => {
        const { rerender } = show({ phase: "failed" });
        expect(screen.getByRole("alert")).toHaveTextContent("Not sent. Try again.");
        rerender(<VoiceRecorderBar {...props} phase="sending" />);
        expect(screen.getByRole("status")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    });

    describe("Enter", () => {
        it("sends it, right from the start", () => {
            show();
            expect(screen.getByRole("group")).toHaveFocus();
            fireEvent.keyDown(document.activeElement!, { key: "Enter" });
            expect(props.onSend).toHaveBeenCalledTimes(1);
        });

        it("sends it after a click on one of its buttons", () => {
            show({ phase: "paused" });
            fireEvent.click(screen.getByRole("button", { name: "Listen" }), { detail: 1 });
            fireEvent.keyDown(document.activeElement!, { key: "Enter" });
            expect(props.onSend).toHaveBeenCalledTimes(1);
        });

        it("sends it when nothing has the focus, unless a window is open", () => {
            show({ phase: "paused" });
            fireEvent.keyDown(document.body, { key: "Enter" });
            expect(props.onSend).toHaveBeenCalledTimes(1);

            const dialog = document.createElement("div");
            dialog.setAttribute("role", "dialog");
            document.body.append(dialog);
            fireEvent.keyDown(document.body, { key: "Enter" });
            dialog.remove();
            expect(props.onSend).toHaveBeenCalledTimes(1);
        });

        it("presses the button the keyboard is on, and does nothing elsewhere", () => {
            show({ phase: "paused" });
            render(<input data-testid="elsewhere" />);
            fireEvent.keyDown(screen.getByRole("button", { name: "Listen" }), { key: "Enter" });
            fireEvent.keyDown(screen.getByTestId("elsewhere"), { key: "Enter" });
            fireEvent.keyDown(document.body, { key: "Enter", shiftKey: true });
            fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
            expect(props.onSend).not.toHaveBeenCalled();
        });
    });
});
