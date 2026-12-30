/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useMemo, useRef, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { PdfViewerView, type PdfViewerStatus } from "@element-hq/web-shared-components";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";

import { type DocumentMedia } from "../../../@types/document-viewer";
import { _t } from "../../../languageHandler";
import { type PptxHostMessage, parsePptxUsercontentMessage } from "../../../usercontent/leveragers-pptx/protocol";
import { FileDownloader } from "../../../utils/FileDownloader";
import { MAX_POWERPOINT_BYTES } from "../../../utils/leveragers/powerPointDocuments";

const loggerPowerPoint = logger.getChild("PowerPointViewer");

/** Served relative to the app; see the webpack config. */
export const POWERPOINT_USERCONTENT_URL = "usercontent/leveragers-pptx/";

/** The same as the PDF viewer: an opaque origin, and links that open in an ordinary tab. */
export const POWERPOINT_IFRAME_PERMISSIONS = "allow-scripts allow-popups allow-popups-to-escape-sandbox";

/** The page that draws the deck comes from the app's own server: past this, it is not coming. */
const READY_TIMEOUT_MS = 30_000;

/** Numbers the iframe of each file: a new file gets a fresh page. */
let iframeCounter = 0;

type Problem = "too_large" | "protected" | "unreadable";

/** What the first bytes say: a .pptx is a zip, an old .ppt or a protected file is an OLE container. */
function problemOf(data: Uint8Array): Problem | null {
    const startsWith = (...bytes: number[]): boolean => bytes.every((byte, index) => data[index] === byte);
    if (startsWith(0xd0, 0xcf, 0x11, 0xe0)) return "protected";
    return startsWith(0x50, 0x4b) ? null : "unreadable";
}

function problemMessage(problem: Problem): string {
    switch (problem) {
        case "too_large":
            return _t("leveragers_document_viewer|too_large", { limit: MAX_POWERPOINT_BYTES / (1024 * 1024) });
        case "protected":
            return _t("leveragers_document_viewer|powerpoint_protected");
        case "unreadable":
            return _t("leveragers_document_viewer|powerpoint_unreadable");
    }
}

/**
 * Viewer for PowerPoint decks (Leveragers): the slides one under the other, read only, with the PDF
 * viewer's controls. Drawn in an isolated page (`usercontent/leveragers-pptx`), in the browser: the file
 * is sent nowhere.
 */
export function PowerPointViewer({ media }: { media: DocumentMedia }): JSX.Element {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    // oxlint-disable-next-line react/exhaustive-deps -- one key per file
    const iframeKey = useMemo(() => ++iframeCounter, [media]);
    const portRef = useRef<MessagePort | null>(null);
    const [status, setStatus] = useState<PdfViewerStatus>("loading");
    const [problem, setProblem] = useState<Problem | null>(null);
    const [isPartial, setIsPartial] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [pageCount, setPageCount] = useState(0);
    const [zoomPercent, setZoomPercent] = useState<number>();
    /** What is being typed in the page box; `null` when it just follows the current page. */
    const [pageInput, setPageInput] = useState<string | null>(null);
    // Escape blurs the box, and leaving the box goes to the page: the cancellation must survive until then.
    const isPageEditCancelledRef = useRef(false);

    const send = (message: PptxHostMessage): void => portRef.current?.postMessage(message);

    useEffect(() => {
        const iframe = iframeRef.current;
        if (!iframe) return;

        setStatus("loading");
        setProblem(null);
        setIsPartial(false);
        setCurrentPage(1);
        setPageCount(0);
        setZoomPercent(undefined);
        setPageInput(null);

        let disposed = false;

        const refuse = (value: Problem): void => {
            setProblem(value);
            setPageCount(0);
            setStatus("ready");
        };
        const fail = (error: unknown): void => {
            if (disposed) return;
            loggerPowerPoint.error("Unable to load the PowerPoint deck", error);
            setStatus("error");
        };

        const load = async (port: MessagePort): Promise<void> => {
            if (media.size !== undefined && media.size > MAX_POWERPOINT_BYTES) return refuse("too_large");
            const blob = await media.blob();
            if (disposed) return;
            if (blob.size > MAX_POWERPOINT_BYTES) return refuse("too_large");
            const data = new Uint8Array(await blob.arrayBuffer());
            if (disposed) return;
            const found = problemOf(data);
            if (found) return refuse(found);
            // Transferred, not copied.
            port.postMessage({ type: "load", data: data.buffer } satisfies PptxHostMessage, [data.buffer]);
        };

        const onPortMessage = (event: MessageEvent): void => {
            const message = parsePptxUsercontentMessage(event.data);
            if (disposed || !message) return;
            switch (message.type) {
                case "loaded":
                    setPageCount(message.pageCount);
                    setCurrentPage(message.page);
                    setStatus("ready");
                    break;
                case "page":
                    setCurrentPage(message.page);
                    break;
                case "scale":
                    setZoomPercent(message.scale);
                    break;
                case "escape":
                    media.onEscape?.();
                    break;
                case "partial":
                    setIsPartial(true);
                    break;
                case "error":
                    loggerPowerPoint.error("Unable to draw the PowerPoint deck", message.message);
                    refuse("unreadable");
                    break;
            }
        };

        const timeout = window.setTimeout(() => {
            fail(new Error("The PowerPoint page did not answer"));
            media.onFailure?.();
        }, READY_TIMEOUT_MS);

        // The iframe posts `ready` to this window with its end of a MessageChannel; nothing else arrives here.
        const onWindowMessage = (event: MessageEvent): void => {
            // Only our iframe, and only with the "null" origin a sandboxed iframe has.
            if (disposed || event.source !== iframe.contentWindow || event.origin !== "null") return;
            const [port] = event.ports;
            if (portRef.current || !port || parsePptxUsercontentMessage(event.data)?.type !== "ready") return;
            window.clearTimeout(timeout);
            portRef.current = port;
            port.onmessage = onPortMessage;
            void load(port).catch(fail);
        };

        // Listen before setting `src` so `ready` cannot be missed.
        window.addEventListener("message", onWindowMessage);
        iframe.src = POWERPOINT_USERCONTENT_URL;

        return () => {
            disposed = true;
            window.clearTimeout(timeout);
            window.removeEventListener("message", onWindowMessage);
            portRef.current?.close();
            portRef.current = null;
        };
    }, [media]);

    const goToTypedPage = (): void => {
        const page = Number.parseInt(pageInput ?? "", 10);
        if (!isPageEditCancelledRef.current && page >= 1 && page <= pageCount) send({ type: "go_to_page", page });
        isPageEditCancelledRef.current = false;
        setPageInput(null);
    };

    const download = async (): Promise<void> => {
        try {
            await new FileDownloader().download({ blob: await media.blob(), name: media.name ?? "" });
        } catch (error) {
            loggerPowerPoint.error("Unable to download the PowerPoint deck", error);
            setStatus("error");
        }
    };
    const downloadButton = (
        <Button kind="secondary" size="md" Icon={DownloadIcon} onClick={() => void download()}>
            {_t("action|download")}
        </Button>
    );

    return (
        <PdfViewerView
            status={status}
            currentPage={currentPage}
            pageCount={pageCount}
            pageInput={pageInput ?? String(currentPage)}
            onPageInputChange={setPageInput}
            onPageInputFocus={() => {}}
            onPageInputBlur={goToTypedPage}
            onPageInputCancel={() => {
                isPageEditCancelledRef.current = true;
            }}
            onPageSubmit={goToTypedPage}
            onZoomIn={() => send({ type: "zoom", direction: "in" })}
            onZoomOut={() => send({ type: "zoom", direction: "out" })}
            zoomPercent={zoomPercent}
        >
            <div className="mx_LeveragersTextViewer_htmlWrap">
                {problem && (
                    <div className="mx_LeveragersTextViewer_blocked" role="status">
                        <InfoIcon width="24" height="24" aria-hidden />
                        <p>{problemMessage(problem)}</p>
                        {downloadButton}
                    </div>
                )}
                {isPartial && !problem && (
                    <div className="mx_LeveragersTextViewer_scriptsNotice" role="status">
                        <InfoIcon width="20" height="20" aria-hidden />
                        <p>{_t("leveragers_document_viewer|powerpoint_partial")}</p>
                        {downloadButton}
                    </div>
                )}
                {/* `src` is set by the effect above. */}
                <iframe
                    key={iframeKey}
                    ref={iframeRef}
                    className="mx_PdfViewer_iframe mx_LeveragersPowerPointViewer_iframe"
                    hidden={problem !== null}
                    sandbox={POWERPOINT_IFRAME_PERMISSIONS}
                    referrerPolicy="no-referrer"
                    title={media.name ?? "PowerPoint"}
                />
            </div>
        </PdfViewerView>
    );
}
