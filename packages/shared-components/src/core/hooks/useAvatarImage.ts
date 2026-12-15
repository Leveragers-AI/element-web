/*
 * Copyright 2026 Leveragers.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
 * Please see LICENSE files in the repository root for full details.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Delays before an avatar image that failed to load is asked for again, when there is no other URL to try.
 */
export const AVATAR_RETRY_DELAYS_MS = [1000, 5000];

/**
 * The image an avatar shows, from a list of candidate URLs.
 *
 * On a load error the next URL is tried at once. When the last one fails, the initial letter shows and that URL is
 * asked for again after each of {@link AVATAR_RETRY_DELAYS_MS}, before the letter stays: a request can fail only for
 * a moment (media fetched right after start-up, before the service worker that authenticates it is in place).
 * Everything starts again when the list changes, when a service worker takes control of the page (the moment
 * authenticated media starts to load, which can come after the retries on a slow start), or on `reset()`.
 */
export function useAvatarImage(urls: readonly string[]): {
    /** The URL to show, `undefined` for the initial letter. */
    src: string | undefined;
    /** To pass as the image's `onError`. */
    onError: () => void;
    /** Starts again from the first URL. */
    reset: () => void;
} {
    const [index, setIndex] = useState(0);
    const [retries, setRetries] = useState(0);
    const [waiting, setWaiting] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const reset = useCallback(() => {
        clearTimeout(timer.current);
        setIndex(0);
        setRetries(0);
        setWaiting(false);
    }, []);

    const key = urls.join("\n");
    useEffect(reset, [key, reset]);
    useEffect(() => () => clearTimeout(timer.current), []);
    useEffect(() => {
        // Undefined outside a secure context. An avatar with nothing failed doesn't change.
        const serviceWorker = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
        serviceWorker?.addEventListener("controllerchange", reset);
        return () => serviceWorker?.removeEventListener("controllerchange", reset);
    }, [reset]);

    const onError = useCallback(() => {
        if (index === urls.length - 1 && retries < AVATAR_RETRY_DELAYS_MS.length) {
            setWaiting(true);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
                setRetries((n) => n + 1);
                setWaiting(false);
            }, AVATAR_RETRY_DELAYS_MS[retries]);
            return;
        }
        setIndex((i) => i + 1);
    }, [index, urls.length, retries]);

    // While a new request is pending the letter shows; the image then comes back as a new <img>.
    return { src: waiting ? undefined : urls[index], onError, reset };
}
