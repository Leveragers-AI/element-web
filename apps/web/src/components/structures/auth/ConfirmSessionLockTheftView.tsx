/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";

import { SessionLockScreen } from "../../views/leveragers/SessionLockScreen";

interface Props {
    /** Callback which the view will call if the user confirms they want to use this window */
    onConfirm: () => void;
}

/** Leveragers: our "already open elsewhere" screen instead of Element's paragraph (`SessionLockScreen`). */
export function ConfirmSessionLockTheftView(props: Props): JSX.Element {
    return <SessionLockScreen kind="here" onAction={props.onConfirm} />;
}
