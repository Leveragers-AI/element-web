/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { DocumentViewerView, type DocumentViewerStatus } from "@element-hq/web-shared-components";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";
import CopyIcon from "@vector-im/compound-design-tokens/assets/web/icons/copy";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";

import { type DocumentMedia } from "../../../@types/document-viewer";
import { _t } from "../../../languageHandler";
import { FileDownloader } from "../../../utils/FileDownloader";
import {
    CodeLines,
    CopyBar,
    type CopyAll,
    type CopySelection,
    MAX_SELECTABLE_LINES,
    useCopiedFlag,
} from "./DocumentCopy";
import { columnPayload, splitLines, tablePayload } from "../../../utils/leveragers/documentCopy";
import {
    compareCells,
    csvTable,
    decodeText,
    highlightLanguage,
    htmlFitLayout,
    htmlHasScripts,
    htmlPreviewSource,
    isNumericColumn,
    jsonRecordList,
    jsonTable,
    htmlTooHeavy,
    maxTextBytes,
    neededHtmlWidth,
    type TableResult,
    textDocumentKind,
    type TextDocumentKind,
} from "../../../utils/leveragers/textDocuments";

const loggerText = logger.getChild("TextDocumentViewer");

/** Above this, code is shown without colours: highlighting a huge file would freeze the tab. */
const MAX_HIGHLIGHT_CHARS = 300_000;
/** Rows rendered at once in a table; the filter still searches all of them. */
const MAX_TABLE_ROWS = 1000;
/** Items rendered per JSON array or object before a « … and N more » line. */
const MAX_JSON_CHILDREN = 200;

type View = "tree" | "table" | "raw" | "preview" | "code";

interface Loaded {
    kind: TextDocumentKind;
    text: string;
    /** Why the file is not shown, in words the reader can act on (download it instead). */
    problem?: "too_large" | "not_text";
    /** With `too_large`: the cap the file passes, in MB. */
    limit?: number;
    /** For JSON: the parsed document, or `undefined` if it does not parse. */
    json?: { value: unknown };
}

/**
 * Viewer for text attachments (Leveragers): JSON as a tree or a table, CSV as a sortable, filterable
 * table, HTML in an isolated frame, other text and code with syntax colours. Each kind also has its raw
 * text one click away.
 */
export function TextDocumentViewer({ media }: { media: DocumentMedia }): JSX.Element {
    const [status, setStatus] = useState<DocumentViewerStatus>("loading");
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [view, setView] = useState<View | null>(null);
    /** HTML preview: shrink a page wider than the panel to its width (the default), or show its real size. */
    const [fit, setFit] = useState(true);
    const [htmlFit, setHtmlFit] = useState<HtmlFit | null>(null);
    /** Lines or rows picked by the reader, and what « Copy all » gives in a table (it follows the filter). */
    const [selection, setSelection] = useState<CopySelection | null>(null);
    const [tableAll, setTableAll] = useState<CopyAll | null>(null);

    useEffect(() => {
        setStatus("loading");
        setLoaded(null);
        setView(null);
        setFit(true);
        setHtmlFit(null);
        let disposed = false;

        const show = (value: Loaded): void => {
            if (disposed) return;
            setLoaded(value);
            setStatus("ready");
        };

        const load = async (): Promise<void> => {
            const tooLarge = (max: number): void =>
                show({ kind: "text", text: "", problem: "too_large", limit: max / (1024 * 1024) });
            // Before the download only the name tells the kind; without one, the highest cap applies.
            const announcedMax = maxTextBytes(textDocumentKind(undefined, media.name) ?? "html");
            if (media.size !== undefined && media.size > announcedMax) return tooLarge(announcedMax);
            const blob = await media.blob();
            let kind = textDocumentKind(blob.type, media.name) ?? "text";
            const max = maxTextBytes(kind);
            if (blob.size > max) return tooLarge(max);

            const text = decodeText(new Uint8Array(await blob.arrayBuffer()));
            if (text === null) return show({ kind: "text", text: "", problem: "not_text" });
            if (kind === "html" && htmlTooHeavy(text)) return tooLarge(maxTextBytes("text"));

            let json: Loaded["json"];
            try {
                const value = JSON.parse(text);
                // A file that was not announced as JSON only becomes JSON when it is an object or a list.
                if (kind === "json" || (kind === "text" && typeof value === "object" && value !== null)) {
                    kind = "json";
                    json = { value };
                }
            } catch {
                // Not JSON: the raw text is shown instead.
            }

            show({ kind, text, json });
        };

        void load().catch((error: unknown) => {
            if (disposed) return;
            loggerText.error("Unable to load text attachment", error);
            setStatus("error");
        });

        return () => {
            disposed = true;
        };
    }, [media]);

    // Whether a JSON document has a list of records, so a Table view to offer; the table itself is only
    // built when that view is chosen (a JSON opens on its tree).
    const hasJsonTable = useMemo(() => (loaded?.json ? jsonRecordList(loaded.json.value) !== null : false), [loaded]);

    const views = useMemo<View[]>(() => {
        if (!loaded || loaded.problem || loaded.text.trim() === "") return [];
        switch (loaded.kind) {
            case "json":
                return loaded.json ? (hasJsonTable ? ["tree", "table", "raw"] : ["tree", "raw"]) : ["raw"];
            case "csv":
                return ["table", "raw"];
            case "html":
                // A page this heavy is shown, but its code is not: millions of characters on a line would
                // exhaust the tab's memory. « Copy the code » and the download still give all of it.
                return loaded.text.length > maxTextBytes("text") ? ["preview"] : ["preview", "code"];
            default:
                return ["code"];
        }
    }, [loaded, hasJsonTable]);
    const current = view && views.includes(view) ? view : views[0];

    const table = useMemo<TableResult | null>(() => {
        if (!loaded || current !== "table") return null;
        if (loaded.kind === "csv") {
            return csvTable(loaded.text, (i) => _t("leveragers_document_viewer|column_n", { n: i + 1 }));
        }
        return loaded.json ? jsonTable(loaded.json.value) : null;
    }, [loaded, current]);

    let body: JSX.Element | null = null;
    if (loaded?.problem || loaded?.text.trim() === "") {
        const message =
            loaded.problem === "too_large"
                ? _t("leveragers_document_viewer|too_large", { limit: loaded.limit })
                : loaded.problem === "not_text"
                  ? _t("leveragers_document_viewer|not_text")
                  : _t("leveragers_document_viewer|empty");
        body = <p className="mx_LeveragersTextViewer_message">{message}</p>;
    } else if (loaded && current) {
        switch (current) {
            case "tree":
                body = (
                    <div className="mx_LeveragersTextViewer_scroll">
                        <div className="mx_LeveragersTextViewer_json">
                            <JsonNode value={loaded.json!.value} depth={0} />
                        </div>
                    </div>
                );
                break;
            case "table":
                body =
                    table === "too_large" ? (
                        <div className="mx_LeveragersTextViewer_scroll">
                            <p className="mx_LeveragersTextViewer_notice">
                                {_t("leveragers_document_viewer|table_too_large")}
                            </p>
                            <CodeView text={loaded.text} onSelection={setSelection} />
                        </div>
                    ) : table ? (
                        <DataTable
                            key={loaded.text.length}
                            columns={table.columns}
                            rows={table.rows}
                            onSelection={setSelection}
                            onCopyAll={setTableAll}
                        />
                    ) : null;
                break;
            case "preview":
                body = (
                    <HtmlPreview
                        html={loaded.text}
                        title={media.name ?? ""}
                        fit={fit}
                        onFit={setHtmlFit}
                        onDownload={() =>
                            void media
                                .blob()
                                .then((blob) => new FileDownloader().download({ blob, name: media.name ?? "" }))
                        }
                    />
                );
                break;
            default: {
                const language =
                    loaded.kind === "json"
                        ? "json"
                        : loaded.kind === "html"
                          ? "xml"
                          : loaded.kind === "csv"
                            ? undefined
                            : highlightLanguage(media.name);
                body = (
                    <div className="mx_LeveragersTextViewer_scroll">
                        {loaded.kind === "json" && !loaded.json && (
                            <p className="mx_LeveragersTextViewer_notice">
                                {_t("leveragers_document_viewer|invalid_json")}
                            </p>
                        )}
                        <CodeView text={loaded.text} language={language} onSelection={setSelection} />
                    </div>
                );
            }
        }
    }

    const viewToggle =
        views.length > 1 ? (
            <ViewToggle
                options={views.map((option) => ({ value: option, label: viewLabel(option) }))}
                value={current}
                onChange={(value) => setView(value as View)}
            />
        ) : null;
    // Only offered when fitting the page changes something visible: otherwise both sizes are the same.
    const fitPercent = htmlFit?.overflow ? Math.round(htmlFit.scale * 100) : 100;
    const zoomToggle =
        current === "preview" && fitPercent < 100 ? (
            <ViewToggle
                label={_t("leveragers_document_viewer|zoom")}
                options={[
                    { value: "fit", label: _t("leveragers_document_viewer|fit_percent", { percent: fitPercent }) },
                    { value: "actual", label: _t("leveragers_document_viewer|actual_size") },
                ]}
                value={fit ? "fit" : "actual"}
                onChange={(value) => setFit(value === "fit")}
            />
        ) : null;
    // « Copy all » gives the file as it is, except in a table, where it gives the rows shown (`tableAll`).
    const hasContent = !!loaded && !loaded.problem && loaded.text.trim() !== "" && !!current;
    const copyAll: CopyAll | null = !hasContent
        ? null
        : current === "table" && table !== "too_large"
          ? tableAll
          : {
                label:
                    current === "preview"
                        ? _t("leveragers_document_viewer|copy_code")
                        : _t("leveragers_document_viewer|copy_all"),
                copy: () => ({ text: loaded.text }),
            };
    // A document with a single view says what it holds where the view switch would be.
    const lineCount =
        hasContent && !viewToggle && current === "code"
            ? _t("leveragers_document_viewer|n_lines", { count: splitLines(loaded.text).length })
            : null;
    const toolbar = hasContent ? (
        <>
            <div className="mx_LeveragersTextViewer_toolbarStart">
                {viewToggle}
                {zoomToggle}
                {lineCount && <span className="mx_LeveragersTextViewer_meta">{lineCount}</span>}
            </div>
            <CopyBar all={copyAll} selection={selection} />
        </>
    ) : undefined;

    return (
        <DocumentViewerView status={status} toolbar={toolbar} className="mx_LeveragersTextViewer">
            {body}
        </DocumentViewerView>
    );
}

function viewLabel(view: View): string {
    switch (view) {
        case "tree":
            return _t("leveragers_document_viewer|tree");
        case "table":
            return _t("leveragers_document_viewer|table");
        case "raw":
            return _t("leveragers_document_viewer|raw");
        case "preview":
            return _t("leveragers_document_viewer|preview");
        case "code":
            return _t("leveragers_document_viewer|code");
    }
}

/** Segmented switch between the views of a document (« Aperçu | Source », « Arbre | Tableau | Brut »…). */
export function ViewToggle({
    options,
    value,
    onChange,
    label,
}: {
    options: { value: string; label: string }[];
    value: string;
    onChange: (value: string) => void;
    /** Names the group when the toolbar holds more than one. */
    label?: string;
}): JSX.Element {
    return (
        <div className="mx_LeveragersMarkdownViewer_toolbar" role="group" aria-label={label}>
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === value}
                    onClick={() => onChange(option.value)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

/**
 * Text with syntax colours from highlight.js, loaded on first use like Element's code blocks, and line numbers to
 * pick lines from (up to `MAX_SELECTABLE_LINES`; a longer text is shown as one block).
 */
export function CodeView({
    text,
    language,
    onSelection,
}: {
    text: string;
    language?: string;
    onSelection: (selection: CopySelection | null) => void;
}): JSX.Element {
    const selectable = useMemo(() => splitLines(text).length <= MAX_SELECTABLE_LINES, [text]);
    const [html, setHtml] = useState<string | null>(null);

    useEffect(() => {
        setHtml(null);
        if (!language || text.length > MAX_HIGHLIGHT_CHARS) return;
        let disposed = false;
        void import("highlight.js")
            .then(({ default: hljs }) => {
                if (disposed || !hljs.getLanguage(language)) return;
                // highlight.js escapes the text itself; its output only adds spans with classes.
                setHtml(hljs.highlight(text, { language, ignoreIllegals: true }).value);
            })
            .catch((error: unknown) => loggerText.warn("Unable to highlight code", error));
        return () => {
            disposed = true;
        };
    }, [text, language]);

    if (selectable) {
        return (
            <div className="mx_LeveragersTextViewer_code mx_LeveragersTextViewer_code--lines">
                <CodeLines text={text} highlighted={html} onSelection={onSelection} />
            </div>
        );
    }
    return (
        <pre className="mx_LeveragersTextViewer_code">
            {html === null ? <code>{text}</code> : <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />}
        </pre>
    );
}

/** One value of a JSON document; objects and lists fold, and open by default near the top. */
function JsonNode({ name, value, depth }: { name?: string; value: unknown; depth: number }): JSX.Element {
    const [open, setOpen] = useState(depth < 2);
    const key =
        name === undefined ? null : (
            <>
                <span className="mx_LeveragersTextViewer_jsonKey">{JSON.stringify(name)}</span>
                {": "}
            </>
        );

    if (typeof value !== "object" || value === null) {
        const type = value === null ? "null" : typeof value;
        return (
            <div className="mx_LeveragersTextViewer_jsonRow">
                <span className="mx_LeveragersTextViewer_jsonToggle" />
                {key}
                <span className={`mx_LeveragersTextViewer_json_${type}`}>{JSON.stringify(value)}</span>
            </div>
        );
    }

    const isList = Array.isArray(value);
    // A list item is identified by its position, an object field by its name (unique within the object).
    const entries: { id: string; name?: string; value: unknown }[] = isList
        ? value.map((item: unknown, position) => ({ id: String(position), value: item }))
        : Object.entries(value as Record<string, unknown>).map(([field, item]) => ({
              id: field,
              name: field,
              value: item,
          }));
    const count = isList
        ? _t("leveragers_document_viewer|n_items", { count: entries.length })
        : _t("leveragers_document_viewer|n_keys", { count: entries.length });
    const hidden = entries.length - MAX_JSON_CHILDREN;

    return (
        <div>
            <button
                type="button"
                className="mx_LeveragersTextViewer_jsonRow mx_LeveragersTextViewer_jsonOpener"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <span className="mx_LeveragersTextViewer_jsonToggle" aria-hidden>
                    {open ? "▾" : "▸"}
                </span>
                {key}
                {isList ? "[" : "{"}
                {!open && <span className="mx_LeveragersTextViewer_jsonCount">{count}</span>}
                {!open && (isList ? "]" : "}")}
                {open && <span className="mx_LeveragersTextViewer_jsonCount">{count}</span>}
            </button>
            {open && (
                <>
                    <div className="mx_LeveragersTextViewer_jsonChildren">
                        {entries.slice(0, MAX_JSON_CHILDREN).map(({ id, name: childName, value: child }) => (
                            <JsonNode key={id} name={childName} value={child} depth={depth + 1} />
                        ))}
                        {hidden > 0 && (
                            <div className="mx_LeveragersTextViewer_jsonCount">
                                {_t("leveragers_document_viewer|more_items", { count: hidden })}
                            </div>
                        )}
                    </div>
                    <div className="mx_LeveragersTextViewer_jsonRow">
                        <span className="mx_LeveragersTextViewer_jsonToggle" />
                        {isList ? "]" : "}"}
                    </div>
                </>
            )}
        </div>
    );
}

/**
 * A table with a filter over every cell and sorting on a click on a column title. Rows can be picked (a box in
 * place of the row number, shown on hover) to copy only them; a column copies from the icon next to its title.
 */
function DataTable({
    columns,
    rows,
    onSelection,
    onCopyAll,
}: {
    columns: string[];
    rows: string[][];
    onSelection: (selection: CopySelection | null) => void;
    onCopyAll: (all: CopyAll | null) => void;
}): JSX.Element {
    const [filter, setFilter] = useState("");
    const [sort, setSort] = useState<{ column: number; ascending: boolean } | null>(null);
    /** Picked rows, by their place in the file. */
    const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set());
    const [copiedColumn, copyColumn] = useCopiedFlag();

    // Stable identities for React: a column by its position and title, a row by its place in the file.
    const columnKeys = useMemo(
        () => columns.map((name, index) => ({ key: `${index}:${name}`, name, index })),
        [columns],
    );
    const records = useMemo(() => rows.map((cells, id) => ({ id, cells })), [rows]);

    const numeric = useMemo(() => columns.map((_, i) => isNumericColumn(rows.map((row) => row[i]))), [columns, rows]);

    // On a large table, typing stays fluid: the rows follow the filter a moment later.
    const deferredFilter = useDeferredValue(filter);
    const shown = useMemo(() => {
        const query = deferredFilter.trim().toLocaleLowerCase();
        const kept = query
            ? records.filter((record) => record.cells.some((cell) => cell.toLocaleLowerCase().includes(query)))
            : records;
        if (!sort) return kept;
        const direction = sort.ascending ? 1 : -1;
        return [...kept].sort((a, b) => {
            const left = a.cells[sort.column];
            const right = b.cells[sort.column];
            const order = compareCells(left, right, numeric[sort.column]);
            // Empty cells stay at the bottom whichever way the column is sorted.
            return left.trim() === "" || right.trim() === "" ? order : order * direction;
        });
    }, [records, deferredFilter, sort, numeric]);

    const onSort = (column: number): void =>
        setSort((current) =>
            current?.column === column ? { column, ascending: !current.ascending } : { column, ascending: true },
        );

    // Only rows still shown count: a row hidden by the filter is neither copied nor counted.
    const pickedShown = useMemo(() => shown.filter((record) => picked.has(record.id)), [shown, picked]);
    const allPicked = shown.length > 0 && pickedShown.length === shown.length;

    useEffect(() => {
        onCopyAll({
            label:
                shown.length === rows.length
                    ? _t("leveragers_document_viewer|copy_table")
                    : _t("leveragers_document_viewer|copy_rows", { count: shown.length }),
            copy: () =>
                tablePayload(
                    columns,
                    shown.map((record) => record.cells),
                ),
        });
    }, [shown, rows.length, columns, onCopyAll]);

    useEffect(() => {
        if (pickedShown.length === 0) {
            onSelection(null);
            return;
        }
        onSelection({
            label: _t("leveragers_document_viewer|picked_rows", { count: pickedShown.length }),
            copy: () =>
                tablePayload(
                    columns,
                    pickedShown.map((record) => record.cells),
                ),
            clear: () => setPicked(new Set()),
        });
    }, [pickedShown, columns, onSelection]);

    useEffect(
        () => () => {
            onSelection(null);
            onCopyAll(null);
        },
        [onSelection, onCopyAll],
    );

    const togglePicked = (id: number): void =>
        setPicked((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const toggleAll = (): void => setPicked(allPicked ? new Set() : new Set(shown.map((record) => record.id)));
    // Shift + click on a box sets every row between the last box clicked and this one, like a mail inbox.
    const lastClicked = useRef<number | null>(null);
    const onPickClick = (id: number, position: number, extend: boolean): void => {
        // Found again by its row, not its place: the filter or the sort may have moved it since.
        const from = shown.findIndex((record) => record.id === lastClicked.current);
        lastClicked.current = id;
        if (!extend || from < 0) return togglePicked(id);
        const value = !picked.has(id);
        setPicked((current) => {
            const next = new Set(current);
            for (const record of shown.slice(Math.min(from, position), Math.max(from, position) + 1)) {
                if (value) next.add(record.id);
                else next.delete(record.id);
            }
            return next;
        });
    };

    const summary =
        shown.length === rows.length
            ? _t("leveragers_document_viewer|rows_summary", { rows: rows.length, columns: columns.length })
            : _t("leveragers_document_viewer|rows_shown", { shown: shown.length, total: rows.length });

    return (
        <div className="mx_LeveragersTextViewer_tableWrap">
            {/* mx_no_textinput: keeps Element's global text input styles off the filter field. */}
            <div className="mx_LeveragersTextViewer_tableBar mx_no_textinput">
                <input
                    type="search"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    placeholder={_t("leveragers_document_viewer|filter_rows")}
                    aria-label={_t("leveragers_document_viewer|filter_rows")}
                />
                <span className="mx_LeveragersTextViewer_tableCount">{summary}</span>
            </div>
            <div className="mx_LeveragersTextViewer_scroll">
                <table className="mx_LeveragersTextViewer_table" data-picking={pickedShown.length > 0 || undefined}>
                    <thead>
                        <tr>
                            <th className="mx_LeveragersTextViewer_rowNumber">
                                <input
                                    type="checkbox"
                                    className="mx_LeveragersTextViewer_pick"
                                    checked={allPicked}
                                    onChange={toggleAll}
                                    aria-label={_t("leveragers_document_viewer|pick_all_rows")}
                                />
                            </th>
                            {columnKeys.map(({ key, name, index }) => (
                                <th
                                    key={key}
                                    aria-sort={
                                        sort?.column === index
                                            ? sort.ascending
                                                ? "ascending"
                                                : "descending"
                                            : undefined
                                    }
                                    className={numeric[index] ? "mx_LeveragersTextViewer_numeric" : undefined}
                                >
                                    <button
                                        type="button"
                                        onClick={() => onSort(index)}
                                        title={_t("leveragers_document_viewer|sort_by", { column: name })}
                                    >
                                        {name}
                                        <span aria-hidden className="mx_LeveragersTextViewer_sortMark">
                                            {sort?.column === index ? (sort.ascending ? "↑" : "↓") : "↕"}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        className="mx_LeveragersTextViewer_copyColumn"
                                        data-done={copiedColumn === key || undefined}
                                        onClick={() =>
                                            copyColumn(
                                                key,
                                                columnPayload(shown.map((record) => record.cells[index] ?? "")),
                                            )
                                        }
                                        title={
                                            copiedColumn === key
                                                ? _t("leveragers_document_viewer|copied")
                                                : _t("leveragers_document_viewer|copy_column", { column: name })
                                        }
                                        aria-label={_t("leveragers_document_viewer|copy_column", { column: name })}
                                    >
                                        {copiedColumn === key ? (
                                            <CheckIcon width="16" height="16" aria-hidden />
                                        ) : (
                                            <CopyIcon width="16" height="16" aria-hidden />
                                        )}
                                    </button>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {shown.slice(0, MAX_TABLE_ROWS).map((record, position) => (
                            <tr key={record.id} data-picked={picked.has(record.id) || undefined}>
                                <td className="mx_LeveragersTextViewer_rowNumber">
                                    <span className="mx_LeveragersTextViewer_rowIndex">{position + 1}</span>
                                    <input
                                        type="checkbox"
                                        className="mx_LeveragersTextViewer_pick"
                                        checked={picked.has(record.id)}
                                        // The click carries Shift; the change itself is applied by onPickClick.
                                        onChange={() => {}}
                                        onClick={(event) => onPickClick(record.id, position, event.shiftKey)}
                                        aria-label={_t("leveragers_document_viewer|pick_row", { row: position + 1 })}
                                    />
                                </td>
                                {columnKeys.map(({ key, index }) => (
                                    <td
                                        key={key}
                                        className={numeric[index] ? "mx_LeveragersTextViewer_numeric" : undefined}
                                    >
                                        {record.cells[index]}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
                {shown.length > MAX_TABLE_ROWS && (
                    <p className="mx_LeveragersTextViewer_notice">
                        {_t("leveragers_document_viewer|rows_truncated", { count: MAX_TABLE_ROWS })}
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * The preview frame's sandbox: no scripts, no same origin (so no access to the app or the session), no
 * forms. Links open in a new tab that keeps these restrictions: the linked page shows without its own
 * scripts (a link opened from here must not run free of the sandbox).
 */
export const HTML_PREVIEW_SANDBOX = "allow-popups";

/**
 * A frame that only measures the page, never shown nor reachable: same `srcdoc`, so the same policy (no
 * network) and no scripts, but the same origin as the app, so the app can read how wide the page lays
 * itself out. The shown frame keeps `HTML_PREVIEW_SANDBOX`, which the app cannot read.
 */
export const HTML_MEASURE_SANDBOX = "allow-same-origin";

/** How the page fits its panel: is it wider, and how much fitting shrinks it (1: not at all). */
export interface HtmlFit {
    overflow: boolean;
    scale: number;
}

/**
 * An HTML document, never with its scripts: received files are untrusted, and running their code in the
 * app could not be kept off the network (review of 03/12). Without code, it is shown in a sandboxed frame
 * that fetches nothing (`htmlPreviewSource`); when the document asks for content from the internet, a
 * line above it says why it may look incomplete. With code, it could only show half-drawn, which would
 * mislead, and a document that hides something to load is refused: a message replaces them. Both offer
 * the file, to open outside the app (opening it in a tab from here would give it the app's origin, and
 * the session with it).
 *
 * A page wider than the panel (a dashboard built for 1440 px) is laid out at the width it needs and
 * shrunk to the panel (`fit`), so it shows whole without scrolling sideways; its width is read from a
 * second, hidden frame (`HTML_MEASURE_SANDBOX`).
 */
function HtmlPreview({
    html,
    title,
    fit,
    onFit,
    onDownload,
}: {
    html: string;
    title: string;
    fit: boolean;
    onFit: (fit: HtmlFit | null) => void;
    onDownload: () => void;
}): JSX.Element {
    const scripts = useMemo(() => htmlHasScripts(html), [html]);
    const preview = useMemo(() => (scripts ? null : htmlPreviewSource(html)), [html, scripts]);
    const stageRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLIFrameElement>(null);
    const [panel, setPanel] = useState({ width: 0, height: 0 });
    const [needed, setNeeded] = useState(0);

    const measure = useCallback((): void => {
        const stage = stageRef.current;
        const frame = measureRef.current;
        if (!stage) return;
        setPanel((current) =>
            current.width === stage.clientWidth && current.height === stage.clientHeight
                ? current
                : { width: stage.clientWidth, height: stage.clientHeight },
        );
        const page = frame?.contentDocument?.documentElement;
        if (!frame || !page) return;
        const content = Math.max(page.scrollWidth, frame.contentDocument?.body?.scrollWidth ?? 0);
        setNeeded(neededHtmlWidth(content, page.clientWidth, frame.clientWidth));
    }, []);

    useEffect(() => {
        setNeeded(0);
        onFit(null);
    }, [html, onFit]);

    // The panel changes width with the handle, full screen or the window: the page is measured again.
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => measure());
        observer.observe(stage);
        return () => observer.disconnect();
    }, [measure, preview]);

    const layout = htmlFitLayout(needed, panel.width, panel.height, fit);
    const fitted = htmlFitLayout(needed, panel.width, panel.height, true);
    useEffect(() => {
        if (preview) onFit({ overflow: fitted.overflow, scale: fitted.scale });
    }, [preview, fitted.overflow, fitted.scale, onFit]);

    const download = (
        <Button kind="secondary" size="md" Icon={DownloadIcon} onClick={onDownload}>
            {_t("action|download")}
        </Button>
    );

    if (!preview) {
        return (
            <div className="mx_LeveragersTextViewer_blocked" role="status">
                <InfoIcon width="24" height="24" aria-hidden />
                <p>
                    {scripts
                        ? _t("leveragers_document_viewer|scripts_blocked")
                        : _t("leveragers_document_viewer|preview_refused")}
                </p>
                {download}
            </div>
        );
    }

    return (
        <div className="mx_LeveragersTextViewer_htmlWrap">
            {preview.blockedContent && (
                <div className="mx_LeveragersTextViewer_scriptsNotice" role="status">
                    <InfoIcon width="20" height="20" aria-hidden />
                    <p>{_t("leveragers_document_viewer|network_blocked")}</p>
                    {download}
                </div>
            )}
            <div className="mx_LeveragersTextViewer_htmlStage" ref={stageRef}>
                <iframe
                    className="mx_LeveragersTextViewer_html"
                    title={title}
                    sandbox={HTML_PREVIEW_SANDBOX}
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
                <iframe
                    ref={measureRef}
                    className="mx_LeveragersTextViewer_htmlMeasure"
                    // Never announced (aria-hidden, inert); only there for the linter and devtools.
                    title="measure"
                    sandbox={HTML_MEASURE_SANDBOX}
                    referrerPolicy="no-referrer"
                    srcDoc={preview.srcdoc}
                    onLoad={measure}
                    aria-hidden
                    tabIndex={-1}
                    inert
                />
            </div>
        </div>
    );
}
