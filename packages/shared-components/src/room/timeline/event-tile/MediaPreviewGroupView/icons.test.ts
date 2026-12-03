/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render } from "@test-utils";
import { describe, expect, it } from "vitest";

import { attachmentIcon, linkIcon } from "./icons";

describe("icons", () => {
    it("returns a decorative file icon for attachments of an unknown type", () => {
        const { icon, color } = attachmentIcon("application/octet-stream");

        expect(color).toEqual("var(--cpd-color-text-decorative-4)");
        const { container } = render(icon);
        expect(container.querySelector("svg")).toBeInTheDocument();
        expect(container.querySelector("svg[data-file-type]")).toBeNull();
    });

    // Leveragers: the file's type is shown on its icon
    it("labels the icon with the file's type, from its name first, then its mime type", () => {
        const label = (mime?: string, name?: string): string | null =>
            render(attachmentIcon(mime, name).icon).container.querySelector("svg")!.getAttribute("data-file-type");

        expect(label("application/pdf")).toEqual("PDF");
        expect(label("application/octet-stream", "note.md")).toEqual("MD");
        expect(label(undefined, "chantiers.CSV")).toEqual("CSV");
        expect(label("application/zip", "archive")).toEqual("ZIP");
        expect(label("application/octet-stream", "plan.dwg")).toEqual("DWG");
        expect(label("image/png", "capture.jpeg")).toEqual("JPG");
        expect(label("image/heic")).toEqual("IMG");
        expect(label("application/octet-stream", "sans-extension")).toBeNull();
    });

    it("returns a decorative link icon for URL previews", () => {
        const { icon, color } = linkIcon();

        expect(color).toEqual("var(--cpd-color-text-decorative-4)");
        const { container } = render(icon);
        expect(container.querySelector("svg")).toBeInTheDocument();
    });

    it("uses different icons for attachments and links", () => {
        const { container: attachment } = render(attachmentIcon().icon);
        const { container: link } = render(linkIcon().icon);

        expect(attachment.innerHTML).not.toEqual(link.innerHTML);
    });
});
