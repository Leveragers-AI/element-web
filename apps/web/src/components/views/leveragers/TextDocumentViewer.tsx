/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useDeferredValue, useEffect, useMemo, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { DocumentViewerView, type DocumentViewerStatus } from "@element-hq/web-shared-components";
import { Button } from "@vector-im/compound-web";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";

import { type DocumentMedia } from "../../../@types/document-viewer";
import { _t } from "../../../languageHandler";
import { FileDownloader } from "../../../utils/FileDownloader";
import { type BlockedEffect, withPreamble } from "../../../usercontent/leveragers-html/htmlUsercontent";
import { IsolatedHtmlFrame } from "./IsolatedHtmlFrame";
import {
    compareCells,
    decodeText,
    highlightLanguage,
    htmlHasScripts,
    isNumericColumn,
    jsonTable,
    parseCsv,
    textDocumentKind,
    type TextDocumentKind,
} from "../../../utils/leveragers/textDocuments";

const loggerText = logger.getChild("TextDocumentViewer");

/** Cap on the attachment: the whole text stays in memory while the viewer is open. */
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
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

    useEffect(() => {
        setStatus("loading");
        setLoaded(null);
        setView(null);
        let disposed = false;

        const show = (value: Loaded): void => {
            if (disposed) return;
            setLoaded(value);
            setStatus("ready");
        };

        const load = async (): Promise<void> => {
            const tooLarge: Loaded = { kind: "text", text: "", problem: "too_large" };
            if (media.size !== undefined && media.size > MAX_TEXT_BYTES) return show(tooLarge);
            const blob = await media.blob();
            if (blob.size > MAX_TEXT_BYTES) return show(tooLarge);

            const text = decodeText(new Uint8Array(await blob.arrayBuffer()));
            if (text === null) return show({ kind: "text", text: "", problem: "not_text" });

            let kind = textDocumentKind(blob.type, media.name) ?? "text";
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

    const table = useMemo(() => {
        if (!loaded) return null;
        if (loaded.kind === "csv") {
            const [header = [], ...rows] = parseCsv(loaded.text);
            // A row longer than the header keeps its extra cells, under a column of their own.
            const width = Math.max(header.length, ...rows.map((row) => row.length));
            const columns = Array.from(
                { length: width },
                (_, i) => header[i]?.trim() || _t("leveragers_document_viewer|column_n", { n: i + 1 }),
            );
            return { columns, rows: rows.map((row) => columns.map((_, i) => row[i] ?? "")) };
        }
        if (loaded.json) return jsonTable(loaded.json.value);
        return null;
    }, [loaded]);

    const views = useMemo<View[]>(() => {
        if (!loaded || loaded.problem || loaded.text.trim() === "") return [];
        switch (loaded.kind) {
            case "json":
                return loaded.json ? (table ? ["tree", "table", "raw"] : ["tree", "raw"]) : ["raw"];
            case "csv":
                return table && table.columns.length ? ["table", "raw"] : ["raw"];
            case "html":
                return ["preview", "code"];
            default:
                return ["code"];
        }
    }, [loaded, table]);
    const current = view && views.includes(view) ? view : views[0];

    let body: JSX.Element | null = null;
    if (loaded?.problem || loaded?.text.trim() === "") {
        const message =
            loaded.problem === "too_large"
                ? _t("leveragers_document_viewer|too_large")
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
                body = <DataTable key={loaded.text.length} columns={table!.columns} rows={table!.rows} />;
                break;
            case "preview":
                body = (
                    <HtmlPreview
                        html={loaded.text}
                        title={media.name ?? ""}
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
                        <CodeView text={loaded.text} language={language} />
                    </div>
                );
            }
        }
    }

    const toolbar =
        views.length > 1 ? (
            <ViewToggle
                options={views.map((option) => ({ value: option, label: viewLabel(option) }))}
                value={current}
                onChange={(value) => setView(value as View)}
            />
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
}: {
    options: { value: string; label: string }[];
    value: string;
    onChange: (value: string) => void;
}): JSX.Element {
    return (
        <div className="mx_LeveragersMarkdownViewer_toolbar" role="group">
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

/** Text with syntax colours from highlight.js, loaded on first use like Element's code blocks. */
function CodeView({ text, language }: { text: string; language?: string }): JSX.Element {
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

/** A table with a filter over every cell and sorting on a click on a column title. */
function DataTable({ columns, rows }: { columns: string[]; rows: string[][] }): JSX.Element {
    const [filter, setFilter] = useState("");
    const [sort, setSort] = useState<{ column: number; ascending: boolean } | null>(null);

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
                <table className="mx_LeveragersTextViewer_table">
                    <thead>
                        <tr>
                            <th className="mx_LeveragersTextViewer_rowNumber" aria-hidden />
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
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {shown.slice(0, MAX_TABLE_ROWS).map((record, position) => (
                            <tr key={record.id}>
                                <td className="mx_LeveragersTextViewer_rowNumber">{position + 1}</td>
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
 * An HTML document. Without code, it is shown as is in a sandboxed frame (no scripts, no same origin).
 * With code, its scripts run in an isolated frame with no network (`IsolatedHtmlFrame`). When the
 * document needed code or data from the internet to show, or when the isolated frame is not available,
 * a message replaces it: a half-drawn page would mislead. When only part of it is missing (a font, an
 * image), it stays, with a line above it. Both offer the file, to open outside the app (opening it in a
 * tab from here would give it the app's origin, and the session with it).
 */
function HtmlPreview({
    html,
    title,
    onDownload,
}: {
    html: string;
    title: string;
    onDownload: () => void;
}): JSX.Element {
    const scripts = useMemo(() => htmlHasScripts(html), [html]);
    const [isolated, setIsolated] = useState(true);
    const [blocked, setBlocked] = useState<BlockedEffect | null>(null);

    useEffect(() => {
        setIsolated(true);
        setBlocked(null);
    }, [html]);

    const download = (
        <Button kind="secondary" size="md" Icon={DownloadIcon} onClick={onDownload}>
            {_t("action|download")}
        </Button>
    );

    if (scripts && (!isolated || blocked === "page")) {
        return (
            <div className="mx_LeveragersTextViewer_blocked" role="status">
                <InfoIcon width="24" height="24" aria-hidden />
                <p>
                    {isolated
                        ? _t("leveragers_document_viewer|content_blocked")
                        : _t("leveragers_document_viewer|scripts_blocked")}
                </p>
                {download}
            </div>
        );
    }

    return (
        <div className="mx_LeveragersTextViewer_htmlWrap">
            {scripts && blocked === "partial" && (
                <div className="mx_LeveragersTextViewer_scriptsNotice" role="status">
                    <InfoIcon width="20" height="20" aria-hidden />
                    <p>{_t("leveragers_document_viewer|network_blocked")}</p>
                    {download}
                </div>
            )}
            {scripts ? (
                <IsolatedHtmlFrame
                    html={html}
                    title={title}
                    // A page-level block wins over a partial one; a partial one never hides the page.
                    onBlocked={(effect) => setBlocked((current) => (current === "page" ? current : effect))}
                    onUnavailable={() => setIsolated(false)}
                />
            ) : (
                <iframe
                    className="mx_LeveragersTextViewer_html"
                    title={title}
                    sandbox="allow-popups allow-popups-to-escape-sandbox"
                    referrerPolicy="no-referrer"
                    srcDoc={withPreamble(html, '<base target="_blank">')}
                />
            )}
        </div>
    );
}
