/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { type RefObject, useEffect, useState } from "react";

/**
 * Whether a folded block hides part of its content. Element only counts the line breaks of the code, but our lines
 * wrap: a few long ones are enough to go past the height of a folded block, more so on a phone or beside a document.
 * Once unfolded, the last answer stays, so that the block can be folded again.
 */
export function useFoldedOverflow(ref: RefObject<HTMLElement | null>, folded: boolean): boolean {
    const [overflows, setOverflows] = useState(false);
    useEffect(() => {
        const block = ref.current;
        if (!folded || !block || !window.ResizeObserver) return;
        const observer = new ResizeObserver(() => setOverflows(block.scrollHeight - block.clientHeight > 1));
        observer.observe(block);
        return () => observer.disconnect();
    }, [ref, folded]);
    return overflows;
}
