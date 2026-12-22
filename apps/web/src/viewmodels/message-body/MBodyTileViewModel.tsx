/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import {
    _t,
    attachmentIcon,
    type MediaPreviewEntryButton,
    type MediaPreviewGroupSnapshot,
} from "@element-hq/web-shared-components";
import { MediaPreviewGroupViewModel } from "./MediaPreviewGroupViewModel";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type MediaEventHelper } from "../../utils/MediaEventHelper";
import { DownloadIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { type MediaEventContent } from "matrix-js-sdk/src/types";
import { FileDownloader } from "../../utils/FileDownloader";
import { fileSize } from "../../utils/FileUtils";
import { documentViewerForEvent, openDocumentViewer } from "../../utils/documentViewer";
import Modal from "../../Modal";
import ErrorDialog from "../../components/views/dialogs/ErrorDialog";
import { retryOnce } from "../../utils/leveragers/retryOnce";

export class MBodyTileViewModel extends MediaPreviewGroupViewModel {
    public constructor(mxEvent: MatrixEvent, mediaEventHelper: MediaEventHelper) {
        super(MBodyTileViewModel.buildSnapshot(mxEvent, mediaEventHelper));
    }

    private static buildSnapshot(mxEvent: MatrixEvent, mediaEventHelper: MediaEventHelper): MediaPreviewGroupSnapshot {
        const downloader = new FileDownloader();
        const content = mxEvent.getContent<MediaEventContent>();
        const size = content.info?.size;
        const viewer = documentViewerForEvent(mxEvent);
        // includes the download buttonn if mediaEventHelper is not undefined
        // Leveragers: a failed download used to do nothing at all, silently. It is now tried once more
        // after a second, then reported, like the download button of the message action bar.
        let downloading = false;
        const download = async (): Promise<void> => {
            if (downloading) return;
            downloading = true;
            try {
                const blob = await retryOnce(() => mediaEventHelper.sourceBlob.value); // decrypts transparently if E2EE
                await downloader.download({
                    blob,
                    name: mediaEventHelper.fileName || _t("common|attachment"),
                });
            } catch (e) {
                Modal.createDialog(ErrorDialog, {
                    title: _t("timeline|download_failed"),
                    description: `${_t("timeline|download_failed_description")}\n\n${String(e)}`,
                });
            } finally {
                downloading = false;
            }
        };
        // Leveragers: the whole tile is clickable. A file we can display opens in the viewer (no more
        // "expand" button) and shows its download button on hover only; any other file downloads,
        // with its download button always shown.
        const buttons: MediaPreviewEntryButton[] | undefined = mediaEventHelper && [
            { label: _t("action|download"), icon: <DownloadIcon />, onClick: download },
        ];
        const tileClick = !mediaEventHelper
            ? {}
            : viewer
              ? { onClick: () => openDocumentViewer(mxEvent), clickLabel: viewer.openLabel(), buttonsOnHover: true }
              : { onClick: download, clickLabel: _t("action|download") };

        return {
            entries: [
                {
                    id: mxEvent.getId()!,
                    type: "text",
                    header: mediaEventHelper.fileName,
                    body: size === undefined ? _t("timeline|m.file|size_unknown") : fileSize(size),
                    buttons,
                    ...attachmentIcon(content.info?.mimetype, mediaEventHelper.fileName),
                    ...tileClick,
                },
            ],
        } satisfies MediaPreviewGroupSnapshot;
    }
}
