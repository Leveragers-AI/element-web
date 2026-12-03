/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { IconButton, Text } from "@vector-im/compound-web";
import FullScreenIcon from "@vector-im/compound-design-tokens/assets/web/icons/full-screen";
import ExitFullScreenIcon from "@vector-im/compound-design-tokens/assets/web/icons/exit-full-screen";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";

import { _t } from "../../../languageHandler";

interface Props {
    /** The file name, shown as the card title. */
    title: string;
    /** Whether the document fills the whole window. */
    fullScreen: boolean;
    onToggleFullScreen: () => void;
    /** Saves the file; absent when there is nothing to save. */
    onDownload?: () => void;
}

/**
 * Header of the document viewer card (Leveragers): the file name, then small icon buttons for full
 * screen and download. The close button stays BaseCard's own.
 */
export function DocumentViewerHeader({ title, fullScreen, onToggleFullScreen, onDownload }: Props): JSX.Element {
    const fullScreenLabel = fullScreen
        ? _t("leveragers_document_viewer|exit_full_screen")
        : _t("leveragers_document_viewer|full_screen");

    return (
        <>
            <div className="mx_BaseCard_header_title">
                <Text
                    size="md"
                    weight="medium"
                    className="mx_BaseCard_header_title_heading"
                    role="heading"
                    aria-level={1}
                >
                    {title}
                </Text>
            </div>
            <div className="mx_LeveragersDocumentViewer_actions">
                <IconButton
                    size="24px"
                    kind="secondary"
                    tooltip={fullScreenLabel}
                    onClick={onToggleFullScreen}
                    className="mx_LeveragersDocumentViewer_fullScreenButton"
                    data-testid="document-viewer-full-screen"
                >
                    {fullScreen ? <ExitFullScreenIcon /> : <FullScreenIcon />}
                </IconButton>
                {onDownload && (
                    <IconButton
                        size="24px"
                        kind="secondary"
                        tooltip={_t("action|download")}
                        onClick={onDownload}
                        data-testid="document-viewer-download"
                    >
                        <DownloadIcon />
                    </IconButton>
                )}
            </div>
        </>
    );
}
