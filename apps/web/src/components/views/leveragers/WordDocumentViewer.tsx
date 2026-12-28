/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useRef, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { DocumentViewerView, type DocumentViewerStatus } from "@element-hq/web-shared-components";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";

import { type DocumentMedia } from "../../../@types/document-viewer";
import { _t } from "../../../languageHandler";
import { FileDownloader } from "../../../utils/FileDownloader";
import { htmlFitLayout } from "../../../utils/leveragers/textDocuments";
import { MAX_WORD_BYTES } from "../../../utils/leveragers/wordDocuments";
import {
    type WordPreview,
    wordPreview,
    WordPreviewError,
    type WordProblem,
} from "../../../utils/leveragers/wordPreview";
import { HTML_PREVIEW_SANDBOX, ViewToggle } from "./TextDocumentViewer";

/** Its links only lead to a site, a mail or a phone number, as in a PDF: the page they open is an ordinary one. */
const WORD_PREVIEW_SANDBOX = `${HTML_PREVIEW_SANDBOX} allow-popups-to-escape-sandbox`;

const loggerWord = logger.getChild("WordDocumentViewer");

function problemMessage(problem: WordProblem): string {
    switch (problem) {
        case "too_large":
            return _t("leveragers_document_viewer|too_large", { limit: MAX_WORD_BYTES / (1024 * 1024) });
        case "protected":
            return _t("leveragers_document_viewer|word_protected");
        case "unreadable":
            return _t("leveragers_document_viewer|word_unreadable");
    }
}

/**
 * Viewer for Word documents (Leveragers): their pages, read only, in the same sandboxed frame as an HTML
 * attachment (no script, no network). The file is read here, in the browser: it is sent nowhere. Pages
 * wider than the panel are shrunk to it, like a PDF, and « 100 % » shows their real size.
 */
export function WordDocumentViewer({ media }: { media: DocumentMedia }): JSX.Element {
    const [status, setStatus] = useState<DocumentViewerStatus>("loading");
    const [preview, setPreview] = useState<WordPreview | null>(null);
    const [problem, setProblem] = useState<WordProblem | null>(null);
    const [fit, setFit] = useState(true);
    const stageRef = useRef<HTMLDivElement>(null);
    const [panel, setPanel] = useState({ width: 0, height: 0 });

    useEffect(() => {
        setStatus("loading");
        setPreview(null);
        setProblem(null);
        setFit(true);
        let disposed = false;

        const load = async (): Promise<void> => {
            if (media.size !== undefined && media.size > MAX_WORD_BYTES) throw new WordPreviewError("too_large");
            const blob = await media.blob();
            if (blob.size > MAX_WORD_BYTES) throw new WordPreviewError("too_large");
            const value = await wordPreview(new Uint8Array(await blob.arrayBuffer()));
            if (disposed) return;
            setPreview(value);
            setStatus("ready");
        };

        void load().catch((error: unknown) => {
            if (disposed) return;
            if (error instanceof WordPreviewError) {
                setProblem(error.problem);
                setStatus("ready");
                return;
            }
            loggerWord.error("Unable to load Word document", error);
            setStatus("error");
        });

        return () => {
            disposed = true;
        };
    }, [media]);

    // The panel changes width with the handle, full screen or the window.
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const measure = (): void => setPanel({ width: stage.clientWidth, height: stage.clientHeight });
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        observer.observe(stage);
        return () => observer.disconnect();
    }, [preview]);

    const download = async (): Promise<void> => {
        try {
            await new FileDownloader().download({ blob: await media.blob(), name: media.name ?? "" });
        } catch (error) {
            loggerWord.error("Unable to download Word document", error);
            setStatus("error");
        }
    };

    const layout = htmlFitLayout(preview?.width ?? 0, panel.width, panel.height, fit);
    const fitted = htmlFitLayout(preview?.width ?? 0, panel.width, panel.height, true);
    const fitPercent = Math.round(fitted.scale * 100);

    let body: JSX.Element | null = null;
    if (problem) {
        body = (
            <div className="mx_LeveragersTextViewer_blocked" role="status">
                <InfoIcon width="24" height="24" aria-hidden />
                <p>{problemMessage(problem)}</p>
                <Button kind="secondary" size="md" Icon={DownloadIcon} onClick={() => void download()}>
                    {_t("action|download")}
                </Button>
            </div>
        );
    } else if (preview) {
        body = (
            <div className="mx_LeveragersTextViewer_htmlWrap">
                <div className="mx_LeveragersTextViewer_htmlStage" ref={stageRef}>
                    <iframe
                        className="mx_LeveragersTextViewer_html"
                        title={media.name ?? ""}
                        sandbox={WORD_PREVIEW_SANDBOX}
                        referrerPolicy="no-referrer"
                        srcDoc={preview.srcdoc}
                        style={
                            layout.scale === 1
                                ? undefined
                                : {
                                      width: `${layout.width}px`,
                                      height: `${layout.height}px`,
                                      transform: `scale(${layout.scale})`,
                                      transformOrigin: "0 0",
                                  }
                        }
                    />
                </div>
            </div>
        );
    }

    return (
        <DocumentViewerView
            status={status}
            className="mx_LeveragersTextViewer"
            toolbar={
                preview && fitPercent < 100 ? (
                    <div className="mx_LeveragersTextViewer_toolbarStart">
                        <ViewToggle
                            label={_t("leveragers_document_viewer|zoom")}
                            options={[
                                {
                                    value: "fit",
                                    label: _t("leveragers_document_viewer|fit_percent", { percent: fitPercent }),
                                },
                                { value: "actual", label: _t("leveragers_document_viewer|actual_size") },
                            ]}
                            value={fit ? "fit" : "actual"}
                            onChange={(value) => setFit(value === "fit")}
                        />
                    </div>
                ) : undefined
            }
        >
            {body}
        </DocumentViewerView>
    );
}
