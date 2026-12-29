/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useRef, useState } from "react";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { _t } from "../../../languageHandler";
import QuestionDialog from "../dialogs/QuestionDialog";
import { secureRecoveryKeyBeforeLeaving } from "../../../utils/crypto/recoveryKeyRenewal";

interface Props {
    client: MatrixClient;
    /** Called with true to sign out, false to stay. */
    onFinished: (confirmed: boolean) => void;
}

/**
 * Leveragers: signing out is a plain confirmation. Element asks here whether the person still has their recovery key,
 * which they never saw. What is left to save is saved between the click and the sign-out, for a few seconds at most,
 * and the person can still change their mind meanwhile.
 */
export function LogoutConfirm({ client, onFinished }: Props): JSX.Element {
    const [leaving, setLeaving] = useState(false);
    const closed = useRef(false);
    useEffect(() => {
        closed.current = false;
        return () => {
            closed.current = true;
        };
    }, []);

    const onAnswer = async (confirmed?: boolean): Promise<void> => {
        if (!confirmed) {
            closed.current = true;
            onFinished(false);
            return;
        }
        if (leaving) return;
        setLeaving(true);
        await secureRecoveryKeyBeforeLeaving(client);
        if (!closed.current) onFinished(true);
    };

    return (
        <QuestionDialog
            danger={true}
            title={_t("leveragers_logout|title")}
            button={leaving ? _t("leveragers_logout|leaving") : _t("leveragers_logout|sign_out")}
            buttonDisabled={leaving}
            onFinished={(confirmed) => void onAnswer(confirmed)}
        />
    );
}
