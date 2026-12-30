/*
Copyright 2026 Element Creations Ltd.
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import "vitest-canvas-mock";
import {
    type ISendEventResponse,
    type MatrixClient,
    MatrixError,
    RelationType,
    type UploadResponse,
} from "matrix-js-sdk/src/matrix";
import { type ImageInfo } from "matrix-js-sdk/src/types";
import encrypt, { type IEncryptedFile } from "matrix-encrypt-attachment";
import { createTestClient, flushPromises, mkEvent } from "test-utils";
import { act, renderHook } from "test-utils-rtl";

import ContentMessages, { UploadCanceledError, uploadFile } from "./ContentMessages";
import { clearUploadedMediaCache, queryUploadedMediaCache } from "./utils/UploadedMediaCache";
import { doMaybeLocalRoomAction } from "./utils/local-room";
import defaultDispatcher from "./dispatcher/dispatcher";
import { BlurhashEncoder } from "./BlurhashEncoder";
import Modal from "./Modal";
import ErrorDialog from "./components/views/dialogs/ErrorDialog";
import UploadConfirmDialog from "./components/views/dialogs/UploadConfirmDialog";
import UploadFailureDialog from "./components/views/dialogs/UploadFailureDialog";
import { _t } from "./languageHandler";
import { PosthogAnalytics } from "./PosthogAnalytics";
import SettingsStore from "./settings/SettingsStore";
import { SettingLevel } from "./settings/SettingLevel";
import { stripFileMetadata } from "./utils/media/stripFileMetadata";
import { MetadataStripError } from "./utils/media/MetadataStripError";
import { useKeptCaption } from "./utils/leveragers/uploadDialog";

vi.mock("matrix-encrypt-attachment", () => ({ default: { encryptAttachment: vi.fn().mockResolvedValue({}) } }));

vi.mock("./BlurhashEncoder", () => ({
    BlurhashEncoder: {
        instance: {
            getBlurhash: vi.fn(),
        },
    },
}));

vi.mock("./utils/local-room", () => ({
    doMaybeLocalRoomAction: vi.fn(),
}));

vi.mock("./utils/media/stripFileMetadata", async (importOriginal) => ({
    ...(await importOriginal()),
    // Most tests send placeholder files which are not valid media, so pass them through unchanged.
    stripFileMetadata: vi.fn(async (file: File) => file),
}));

const createElement = document.createElement.bind(document);

vi.stubGlobal("OffscreenCanvas", undefined);

describe("ContentMessages", () => {
    const stickerUrl = "https://example.com/sticker";
    const roomId = "!room:example.com";
    const imageInfo = {} as unknown as ImageInfo;
    const text = "test sticker";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let prom: Promise<ISendEventResponse>;

    beforeEach(() => {
        client = createTestClient();
        contentMessages = new ContentMessages();
        prom = Promise.resolve<ISendEventResponse>({ event_id: "$event_id" });
    });

    describe("sendStickerContentToRoom", () => {
        beforeEach(() => {
            vi.mocked(client.sendStickerMessage).mockReturnValue(prom);
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>, client?: MatrixClient) => {
                    return fn(roomId);
                },
            );
        });

        it("should forward the call to doMaybeLocalRoomAction", async () => {
            await contentMessages.sendStickerContentToRoom(stickerUrl, roomId, null, imageInfo, text, client);
            expect(client.sendStickerMessage).toHaveBeenCalledWith(roomId, null, stickerUrl, imageInfo, text);
        });
    });

    describe("sendContentToRoom", () => {
        const roomId = "!roomId:server";
        beforeEach(() => {
            Object.defineProperty(global.Image.prototype, "src", {
                // Define the property setter
                configurable: true,
                set(src) {
                    window.setTimeout(() => this.onload());
                },
            });
            Object.defineProperty(global.Image.prototype, "height", {
                configurable: true,
                get() {
                    return 600;
                },
            });
            Object.defineProperty(global.Image.prototype, "width", {
                configurable: true,
                get() {
                    return 800;
                },
            });
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
            vi.mocked(BlurhashEncoder.instance.getBlurhash).mockResolvedValue("blurhashstring");
        });

        it("should use m.image for image files", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.image",
                }),
            );
        });

        it("should use m.image for PNG files which cannot be parsed but successfully thumbnail", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/png" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.image",
                }),
            );
        });

        it("should fall back to m.file for invalid image files", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            vi.mocked(BlurhashEncoder.instance.getBlurhash).mockRejectedValue("NOT_AN_IMAGE");
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                }),
            );
        });

        it("should use m.video for video files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "video") {
                    (<HTMLVideoElement>element).load = vi.fn();
                    (<HTMLVideoElement>element).play = () => element.onloadeddata!(new Event("loadeddata"));
                    (<HTMLVideoElement>element).pause = vi.fn();
                    Object.defineProperty(element, "videoHeight", {
                        get() {
                            return 600;
                        },
                    });
                    Object.defineProperty(element, "videoWidth", {
                        get() {
                            return 800;
                        },
                    });
                    Object.defineProperty(element, "duration", {
                        get() {
                            return 123;
                        },
                    });
                }
                return element;
            });

            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "video/mp4" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.video",
                    info: expect.objectContaining({
                        duration: 123000,
                    }),
                }),
            );
        });

        it("should use m.audio for audio files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "audio") {
                    Object.defineProperty(element, "duration", {
                        get() {
                            return 621;
                        },
                    });
                    Object.defineProperty(element, "src", {
                        set() {
                            element.onloadedmetadata!(new Event("loadedmetadata"));
                        },
                    });
                }
                return element;
            });

            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "audio/mp3" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.audio",
                    info: expect.objectContaining({
                        duration: 621000,
                    }),
                }),
            );
        });

        it("should fall back to m.file for invalid audio files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "audio") {
                    Object.defineProperty(element, "src", {
                        set() {
                            element.onerror!("fail");
                        },
                    });
                }
                return element;
            });
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "audio/mp3" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                }),
            );
        });

        it("should default to name 'Attachment' if file doesn't have a name", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "", { type: "text/plain" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                    body: "Attachment",
                }),
            );
        });

        it("should send a typed message as the caption of the file (MSC2530)", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "report.pdf", { type: "application/pdf" });
            await contentMessages.sendContentToRoom(
                file,
                roomId,
                undefined,
                client,
                undefined,
                undefined,
                undefined,
                "  Please summarise this report  ",
            );
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    msgtype: "m.file",
                    body: "Please summarise this report",
                    filename: "report.pdf",
                }),
            );
        });

        it.each([undefined, "", "   "])("should send the file name alone when the caption is %j", async (caption) => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "report.pdf", { type: "application/pdf" });
            await contentMessages.sendContentToRoom(
                file,
                roomId,
                undefined,
                client,
                undefined,
                undefined,
                undefined,
                caption,
            );
            const content = vi.mocked(client.sendMessage).mock.calls[0][2] as unknown as Record<string, unknown>;
            expect(content.body).toBe("report.pdf");
            expect(content).not.toHaveProperty("filename");
        });

        it("should keep RoomUpload's total and loaded values up to date", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "", { type: "text/plain" });
            const prom = contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            const [upload] = contentMessages.getCurrentUploads();

            expect(upload.loaded).toBe(0);
            expect(upload.total).toBe(file.size);
            await flushPromises();
            const { progressHandler } = vi.mocked(client.uploadContent).mock.calls[0][1]!;
            progressHandler!({ loaded: 123, total: 1234 });
            expect(upload.loaded).toBe(123);
            expect(upload.total).toBe(1234);
            await prom;
        });

        it("properly handles replies", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            const replyToEvent = mkEvent({
                type: "m.room.message",
                user: "@bob:test",
                room: roomId,
                content: {},
                event: true,
            });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, replyToEvent);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    "url": "mxc://server/file",
                    "msgtype": "m.image",
                    "m.mentions": {
                        user_ids: ["@bob:test"],
                    },
                }),
            );
        });

        it("handles 413 error", async () => {
            vi.mocked(client.uploadContent).mockRejectedValue(
                new MatrixError(
                    {
                        errcode: "M_TOO_LARGE",
                        error: "File size limit exceeded",
                    },
                    413,
                ),
            );
            const file = new File([], "fileName", { type: "image/jpeg" });
            const dialogSpy = vi.spyOn(Modal, "createDialog");
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(dialogSpy).toHaveBeenCalledWith(
                ErrorDialog,
                expect.objectContaining({
                    description: _t("upload_failed_size", { fileName: "fileName" }),
                }),
            );
            dialogSpy.mockRestore();
        });

        it.each([
            ["sent", true, false],
            ["not sent", false, true],
        ])("calls onFailed only when the file is %s", async (_, uploads, failed) => {
            if (uploads) vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            else vi.mocked(client.uploadContent).mockRejectedValue(new Error("network down"));
            const onFailed = vi.fn();
            const file = new File([], "report.pdf", { type: "application/pdf" });
            await contentMessages.sendContentToRoom(
                file,
                roomId,
                undefined,
                client,
                undefined,
                undefined,
                undefined,
                "Hi",
                onFailed,
            );
            expect(onFailed).toHaveBeenCalledTimes(failed ? 1 : 0);
        });
    });

    describe("sendContentToRoom metadata", () => {
        const roomId = "!roomId:server";
        const file = new File(["text with metadata"], "notes.txt", { type: "text/plain" });
        const strippedFile = new File(["text"], "notes.txt", { type: "text/plain" });

        beforeEach(() => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        });

        afterEach(async () => {
            vi.restoreAllMocks();
            vi.mocked(stripFileMetadata).mockReset();
            await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
        });

        it("removes metadata before uploading when the labs feature is enabled", async () => {
            await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
            vi.mocked(stripFileMetadata).mockResolvedValue(strippedFile);

            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);

            expect(stripFileMetadata).toHaveBeenCalledWith(file);
            expect(client.uploadContent).toHaveBeenCalledWith(strippedFile, expect.anything());
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({ info: expect.objectContaining({ size: strippedFile.size }) }),
            );
        });

        it("uploads the original file when asked not to remove metadata", async () => {
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined, undefined, false);

            expect(stripFileMetadata).not.toHaveBeenCalled();
            expect(client.uploadContent).toHaveBeenCalledWith(file, expect.anything());
        });

        it("does not remove metadata when the labs feature is disabled", async () => {
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);

            expect(stripFileMetadata).not.toHaveBeenCalled();
        });

        it("does not send the file if its metadata can't be removed", async () => {
            vi.mocked(stripFileMetadata).mockRejectedValue(new MetadataStripError("Not a JPEG"));
            const dialogSpy = vi.spyOn(Modal, "createDialog");

            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined, undefined, true);

            expect(client.uploadContent).not.toHaveBeenCalled();
            expect(client.sendMessage).not.toHaveBeenCalled();
            expect(dialogSpy).toHaveBeenCalledWith(
                ErrorDialog,
                expect.objectContaining({
                    description: _t("upload_failed_metadata", {
                        fileName: "notes.txt",
                        option: _t("upload_file|strip_metadata"),
                    }),
                }),
            );
        });
    });

    describe("getCurrentUploads", () => {
        const file1 = new File([], "file1");
        const file2 = new File([], "file2");
        const roomId = "!roomId:server";

        beforeEach(() => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
        });

        it("should return only uploads for the given relation", async () => {
            const relation = {
                rel_type: RelationType.Thread,
                event_id: "!threadId:server",
            };
            const p1 = contentMessages.sendContentToRoom(file1, roomId, relation, client, undefined);
            const p2 = contentMessages.sendContentToRoom(file2, roomId, undefined, client, undefined);

            const uploads = contentMessages.getCurrentUploads(relation);
            expect(uploads).toHaveLength(1);
            expect(uploads[0].relation).toEqual(relation);
            expect(uploads[0].fileName).toEqual("file1");
            await Promise.all([p1, p2]);
        });

        it("should return only uploads for no relation when not passed one", async () => {
            const relation = {
                rel_type: RelationType.Thread,
                event_id: "!threadId:server",
            };
            const p1 = contentMessages.sendContentToRoom(file1, roomId, relation, client, undefined);
            const p2 = contentMessages.sendContentToRoom(file2, roomId, undefined, client, undefined);

            const uploads = contentMessages.getCurrentUploads();
            expect(uploads).toHaveLength(1);
            expect(uploads[0].relation).toEqual(undefined);
            expect(uploads[0].fileName).toEqual("file2");
            await Promise.all([p1, p2]);
        });
    });

    describe("cancelUpload", () => {
        it("should cancel in-flight upload", async () => {
            const deferred = Promise.withResolvers<UploadResponse>();
            vi.mocked(client.uploadContent).mockReturnValue(deferred.promise);
            const file1 = new File([], "file1");
            const prom = contentMessages.sendContentToRoom(file1, roomId, undefined, client, undefined);
            await flushPromises();
            const { abortController } = vi.mocked(client.uploadContent).mock.calls[0][1]!;
            expect(abortController!.signal.aborted).toBeFalsy();
            const [upload] = contentMessages.getCurrentUploads();
            contentMessages.cancelUpload(upload);
            expect(abortController!.signal.aborted).toBeTruthy();
            deferred.resolve({} as UploadResponse);
            await prom;
        });

        it("should call onFailed when the upload is cancelled", async () => {
            const deferred = Promise.withResolvers<UploadResponse>();
            vi.mocked(client.uploadContent).mockReturnValue(deferred.promise);
            const onFailed = vi.fn();
            const prom = contentMessages.sendContentToRoom(
                new File([], "file1"),
                roomId,
                undefined,
                client,
                undefined,
                undefined,
                undefined,
                "Hi",
                onFailed,
            );
            await flushPromises();
            contentMessages.cancelUpload(contentMessages.getCurrentUploads()[0]);
            deferred.resolve({} as UploadResponse);
            await prom;
            expect(onFailed).toHaveBeenCalledTimes(1);
        });

        it("should not call onFailed once the message is in the conversation", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            vi.mocked(client.sendMessage).mockRejectedValue(new Error("Connection lost"));
            const onFailed = vi.fn();
            await contentMessages.sendContentToRoom(
                new File([], "file1"),
                roomId,
                undefined,
                client,
                undefined,
                undefined,
                undefined,
                "Hi",
                onFailed,
            );
            expect(client.sendMessage).toHaveBeenCalledTimes(1);
            expect(onFailed).not.toHaveBeenCalled();
        });
    });
});

describe("uploadFile", () => {
    let client: MatrixClient;

    beforeEach(() => {
        vi.clearAllMocks();
        client = createTestClient();
    });

    it("should not encrypt the file if the room isn't encrypted", async () => {
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        const progressHandler = vi.fn();
        const file = new Blob([]);

        const res = await uploadFile(client, "!roomId:server", file, progressHandler);

        expect(res.url).toBe("mxc://server/file");
        expect(res.file).toBeFalsy();
        expect(encrypt.encryptAttachment).not.toHaveBeenCalled();
        expect(client.uploadContent).toHaveBeenCalledWith(file, expect.objectContaining({ progressHandler }));
    });

    it("should encrypt the file if the room is encrypted", async () => {
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(123),
            info: {} as IEncryptedFile,
        });
        const progressHandler = vi.fn();
        const file = new Blob(["123"]);

        const res = await uploadFile(client, "!roomId:server", file, progressHandler);

        expect(res.url).toBeFalsy();
        expect(res.file).toEqual(
            expect.objectContaining({
                url: "mxc://server/file",
            }),
        );
        expect(encrypt.encryptAttachment).toHaveBeenCalled();
        expect(client.uploadContent).toHaveBeenCalledWith(
            expect.any(Blob),
            expect.objectContaining({
                progressHandler,
                includeFilename: false,
                type: "application/octet-stream",
            }),
        );
        expect(vi.mocked(client.uploadContent).mock.calls[0][0]).not.toBe(file);
    });

    it("should keep the uploaded file so it does not have to be downloaded again", async () => {
        clearUploadedMediaCache();
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/plain" });
        const file = new Blob(["hello"]);

        await uploadFile(client, "!roomId:server", file);

        expect(queryUploadedMediaCache("mxc://server/plain")).toBe(file);
    });

    it("should keep the plaintext of an encrypted upload rather than the ciphertext", async () => {
        clearUploadedMediaCache();
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/encrypted" });
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(123),
            info: {} as IEncryptedFile,
        });
        const file = new Blob(["hello"]);

        await uploadFile(client, "!roomId:server", file);

        expect(queryUploadedMediaCache("mxc://server/encrypted")).toBe(file);
    });

    it("should throw UploadCanceledError upon aborting the upload", async () => {
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://foo/bar" });
        const file = new Blob([]);
        const controller = new AbortController();
        controller.abort();

        await expect(uploadFile(client, "!roomId:server", file, undefined, controller)).rejects.toThrow(
            UploadCanceledError,
        );
    });
});

describe("sendContentListToRoom captions", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("sends each file with the message typed in its own confirmation dialog", async () => {
        const answers = [
            [true, false, undefined, "About the first file"],
            [true, false, undefined, ""],
        ];
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve(answers.shift()) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const files = [
            new File(["a"], "a.txt", { type: "text/plain" }),
            new File(["b"], "b.txt", { type: "text/plain" }),
        ];

        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        const calls = vi.mocked(contentMessages.sendContentToRoom).mock.calls;
        expect(calls).toHaveLength(2);
        expect(calls[0][0]).toBe(files[0]);
        expect(calls[0][7]).toBe("About the first file");
        expect(calls[1][0]).toBe(files[1]);
        expect(calls[1][7]).toBe("");
    });

    it.each([
        ["goes down to the files once sent", true],
        ["stays where it is when nothing is sent", false],
    ])("%s", async (_, send) => {
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch");
        vi.spyOn(Modal, "createDialog").mockImplementation(
            (component: unknown) =>
                ({
                    finished: component === UploadConfirmDialog ? Promise.resolve([send, true]) : new Promise(() => {}),
                    close: vi.fn(),
                }) as any,
        );
        const files = ["a.txt", "b.txt"].map((name) => new File(["a"], name, { type: "text/plain" }));

        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        const down = { action: "scroll_to_bottom", timelineRenderingType: "Room" };
        expect(dispatch.mock.calls.filter(([payload]) => payload.action === down.action)).toEqual(send ? [[down]] : []);
    });

    it("offers the text typed in the composer as the first file's message, then empties the composer", async () => {
        const dialogProps: Array<Record<string, unknown>> = [];
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: unknown) => {
            if (component === UploadConfirmDialog) {
                dialogProps.push(props as Record<string, unknown>);
                return { finished: Promise.resolve([true, false, undefined, "Typed in the composer"]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const putBack = vi.fn();
        const draft = {
            getText: vi.fn(() => "  Typed in the composer  "),
            clear: vi.fn(),
            getPutBack: () => putBack,
        };
        const files = [
            new File(["a"], "a.txt", { type: "text/plain" }),
            new File(["b"], "b.txt", { type: "text/plain" }),
        ];

        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client, undefined, draft);

        expect(dialogProps[0].initialCaption).toBe("Typed in the composer");
        expect(dialogProps[1].initialCaption).toBeUndefined();
        expect(draft.clear).toHaveBeenCalledTimes(1);
        // Only the upload of the file carrying the text can put it back in the composer.
        const calls = vi.mocked(contentMessages.sendContentToRoom).mock.calls;
        expect(putBack).not.toHaveBeenCalled();
        calls[0][8]!();
        expect(putBack).toHaveBeenCalledExactlyOnceWith("Typed in the composer");
    });

    it("leaves the composer text alone when the message is emptied in the dialog", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog)
                return { finished: Promise.resolve([true, false, undefined, ""]) } as any;
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const draft = { getText: vi.fn(() => "Ask this afterwards"), clear: vi.fn(), getPutBack: () => vi.fn() };
        const file = new File(["a"], "a.txt", { type: "text/plain" });

        await contentMessages.sendContentListToRoom([file], roomId, undefined, undefined, client, undefined, draft);

        expect(draft.clear).not.toHaveBeenCalled();
        const calls = vi.mocked(contentMessages.sendContentToRoom).mock.calls;
        expect(calls[0][7]).toBe("");
        expect(calls[0][8]).toBeUndefined();
    });

    it("keeps the composer text when the dialog is closed", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) return { finished: Promise.resolve([false]) } as any;
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const putBack = vi.fn();
        const draft = { getText: vi.fn(() => "Not sent yet"), clear: vi.fn(), getPutBack: () => putBack };

        await contentMessages.sendContentListToRoom(
            [new File(["a"], "a.txt", { type: "text/plain" })],
            roomId,
            undefined,
            undefined,
            client,
            undefined,
            draft,
        );

        expect(draft.clear).not.toHaveBeenCalled();
        expect(putBack).not.toHaveBeenCalled();
        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });

    it("puts back the text written in the dialog, not the one it opened with, when the file is not sent", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([true, false, undefined, "Compare it with September"]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const file = new File(["a"], "a.txt", { type: "text/plain" });

        for (const inComposer of ["", "Compare"]) {
            const putBack = vi.fn();
            const draft = { getText: () => inComposer, clear: vi.fn(), getPutBack: () => putBack };
            await contentMessages.sendContentListToRoom([file], roomId, undefined, undefined, client, undefined, draft);

            // What stays in the composer (a mention, a command) is not emptied.
            expect(draft.clear).toHaveBeenCalledTimes(inComposer ? 1 : 0);
            vi.mocked(contentMessages.sendContentToRoom).mock.lastCall![8]!();
            expect(putBack).toHaveBeenCalledExactlyOnceWith("Compare it with September");
        }
    });

    it.each([
        ["written from nothing", "", "Read page 3", 0, ["Read page 3"]],
        ["completed", "Read", "Read page 3", 1, ["Read page 3"]],
        ["erased", "Read", "", 0, []],
        ["unchanged", "Read", "Read ", 0, []],
    ])("puts back a text %s in the dialog when it is closed", async (_, inComposer, typed, cleared, expected) => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: any) => {
            if (component === UploadConfirmDialog) {
                const { result } = renderHook(() => useKeptCaption(props.files, props.initialCaption ?? ""));
                act(() => result.current[1](typed));
                return { finished: Promise.resolve([]) } as any; // a click beside the dialog
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const putBack = vi.fn();
        const draft = { getText: () => inComposer, clear: vi.fn(), getPutBack: () => putBack };
        const file = new File(["a"], "a.txt", { type: "text/plain" });

        await contentMessages.sendContentListToRoom([file], roomId, undefined, undefined, client, undefined, draft);

        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
        expect(draft.clear).toHaveBeenCalledTimes(cleared);
        expect(putBack.mock.calls.flat()).toEqual(expected);
    });

    it("puts the message on the shown file only when Upload all is chosen", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([true, true, undefined, "About the first file"]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const files = [
            new File(["a"], "a.txt", { type: "text/plain" }),
            new File(["b"], "b.txt", { type: "text/plain" }),
        ];

        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        const calls = vi.mocked(contentMessages.sendContentToRoom).mock.calls;
        expect(calls).toHaveLength(2);
        expect(calls[0][7]).toBe("About the first file");
        expect(calls[1][7]).toBeUndefined();
    });

    // Leveragers: files added from the confirmation dialog
    it("sends the files added from the dialog after the ones already queued", async () => {
        const added = [
            new File(["c"], "c.txt", { type: "text/plain" }),
            new File(["d"], "d.txt", { type: "text/plain" }),
        ];
        let total: number | undefined;
        let first = true;
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: any) => {
            if (component === UploadConfirmDialog) {
                if (first) total = props.onAddFiles(added);
                first = false;
                return { finished: Promise.resolve([true, false, undefined, ""]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
        const files = [new File(["a"], "a.txt", { type: "text/plain" })];

        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        expect(total).toBe(3);
        const sent = vi.mocked(contentMessages.sendContentToRoom).mock.calls.map((c) => (c[0] as File).name);
        expect(sent).toEqual(["a.txt", "c.txt", "d.txt"]);
    });

    it("refuses an added file that is too large, and says so", async () => {
        vi.mocked(client.getMediaConfig).mockResolvedValue({ "m.upload.size": 5 });
        const big = new File(["0123456789"], "big.txt", { type: "text/plain" });
        const small = new File(["c"], "c.txt", { type: "text/plain" });
        let total: number | undefined;
        let first = true;
        const failures: unknown[] = [];
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: any) => {
            if (component === UploadConfirmDialog) {
                if (first) total = props.onAddFiles([big, small]);
                first = false;
                return { finished: Promise.resolve([true, false, undefined, ""]) } as any;
            }
            if (component === UploadFailureDialog) failures.push(props);
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });

        await contentMessages.sendContentListToRoom(
            [new File(["a"], "a.txt", { type: "text/plain" })],
            roomId,
            undefined,
            undefined,
            client,
        );

        expect(total).toBe(2);
        expect(failures).toEqual([expect.objectContaining({ badFiles: [big], totalFiles: 1 })]);
        const sent = vi.mocked(contentMessages.sendContentToRoom).mock.calls.map((c) => (c[0] as File).name);
        expect(sent).toEqual(["a.txt", "c.txt"]);
    });
});

describe("sendContentListToRoom analytics", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let trackEvent: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        trackEvent = vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
        // Automatically continue through the per-file confirmation dialog.
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, ...rest: any[]) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([true, false]) } as any;
            }
            // Any other dialog (e.g. the fetching-media-config spinner) never resolves on its own.
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function mkFile(type: string, name = "file"): File {
        return new File(["content"], name, { type });
    }

    it("tracks AttachmentSend with the most common file type when files are sent", async () => {
        const files = [mkFile("image/png", "a.png"), mkFile("image/jpeg", "b.jpg"), mkFile("video/mp4", "c.mp4")];
        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentSend",
                count: 3,
                kind: "local",
                type: "image",
            }),
        );
    });

    it("marks the attachment as a reply and in-thread when applicable", async () => {
        const replyToEvent = { getId: () => "$event" } as any;
        const relation = { rel_type: "m.thread" } as any;
        await contentMessages.sendContentListToRoom([mkFile("text/plain")], roomId, relation, replyToEvent, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentSend",
                isReply: true,
                inThread: true,
            }),
        );
    });

    it("tracks AttachmentCancel when the user cancels at the confirmation dialog", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([false, false]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });

        await contentMessages.sendContentListToRoom([mkFile("text/plain")], roomId, undefined, undefined, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentCancel",
                kind: "local",
                stage: "Confirmation",
            }),
        );
        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });
});

describe("sendContentListToRoom metadata choice", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;

    /** Answers each upload dialog in turn with the given results. */
    function answerDialogs(...results: [boolean, boolean, boolean | undefined][]): void {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve(results.shift()) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
    }

    function stripMetadataArguments(): unknown[] {
        return vi.mocked(contentMessages.sendContentToRoom).mock.calls.map((call) => call[6]);
    }

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
    });

    const files = (): File[] => [
        new File(["a"], "a.jpg", { type: "image/jpeg" }),
        new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ];

    it("passes the choice made for each file", async () => {
        answerDialogs([true, false, false], [true, false, true]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, true]);
    });

    it("applies the last choice to files sent with Upload all", async () => {
        answerDialogs([true, true, false]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, false]);
    });

    it("does not remove metadata when the dialog offers no choice and the labs feature is disabled", async () => {
        answerDialogs([true, false, undefined], [true, false, undefined]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, false]);
    });

    it("removes metadata when the dialog offers no choice and the labs feature is enabled", async () => {
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
        answerDialogs([true, false, undefined], [true, false, undefined]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([true, true]);
    });
});
