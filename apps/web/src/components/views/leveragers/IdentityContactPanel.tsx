/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { Button } from "@vector-im/compound-web";

import { _t } from "../../../languageHandler";
import { SettingsSection } from "../settings/shared/SettingsSection";
import { SettingsSubheader } from "../settings/SettingsSubheader";

interface Props {
    /** Shows a "Back" button when there is somewhere to go back to. */
    onBack?: () => void;
}

/**
 * Leveragers: shown in Settings > Encryption where Element says that the identity must be reset, which we never offer
 * (see `offersIdentityReset`): the person contacts the team.
 */
export function IdentityContactPanel({ onBack }: Props): JSX.Element {
    return (
        <SettingsSection
            legacy={false}
            heading={_t("encryption|key_storage_out_of_sync")}
            subHeading={<SettingsSubheader state="error" stateMessage={_t("leveragers_identity|no_key_contact")} />}
        >
            {onBack && (
                <div>
                    <Button size="md" kind="secondary" onClick={onBack}>
                        {_t("action|back")}
                    </Button>
                </div>
            )}
        </SettingsSection>
    );
}
