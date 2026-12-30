/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ComponentType, lazy } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type FileContent, type MediaEventContent } from "matrix-js-sdk/src/types";

import { type DocumentFile, type DocumentMedia } from "../@types/document-viewer";
import { _t } from "../languageHandler";
import { MediaEventHelper } from "./MediaEventHelper";
import { isPdfMimetype } from "./pdfViewer";
import { isMarkdownFile, MAX_MARKDOWN_BYTES } from "./markdownViewer";
import { maxTextBytes, textDocumentKind } from "./leveragers/textDocuments";
import { isWordFile, MAX_WORD_BYTES } from "./leveragers/wordDocuments";
import { isPowerPointFile, MAX_POWERPOINT_BYTES } from "./leveragers/powerPointDocuments";
import { readForViewer } from "./leveragers/openDocument";
import defaultDispatcher from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { type OpenDocumentViewerPayload } from "../dispatcher/payloads/OpenDocumentViewerPayload";

/** The props every document viewer component takes. */
export interface DocumentViewerProps {
    media: DocumentMedia;
}

/** A viewer for one kind of attachment, shown in the right panel. */
export interface DocumentViewer {
    /** Whether this viewer can open a file with the given mimetype and name. */
    matches: (file: { mimetype?: string; name?: string }) => boolean;
    /**
     * Leveragers: the largest file this viewer shows, in bytes. An event that declares more is not offered
     * the viewer: its card downloads the file, rather than opening a panel that refuses it.
     */
    maxBytes?: (file: { mimetype?: string; name?: string }) => number;
    /** Label for the timeline action that opens the viewer, in the current language. */
    openLabel: () => string;
    /**
     * Renders the attachment. Loaded on first use, so that a viewer's dependencies stay out of the
     * bundle until someone opens a file it handles.
     */
    Component: ComponentType<DocumentViewerProps>;
}

/** Code split a viewer component, typed against the props every viewer takes. */
function lazyViewer(load: () => Promise<ComponentType<DocumentViewerProps>>): ComponentType<DocumentViewerProps> {
    const Viewer = lazy(() => load().then((Component) => ({ default: Component })));
    viewerLoaders.set(Viewer, load);
    return Viewer;
}

/** Leveragers: how each viewer is loaded, to load it again after a failure. */
const viewerLoaders = new WeakMap<object, () => Promise<ComponentType<DocumentViewerProps>>>();

/**
 * Leveragers: load this viewer again the next time it is shown. `lazy` keeps a failed load for good, so without
 * this one network cut leaves every document of that kind unreadable until the page is reloaded.
 */
export function renewViewer(viewer: DocumentViewer): void {
    const load = viewerLoaders.get(viewer.Component);
    if (load) viewer.Component = lazyViewer(load);
}

/**
 * The viewers, in the order they are tried: the first whose `matches` accepts a file opens it.
 * Supporting another format is a matter of adding an entry here.
 */
const DOCUMENT_VIEWERS: readonly DocumentViewer[] = [
    {
        matches: ({ mimetype }) => isPdfMimetype(mimetype),
        openLabel: () => _t("pdf_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/right_panel/PdfViewer").then((module) => module.PdfViewer),
        ),
    },
    {
        matches: ({ mimetype, name }) => isMarkdownFile(mimetype, name),
        maxBytes: () => MAX_MARKDOWN_BYTES,
        openLabel: () => _t("markdown_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/right_panel/MarkdownViewer").then((module) => module.MarkdownViewer),
        ),
    },
    // Leveragers: Word documents (.docx).
    {
        matches: ({ mimetype, name }) => isWordFile(mimetype, name),
        maxBytes: () => MAX_WORD_BYTES,
        openLabel: () => _t("leveragers_document_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/leveragers/WordDocumentViewer").then((module) => module.WordDocumentViewer),
        ),
    },
    // Leveragers: PowerPoint decks (.pptx).
    {
        matches: ({ mimetype, name }) => isPowerPointFile(mimetype, name),
        maxBytes: () => MAX_POWERPOINT_BYTES,
        openLabel: () => _t("leveragers_document_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/leveragers/PowerPointViewer").then((module) => module.PowerPointViewer),
        ),
    },
    // Leveragers: JSON, CSV, HTML, text and code, after PDF and Markdown which keep their own viewers.
    {
        matches: ({ mimetype, name }) => textDocumentKind(mimetype, name) !== undefined,
        maxBytes: ({ mimetype, name }) => maxTextBytes(textDocumentKind(mimetype, name) ?? "text"),
        openLabel: () => _t("leveragers_document_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/leveragers/TextDocumentViewer").then((module) => module.TextDocumentViewer),
        ),
    },
];

/** The viewer, if any, that can open this event's attachment. */
export function documentViewerForEvent(mxEvent: MatrixEvent): DocumentViewer | undefined {
    if (!MediaEventHelper.isEligible(mxEvent)) return;

    const content = mxEvent.getContent<MediaEventContent & FileContent>();
    const file = { mimetype: content.info?.mimetype, name: content.filename || content.body };
    const viewer = DOCUMENT_VIEWERS.find((viewer) => viewer.matches(file));
    // Leveragers: too large for its viewer, going by the size the sender declared.
    const size = content.info?.size;
    const max = viewer?.maxBytes?.(file);
    if (typeof size === "number" && max !== undefined && size > max) return;
    return viewer;
}

/** The viewer, if any, that can open a file with this mimetype and name. */
export function documentViewerForFile(file: Pick<DocumentFile, "mimetype" | "name">): DocumentViewer | undefined {
    return DOCUMENT_VIEWERS.find((viewer) => viewer.matches(file));
}

/**
 * Adapt an event's media to the handle a viewer wants, if some viewer can open it. `sourceBlob`
 * decrypts transparently, so the viewer never has to know whether the room is encrypted.
 */
export function documentMediaForEvent(mxEvent: MatrixEvent, helper?: MediaEventHelper): DocumentMedia | undefined {
    if (!documentViewerForEvent(mxEvent)) return;

    const mediaEventHelper = helper ?? readForViewer(mxEvent) ?? new MediaEventHelper(mxEvent);
    const size = mxEvent.getContent<MediaEventContent>().info?.size;

    return {
        uri: mediaEventHelper.media.srcMxc,
        name: mediaEventHelper.fileName,
        size: typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : undefined,
        blob: () => mediaEventHelper.sourceBlob.value,
    };
}

/**
 * Adapt a file to the handle a viewer wants, if some viewer can open it. The file has no MXC URI, so
 * viewers keep no per-file state for it.
 */
export function documentMediaForFile(file: DocumentFile): DocumentMedia | undefined {
    if (!documentViewerForFile(file)) return;

    return { name: file.name, blob: file.blob };
}

/**
 * Open the given event's attachment in the right panel of the room it belongs to. The card picks the
 * viewer with {@link documentViewerForEvent}.
 *
 * Dispatched rather than calling RightPanelStore directly: this module is reached from the message
 * body view models, and the store leads back round to the message bodies via SDKContextClass.
 */
export function openDocumentViewer(mxEvent: MatrixEvent): void {
    defaultDispatcher.dispatch<OpenDocumentViewerPayload>({
        action: Action.OpenDocumentViewer,
        event: mxEvent,
    });
}

/**
 * Open the given file in the right panel of the room currently being viewed. The card picks the viewer
 * with {@link documentViewerForFile}.
 */
export function openDocumentViewerForFile(file: DocumentFile): void {
    defaultDispatcher.dispatch<OpenDocumentViewerPayload>({
        action: Action.OpenDocumentViewer,
        file,
    });
}
