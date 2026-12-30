/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type MouseEvent, useCallback, useEffect, useMemo, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { MarkdownViewerView, type MarkdownViewerStatus } from "@element-hq/web-shared-components";

import { type DocumentMedia } from "../../../@types/document-viewer";
import { renderMarkdown } from "../../../utils/renderMarkdown";
import { tryTransformPermalinkToLocalHref } from "../../../utils/permalinks/Permalinks";
import { _t } from "../../../languageHandler";
import { MAX_MARKDOWN_BYTES } from "../../../utils/markdownViewer";
import { CopyBar, type CopyAll, type CopySelection } from "../leveragers/DocumentCopy";
import { CodeView } from "../leveragers/TextDocumentViewer";
import { hasOversizedTable } from "../../../utils/leveragers/markdownTables";

const loggerMarkdown = logger.getChild("MarkdownViewer");

/**
 * Renders a Markdown attachment.
 *
 * Loads the file, renders it to sanitized HTML and hands that to the view. Links to rooms, users and
 * messages are followed within the app, as they are in the timeline; the sanitizer already makes every
 * other link open in a new tab.
 */
export function MarkdownViewer({ media }: { media: DocumentMedia }): JSX.Element {
    const [status, setStatus] = useState<MarkdownViewerStatus>("loading");
    const [html, setHtml] = useState("");
    // Leveragers: the raw Markdown, for the « Source » view.
    const [source, setSource] = useState("");
    const [showSource, setShowSource] = useState(false);
    // Leveragers: lines picked in the « Source » view, and what « Copy all » gives.
    const [selection, setSelection] = useState<CopySelection | null>(null);

    useEffect(() => {
        setStatus("loading");
        setHtml("");

        let disposed = false;

        const loadDocument = async (): Promise<void> => {
            // The declared size is the sender's claim, but a claim big enough to refuse saves the download.
            if (media.size !== undefined && media.size > MAX_MARKDOWN_BYTES) {
                throw new Error("Markdown attachment is too large");
            }

            const blob = await media.blob();
            if (blob.size === 0) {
                throw new Error("Markdown attachment is empty");
            }
            if (blob.size > MAX_MARKDOWN_BYTES) {
                throw new Error("Markdown attachment is too large");
            }

            const text = new TextDecoder().decode(await blob.arrayBuffer());
            // Text never contains NUL, so a file that does was never Markdown, whatever it was labelled.
            if (text.includes("\0")) {
                throw new Error("Attachment is not a text file");
            }

            if (disposed) return;

            setHtml(renderMarkdown(text));
            setSource(text);
            setStatus("ready");
        };

        void loadDocument().catch((error: unknown) => {
            if (disposed) return;

            loggerMarkdown.error("Unable to load Markdown file", error);
            setStatus("error");
        });

        return () => {
            disposed = true;
        };
    }, [media]);

    // Leveragers: a table too large to draw is shown as text, and the reader is told.
    const oversized = useMemo(() => hasOversizedTable(source), [source]);

    const onContentClick = useCallback((event: MouseEvent<HTMLDivElement>): void => {
        const link = (event.target as HTMLElement).closest("a");
        if (!link) return;

        const localHref = tryTransformPermalinkToLocalHref(link.href);
        if (localHref !== link.href) {
            event.preventDefault();
            window.location.hash = localHref;
        }
    }, []);

    // Leveragers: the preview copies as formatted text (headings, lists, tables paste as such into a mail or a
    // document) with the Markdown as plain text; the source copies as Markdown.
    const copyAll: CopyAll = {
        label: _t("leveragers_document_viewer|copy_all"),
        copy: () => (showSource ? { text: source } : { text: source, html }),
    };

    return (
        <div className="mx_LeveragersMarkdownViewer">
            {status === "ready" && (
                <div className="mx_LeveragersMarkdownViewer_bar">
                    <MarkdownSourceToggle showSource={showSource} onChange={setShowSource} />
                    <CopyBar all={copyAll} selection={selection} />
                </div>
            )}
            {status === "ready" && !showSource && oversized && (
                <p className="mx_LeveragersTextViewer_notice">
                    {_t("leveragers_document_viewer|markdown_table_too_large")}
                </p>
            )}
            {status === "ready" && showSource ? (
                <div className="mx_LeveragersTextViewer_scroll">
                    <CodeView text={source} language="markdown" onSelection={setSelection} />
                </div>
            ) : (
                <MarkdownViewerView status={status} html={html} onContentClick={onContentClick} />
            )}
        </div>
    );
}

/** Leveragers: « Aperçu | Source » switch above the document. */
function MarkdownSourceToggle({
    showSource,
    onChange,
}: {
    showSource: boolean;
    onChange: (showSource: boolean) => void;
}): JSX.Element {
    return (
        <div className="mx_LeveragersMarkdownViewer_toolbar" role="group">
            <button type="button" aria-pressed={!showSource} onClick={() => onChange(false)}>
                {_t("leveragers_document_viewer|preview")}
            </button>
            <button type="button" aria-pressed={showSource} onClick={() => onChange(true)}>
                {_t("leveragers_document_viewer|source")}
            </button>
        </div>
    );
}
