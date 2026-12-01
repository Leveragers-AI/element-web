/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import type {
    MediaPreviewGroupAudioEntry,
    MediaPreviewGroupEntryBase,
    MediaPreviewGroupImageEntry,
    MediaPreviewGroupTextEntry,
    MediaPreviewGroupVideoEntry,
} from "../MediaPreviewGroupView";
import styles from "./MediaPreviewTile.module.css";
import {
    Audio,
    Buttons,
    Icon,
    Image,
    LeftGroup,
    TextContent,
    Video,
} from "../MediaPreviewComponents/MediaPreviewComponents";
import classNames from "classnames";
import { useI18n } from "../../../../../core/i18n/i18nContext";

export interface MediaPreviewTileProps extends MediaPreviewGroupEntryBase {
    children?: JSX.Element;
}

export function MediaPreviewTile(props: MediaPreviewTileProps): JSX.Element {
    const { translate: _t } = useI18n();
    // Leveragers: a tile with nothing above its row (a file) reacts to a click anywhere on it, as in
    // other chat apps and on mobile; its buttons stay on top, optionally only on hover (see the CSS).
    const wholeTileClick = !props.children && props.onClick ? props.onClick : undefined;
    return (
        <div
            className={classNames(
                styles.tile,
                props.children ? styles.tileWithAbove : styles.tileWithoutAbove,
                wholeTileClick && styles.tileClickable,
                wholeTileClick && props.buttonsOnHover && styles.tileButtonsOnHover,
            )}
        >
            {props.children}
            <div className={styles.below}>
                <LeftGroup>
                    <Icon {...props} onClick={wholeTileClick ? undefined : props.onClick} />
                    <TextContent {...props} />
                </LeftGroup>
                {wholeTileClick && (
                    <button
                        type="button"
                        className={styles.cover}
                        aria-label={`${props.clickLabel ?? _t("timeline|url_preview|view_file")}, ${props.header}`}
                        onClick={wholeTileClick}
                    />
                )}
                {props.buttons && props.buttons.length !== 0 && <Buttons buttons={props.buttons} />}
            </div>
        </div>
    );
}

export function ImagePreviewTile(props: MediaPreviewGroupImageEntry): JSX.Element {
    return (
        <MediaPreviewTile {...props}>
            <Image {...props} />
        </MediaPreviewTile>
    );
}

export function VideoPreviewTile(props: MediaPreviewGroupVideoEntry): JSX.Element {
    return (
        <MediaPreviewTile {...props}>
            <Video {...props} />
        </MediaPreviewTile>
    );
}

export function AudioPreviewTile(props: MediaPreviewGroupAudioEntry): JSX.Element {
    return (
        <MediaPreviewTile {...props}>
            <Audio {...props} />
        </MediaPreviewTile>
    );
}

export function TextPreviewTile(props: MediaPreviewGroupTextEntry): JSX.Element {
    return <MediaPreviewTile {...props} />;
}
