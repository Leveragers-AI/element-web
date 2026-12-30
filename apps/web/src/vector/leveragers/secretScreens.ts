/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Leveragers: what a replay never shows, because it opens an account. Everything else is shown as the person saw it.
 * An element of this list is recorded as an empty box of the same size, and nothing typed in it is.
 * `secretScreens.test.ts` fails when a component that shows a secret is missing here, or when Element renames a class.
 */

interface SecretScreen {
    /** A plain selector: one that a browser refuses would leave the whole list visible. */
    selector: string;
    /** Where it is drawn, from `src/`. */
    files: string[];
}

export const SECRET_SCREENS: readonly SecretScreen[] = [
    // Passwords.
    {
        selector: 'input[type="password"]',
        files: [
            "components/structures/auth/ForgotPassword.tsx",
            "components/structures/auth/SoftLogout.tsx",
            "components/views/auth/PassphraseConfirmField.tsx",
            "components/views/auth/PassphraseField.tsx",
            "components/views/auth/PasswordLogin.tsx",
            "components/views/settings/ChangePassword.tsx",
        ],
    },
    // The confirmation of an action by password, code or token.
    {
        selector: ".mx_InteractiveAuthEntryComponents_passwordSection",
        files: ["components/views/auth/InteractiveAuthEntryComponents.tsx"],
    },
    {
        selector: ".mx_InteractiveAuthEntryComponents_msisdnWrapper",
        files: ["components/views/auth/InteractiveAuthEntryComponents.tsx"],
    },
    {
        selector: ".mx_InteractiveAuthEntryComponents_registrationTokenSection",
        files: ["components/views/auth/InteractiveAuthEntryComponents.tsx"],
    },
    // Recovery keys and passphrases, shown or asked.
    {
        selector: ".mx_LeveragersIdentity_form",
        files: ["components/views/leveragers/IdentityConfirm.tsx"],
    },
    {
        selector: ".mx_AccessSecretStorageDialog_primaryContainer",
        files: ["components/views/dialogs/security/AccessSecretStorageDialog.tsx"],
    },
    {
        selector: ".mx_RestoreKeyBackupDialog_primaryContainer",
        files: ["components/views/dialogs/security/RestoreKeyBackupDialog.tsx"],
    },
    { selector: ".mx_KeyPanel", files: ["components/views/settings/encryption/ChangeRecoveryKeyBody.tsx"] },
    { selector: ".mx_KeyForm", files: ["components/views/settings/encryption/ChangeRecoveryKeyBody.tsx"] },
    {
        selector: ".mx_CreateSecretStorageDialog_primaryContainer",
        files: ["async-components/views/dialogs/security/CreateSecretStorageDialog.tsx"],
    },
    {
        selector: ".mx_CreateSecretStorageDialog_passPhraseContainer",
        files: ["async-components/views/dialogs/security/CreateSecretStorageDialog.tsx"],
    },
    // The passphrase of exported and imported encryption keys.
    {
        selector: ".mx_E2eKeysDialog_inputTable",
        files: [
            "async-components/views/dialogs/security/ExportE2eKeysDialog.tsx",
            "async-components/views/dialogs/security/ImportE2eKeysDialog.tsx",
        ],
    },
    // A secret an agent shows in a conversation.
    { selector: ".mx_LeveragersNotice_secret", files: ["components/views/leveragers/PlatformNoticeBody.tsx"] },
    // The access token, in Settings > Help & About.
    {
        selector: ".mx_HelpUserSettingsTab_accessTokenDetails ~ *",
        files: ["components/views/settings/tabs/user/HelpUserSettingsTab.tsx"],
    },
    // Sign-in of another device by QR code, and any other QR code.
    { selector: ".mx_LoginWithQR", files: ["components/views/auth/LoginWithQRFlow.tsx"] },
    { selector: ".mx_QRCode", files: ["components/views/elements/QRCode.tsx"] },
];

/**
 * The same, for the replay. The last ones catch a field of a future screen: its type becomes "text" when the person
 * asks to see the password, its `autocomplete` does not change.
 */
export const BLOCKED_SELECTORS: string[] = [
    ...SECRET_SCREENS.map(({ selector }) => selector),
    ".mx_PassphraseField",
    'input[autocomplete$="-password"]',
    'input[autocomplete="one-time-code"]',
    // The searched word cuts the text in two: a secret is no longer next to its name, and would not be recognised.
    ".mx_LeveragersRoomSearch_result",
];
