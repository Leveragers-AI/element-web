/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";

import { SessionLockScreen } from "../../views/leveragers/SessionLockScreen";
import { requestSessionLockTakeOver } from "../../../utils/leveragers/sessionLockTakeOver";

/**
 * Leveragers: our "paused" screen instead of Element's splash page (`SessionLockScreen`), with "Reprendre ici":
 * the reload that follows takes the session back without asking again (`sessionLockTakeOver`).
 */
export function SessionLockStolenView(): JSX.Element {
    return (
        <SessionLockScreen
            kind="paused"
            onAction={() => {
                requestSessionLockTakeOver();
                window.location.reload();
            }}
        />
    );
}
