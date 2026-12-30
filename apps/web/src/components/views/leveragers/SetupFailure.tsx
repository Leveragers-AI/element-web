/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../languageHandler";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import SdkConfig from "../../../SdkConfig";
import { InitialCryptoSetupStore, useInitialCryptoSetupStatus } from "../../../stores/InitialCryptoSetupStore";
import { Page, ShieldIcon } from "./IdentityConfirm";

interface Props {
    /** Element's screen, shown as long as nothing failed. */
    children: ReactNode;
    /** Goes on to the app: only works once the account has its identity. */
    onContinue: () => void;
}

/**
 * Leveragers: what the first sign-in shows when the server refuses to prepare the account. Element says "Unable to set
 * up keys" with a "Cancel" button that does nothing when confirming is required (`force_verification`): the person was
 * stuck, and reloading led back there. Here they can try again or sign out, and go on if only the end was missing.
 *
 * Once the account has its identity, its keys may exist on this computer only: signing out would lose them, and the
 * next sign-in could not be confirmed. Signing out is then not offered, nor as long as the server did not tell.
 */
export function SetupFailure({ children, onContinue }: Props): JSX.Element {
    const status = useInitialCryptoSetupStatus(InitialCryptoSetupStore.sharedInstance());
    const [retrying, setRetrying] = useState(false);
    /** Whether the account has its identity: undefined as long as we do not know. */
    const [hasIdentity, setHasIdentity] = useState<boolean | undefined>();

    useEffect(() => {
        if (status !== "error") return;
        let gone = false;
        const look = async (): Promise<void> => {
            setHasIdentity(undefined);
            const crypto = MatrixClientPeg.get()?.getCrypto();
            // The identity can have reached the server without its answer reaching us: this call reads it again there
            await crypto?.userHasCrossSigningKeys();
            const ready = await crypto?.isCrossSigningReady();
            if (!gone) setHasIdentity(!!ready);
        };
        look().catch((e) => logger.error("Failed to read the state of the identity", e));
        return () => {
            gone = true;
        };
    }, [status]);

    const running = status === "in_progress";
    // A new attempt keeps this screen, instead of going back and forth with Element's
    if (!SdkConfig.get("force_verification") || !(status === "error" || (retrying && running))) return <>{children}</>;

    return (
        <Page footer={!running && hasIdentity === false}>
            <div className="mx_LeveragersIdentity_icon">
                <ShieldIcon />
            </div>
            <h1>{_t("leveragers_identity|setup_failed_title")}</h1>
            <p role="alert">{_t("leveragers_identity|setup_failed_description")}</p>
            <div className="mx_LeveragersIdentity_actions">
                <button
                    type="button"
                    className="mx_LeveragersIdentity_button"
                    disabled={running}
                    onClick={() => {
                        setRetrying(true);
                        InitialCryptoSetupStore.sharedInstance().retry();
                    }}
                >
                    {running ? _t("leveragers_identity|setup_retrying") : _t("action|retry")}
                </button>
                {hasIdentity && !running && (
                    <button type="button" className="mx_LeveragersIdentity_link" onClick={onContinue}>
                        {_t("action|continue")}
                    </button>
                )}
            </div>
        </Page>
    );
}
