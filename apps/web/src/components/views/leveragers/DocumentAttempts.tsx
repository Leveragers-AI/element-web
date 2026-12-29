/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type ErrorInfo, type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";

import { type DocumentFile, type DocumentMedia } from "../../../@types/document-viewer";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { useDispatcher } from "../../../hooks/useDispatcher";
import { _t } from "../../../languageHandler";
import { documentMediaForEvent, documentMediaForFile } from "../../../utils/documentViewer";
import { reportError } from "../../../vector/leveragers/clientMonitoring";

interface DocumentAttempts {
    /** The document to show, a new one at each attempt. */
    media?: DocumentMedia;
    /** The same document for the header's download: when that fails, the document being read stays. */
    source?: DocumentMedia;
    /** The current attempt failed for a reason that may pass: no network, a viewer that did not load. */
    failed: boolean;
    /** The viewer itself could not be loaded or drawn. */
    fail: () => void;
    retry: () => void;
}

/**
 * Leveragers: opens the document of the card, and opens it afresh after a failure, with « Try again » or by
 * clicking the document again. Without this the card keeps the failed attempt until it is closed.
 */
export function useDocumentAttempts(
    mxEvent: MatrixEvent | undefined,
    file: DocumentFile | undefined,
    onEscape: () => void,
): DocumentAttempts {
    const [attempt, setAttempt] = useState(0);
    // The document whose opening failed: another one, or a new attempt, starts clean.
    const [failedMedia, setFailedMedia] = useState<DocumentMedia>();

    // Read when it happens: a new function must not open the document again.
    const onEscapeRef = useRef(onEscape);
    useEffect(() => {
        onEscapeRef.current = onEscape;
    });

    const { source, media } = useMemo((): Pick<DocumentAttempts, "source" | "media"> => {
        const source = mxEvent ? documentMediaForEvent(mxEvent) : file && documentMediaForFile(file);
        if (!source) return {};
        const opened: DocumentMedia = {
            ...source,
            blob: async () => {
                try {
                    return await source.blob();
                } catch (error) {
                    setFailedMedia(opened);
                    throw error;
                }
            },
            onFailure: () => setFailedMedia(opened),
            onEscape: () => onEscapeRef.current(),
        };
        return { source, media: opened };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a new attempt is a new document
    }, [mxEvent, file, attempt]);

    const failed = media !== undefined && failedMedia === media;
    const retry = (): void => setAttempt((count) => count + 1);

    useDispatcher(defaultDispatcher, (payload) => {
        if (!failed || payload.action !== Action.OpenDocumentViewer) return;
        if (mxEvent ? payload.event === mxEvent : payload.file === file) retry();
    });

    return { source, media, failed, fail: () => setFailedMedia(media), retry };
}

/** Shown instead of a document that could not be opened. */
export function DocumentFailedNotice({ onRetry }: { onRetry: () => void }): JSX.Element {
    return (
        <div className="mx_LeveragersTextViewer_blocked" role="alert">
            <InfoIcon width="24" height="24" aria-hidden />
            <p>{_t("leveragers_document_viewer|open_failed")}</p>
            <Button kind="primary" size="md" onClick={onRetry}>
                {_t("action|retry")}
            </Button>
        </div>
    );
}

/** Reports a viewer that could not be loaded or drawn to the card, which shows {@link DocumentFailedNotice}. */
export class DocumentErrorBoundary extends React.PureComponent<
    { children: ReactNode; onError: () => void },
    { failed: boolean }
> {
    public state = { failed: false };

    public static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }

    public componentDidCatch(error: Error, { componentStack }: ErrorInfo): void {
        logger.error("Unable to show the document", error);
        reportError(error, { componentStack });
        this.props.onError();
    }

    public render(): ReactNode {
        return this.state.failed ? null : this.props.children;
    }
}
