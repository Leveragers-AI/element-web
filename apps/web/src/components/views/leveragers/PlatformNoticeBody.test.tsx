/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    type MatrixClient,
    type MatrixEvent,
    RoomMember,
    RoomStateEvent,
    TypedEventEmitter,
} from "matrix-js-sdk/src/matrix";
import { act, fireEvent, render as rtlRender, screen } from "test-utils-rtl";

import { mkEvent } from "test-utils";
import { PlatformNoticeBody } from "./PlatformNoticeBody";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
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

    describe("a secret", () => {
        const VALUE = "  demo value 1\n\tdemo value 2 ";
        const MINUTE = 60_000;
        const secret = { kind: "secret", title: "Demo key", value: VALUE, expires_at: TS + 15 * MINUTE };
        const shown = (container: HTMLElement): string | null => container.querySelector("pre")!.textContent;
        const click = (name: string): Promise<void> =>
            act(async () => void fireEvent.click(screen.getByRole("button", { name })));

        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(TS);
        });
        afterEach(() => {
            vi.useRealTimers();
            vi.restoreAllMocks();
        });

        it("is masked by dots that do not tell its length, and is nowhere in the page", () => {
            const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            expect(container).toHaveTextContent("Demo key");
            expect(container).toHaveTextContent(/Disappears at \S+/);
            expect(container).not.toHaveTextContent("The whole text");
            expect(document.documentElement.outerHTML).not.toContain("demo value");
            const dots = shown(container);
            expect(dots).toMatch(/^•+$/);
            expect(container.querySelector("pre")).toHaveAttribute("aria-hidden", "true");

            const other = render(<PlatformNoticeBody mxEvent={mkNotice({ ...secret, value: "x" })} />);
            expect(shown(other.container)).toBe(dots);
        });

        it("shows its value as it was sent, hides it again, and is masked at the next opening", async () => {
            const { container, unmount } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            await click("Show");
            expect(shown(container)).toBe(VALUE);
            expect(container.querySelector("pre")).not.toHaveAttribute("aria-hidden");
            await click("Hide");
            expect(document.documentElement.outerHTML).not.toContain("demo value");

            await click("Show");
            unmount();
            render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            expect(document.documentElement.outerHTML).not.toContain("demo value");
        });

        it("copies the exact value without showing it, and says so for a moment", async () => {
            const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
            render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            await click("Copy");
            expect(writeText).toHaveBeenCalledExactlyOnceWith(VALUE);
            expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
            expect(document.documentElement.outerHTML).not.toContain("demo value");
            act(() => void vi.advanceTimersByTime(2000));
            expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
        });

        it("does not say « Copied » when the browser refuses, nor log the value", async () => {
            vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));
            const log = vi.spyOn(console, "error").mockImplementation(() => {});
            render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            await click("Copy");
            expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
            expect(log.mock.calls.flat().map(String).join()).not.toContain("demo value");
        });

        it("is gone when the message is opened too late", () => {
            vi.setSystemTime(secret.expires_at);
            const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            expect(container).toHaveTextContent("Demo keyThis secret is no longer shown.");
            expect(container.querySelector("pre, button")).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
        });

        it("goes away on time while it is on screen, even shown", async () => {
            const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            await click("Show");
            act(() => void vi.advanceTimersByTime(15 * MINUTE - 1));
            expect(shown(container)).toBe(VALUE);
            act(() => void vi.advanceTimersByTime(1));
            expect(container).toHaveTextContent("This secret is no longer shown.");
            expect(container.querySelector("pre, button")).toBeNull();
            expect(document.documentElement.outerHTML).not.toContain("demo value");
        });

        it("goes away when the computer wakes up after the time", () => {
            const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            vi.setSystemTime(TS + 60 * MINUTE);
            act(() => void vi.advanceTimersByTime(1000));
            expect(container).toHaveTextContent("This secret is no longer shown.");
        });

        it("stays when it goes away later than one timer can wait", () => {
            const { container } = render(
                <PlatformNoticeBody mxEvent={mkNotice({ ...secret, expires_at: TS + 60 * 24 * 60 * MINUTE })} />,
            );
            act(() => void vi.advanceTimersByTime(MINUTE));
            expect(container.querySelector("pre")).not.toBeNull();
        });

        it("leaves no timer behind", async () => {
            vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
            const { unmount } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} />);
            await click("Copy");
            unmount();
            expect(vi.getTimerCount()).toBe(0);
        });

        it("gives its text, not its value, in an export", () => {
            const { container } = render(<PlatformNoticeBody mxEvent={mkNotice(secret)} forExport />);
            expect(container.textContent).toBe("The whole text");
        });
    });

    it("calls someone by their name, unless they left", () => {
        members["@lea:other.org"] = { name: "Léa", membership: "join" };
        expect(show({ kind: "usage_limit", for: "@lea:other.org" })).toBe("Léa has reached their usage limit");
        members["@lea:other.org"].membership = "leave";
        expect(show({ kind: "usage_limit", for: "@lea:other.org" })).toBe("A member has reached their usage limit");
    });

    it("tells two members apart as soon as the second one is loaded", () => {
        const userId = "@lea:example.org";
        members[userId] = { name: "Léa", membership: "join" };
        const { container } = render(
            <PlatformNoticeBody mxEvent={mkNotice({ kind: "message_failed", for: userId })} />,
        );
        expect(container).toHaveTextContent("Léa's message wasn't processed");

        // Element adds the id to the name when several members have it
        members["@lea.m:example.org"] = { name: "Léa (@lea.m:example.org)", membership: "join" };
        Object.assign(members[userId], { name: `Léa (${userId})`, rawDisplayName: "Léa", userId, disambiguate: true });
        const state = {
            getMember: (id: string) => members[id] ?? null,
            getUserIdsWithDisplayName: () => Object.keys(members),
        };
        const peg = vi.spyOn(MatrixClientPeg, "get").mockReturnValue({
            ...client,
            getRoom: () => ({ currentState: state }),
        } as unknown as MatrixClient);
        act(() => void currentState.emit(RoomStateEvent.Members));
        expect(container).toHaveTextContent("Léa (@lea)'s message wasn't processed");
        peg.mockRestore();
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
