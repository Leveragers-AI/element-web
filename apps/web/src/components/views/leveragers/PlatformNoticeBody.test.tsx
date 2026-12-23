/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { render, screen } from "test-utils-rtl";

import { mkEvent } from "test-utils";
import { PlatformNoticeBody } from "./PlatformNoticeBody";
import { NOTICE_KEY } from "../../../utils/leveragers/platformNotice";

vi.mock("../messages/TextualBodyFactory", () => ({
    TextualBodyFactory: ({ mxEvent }: { mxEvent: MatrixEvent }) => <p>{mxEvent.getContent().body}</p>,
}));

const TS = new Date(2026, 11, 23, 15, 0).getTime();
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
});
