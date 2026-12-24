/*
Copyright 2024 New Vector Ltd.
Copyright 2019-2022 The Matrix.org Foundation C.I.C.
Copyright 2016 OpenMarket Ltd

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type ResolveDefaults, type WebConfigJson } from "shared-types";

import { type ValidatedServerConfig } from "./utils/ValidatedServerConfig";
import { type DEFAULTS } from "./SdkConfig.ts";
import { type MonitoringSettings } from "./vector/leveragers/clientMonitoring";

/**
 * Bug reports are enabled but must only be locally
 * downloadable.
 */
export const BugReportEndpointURLLocal = "local";

export interface ConfigOptions extends WebConfigJson {
    /**
     * This is not a real config field, we're just abusing the config structure to pass around a validated server config
     */
    validated_server_config?: ValidatedServerConfig;

    /**
     * Leveragers: P-256 public key (uncompressed point, base64url without padding) that every recovery key created
     * by this client is sealed to before a copy is sent to the homeserver (see `utils/crypto/recoveryKeyEscrow.ts`).
     * Absent or empty: nothing is sent.
     */
    leveragers_recovery_key_recipient?: string;
    /**
     * Leveragers: the front door that picks the chat server for an email before sign-in
     * (see `vector/leveragers/frontDoor.ts`). Absent: https://login.leveragers.com.
     */
    leveragers_front_door_url?: string;
    /**
     * Leveragers: when true, a room member's reset identity is accepted silently instead of showing the
     * "digital identity was reset" banner (see `utils/leveragers/identityReset.ts`). A reset by someone the user had
     * verified still shows the critical banner. Absent or false: Element's behaviour.
     */
    leveragers_silent_identity_reset?: boolean;
    /**
     * Leveragers: when true, Element no longer shows the "New login. Was this you?" toast for each new unverified
     * session of the user (see `utils/leveragers/newLoginToast.ts`). Absent or false: Element's behaviour.
     */
    leveragers_hide_new_login_toast?: boolean;
    /**
     * Leveragers: with `leveragers`, Sentry reports errors, replays and timings for the people it is switched on for
     * (see `vector/leveragers/clientMonitoring.ts`). Without it: Element's behaviour, bug reports only.
     */
    sentry?: WebConfigJson["sentry"] & { leveragers?: MonitoringSettings };
}

/**
 * Type representing the effective config.json structure after DEFAULTS has been merged in
 */
export type IConfigOptions = ResolveDefaults<ConfigOptions, typeof DEFAULTS>;
