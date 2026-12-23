/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { I18nApi } from "@element-hq/web-shared-components";

import UploadConfirmDialog from "./UploadConfirmDialog.tsx";
import QuestionDialog from "./QuestionDialog.tsx";
import Modal from "../../../Modal.tsx";
import { type ModuleApi } from "../../../modules/Api.ts";

describe("<UploadConfirmDialog /> (Leveragers)", () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });

    it("shows a 3-line message field", () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} />);
        expect(screen.getByRole("textbox", { name: "Add a message" })).toHaveAttribute("rows", "3");
    });

    it("has no Add files button when the caller cannot add files", () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} />);
        expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
    });

    it("adds the picked files, counts them in the title, and sends them all with Upload", async () => {
        const onAddFiles = vi.fn().mockReturnValue(3);
        const onFinished = vi.fn();
        render(<UploadConfirmDialog file={file} onFinished={onFinished} onAddFiles={onAddFiles} />);
        expect(screen.getByText("Upload files")).toBeInTheDocument();

        const picked = [
            new File(["b"], "b.txt", { type: "text/plain" }),
            new File(["c"], "c.txt", { type: "text/plain" }),
        ];
        await userEvent.upload(screen.getByTestId("upload-add-files-input"), picked);

        expect(onAddFiles).toHaveBeenCalledWith(picked);
        expect(screen.getByText("Upload 3 files")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Upload all" })).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Upload" }));
        expect(onFinished).toHaveBeenCalledWith(true, true, undefined, "");
    });

    it("sends all the files on Enter too", async () => {
        const onFinished = vi.fn();
        render(<UploadConfirmDialog file={file} totalFiles={2} onFinished={onFinished} />);
        await userEvent.type(screen.getByRole("textbox", { name: "Add a message" }), "Both files{Enter}");
        expect(onFinished).toHaveBeenCalledWith(true, true, undefined, "Both files");
    });

    it("keeps the typed message when files are added", async () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} onAddFiles={vi.fn().mockReturnValue(2)} />);
        const field = screen.getByRole("textbox", { name: "Add a message" });
        await userEvent.type(field, "About these files");
        await userEvent.upload(screen.getByTestId("upload-add-files-input"), [new File(["b"], "b.txt")]);
        expect(field).toHaveValue("About these files");
    });

    /** A drag event carrying `files`, as the browser sends it over the window. */
    function fileDrag(type: string, files: File[]): Event {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "dataTransfer", {
            value: { types: ["Files"], files, dropEffect: "none" },
        });
        return ev;
    }

    it("adds the files dropped on the window, with a hint while they are dragged", () => {
        const onAddFiles = vi.fn().mockReturnValue(2);
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} onAddFiles={onAddFiles} />);
        const dropped = [new File(["b"], "b.txt", { type: "text/plain" })];

        act(() => {
            window.dispatchEvent(fileDrag("dragenter", dropped));
        });
        expect(screen.getByText("Drop to add the files")).toBeInTheDocument();

        const drop = fileDrag("drop", dropped);
        act(() => {
            window.dispatchEvent(drop);
        });
        expect(drop.defaultPrevented).toBe(true);
        expect(onAddFiles).toHaveBeenCalledWith(dropped);
        expect(screen.queryByText("Drop to add the files")).toBeNull();
        expect(screen.getByText("Upload 2 files")).toBeInTheDocument();
    });

    it("ignores drops when the caller cannot add files", () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} />);
        const drop = fileDrag("drop", [new File(["b"], "b.txt")]);
        act(() => {
            window.dispatchEvent(drop);
        });
        expect(drop.defaultPrevented).toBe(false);
    });

    describe("file strip", () => {
        const image = new File(["png"], "photo.png", { type: "image/png" });
        const pdf = new File(["pdf"], "rapport.pdf", { type: "application/pdf" });

        it("is not shown for a single file", () => {
            render(<UploadConfirmDialog file={file} files={[file]} onFinished={vi.fn()} />);
            expect(screen.queryByRole("list")).toBeNull();
        });

        it("shows every file, the current one marked, images as thumbnails and others with their extension", () => {
            render(<UploadConfirmDialog file={image} files={[image, pdf, file]} totalFiles={3} onFinished={vi.fn()} />);
            const tiles = screen.getAllByRole("listitem");
            expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual(["photo.png", "rapport.pdf", "notes.txt"]);
            expect(tiles[0]).toHaveAttribute("aria-current", "true");
            expect(tiles[1]).not.toHaveAttribute("aria-current");
            expect(tiles[0].querySelector("img")).not.toBeNull();
            expect(tiles[1]).toHaveTextContent("PDF");
            expect(tiles[2]).toHaveTextContent("TXT");
        });

        it("shows the files added from the dialog", async () => {
            const files = [file];
            const onAddFiles = (added: File[]): number => files.push(...added);
            render(<UploadConfirmDialog file={file} files={files} onFinished={vi.fn()} onAddFiles={onAddFiles} />);
            await userEvent.upload(screen.getByTestId("upload-add-files-input"), [pdf]);
            expect(screen.getAllByRole("listitem")).toHaveLength(2);
        });
    });

    // Modal shows one dialog at a time: a dialog opened over this one (a file too large for the server) unmounts it
    // until it closes.
    describe("under another dialog", () => {
        let originalMxModuleApi: ModuleApi;

        beforeEach(() => {
            // Required for the i18n context around a dialog shown by Modal.
            originalMxModuleApi = window.mxModuleApi;
            window.mxModuleApi = { i18n: new I18nApi() } as ModuleApi;
        });

        afterEach(() => {
            Modal.forceCloseAllModals();
            window.mxModuleApi = originalMxModuleApi;
        });

        it("comes back with its message and its files", async () => {
            const files = [file];
            const onAddFiles = (added: File[]): number => files.push(...added);
            Modal.createDialog(UploadConfirmDialog, { file, files, onAddFiles });
            await userEvent.type(await screen.findByRole("textbox", { name: "Add a message" }), "About these files");
            await userEvent.upload(screen.getByTestId("upload-add-files-input"), [
                new File(["b"], "b.txt", { type: "text/plain" }),
            ]);
            expect(screen.getByText("Upload 2 files")).toBeInTheDocument();

            const over = Modal.createDialog(QuestionDialog, {
                title: "Over the upload",
                description: "",
                button: "OK",
            });
            await screen.findByText("Over the upload");
            expect(screen.queryByRole("textbox", { name: "Add a message" })).toBeNull();
            over.close();

            expect(await screen.findByRole("textbox", { name: "Add a message" })).toHaveValue("About these files");
            expect(screen.getByText("Upload 2 files")).toBeInTheDocument();
        });
    });
});
