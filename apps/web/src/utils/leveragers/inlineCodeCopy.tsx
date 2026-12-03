/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { type DOMNode, domToReact } from "html-react-parser";
import { textContent } from "domutils";

import { hasParentMatching, type RendererMap } from "../../renderer/utils.ts";
import { CopyableInlineCode } from "../../components/views/leveragers/CopyableInlineCode.tsx";

/**
 * Leveragers: the inline `code` of a message copies itself on a click (see CopyableInlineCode). Not in a
 * code block (it has its own copy button) nor in a link (a click opens the link).
 */
export const inlineCodeCopyRenderer: RendererMap = {
    code: (code, { replace }) => {
        const inBlockOrLink = hasParentMatching(
            code,
            (parent) => parent?.type === "tag" && ["pre", "a"].includes(parent.tagName.toLowerCase()),
        );
        if (inBlockOrLink) return;
        const text = textContent(code);
        if (!text.trim()) return;
        return (
            <CopyableInlineCode text={text} className={code.attribs.class}>
                {domToReact(code.children as DOMNode[], { replace })}
            </CopyableInlineCode>
        );
    },
};
