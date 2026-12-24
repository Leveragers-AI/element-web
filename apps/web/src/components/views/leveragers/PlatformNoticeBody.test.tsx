/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type MatrixClient,
    type MatrixEvent,
    RoomMember,
    RoomStateEvent,
    TypedEventEmitter,
} from "matrix-js-sdk/src/matrix";
import { act, render as rtlRender, screen } from "test-utils-rtl";

import { mkEvent } from "test-utils";
import { PlatformNoticeBody } from "./PlatformNoticeBody";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import * as languageHandler from "../../../languageHandler";
import { NOTICE_KEY } from "../../../utils/leveragers/platformNotice";

vi.mock("../messages/TextualBodyFactory", () => ({
    TextualBodyFactory: ({ mxEvent }: { mxEvent: MatrixEvent }) => <p>{mxEvent.getContent().body}</p>,
}));

const TS = Date.UTC(2026, 11, 23, 15, 0);
const mkNotice = (data?: object): MatrixEvent => {
    const event = mkEvent({
        event: true,
        type: "m.room.message",
        room: "!room:example.org",
        user: "@kimi:example.org",
        ts: TS,
        content: { msgtype: "m.notice", body: "The whole text", ...(data && { [NOTICE_KEY]: data }) },
    });
    event.sender = { name: "Kimi" } as MatrixEvent["sender"];
    return event;
};
const app = {
    kind: "app_shared",
    by: "Ashad",
    app: "lectures",
    title: "Lectures",
    description: "Books of the team",
    url: "https://lectures-ashad.leveragers.app",
};

const members: Record<string, { name: string; membership: string }> = {};
const currentState = new TypedEventEmitter<RoomStateEvent, any>();
const client = {
    getUserId: () => "@me:example.org",
    getDomain: () => "example.org",
    getRoom: () => ({ currentState, getMember: (id: string) => members[id] ?? null }),
} as unknown as MatrixClient;
const render = (ui: React.ReactElement): ReturnType<typeof rtlRender> =>
    rtlRender(<MatrixClientContext.Provider value={client}>{ui}</MatrixClientContext.Provider>);
const show = (data: object): string => {
    const { container, unmount } = render(<PlatformNoticeBody mxEvent={mkNotice(data)} />);
    const shown = [...container.querySelectorAll("p, .mx_LeveragersNotice_title, .mx_LeveragersNotice_detail, a")]
        .map((e) => e.textContent)
        .join(" | ");
    unmount();
    return shown;
};
const url = "https://app.leveragers.com/x";

afterEach(() => {
    for (const id of Object.keys(members)) delete members[id];
});

describe("PlatformNoticeBody", () => {
    it("says who shares an app and opens it in a new tab", () => {
        const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(app)} />);
        expect(container).toHaveTextContent("Ashad just shared an app with you");
        expect(screen.getByText("Lectures")).toBeInTheDocument();
        expect(screen.getByText("Books of the team")).toBeInTheDocument();
        const link = screen.getByRole("link", { name: "Open" });
        expect(link).toHaveAttribute("href", app.url);
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveAttribute("rel", "noreferrer noopener");
        expect(screen.queryByText("The whole text")).toBeNull();
    });

    it("says why a key is needed, and which agent asks", () => {
        const data = { kind: "key_request", service: "Axonaut", minutes: 15, url: "https://app.leveragers.com/x#t" };
        const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(data)} />);
        expect(container).toHaveTextContent("To connect Axonaut, Kimi needs your key");
        expect(container).toHaveTextContent("open for 15 minutes");
    });

    it("does not show the id of an agent that has no name", () => {
        const event = mkNotice({ kind: "usage_restored" });
        event.sender = new RoomMember("!room:example.org", "@kimi:example.org");
        const membership = { event: true, type: "m.room.member", room: "!room:example.org", user: "@kimi:example.org" };
        event.sender.setMembershipEvent(
            mkEvent({ ...membership, skey: "@kimi:example.org", content: { membership: "join" } } as any),
        );
        const { container } = render(<PlatformNoticeBody mxEvent={event} />);
        expect(container).toHaveTextContent("Your agent can reply to you again");
        expect(container).not.toHaveTextContent("@kimi");
    });

    it("gives the time a limit resets, and the day when it is another one", () => {
        const at = (ts: number, more = {}): string =>
            render(<PlatformNoticeBody mxEvent={mkNotice({ kind: "usage_limit", resets_at: ts, ...more })} />).container
                .textContent!;
        expect(at(TS + 3600_000, { will_resume: true })).toMatch(/resets at \S+.*Kimi will then pick up/);
        expect(at(TS + 48 * 3600_000)).toMatch(/resets on \S+ at/);
    });

    it("keeps the text of any other message, and in an export", () => {
        const { unmount } = render(<PlatformNoticeBody mxEvent={mkNotice()} />);
        expect(screen.getByText("The whole text")).toBeInTheDocument();
        unmount();
        render(<PlatformNoticeBody mxEvent={mkNotice(app)} forExport />);
        expect(screen.getByText("The whole text")).toBeInTheDocument();
    });

    const CARDS = [
        app,
        { kind: "skill_shared", by: "Ashad", title: "relances", url },
        { kind: "key_request", service: "Axonaut", url },
        { kind: "connect_request", service: "Gmail", minutes: 15, url },
        { kind: "integration_broken", service: "Gmail", account: "lea@example.org", url },
        { kind: "claude_login", url },
        { kind: "usage_limit", resets_at: TS + 48 * 3600_000, will_resume: true },
        { kind: "claude_restored" },
        { kind: "usage_restored" },
        { kind: "message_held", reason: "limit" },
        { kind: "message_held", reason: "claude_login", url },
        { kind: "message_unread" },
        { kind: "message_failed" },
    ];

    it("speaks to the reader when the message is about them, in their own room or a shared one", () => {
        for (const card of CARDS) expect(show({ ...card, for: "@me:example.org" })).toBe(show(card));
        expect(CARDS.map(show)).toMatchSnapshot();
    });

    it("names the person to the others, without a button nor anything to do", () => {
        members["@lea:example.org"] = { name: "Léa", membership: "join" };
        for (const card of CARDS) {
            const { container, unmount } = render(
                <PlatformNoticeBody mxEvent={mkNotice({ ...card, for: "@lea:example.org" })} />,
            );
            expect(container.querySelector("a, button")).toBeNull();
            expect(container).toHaveTextContent("Léa");
            expect(container.textContent).not.toMatch(/\byour?\b|lea@example.org/i);
            unmount();
        }
        expect(CARDS.map((card) => show({ ...card, for: "@lea:example.org" }))).toMatchSnapshot();
    });

    it("says « a member » for someone who is not in the room, and their name once members are loaded", () => {
        const { container } = render(
            <PlatformNoticeBody mxEvent={mkNotice({ kind: "message_failed", for: "@lea:example.org" })} />,
        );
        expect(container).toHaveTextContent("A member's message wasn't processed");
        members["@lea:example.org"] = { name: "Léa", membership: "join" };
        act(() => void currentState.emit(RoomStateEvent.Members));
        expect(container).toHaveTextContent("Léa's message wasn't processed");

        members["@lea:example.org"].membership = "leave";
        expect(show({ kind: "usage_limit", for: "@lea:example.org" })).toBe("A member has reached their usage limit");
        members["@lea:example.org"] = { name: "@lea:example.org", membership: "join" };
        expect(show({ kind: "usage_limit", for: "@lea:example.org" })).toBe("A member has reached their usage limit");
    });

    // Element adds the id to the name when several members have it
    it.each([
        ["Léa", "@lea:example.org", "Léa"],
        ["Léa", "@lea:other.org", "Léa"],
        ["Léa (@lea:example.org)", "@lea:example.org", "Léa (@lea)"],
        ["Léa (@lea:other.org)", "@lea:other.org", "Léa (@lea:other.org)"],
        ["Léa (@lea:example.org:8448)", "@lea:example.org:8448", "Léa (@lea:example.org:8448)"],
        ["Arnaud (@arnaud.coutin:example.org)", "@arnaud.coutin:example.org", "Arnaud (@arnaud.coutin)"],
    ])("calls %s, whose id is %s, « %s »", (name, id, shown) => {
        members[id] = { name, membership: "join" };
        expect(show({ kind: "usage_limit", for: id })).toBe(`${shown} has reached their usage limit`);
        members[id].membership = "leave";
        expect(show({ kind: "usage_limit", for: id })).toBe("A member has reached their usage limit");
    });

    it("tells two members apart as soon as the second one is loaded", () => {
        members["@lea:example.org"] = { name: "Léa", membership: "join" };
        const { container } = render(
            <PlatformNoticeBody mxEvent={mkNotice({ kind: "message_failed", for: "@lea:example.org" })} />,
        );
        members["@lea:example.org"].name = "Léa (@lea:example.org)";
        act(() => void currentState.emit(RoomStateEvent.Members));
        expect(container).toHaveTextContent("Léa (@lea)'s message wasn't processed");
    });

    it.each([
        ["Léa", false],
        ["Arnaud", true],
        ["Éliot", true],
        ["Hélène", true],
        ["Yves", true],
        ["Yann", false],
        ["Arnaud (@arnaud.coutin)", true],
    ])("elides « de » before %s: %s", (name, vowel) => {
        const spy = vi.spyOn(languageHandler, "_t");
        members["@x:example.org"] = { name, membership: "join" };
        show({ kind: "message_failed", for: "@x:example.org" });
        expect(spy).toHaveBeenCalledWith(`leveragers_notice|of_name${vowel ? "_vowel" : ""}`, { name });
        spy.mockRestore();
    });
});
