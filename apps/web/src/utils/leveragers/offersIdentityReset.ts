/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/**
 * Leveragers: whether the app offers people to reset their own identity (decided by Arnaud, 21/12: never). A reset
 * loses the old messages and has to be explained to everyone else: without another device, the Leveragers team gives
 * the recovery key. Same switch as `AppSettings.offersIdentityReset` in our iOS app.
 *
 * Every entry to a reset in Element's screens reads this constant. The creation of an identity for an account that
 * never had one and "Change recovery key" are not resets, and stay.
 */
export const offersIdentityReset = false as boolean;
