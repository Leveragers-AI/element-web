/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type JSX } from "react";
import { expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import { filterConsole } from "test-utils";

import ErrorBoundary from "./ErrorBoundary";
import { reportError } from "../../../vector/leveragers/clientMonitoring";

vi.mock("../../../vector/leveragers/clientMonitoring", { spy: true });

filterConsole("Boom", "The above error occurred");

it("reports an error the person sees instead of a part of the app", () => {
    const error = new Error("Boom");
    const Broken = (): JSX.Element => {
        throw error;
    };

    render(
        <ErrorBoundary>
            <Broken />
        </ErrorBoundary>,
    );

    expect(screen.getByText("Something went wrong!")).toBeInTheDocument();
    expect(reportError).toHaveBeenCalledWith(error, { componentStack: expect.stringContaining("Broken") });
});
