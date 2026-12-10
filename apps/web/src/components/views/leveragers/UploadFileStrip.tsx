/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";

/** Colour of the band of a file's sheet, by extension (as the file cards in the timeline). */
const SHEET_COLORS: Record<string, string> = {
    PDF: "#E5484D",
    DOC: "#2F6FEB",
    DOCX: "#2F6FEB",
    XLS: "#30A46C",
    XLSX: "#30A46C",
    CSV: "#30A46C",
    PPT: "#EC6A2C",
    PPTX: "#EC6A2C",
};

function extensionOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1, dot + 5).toUpperCase() : "";
}

/** An image file shown as a thumbnail; its object URL lives as long as the tile. */
function ImageThumb({ file }: { file: File }): JSX.Element | null {
    const [src, setSrc] = useState<string>();
    useEffect(() => {
        const url = URL.createObjectURL(file);
        setSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);
    return src ? <img src={src} alt="" draggable={false} /> : null;
}

function FileSheet({ file }: { file: File }): JSX.Element {
    const ext = extensionOf(file.name);
    return (
        <span className="mx_UploadFileStrip_sheet">
            {ext && <span style={{ backgroundColor: SHEET_COLORS[ext] ?? "#8B8D98" }}>{ext}</span>}
        </span>
    );
}

interface Props {
    files: File[];
    /** The file shown large above the strip. */
    currentIndex: number;
}

/**
 * Leveragers: every file of the upload, as a row of small tiles under the dialog's preview (images as thumbnails,
 * other files as a sheet with their extension). The file shown above is outlined. Scrolls sideways when full.
 */
export default function UploadFileStrip({ files, currentIndex }: Props): JSX.Element {
    return (
        <ul className="mx_UploadFileStrip">
            {files.map((file, i) => (
                <li
                    // Files are only ever added at the end: the index is a stable key.
                    // oxlint-disable-next-line react/no-array-index-key
                    key={i}
                    className={
                        i === currentIndex
                            ? "mx_UploadFileStrip_tile mx_UploadFileStrip_current"
                            : "mx_UploadFileStrip_tile"
                    }
                    title={file.name}
                    aria-label={file.name}
                    aria-current={i === currentIndex || undefined}
                >
                    {file.type.startsWith("image/") ? <ImageThumb file={file} /> : <FileSheet file={file} />}
                </li>
            ))}
        </ul>
    );
}
