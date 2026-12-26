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
import { _t as webT } from "../../languageHandler";
import {
    keepForViewer,
    mustReadBeforeOpening,
    startOpening,
    viewerShowsHtml,
} from "../../utils/leveragers/openDocument";

/** A wait shorter than this shows nothing: a line that flashes by reads as a glitch. */
const SHOW_WAIT_AFTER_MS = 300;

/** What the card says and does beyond the file itself. */
interface TileState {
    /** Shown in place of the size. */
    status?: string;
    /** The file turned out not to be viewable: the card downloads it from now on. */
    downloadOnly?: boolean;
}

export class MBodyTileViewModel extends MediaPreviewGroupViewModel {
    private readonly downloader = new FileDownloader();
    private busy = false;
    private downloadOnly = false;

    public constructor(
        private readonly mxEvent: MatrixEvent,
        private readonly mediaEventHelper: MediaEventHelper,
    ) {
        super({ entries: [] });
        this.show();
    }

    private show({ status, downloadOnly = this.downloadOnly }: TileState = {}): void {
        if (this.isDisposed) return;
        this.downloadOnly = downloadOnly;
        this.setProps(this.buildSnapshot(status));
    }

    /**
     * Leveragers: runs one action of the card at a time (a second click does nothing), and says what it is
     * waiting for when that takes a while.
     */
    private async run(waiting: string, action: () => Promise<TileState | void>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        const timer = setTimeout(() => this.show({ status: waiting }), SHOW_WAIT_AFTER_MS);
        let result: TileState | void = undefined;
        try {
            result = await action();
        } catch (e) {
            // Leveragers: a failed download used to do nothing at all, silently. It is now tried once more
            // after a second, then reported, like the download button of the message action bar.
            Modal.createDialog(ErrorDialog, {
                title: _t("timeline|download_failed"),
                description: `${_t("timeline|download_failed_description")}\n\n${String(e)}`,
            });
        } finally {
            clearTimeout(timer);
            this.busy = false;
            this.show(result ?? {});
        }
    }

    private readonly read = (): Promise<Blob> => retryOnce(() => this.mediaEventHelper.sourceBlob.value); // decrypts transparently if E2EE

    private readonly save = (blob: Blob): Promise<void> =>
        this.downloader.download({ blob, name: this.mediaEventHelper.fileName || _t("common|attachment") });

    private readonly download = (): Promise<void> =>
        this.run(webT("leveragers_document_viewer|downloading"), async () => this.save(await this.read()));

    /**
     * Leveragers: opens the viewer, except for an HTML page it could not show (a page with code): that one is
     * downloaded, and the card says where to open it, instead of a panel with nothing to read.
     */
    private readonly open = async (): Promise<void> => {
        if (this.busy) return; // before startOpening: a second click must not cancel the first
        const isLastClicked = startOpening();
        if (!mustReadBeforeOpening(this.mxEvent)) return openDocumentViewer(this.mxEvent);
        return this.run(webT("leveragers_document_viewer|opening"), async () => {
            const blob = await this.read();
            const viewable = await viewerShowsHtml(blob);
            // The reader has clicked another document, or left the room: do not open over what they look at.
            if (!isLastClicked() || this.isDisposed) return;
            if (viewable) {
                keepForViewer(this.mxEvent, this.mediaEventHelper);
                openDocumentViewer(this.mxEvent);
                return;
            }
            await this.save(blob);
            return { status: webT("leveragers_document_viewer|downloaded_for_browser"), downloadOnly: true };
        });
    };

    private buildSnapshot(status?: string): MediaPreviewGroupSnapshot {
        const { mxEvent, mediaEventHelper } = this;
        const content = mxEvent.getContent<MediaEventContent>();
        const size = content.info?.size;
        const viewer = this.downloadOnly ? undefined : documentViewerForEvent(mxEvent);
        // includes the download buttonn if mediaEventHelper is not undefined
        // Leveragers: the whole tile is clickable. A file we can display opens in the viewer (no more
        // "expand" button) and shows its download button on hover only; any other file downloads,
        // with its download button always shown.
        const buttons: MediaPreviewEntryButton[] | undefined = mediaEventHelper && [
            { label: _t("action|download"), icon: <DownloadIcon />, onClick: this.download },
        ];
        const tileClick = !mediaEventHelper
            ? {}
            : viewer
              ? { onClick: this.open, clickLabel: viewer.openLabel(), buttonsOnHover: true }
              : { onClick: this.download, clickLabel: _t("action|download") };

        return {
            entries: [
                {
                    id: mxEvent.getId()!,
                    type: "text",
                    header: mediaEventHelper.fileName,
                    body: status ?? (size === undefined ? _t("timeline|m.file|size_unknown") : fileSize(size)),
                    buttons,
                    ...attachmentIcon(content.info?.mimetype, mediaEventHelper.fileName),
                    ...tileClick,
                },
            ],
        } satisfies MediaPreviewGroupSnapshot;
    }
}
