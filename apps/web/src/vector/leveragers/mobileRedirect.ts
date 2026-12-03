/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

/*
 * Page « téléchargez l'app mobile » (Leveragers).
 *
 * Element renvoie tout appareil iOS ou Android vers `mobile_guide/`, tablettes comprises. Nos
 * clients travaillent aussi sur iPad : seuls les téléphones y sont renvoyés, une tablette ouvre
 * l'app web comme un ordinateur.
 */

/**
 * Vrai pour un téléphone : iPhone, iPod, ou Android qui se dit « Mobile ».
 * Un iPad (y compris en mode « site mobile ») et une tablette Android, qui ne se dit pas
 * « Mobile », renvoient faux. Un iPad en mode ordinateur se présente comme un Mac : faux aussi.
 */
export function isPhone(userAgent: string): boolean {
    if (/iPhone|iPod/.test(userAgent)) return true;
    return /Android/.test(userAgent) && /Mobile/.test(userAgent);
}
