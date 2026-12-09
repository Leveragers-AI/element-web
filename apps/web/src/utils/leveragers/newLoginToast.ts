/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import SdkConfig from "../../SdkConfig";

/**
 * Element shows "New login. Was this you?" for each new unverified session of the user, right before the
 * verification that the new session asks for anyway. It can also show on the new session itself, for sessions it
 * mistakes for new ones. Our users read it as an alarm, so with `leveragers_hide_new_login_toast` it is not shown.
 * Device verification itself, and the reminder about unverified sessions that were there at start-up, are unchanged.
 *
 * @returns true when the "New login" toast must not be shown.
 */
export function hideNewLoginToast(): boolean {
    return SdkConfig.get("leveragers_hide_new_login_toast") === true;
}
