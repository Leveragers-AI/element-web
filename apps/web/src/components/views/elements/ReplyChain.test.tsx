/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "test-utils-rtl";
import { describe, it, expect, vi } from "vitest";
import { type MatrixClient, type MatrixEvent, type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import { mkEvent, stubClient, withClientContextRenderOptions } from "test-utils";

import { Action } from "../../../dispatcher/actions";
import dis from "../../../dispatcher/dispatcher";
import ReplyChain from "./ReplyChain";

describe("ReplyChain", () => {
    /** A reply to a message with this content, in a room with this many people. */
    const setUpReply = async (
        content: object,
        { members = 2, user }: { members?: number; user?: string } = {},
    ): Promise<{ cli: MatrixClient; room: Room; targetEv: MatrixEvent; parentEv: MatrixEvent }> => {
        const cli = stubClient();
        const { room_id: roomId } = await cli.createRoom({});
        const room = cli.getRoom(roomId)!;
        vi.mocked(cli.getRoom).mockReturnValue(room);
        vi.spyOn(room, "getInvitedAndJoinedMemberCount").mockReturnValue(members);
        const common = { event: true as const, type: "m.room.message", room: roomId };
        const targetEv = mkEvent({ ...common, user: user ?? "@kimi:example.org", id: "$event1", content });
        vi.spyOn(room, "findEventById").mockReturnValue(targetEv);
        const parentEv = mkEvent({
            ...common,
            user: cli.getUserId()!,
            id: "$event2",
            content: {
                "body": "Reply",
                "msgtype": "m.text",
                "m.relates_to": { "m.in_reply_to": { event_id: "$event1" } },
            },
        });
        return { cli, room, targetEv, parentEv };
    };

    it("shows the quoted message on one line, which leads to it", async () => {
        const { cli, parentEv } = await setUpReply({ body: "A\nB\nC", msgtype: "m.text" });
        const dispatch = vi.spyOn(dis, "dispatch").mockImplementation(() => undefined);
        const setQuoteExpanded = vi.fn();
        render(
            <ReplyChain parentEv={parentEv} setQuoteExpanded={setQuoteExpanded} />,
            withClientContextRenderOptions(cli),
        );

        const line = await screen.findByRole("link", {
            name: "Go to the quoted message from @kimi:example.org: A B C",
        });
        expect(line).toHaveTextContent(/^A B C$/);
        expect(screen.queryByTestId("reply-tile")).toBeNull();

        fireEvent.click(line);
        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, event_id: "$event1", highlighted: true }),
        );
        expect(setQuoteExpanded).not.toHaveBeenCalled();
        fireEvent.click(line, { shiftKey: true });
        expect(setQuoteExpanded).toHaveBeenCalledWith(true);
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it("keeps the whole quote once unfolded", async () => {
        const { cli, parentEv } = await setUpReply({ body: "A\nB\nC", msgtype: "m.text" });
        render(
            <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} isQuoteExpanded={true} />,
            withClientContextRenderOptions(cli),
        );
        expect(await screen.findByTestId("reply-tile")).toBeInTheDocument();
    });

    it("names the author among several people, and the reader always", async () => {
        const several = await setUpReply({ body: "Hello", msgtype: "m.text" }, { members: 3 });
        const first = render(
            <ReplyChain parentEv={several.parentEv} setQuoteExpanded={vi.fn()} />,
            withClientContextRenderOptions(several.cli),
        );
        expect(await screen.findByRole("link")).toHaveTextContent("@kimi:example.orgHello");
        first.unmount();

        const mine = await setUpReply({ body: "Hello", msgtype: "m.text" }, { user: several.cli.getUserId()! });
        render(
            <ReplyChain parentEv={mine.parentEv} setQuoteExpanded={vi.fn()} />,
            withClientContextRenderOptions(mine.cli),
        );
        expect(await screen.findByRole("link")).toHaveTextContent("YouHello");
    });

    it("follows an edit and a deletion of the quoted message", async () => {
        const { cli, room, targetEv, parentEv } = await setUpReply({ body: "Before", msgtype: "m.text" });
        render(<ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} />, withClientContextRenderOptions(cli));
        expect(await screen.findByText("Before")).toBeInTheDocument();

        const common = { event: true as const, room: room.roomId, user: "@kimi:example.org" };
        const edit = mkEvent({
            ...common,
            type: "m.room.message",
            id: "$edit",
            content: {
                "body": "* After",
                "msgtype": "m.text",
                "m.new_content": { body: "After", msgtype: "m.text" },
            },
        });
        act(() => targetEv.makeReplaced(edit));
        expect(await screen.findByText("After")).toBeInTheDocument();

        const redaction = mkEvent({
            ...common,
            type: "m.room.redaction",
            id: "$redaction",
            redacts: "$event1",
            content: {},
        });
        act(() => {
            targetEv.makeRedacted(redaction, room);
            room.emit(RoomEvent.Redaction, redaction, room);
        });
        expect(await screen.findByText("Message deleted")).toBeInTheDocument();
    });

    describe("compact preview", () => {
        /** A message replying to `targetId`, with `target` resolvable in the room. */
        const setUp = async (target: MatrixEvent | null): Promise<{ cli: MatrixClient; parentEv: MatrixEvent }> => {
            const cli = stubClient();
            const { room_id: roomId } = await cli.createRoom({});
            const room = cli.getRoom(roomId)!;
            vi.spyOn(room, "findEventById").mockImplementation((id) =>
                target && id === target.getId() ? target : undefined,
            );

            const parentEv = mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$reply",
                content: {
                    "body": "Reply",
                    "msgtype": "m.text",
                    "m.relates_to": { "m.in_reply_to": { event_id: "$quoted" } },
                },
            });
            return { cli, parentEv };
        };

        const mkQuoted = (cli: MatrixClient, roomId: string): MatrixEvent =>
            mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$quoted",
                content: { body: "Quoted", msgtype: "m.text" },
            });

        it("shows the quoted message immediately when the room already has it", async () => {
            const cli = stubClient();
            const { room_id: roomId } = await cli.createRoom({});
            const room = cli.getRoom(roomId)!;
            const quoted = mkQuoted(cli, roomId);
            vi.spyOn(room, "findEventById").mockReturnValue(quoted);
            const parentEv = mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$reply",
                content: {
                    "body": "Reply",
                    "msgtype": "m.text",
                    "m.relates_to": { "m.in_reply_to": { event_id: "$quoted" } },
                },
            });

            const { container } = render(
                <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} compactPreview={true} />,
                withClientContextRenderOptions(cli),
            );

            // Drawn on the first render, with no loading state in between.
            expect(container.querySelector(".mx_LeveragersReplyLine")).not.toBeNull();
            expect(container.querySelector(".mx_ReplyChain_placeholder")).toBeNull();
        });

        it("holds a fixed-height skeleton while the quoted message is fetched", async () => {
            const { cli, parentEv } = await setUp(null);
            // Never settles, so the chain stays in its loading state.
            vi.spyOn(cli, "getEventTimeline").mockReturnValue(new Promise(() => {}) as never);

            const { container } = render(
                <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} compactPreview={true} />,
                withClientContextRenderOptions(cli),
            );

            const placeholder = container.querySelector(".mx_ReplyChain_placeholder");
            expect(placeholder).not.toBeNull();
            // Two rows: one standing in for the sender, one for the message.
            expect(placeholder!.querySelectorAll(".mx_ReplyChain_placeholderRow")).toHaveLength(2);
        });

        it("uses a spinner rather than the skeleton outside the new timeline", async () => {
            const { cli, parentEv } = await setUp(null);
            vi.spyOn(cli, "getEventTimeline").mockReturnValue(new Promise(() => {}) as never);

            const { container } = render(
                <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} />,
                withClientContextRenderOptions(cli),
            );

            expect(container.querySelector(".mx_ReplyChain_placeholder")).toBeNull();
            expect(container.querySelector(".mx_Spinner")).not.toBeNull();
        });

        it("reports an error when the quoted message cannot be fetched", async () => {
            const { cli, parentEv } = await setUp(null);
            vi.spyOn(cli, "getEventTimeline").mockRejectedValue(new Error("no such event"));

            const { container } = render(
                <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} compactPreview={true} />,
                withClientContextRenderOptions(cli),
            );

            await waitFor(() => expect(container.querySelector(".mx_ReplyChain_error")).not.toBeNull());
        });

        it("does not say who a nested reply was answering", async () => {
            const cli = stubClient();
            const { room_id: roomId } = await cli.createRoom({});
            const room = cli.getRoom(roomId)!;
            // The quoted message is itself a reply: Element names whoever it answered above the quote, we don't.
            const grandparent = mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$grandparent",
                content: { body: "First", msgtype: "m.text" },
            });
            const quoted = mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$quoted",
                content: {
                    "body": "Quoted",
                    "msgtype": "m.text",
                    "m.relates_to": { "m.in_reply_to": { event_id: "$grandparent" } },
                },
            });
            vi.spyOn(room, "findEventById").mockImplementation((id) =>
                id === "$quoted" ? quoted : id === "$grandparent" ? grandparent : undefined,
            );
            const parentEv = mkEvent({
                event: true,
                type: "m.room.message",
                user: cli.getUserId()!,
                room: roomId,
                id: "$reply",
                content: {
                    "body": "Reply",
                    "msgtype": "m.text",
                    "m.relates_to": { "m.in_reply_to": { event_id: "$quoted" } },
                },
            });

            const { container } = render(
                <ReplyChain parentEv={parentEv} setQuoteExpanded={vi.fn()} compactPreview={true} />,
                withClientContextRenderOptions(cli),
            );

            expect(await screen.findByText("Quoted")).toBeInTheDocument();
            expect(container.querySelectorAll("blockquote")).toHaveLength(1);
            expect(container.querySelector(".mx_Pill")).toBeNull();
        });
    });
});
