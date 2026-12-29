/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type TimelineRenderingType } from "../../contexts/RoomContext";
import dis from "../../dispatcher/dispatcher";
import SettingsStore from "../../settings/SettingsStore";

/**
 * Leveragers: Element goes down to a written message once sent (SendMessageComposer), but not to a voice message
 * nor to a file. Same behaviour, same setting.
 */
export function scrollToSent(timelineRenderingType: TimelineRenderingType): void {
    if (!SettingsStore.getValue("scrollToBottomOnMessageSent")) return;
    dis.dispatch({ action: "scroll_to_bottom", timelineRenderingType });
}
