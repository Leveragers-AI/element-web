/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import { MBodyTileViewModel } from "./MBodyTileViewModel";
import { type MediaEventHelper } from "../../utils/MediaEventHelper";
import { FileDownloader } from "../../utils/FileDownloader";
import { documentMediaForEvent } from "../../utils/documentViewer";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import Modal from "../../Modal";

const MB = 1024 * 1024;
const PAGE = "<!doctype html><h1>Rapport</h1>";
const PAGE_WITH_CODE = "<!doctype html><div id=app></div><script>draw()</script>";

function tile(
    name: string,
    mimetype: string,
    read: () => Promise<Blob>,
    size = 2048,
): { vm: MBodyTileViewModel; mxEvent: MatrixEvent; source: ReturnType<typeof vi.fn> } {
    const mxEvent = new MatrixEvent({
        event_id: `$${name}`,
        room_id: "!room:example.org",
        sender: "@agent:example.org",
        type: EventType.RoomMessage,
        content: { body: name, msgtype: MsgType.File, url: `mxc://example.org/${name}`, info: { mimetype, size } },
    });
    const source = vi.fn(read);
    const helper = {
        fileName: name,
        media: { srcMxc: `mxc://example.org/${name}` },
        sourceBlob: {
            get value() {
                return source();
            },
        },
    } as unknown as MediaEventHelper;
    return { vm: new MBodyTileViewModel(mxEvent, helper), mxEvent, source };
}

const entry = (vm: MBodyTileViewModel) => vm.getSnapshot().entries[0];
const page = (text: string) => () => Promise.resolve(new Blob([text], { type: "text/html" }));

describe("MBodyTileViewModel", () => {
    let download: ReturnType<typeof vi.spyOn>;
    let dispatch: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        download = vi.spyOn(FileDownloader.prototype, "download").mockResolvedValue(undefined);
        dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("opens an HTML page without code, and hands the viewer the file already read", async () => {
        const { vm, mxEvent, source } = tile("rapport.html", "text/html", page(PAGE));
        expect(entry(vm).clickLabel).toBe("Open document");

        entry(vm).onClick!();
        await vi.waitFor(() =>
            expect(dispatch).toHaveBeenCalledWith({ action: Action.OpenDocumentViewer, event: mxEvent }),
        );
        expect(download).not.toHaveBeenCalled();
        await expect((await documentMediaForEvent(mxEvent)!.blob()).text()).resolves.toBe(PAGE);
        // Both reads go to the card's helper, which keeps the file it has fetched.
        expect(source).toHaveBeenCalledTimes(2);
    });

    it("downloads an HTML page that hides something to load, instead of opening a refused preview", async () => {
        const hidden = '<style>/* <iframe src="https://tracker.example"></iframe> */</style><p>Rapport</p>';
        const { vm } = tile("rapport.html", "text/html", page(hidden));

        entry(vm).onClick!();
        await vi.waitFor(() => expect(entry(vm).body).toBe("Downloaded, open it in your browser"));

        expect(download).toHaveBeenCalledTimes(1);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("downloads an HTML page with code instead of opening a panel, and says where to open it", async () => {
        const { vm } = tile("maquette.html", "text/html", page(PAGE_WITH_CODE));

        entry(vm).onClick!();
        await vi.waitFor(() => expect(entry(vm).body).toBe("Downloaded, open it in your browser"));

        expect(download).toHaveBeenCalledTimes(1);
        expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: "maquette.html" }));
        expect(dispatch).not.toHaveBeenCalled();
        // From now on it is a file to download.
        expect(entry(vm).clickLabel).toBe("Download");
        expect(entry(vm).buttonsOnHover).toBeFalsy();
        entry(vm).onClick!();
        await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    });

    it.each([
        ["page.html", "text/html", 26 * MB, "Download"],
        ["page.html", "text/html", 9 * MB, "Open document"],
        ["donnees.json", "application/json", 6 * MB, "Download"],
        ["donnees.json", "application/json", 4 * MB, "Open document"],
        ["notes.md", "text/markdown", 3 * MB, "Download"],
    ])("goes by the declared size before the click: %s (%s, %s bytes) → %s", (name, mimetype, size, label) => {
        expect(entry(tile(name, mimetype, page(""), size).vm).clickLabel).toBe(label);
    });

    it("downloads a page heavier than its sender declared", async () => {
        const heavy = { size: 26 * MB } as Blob;
        const { vm } = tile("page.html", "text/html", () => Promise.resolve(heavy));

        entry(vm).onClick!();
        await vi.waitFor(() => expect(download).toHaveBeenCalledWith({ blob: heavy, name: "page.html" }));
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("downloads a page whose text alone is too heavy to lay out, not one heavy with images", async () => {
        const text = tile("journal.html", "text/html", page(PAGE + "<p>ligne</p>".repeat(500_000)), 6 * MB);
        entry(text.vm).onClick!();
        await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
        expect(dispatch).not.toHaveBeenCalled();

        const image = `<img src="data:image/png;base64,${"A".repeat(6 * MB)}">`;
        const images = tile("photos.html", "text/html", page(PAGE + image), 6 * MB);
        entry(images.vm).onClick!();
        await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
        expect(download).toHaveBeenCalledTimes(1);
    });

    it("says what it waits for when reading is slow, and ignores a second click", async () => {
        vi.useFakeTimers();
        let done!: (blob: Blob) => void;
        const { vm, source } = tile("maquette.html", "text/html", () => new Promise((resolve) => (done = resolve)));

        entry(vm).onClick!();
        entry(vm).onClick!();
        expect(entry(vm).body).toBe("2 KB");
        await vi.advanceTimersByTimeAsync(300);
        expect(entry(vm).body).toBe("Opening…");
        expect(source).toHaveBeenCalledTimes(1);

        vi.useRealTimers();
        done(new Blob([PAGE_WITH_CODE]));
        await vi.waitFor(() => expect(entry(vm).body).toBe("Downloaded, open it in your browser"));
    });

    it("opens once on a double click", async () => {
        const { vm } = tile("rapport.html", "text/html", page(PAGE));

        entry(vm).onClick!();
        entry(vm).onClick!();
        await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it("does not open over another document clicked in the meantime", async () => {
        let done!: (blob: Blob) => void;
        const slow = tile("lente.html", "text/html", () => new Promise((resolve) => (done = resolve)));
        const other = tile("donnees.csv", "text/csv", page(""));

        entry(slow.vm).onClick!();
        entry(other.vm).onClick!();
        done(new Blob([PAGE]));
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(dispatch).toHaveBeenCalledWith({ action: Action.OpenDocumentViewer, event: other.mxEvent });
    });

    it("reports a file that cannot be read, then really tries again", async () => {
        vi.useFakeTimers();
        const dialog = vi.spyOn(Modal, "createDialog").mockReturnValue({} as ReturnType<typeof Modal.createDialog>);
        const { vm, source } = tile("rapport.html", "text/html", () => Promise.reject(new Error("offline")));

        entry(vm).onClick!();
        await vi.advanceTimersByTimeAsync(1100);
        expect(dialog).toHaveBeenCalledTimes(1);
        expect(entry(vm).body).toBe("2 KB");
        expect(source).toHaveBeenCalledTimes(2);

        entry(vm).onClick!();
        expect(source).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(1100);
    });
});
