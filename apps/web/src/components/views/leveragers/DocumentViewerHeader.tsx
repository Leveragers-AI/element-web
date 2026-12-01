/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { IconButton, Text } from "@vector-im/compound-web";
import ExpandIcon from "@vector-im/compound-design-tokens/assets/web/icons/expand";
import CollapseIcon from "@vector-im/compound-design-tokens/assets/web/icons/collapse";
import DownloadIcon from "@vector-im/compound-design-tokens/assets/web/icons/download";
// Not the chat bubble: the Leveragers config hides every button carrying that icon.
import SidebarIcon from "@vector-im/compound-design-tokens/assets/web/icons/sidebar";

import { _t } from "../../../languageHandler";

interface Props {
    /** The file name, shown as the card title. */
    title: string;
    /** Whether the document fills the whole window. */
    fullScreen: boolean;
    onToggleFullScreen: () => void;
    /** In full screen, whether the conversation drawer is open. */
    chatOpen: boolean;
    onToggleChat: () => void;
    /** Saves the file; absent when there is nothing to save. */
    onDownload?: () => void;
}

/**
 * Header of the document viewer card (Leveragers): the file name, then icon buttons for full screen,
 * the conversation drawer (full screen only) and download. The close button stays BaseCard's own.
 */
export function DocumentViewerHeader({
    title,
    fullScreen,
    onToggleFullScreen,
    chatOpen,
    onToggleChat,
    onDownload,
}: Props): JSX.Element {
    const fullScreenLabel = fullScreen
        ? _t("leveragers_document_viewer|exit_full_screen")
        : _t("leveragers_document_viewer|full_screen");
    const chatLabel = chatOpen
        ? _t("leveragers_document_viewer|hide_chat")
        : _t("leveragers_document_viewer|show_chat");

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
                {fullScreen && (
                    <IconButton
                        size="28px"
                        kind="secondary"
                        tooltip={chatLabel}
                        aria-pressed={chatOpen}
                        onClick={onToggleChat}
                        data-testid="document-viewer-chat"
                    >
                        <SidebarIcon />
                    </IconButton>
                )}
                <IconButton
                    size="28px"
                    kind="secondary"
                    tooltip={fullScreenLabel}
                    onClick={onToggleFullScreen}
                    data-testid="document-viewer-full-screen"
                >
                    {fullScreen ? <CollapseIcon /> : <ExpandIcon />}
                </IconButton>
                {onDownload && (
                    <IconButton
                        size="28px"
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
