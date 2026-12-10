/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { secureRandomString } from "matrix-js-sdk/src/randomstring";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

import UploadConfirmDialog from "./UploadConfirmDialog.tsx";

/**
 * The shared media preview tile hides the image until it has loaded it once out of band, which jsdom
 * never does: it fires neither `load` nor `error` for a real element. Stub the loader so the preview
 * settles into its loaded state.
 */
class MockImage {
    public onload: (() => void) | null = null;
    public onerror: ((error: unknown) => void) | null = null;
    public naturalWidth = 320;
    public naturalHeight = 240;
    private internalSrc = "";

    public get src(): string {
        return this.internalSrc;
    }

    public set src(value: string) {
        this.internalSrc = value;
        setTimeout(() => this.onload?.(), 0);
    }
}

/**
 * The video and audio tiles probe their source the same way, through a detached element that
 * happy-dom never loads either. Resolve the probe as soon as a source is set.
 */
function mockMediaElement(element: HTMLElement): void {
    Object.defineProperties(element, {
        videoWidth: { configurable: true, value: 320 },
        videoHeight: { configurable: true, value: 240 },
        src: {
            configurable: true,
            get: () => element.getAttribute("src") ?? "",
            set: (value: string) => {
                element.setAttribute("src", value);
                setTimeout(() => (element as HTMLMediaElement).onloadedmetadata?.(new Event("loadedmetadata")), 0);
            },
        },
    });
}

describe("<UploadConfirmDialog />", () => {
    const originalImage = window.Image;
    const createElement = document.createElement.bind(document);

    beforeEach(() => {
        window.Image = MockImage as unknown as typeof window.Image;
        vi.spyOn(document, "createElement").mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
            const element = createElement(tagName, options);
            if (tagName === "video" || tagName === "audio") mockMediaElement(element);
            return element;
        }) as typeof document.createElement);
    });

    afterEach(() => {
        window.Image = originalImage;
        vi.mocked(document.createElement).mockRestore();
    });

    it("should display image preview", async () => {
        const url = "blob:null/1234-5678-9101-1121";
        vi.spyOn(URL, "createObjectURL").mockReturnValue(url);

        const file = new File([secureRandomString(1024 * 124)], "image.png", { type: "image/png" });
        const { asFragment, getByRole } = render(
            <UploadConfirmDialog file={file} currentIndex={0} totalFiles={1} onFinished={vi.fn()} />,
        );

        // The preview labels the image with the file name.
        await waitFor(() => expect(getByRole("img", { name: "image.png" })).toHaveAttribute("src", url));
        expect(asFragment()).toMatchSnapshot();
    });
    it.each([
        ["video", "video/mp4", "clip.mp4"],
        ["audio", "audio/ogg", "voice.ogg"],
    ])("should display %s preview", async (tag, type, name) => {
        const url = "blob:null/1234-5678-9101-1121";
        vi.spyOn(URL, "createObjectURL").mockReturnValue(url);

        const file = new File([secureRandomString(1024 * 124)], name, { type });
        const { container } = render(
            <UploadConfirmDialog file={file} currentIndex={0} totalFiles={1} onFinished={vi.fn()} />,
        );

        await waitFor(() => expect(container.querySelector(tag)).toHaveAttribute("src", url));
    });

    it("should display a file with no media preview", () => {
        const file = new File(["hello"], "notes.txt", { type: "text/plain" });
        const { container, getByText } = render(
            <UploadConfirmDialog file={file} currentIndex={0} totalFiles={1} onFinished={vi.fn()} />,
        );

        expect(getByText("notes.txt")).toBeInTheDocument();
        expect(container.querySelector("img, video, audio")).toBeNull();
    });

    describe("message sent with the file", () => {
        const file = new File(["hello"], "notes.txt", { type: "text/plain" });

        it("gives no message when nothing was typed", async () => {
            const onFinished = vi.fn();
            const { getByRole } = render(<UploadConfirmDialog file={file} onFinished={onFinished} />);

            await userEvent.click(getByRole("button", { name: "Upload" }));

            expect(onFinished).toHaveBeenCalledWith(true, false, "");
        });

        it("focuses the message field so the user can type straight away", () => {
            const { getByRole } = render(<UploadConfirmDialog file={file} onFinished={vi.fn()} />);

            expect(getByRole("textbox", { name: "Add a message" })).toHaveFocus();
        });

        it("gives the typed message, trimmed, when Upload is clicked", async () => {
            const onFinished = vi.fn();
            const { getByRole } = render(<UploadConfirmDialog file={file} onFinished={onFinished} />);

            await userEvent.type(getByRole("textbox", { name: "Add a message" }), "  Please summarise this  ");
            await userEvent.click(getByRole("button", { name: "Upload" }));

            expect(onFinished).toHaveBeenCalledWith(true, false, "Please summarise this");
        });

        it("uploads with the message on Enter, and Shift+Enter starts a new line", async () => {
            const onFinished = vi.fn();
            const { getByRole } = render(<UploadConfirmDialog file={file} onFinished={onFinished} />);
            const field = getByRole("textbox", { name: "Add a message" });

            await userEvent.type(field, "First line{Shift>}{Enter}{/Shift}Second line");
            expect(onFinished).not.toHaveBeenCalled();
            expect(field).toHaveValue("First line\nSecond line");

            await userEvent.type(field, "{Enter}");
            expect(onFinished).toHaveBeenCalledWith(true, false, "First line\nSecond line");
        });

        it("starts with the text already typed in the composer, ready to go on typing", async () => {
            const onFinished = vi.fn();
            const { getByRole } = render(
                <UploadConfirmDialog file={file} onFinished={onFinished} initialCaption="From the composer" />,
            );
            const field = getByRole("textbox", { name: "Add a message" });

            expect(field).toHaveValue("From the composer");
            expect((field as HTMLTextAreaElement).selectionStart).toBe("From the composer".length);
            await userEvent.type(field, ", and more");
            await userEvent.click(getByRole("button", { name: "Upload" }));

            expect(onFinished).toHaveBeenCalledWith(true, false, "From the composer, and more");
        });

        it("sends all the files, with the typed message on the first one", async () => {
            const onFinished = vi.fn();
            const { getByRole, queryByRole } = render(
                <UploadConfirmDialog file={file} currentIndex={0} totalFiles={2} onFinished={onFinished} />,
            );
            // Leveragers: a single Upload button, no Upload all.
            expect(queryByRole("button", { name: "Upload all" })).toBeNull();

            await userEvent.type(getByRole("textbox", { name: "Add a message" }), "For the first file");
            await userEvent.click(getByRole("button", { name: "Upload" }));

            expect(onFinished).toHaveBeenCalledWith(true, true, "For the first file");
        });
    });
});
