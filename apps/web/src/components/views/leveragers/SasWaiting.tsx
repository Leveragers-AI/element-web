/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";

import { _t } from "../../../languageHandler";
import Spinner from "../elements/Spinner";
import AccessibleButton from "../elements/AccessibleButton";

/** How long we wait for the emojis before saying the verification did not go through. */
export const SAS_WAIT_TIMEOUT_MS = 15000;

interface Props {
    /** Cancels the verification and closes the panel or dialog. */
    onGiveUp: () => void;
}

/**
 * Leveragers: what the emoji verification shows while the two devices exchange their keys. Element shows a
 * spinner with no end: when a message between the devices never arrives (seen with a new iPhone signing in), the
 * person stays in front of it until they think of closing it. After `SAS_WAIT_TIMEOUT_MS` we say it did not go
 * through and offer to close; the emojis still replace this if they arrive later.
 */
export function SasWaiting({ onGiveUp }: Props): JSX.Element {
    const [timedOut, setTimedOut] = useState(false);
    useEffect(() => {
        const id = window.setTimeout(() => setTimedOut(true), SAS_WAIT_TIMEOUT_MS);
        return () => window.clearTimeout(id);
    }, []);

    if (!timedOut) return <Spinner />;
    return (
        <div className="mx_LeveragersSasWaiting_timeout">
            <h3>{_t("leveragers_verification|sas_timeout_title")}</h3>
            <p>{_t("leveragers_verification|sas_timeout_description")}</p>
            <AccessibleButton kind="primary" className="mx_UserInfo_wideButton" onClick={onGiveUp}>
                {_t("action|close")}
            </AccessibleButton>
        </div>
    );
}
