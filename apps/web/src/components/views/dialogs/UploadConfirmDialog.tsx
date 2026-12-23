/*
Copyright 2024 New Vector Ltd.
Copyright 2019-2021 The Matrix.org Foundation C.I.C.
Copyright 2019 Michael Telatynski <7t3chguy@gmail.com>

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { PlusIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t } from "../../../languageHandler";
import BaseDialog from "./BaseDialog";
import DialogButtons from "../elements/DialogButtons";
import Field from "../elements/Field";
import { fileSize } from "../../../utils/FileUtils";
import {
    attachmentIcon,
    type MediaPreviewGroupEntry,
    type MediaPreviewGroupEntryContent,
    MediaPreviewGroupPreview,
    useCreateAutoDisposedViewModel,
} from "@element-hq/web-shared-components";
import { MediaPreviewGroupViewModel } from "../../../viewmodels/message-body/MediaPreviewGroupViewModel";
import StyledCheckbox from "../elements/StyledCheckbox";
import { useFeatureEnabled } from "../../../hooks/useSettings";
import { canStripFileMetadata } from "../../../utils/media/stripFileMetadata";
import { getKeyBindingsManager } from "../../../KeyBindingsManager";
import { KeyBindingAction } from "../../../accessibility/KeyboardShortcuts";
import { fitCaptionHeight, useFileDrop, useKeptCaption } from "../../../utils/leveragers/uploadDialog";
import UploadFileStrip from "../leveragers/UploadFileStrip";

interface IProps {
    file: File;
    /** Defaults to 0. */
    currentIndex?: number;
    /** Defaults to 1. */
    totalFiles?: number;
    /**
     * Called when the dialog closes.
     *
     * `stripMetadata` is whether the user chose to remove metadata, which also applies to the remaining files
     * if `uploadAll` is set. It is undefined if no choice was offered, because the labs feature is disabled or
     * metadata can't be removed from this type of file.
     *
     * Leveragers: `caption` is the message typed with this file, sent with it as a media caption (MSC2530).
     * Empty when the user did not type one.
     */
    onFinished: (uploadConfirmed: boolean, uploadAll?: boolean, stripMetadata?: boolean, caption?: string) => void;
    /** Text already typed in the composer, shown in the message field when the dialog opens. */
    initialCaption?: string;
    /**
     * Leveragers: adds files picked from the dialog after the ones already queued, and returns the new total.
     * Absent: no "Add files" button.
     */
    onAddFiles?: (files: File[]) => number;
    /** Leveragers: every file of the upload (the same list `onAddFiles` adds to), shown under the preview from 2 files. */
    files?: File[];
}

const previewableFormats = ["video", "audio", "image"];
/**
 * previewable formats needs an object URL to be created for the preview
 */
function formatIsPreviewable(mimetype: string): boolean {
    return previewableFormats.includes(mimetype.split("/")[0]);
}

/**
 * objectUrl should only be undefined if mimetype is text
 */
function computePreviewContent(mimeType: string, fileName: string, objectUrl?: string): MediaPreviewGroupEntryContent {
    if (objectUrl === undefined)
        return {
            type: "text",
        };

    switch (mimeType.split("/")[0]) {
        case "image":
            return {
                type: "image",
                imageSize: "tallbanner",
                image: objectUrl,
                imageAlt: fileName,
            };
        case "video":
            return {
                type: "video",
                videoSize: "tallbanner",
                video: objectUrl,
            };
        case "audio":
            return {
                type: "audio",
                audio: objectUrl,
            };
        default:
            return {
                type: "text",
            };
    }
}

/**
 * Owns the object URL used for the preview so that its lifetime is tied to the lifetime of the
 * view-model: it is revoked when the view-model is disposed, i.e. when the dialog unmounts.
 */
class UploadPreviewViewModel extends MediaPreviewGroupViewModel {
    public constructor(file: File) {
        const mimeType = file.type;
        const objectUrl = formatIsPreviewable(mimeType) ? URL.createObjectURL(file) : undefined;

        const preview: MediaPreviewGroupEntry = {
            id: file.name,
            header: file.name,
            body: fileSize(file.size),
            ...attachmentIcon(mimeType, file.name),
            ...computePreviewContent(mimeType, file.name, objectUrl),
        };

        super({ entries: [preview] });

        if (objectUrl !== undefined) this.disposables.track(() => URL.revokeObjectURL(objectUrl));
    }
}

export default function UploadConfirmDialog({
    file,
    currentIndex = 0,
    totalFiles = 1,
    onFinished,
    initialCaption,
    onAddFiles,
    files,
}: IProps): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new UploadPreviewViewModel(file));
    const offerMetadataChoice = useFeatureEnabled("feature_strip_upload_metadata") && canStripFileMetadata(file.type);
    const [stripMetadata, setStripMetadata] = useState(true);
    // Leveragers: the typed message is kept while another dialog is shown over this one.
    const [caption, setCaption] = useKeptCaption(files, initialCaption ?? "");
    const captionRef = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        // Put the cursor after the text taken from the composer, ready to go on typing.
        const field = captionRef.current;
        if (initialCaption && field) field.setSelectionRange(initialCaption.length, initialCaption.length);
    }, [initialCaption]);
    // Leveragers: the field grows with the text, up to its maximum height.
    useLayoutEffect(() => fitCaptionHeight(captionRef.current), [caption]);
    // Leveragers: files added from the dialog change the total (counted again from the list when the dialog comes
    // back from under another one).
    const [total, setTotal] = useState(files?.length ?? totalFiles);
    const addFilesRef = useRef<HTMLInputElement>(null);
    const addFiles = useCallback(
        (picked: File[]): void => {
            if (picked.length && onAddFiles) setTotal(onAddFiles(picked));
            captionRef.current?.focus();
        },
        [onAddFiles],
    );
    const onAddFilesChange = useCallback(
        (ev: React.ChangeEvent<HTMLInputElement>): void => {
            const picked = Array.from(ev.target.files ?? []);
            ev.target.value = ""; // the same file can be picked again
            addFiles(picked);
        },
        [addFiles],
    );
    // Leveragers: files dropped on the window are added too.
    const dragging = useFileDrop(onAddFiles ? addFiles : undefined);

    // Leveragers: with several files left, one "Upload" button sends them all, and the title counts them.
    const remaining = total - currentIndex;
    let title: string;
    if (remaining > 1) {
        title = _t("leveragers_upload|title_count", { count: remaining });
    } else {
        title = _t("upload_file|title");
    }

    const onCancelClick = useCallback((): void => {
        onFinished(false);
    }, [onFinished]);

    const onUploadClick = useCallback((): void => {
        onFinished(true, false, offerMetadataChoice ? stripMetadata : undefined, caption.trim());
    }, [onFinished, offerMetadataChoice, stripMetadata, caption]);

    const onUploadAllClick = useCallback((): void => {
        onFinished(true, true, offerMetadataChoice ? stripMetadata : undefined, caption.trim());
    }, [onFinished, offerMetadataChoice, stripMetadata, caption]);

    const onSendClick = remaining > 1 ? onUploadAllClick : onUploadClick;

    const onCaptionKeyDown = useCallback(
        (ev: React.KeyboardEvent): void => {
            // Same keys as the message composer: Enter sends (or Ctrl+Enter, per the user's setting),
            // Shift+Enter starts a new line, and nothing is sent while an IME composition is in progress.
            if (ev.nativeEvent.isComposing) return;
            if (getKeyBindingsManager().getMessageComposerAction(ev) === KeyBindingAction.SendMessage) {
                ev.preventDefault();
                onSendClick();
            }
        },
        [onSendClick],
    );

    return (
        <BaseDialog
            className="mx_UploadConfirmDialog"
            fixedWidth={false}
            onFinished={onCancelClick}
            title={title}
            contentId="mx_Dialog_content"
        >
            <div id="mx_Dialog_content">
                {dragging && (
                    <div className="mx_UploadConfirmDialog_dropHint" aria-hidden>
                        {_t("leveragers_upload|drop_hint")}
                    </div>
                )}
                <div className="mx_UploadConfirmDialog_previewOuter">
                    <div className="mx_UploadConfirmDialog_previewInner">
                        <MediaPreviewGroupPreview vm={vm} />
                    </div>
                </div>
                {files && files.length > 1 && <UploadFileStrip files={files} currentIndex={currentIndex} />}
                <Field
                    className="mx_UploadConfirmDialog_caption"
                    element="textarea"
                    label={_t("upload_file|caption_label")}
                    rows={3}
                    autoComplete="off"
                    autoFocus={true}
                    value={caption}
                    inputRef={captionRef}
                    onChange={(ev) => setCaption(ev.target.value)}
                    onKeyDown={onCaptionKeyDown}
                />
                {offerMetadataChoice && (
                    <StyledCheckbox
                        className="mx_UploadConfirmDialog_stripMetadata"
                        checked={stripMetadata}
                        onChange={(e) => setStripMetadata(e.target.checked)}
                    >
                        {_t("upload_file|strip_metadata")}
                    </StyledCheckbox>
                )}
            </div>

            <DialogButtons
                primaryButton={_t("action|upload")}
                hasCancel={false}
                onPrimaryButtonClick={onSendClick}
                additive={
                    onAddFiles && (
                        <>
                            <input
                                ref={addFilesRef}
                                type="file"
                                multiple
                                hidden
                                onChange={onAddFilesChange}
                                data-testid="upload-add-files-input"
                            />
                            <button
                                className="mx_LegacyDialogButton cancel mx_UploadConfirmDialog_addFiles"
                                type="button"
                                onClick={() => {
                                    addFilesRef.current?.click();
                                    // Back to the message: the button does not stay in its focused state.
                                    captionRef.current?.focus();
                                }}
                            >
                                <PlusIcon aria-hidden width="20" height="20" />
                                {_t("leveragers_upload|add_files")}
                            </button>
                        </>
                    )
                }
            />
        </BaseDialog>
    );
}
