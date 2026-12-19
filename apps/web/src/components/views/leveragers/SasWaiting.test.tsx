/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render } from "test-utils-rtl";
import React from "react";

import { SAS_WAIT_TIMEOUT_MS, SasWaiting } from "./SasWaiting";

describe("<SasWaiting />", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("shows a spinner while waiting", () => {
        vi.useFakeTimers();
        const { container, queryByRole } = render(<SasWaiting onGiveUp={vi.fn()} />);
        act(() => {
            vi.advanceTimersByTime(SAS_WAIT_TIMEOUT_MS - 1);
        });
        expect(container.getElementsByClassName("mx_Spinner")).toHaveLength(1);
        expect(queryByRole("button")).toBeNull();
    });

    it("says the verification did not go through after the timeout, and gives up on close", () => {
        vi.useFakeTimers();
        const onGiveUp = vi.fn();
        const { container, getByRole, getByText } = render(<SasWaiting onGiveUp={onGiveUp} />);
        act(() => {
            vi.advanceTimersByTime(SAS_WAIT_TIMEOUT_MS);
        });
        expect(container.getElementsByClassName("mx_Spinner")).toHaveLength(0);
        expect(getByText("The verification didn't go through")).toBeTruthy();
        fireEvent.click(getByRole("button", { name: "Close" }));
        expect(onGiveUp).toHaveBeenCalledTimes(1);
    });
});
