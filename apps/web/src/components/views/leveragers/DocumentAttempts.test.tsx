/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { EventType, type MatrixClient, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import { DocumentViewerCard } from "../right_panel/DocumentViewerCard";
import { documentViewerForEvent } from "../../../utils/documentViewer";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { clientAndSDKContextRenderOptions, stubClient, TestSDKContext } from "../../../test/test-utils";

const FAILED = "This document could not be opened. Check your connection, then try again.";

function mkFileEvent(id: string, body = "notes.txt", mimetype = "text/plain"): MatrixEvent {
    return new MatrixEvent({
        room_id: "!room:example.org",
        sender: "@user:example.org",
        event_id: id,
        type: EventType.RoomMessage,
        content: { body, msgtype: MsgType.File, url: `mxc://example.org/${id.slice(1)}`, info: { mimetype } },
    });
}

describe("opening a document again", () => {
    let client: MatrixClient;
    let sdkContext: TestSDKContext;
    let online: boolean;
    let onConversationKeyDown: Mock<() => void>;

    const show = (mxEvent: MatrixEvent): ReturnType<typeof render> =>
        render(
            // The card sits inside the conversation, which has its own use of Escape.
            <div role="presentation" onKeyDown={onConversationKeyDown}>
                <DocumentViewerCard mxEvent={mxEvent} onClose={vi.fn()} />
            </div>,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

    beforeEach(() => {
        client = stubClient();
        sdkContext = new TestSDKContext();
        sdkContext._client = client;
        online = true;
        onConversationKeyDown = vi.fn<() => void>();
        vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
            if (!online) throw new TypeError("Failed to fetch");
            return new Response("The text of the file");
        });
    });

    afterEach(() => vi.restoreAllMocks());

    it("tries again with the button once the network is back", async () => {
        online = false;
        show(mkFileEvent("$one"));
        expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);

        await userEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);

        online = true;
        await userEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByText("The text of the file")).toBeInTheDocument();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("tries again when the same document is clicked in the conversation", async () => {
        online = false;
        const mxEvent = mkFileEvent("$one");
        show(mxEvent);
        await screen.findByRole("alert");

        online = true;
        act(() => defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event: mxEvent }, true));
        expect(await screen.findByText("The text of the file")).toBeInTheDocument();
    });

    it("loads the viewer again after it failed to load, for any document", async () => {
        const viewer = documentViewerForEvent(mkFileEvent("$one"))!;
        const Working = viewer.Component;
        viewer.Component = () => {
            throw new Error("Loading chunk failed");
        };
        vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            const { rerender } = show(mkFileEvent("$one"));
            expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
            expect(screen.queryByText("Clear cache and reload")).toBeNull();

            viewer.Component = Working;
            rerender(<DocumentViewerCard mxEvent={mkFileEvent("$two", "other.txt")} onClose={vi.fn()} />);
            expect(await screen.findByText("The text of the file")).toBeInTheDocument();
        } finally {
            viewer.Component = Working;
        }
    });

    describe("in full screen", () => {
        const enter = async (): Promise<void> => {
            show(mkFileEvent("$one"));
            await screen.findByText("The text of the file");
            await userEvent.click(screen.getByRole("button", { name: "Full screen" }));
        };

        it("leaves with Escape, which the conversation does not get", async () => {
            await enter();
            fireEvent.keyDown(screen.getByRole("button", { name: "Exit full screen" }), { key: "Escape" });

            expect(screen.getByRole("button", { name: "Full screen" })).toBeInTheDocument();
            expect(onConversationKeyDown).not.toHaveBeenCalled();
        });

        it("leaves Escape to an open menu", async () => {
            await enter();
            const menu = document.createElement("div");
            menu.setAttribute("role", "menu");
            document.body.append(menu);
            fireEvent.keyDown(menu, { key: "Escape" });
            menu.remove();

            expect(screen.getByRole("button", { name: "Exit full screen" })).toBeInTheDocument();
        });

        it("has the conversation catch up once it is shown again", async () => {
            const notify = vi.spyOn(sdkContext.resizeNotifier, "notifyTimelineHeightChanged");
            await enter();
            expect(notify).not.toHaveBeenCalled();
            fireEvent.keyDown(document.body, { key: "Escape" });
            expect(notify).toHaveBeenCalledOnce();
        });
    });
});
