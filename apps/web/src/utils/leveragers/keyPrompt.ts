/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type SecretStorage } from "matrix-js-sdk/src/matrix";

import { type KeyParams } from "../../components/views/dialogs/security/AccessSecretStorageDialog";

/** What a screen needs to ask for the recovery key itself: the key's description and a way to check an entry. */
export interface KeyPromptRequest {
    keyInfo: SecretStorage.SecretStorageKeyDescription;
    checkPrivateKey: (input: KeyParams) => Promise<boolean>;
}

/** Resolves with what the person typed once it is correct, or `false` when they go back. */
export type KeyPrompt = (request: KeyPromptRequest) => Promise<KeyParams | false>;

let current: KeyPrompt | null = null;

/**
 * Leveragers: lets the identity confirmation screen (shown at sign-in) ask for the recovery key in its own page
 * instead of Element's dialog. Set while that screen is shown, `null` afterwards: everywhere else in the app,
 * Element's dialog is used as before.
 */
export function setKeyPrompt(prompt: KeyPrompt | null): void {
    current = prompt;
}

export function getKeyPrompt(): KeyPrompt | null {
    return current;
}
