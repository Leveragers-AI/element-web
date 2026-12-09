/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect } from "vitest";

import UploadConfirmDialog from "./UploadConfirmDialog.tsx";

describe("<UploadConfirmDialog /> (Leveragers)", () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });

    it("shows a 4-line message field", () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} />);
        expect(screen.getByRole("textbox", { name: "Add a message" })).toHaveAttribute("rows", "4");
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
        expect(onFinished).toHaveBeenCalledWith(true, true, "");
    });

    it("sends all the files on Enter too", async () => {
        const onFinished = vi.fn();
        render(<UploadConfirmDialog file={file} totalFiles={2} onFinished={onFinished} />);
        await userEvent.type(screen.getByRole("textbox", { name: "Add a message" }), "Both files{Enter}");
        expect(onFinished).toHaveBeenCalledWith(true, true, "Both files");
    });

    it("keeps the typed message when files are added", async () => {
        render(<UploadConfirmDialog file={file} onFinished={vi.fn()} onAddFiles={vi.fn().mockReturnValue(2)} />);
        const field = screen.getByRole("textbox", { name: "Add a message" });
        await userEvent.type(field, "About these files");
        await userEvent.upload(screen.getByTestId("upload-add-files-input"), [new File(["b"], "b.txt")]);
        expect(field).toHaveValue("About these files");
    });
});
