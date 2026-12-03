/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MediaPreviewIcon } from "./MediaPreviewGroupView";
import { DocumentIcon, LinkIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import React, { type JSX } from "react";

/*
 * Leveragers: a file is shown as a small sheet whose coloured band names its type (PDF, MD, CSV…),
 * worked out from the file name first, then from the MIME type. Without either, Element's icon.
 */
const FILE_TYPES: Array<{ label: string; color: string; extensions: string[]; mimeTypes: string[] }> = [
    { label: "PDF", color: "#D64541", extensions: ["pdf"], mimeTypes: ["application/pdf"] },
    { label: "MD", color: "#3B5BA9", extensions: ["md", "markdown"], mimeTypes: ["text/markdown"] },
    {
        label: "CSV",
        color: "#1F8A4C",
        extensions: ["csv", "tsv"],
        mimeTypes: ["text/csv", "text/tab-separated-values"],
    },
    {
        label: "XLS",
        color: "#1F8A4C",
        extensions: ["xls", "xlsx", "ods"],
        mimeTypes: [
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.oasis.opendocument.spreadsheet",
        ],
    },
    { label: "JSON", color: "#B7791F", extensions: ["json"], mimeTypes: ["application/json"] },
    { label: "HTML", color: "#C2541B", extensions: ["html", "htm"], mimeTypes: ["text/html"] },
    {
        label: "DOC",
        color: "#2B6CD4",
        extensions: ["doc", "docx", "odt", "rtf"],
        mimeTypes: [
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.oasis.opendocument.text",
            "application/rtf",
        ],
    },
    {
        label: "PPT",
        color: "#C2541B",
        extensions: ["ppt", "pptx", "odp", "key"],
        mimeTypes: [
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "application/vnd.oasis.opendocument.presentation",
        ],
    },
    {
        label: "ZIP",
        color: "#6D4BC2",
        extensions: ["zip", "rar", "7z", "tar", "gz", "tgz"],
        mimeTypes: [
            "application/zip",
            "application/x-zip-compressed",
            "application/x-7z-compressed",
            "application/gzip",
        ],
    },
    { label: "TXT", color: "#5E6470", extensions: ["txt", "log"], mimeTypes: ["text/plain"] },
];
const OTHER_TYPE_COLOR = "#5E6470";
const IMAGE_TYPE_COLOR = "#0F7C80";
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "avif", "bmp", "tif", "tiff"];

function fileTypeOf(mimeType?: string, fileName?: string): { label: string; color: string } | undefined {
    const extension = fileName?.includes(".") ? fileName.split(".").pop()!.toLowerCase() : undefined;
    const mime = mimeType?.split(";")[0].trim().toLowerCase();
    const known =
        (extension && FILE_TYPES.find((t) => t.extensions.includes(extension))) ||
        (mime && FILE_TYPES.find((t) => t.mimeTypes.includes(mime)));
    if (known) return known;
    if (extension && IMAGE_EXTENSIONS.includes(extension)) {
        return { label: extension === "jpeg" ? "JPG" : extension.slice(0, 4).toUpperCase(), color: IMAGE_TYPE_COLOR };
    }
    if (mime?.startsWith("image/")) return { label: "IMG", color: IMAGE_TYPE_COLOR };
    if (extension && /^[a-z0-9]{1,4}$/.test(extension))
        return { label: extension.toUpperCase(), color: OTHER_TYPE_COLOR };
    return undefined;
}

function FileTypeIcon({ label, color }: { label: string; color: string }): JSX.Element {
    return (
        <svg viewBox="0 0 40 48" data-file-type={label} aria-hidden="true">
            <path
                d="M6 .5h20.3L39.5 13.7V41a6.5 6.5 0 0 1-6.5 6.5H6A5.5 5.5 0 0 1 .5 42V6A5.5 5.5 0 0 1 6 .5Z"
                fill="var(--cpd-color-bg-canvas-default)"
                stroke="var(--cpd-color-border-interactive-secondary)"
            />
            <path
                d="M26 .5V9a4.5 4.5 0 0 0 4.5 4.5h9"
                fill="var(--cpd-color-bg-subtle-secondary)"
                stroke="var(--cpd-color-border-interactive-secondary)"
            />
            <rect x="7" y="18" width="16" height="3" rx="1.5" fill="var(--cpd-color-gray-500)" />
            <rect x="7" y="24" width="22" height="3" rx="1.5" fill="var(--cpd-color-gray-400)" />
            <path d="M0 34h40v8a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6v-8Z" fill={color} />
            <text
                x="20"
                y="44"
                textAnchor="middle"
                fontSize={label.length > 3 ? 7.5 : 8}
                fontWeight="700"
                letterSpacing=".04em"
                fill="#fff"
            >
                {label}
            </text>
        </svg>
    );
}

export function attachmentIcon(mimeType?: string, fileName?: string): MediaPreviewIcon {
    const type = fileTypeOf(mimeType, fileName);
    if (type) return { icon: <FileTypeIcon label={type.label} color={type.color} />, color: type.color };
    return {
        icon: <DocumentIcon />,
        color: "var(--cpd-color-text-decorative-4)",
    };
}

export function linkIcon(): MediaPreviewIcon {
    return {
        icon: <LinkIcon />,
        color: "var(--cpd-color-text-decorative-4)",
    };
}
