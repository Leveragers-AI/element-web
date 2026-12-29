/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, Suspense, useReducer } from "react";
import classNames from "classnames";
import { type MatrixEvent, MatrixEventEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { DocumentViewerView } from "@element-hq/web-shared-components";

import BaseCard from "./BaseCard";
import Spinner from "../elements/Spinner";
import { documentViewerForEvent, documentViewerForFile, renewViewer } from "../../../utils/documentViewer";
import { _t } from "../../../languageHandler";
import { type DocumentFile } from "../../../@types/document-viewer";
import { useTypedEventEmitter } from "../../../hooks/useEventEmitter";
import { DocumentViewerHeader } from "../leveragers/DocumentViewerHeader";
import { DocumentModeResizer } from "../leveragers/DocumentModeResizer";
import { DocumentErrorBoundary, DocumentFailedNotice, useDocumentAttempts } from "../leveragers/DocumentAttempts";
import { ReopenGuardNotice, useReopenGuard } from "../leveragers/DocumentReopenGuard";
import { useDocumentFullScreen } from "../leveragers/useDocumentFullScreen";
import { FileDownloader } from "../../../utils/FileDownloader";

interface Props {
    /** The event whose attachment to show. Takes precedence over `file`. */
    mxEvent?: MatrixEvent;
    /** A file that does not come from an event, shown when there is no `mxEvent`. */
    file?: DocumentFile;
    onClose: () => void;
}

/**
 * The right panel card that hosts whichever document viewer can open the event's attachment or the file.
 *
 * The card owns the media handle rather than the viewer, so that re-rendering the panel — which
 * happens on every resize — does not hand the viewer a new `blob` identity and make it reload the file.
 */
export function DocumentViewerCard({ mxEvent, file, onClose }: Props): JSX.Element {
    // Redaction strips the event in place, so nothing else re-renders the card. The update is only
    // scheduled here, and the render runs once the content has gone.
    const [, forceUpdate] = useReducer((count: number) => count + 1, 0);
    useTypedEventEmitter(mxEvent, MatrixEventEvent.BeforeRedaction, forceUpdate);
    // Leveragers: full screen.
    const { fullScreen, toggle, leave } = useDocumentFullScreen();

    // Not memoised, so it is checked again after a redaction. It is a lookup in a fixed list, so the
    // viewer's component stays the same between renders.
    const viewer = mxEvent ? documentViewerForEvent(mxEvent) : file && documentViewerForFile(file);
    const { source, media, failed, fail, retry } = useDocumentAttempts(mxEvent, file, leave);
    // Leveragers: a document whose last showing hung or crashed the tab waits for a click after a reload.
    const reopenGuard = useReopenGuard(media?.uri);

    // The store only opens the card for an event a viewer can handle, but the event can stop being
    // one while the card is open, e.g. when the attachment is redacted. A file can also have a mimetype
    // no viewer handles. Show the error rather than an empty panel, so the card can still be closed.
    if (!viewer || !source || !media) {
        return (
            <BaseCard onClose={onClose} header={_t("document_viewer|title")} withoutScrollContainer>
                <DocumentViewerView status="error" />
            </BaseCard>
        );
    }

    const Viewer = viewer.Component;
    const title = media.name ?? _t("document_viewer|title");

    return (
        // Name the card after the file being read; BaseCard ellipsizes a title too long to fit.
        // Leveragers: the classes drive the document mode layout (res/css/views/leveragers).
        <BaseCard
            onClose={onClose}
            className={classNames("mx_LeveragersDocumentViewer", {
                "mx_LeveragersDocumentViewer--fullScreen": fullScreen,
            })}
            header={
                <DocumentViewerHeader
                    title={title}
                    fullScreen={fullScreen}
                    onToggleFullScreen={toggle}
                    onDownload={() =>
                        void source
                            .blob()
                            .then((blob) => new FileDownloader().download({ blob, name: title }))
                            // Leveragers: a failed download (network, decryption) is logged, not left unhandled.
                            .catch((error: unknown) => logger.error("Unable to download the document", error))
                    }
                />
            }
            withoutScrollContainer
        >
            {!fullScreen && <DocumentModeResizer />}
            {reopenGuard.held ? (
                <ReopenGuardNotice onOpen={reopenGuard.release} />
            ) : failed ? (
                <DocumentFailedNotice onRetry={retry} />
            ) : (
                <DocumentErrorBoundary
                    onError={() => {
                        renewViewer(viewer);
                        fail();
                    }}
                >
                    <Suspense fallback={<Spinner />}>
                        <Viewer media={media} />
                    </Suspense>
                </DocumentErrorBoundary>
            )}
        </BaseCard>
    );
}
