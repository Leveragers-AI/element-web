/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { EventType, type MatrixClient, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import { DocumentViewerCard } from "../right_panel/DocumentViewerCard";
import { SHOWING_KEY } from "./DocumentReopenGuard";
import { clientAndSDKContextRenderOptions, stubClient, TestSDKContext } from "../../../test/test-utils";

const MXC = "mxc://example.org/readme";

function mkFileEvent(): MatrixEvent {
    return new MatrixEvent({
        room_id: "!room:example.org",
        sender: "@user:example.org",
        event_id: "$readme",
        type: EventType.RoomMessage,
        content: { body: "README.md", msgtype: MsgType.File, url: MXC, info: { mimetype: "text/markdown" } },
    });
}

describe("DocumentViewerCard, reopened after a reload", () => {
    let client: MatrixClient;
    let sdkContext: TestSDKContext;

    beforeEach(() => {
        localStorage.removeItem(SHOWING_KEY);
        client = stubClient();
        sdkContext = new TestSDKContext();
        sdkContext._client = client;
    });

    afterEach(() => vi.restoreAllMocks());

    it("marks the document while it is shown, and clears the mark when it is closed", () => {
        const { unmount } = render(
            <DocumentViewerCard mxEvent={mkFileEvent()} onClose={vi.fn()} />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );
        expect(localStorage.getItem(SHOWING_KEY)).toBe(MXC);

        unmount();
        expect(localStorage.getItem(SHOWING_KEY)).toBeNull();
    });

    it("clears the mark when the page is left normally, so a reload reopens the document", () => {
        render(
            <DocumentViewerCard mxEvent={mkFileEvent()} onClose={vi.fn()} />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );
        window.dispatchEvent(new Event("pagehide"));
        expect(localStorage.getItem(SHOWING_KEY)).toBeNull();
    });

    it("holds a document whose last showing never ended, until the reader opens it again", async () => {
        // The file never arrives: only the viewer being mounted matters here.
        vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
        // The tab hung or crashed while this document was on screen: the mark is still there.
        localStorage.setItem(SHOWING_KEY, MXC);
        render(
            <DocumentViewerCard mxEvent={mkFileEvent()} onClose={vi.fn()} />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        expect(screen.getByRole("status")).toHaveTextContent(/did not finish showing the last time/);
        expect(screen.queryByText("Loading document")).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Open anyway" }));
        // The viewer is mounted.
        expect(await screen.findByTestId("document-viewer")).toBeInTheDocument();
        expect(screen.queryByText(/did not finish showing the last time/)).toBeNull();
        expect(localStorage.getItem(SHOWING_KEY)).toBe(MXC);
    });
});
