/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useRef, useState } from "react";
import { Tooltip } from "@vector-im/compound-web";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";

import { _t } from "../../../languageHandler";

/** How long « Copié » stays up after a click. */
export const COPIED_TOOLTIP_MS = 1500;

interface Props {
    /** The text copied, the code's own text. */
    text: string;
    /** Attributes of the message's `<code>` (its class, for instance). */
    className?: string;
    children: ReactNode;
}

/**
 * Leveragers: an inline `code` of a message (a password, an identifier, a command) that copies itself on a
 * click or on Enter, with a short « Copié » bubble, as Telegram does. A drag that selects text copies nothing:
 * the selection is left to the browser.
 */
export function CopyableInlineCode({ text, className, children }: Props): JSX.Element {
    const [tooltip, setTooltip] = useState<string | undefined>(undefined);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const copy = async (): Promise<void> => {
        const successful = await copyPlainTextToClipboard(text);
        setTooltip(successful ? _t("common|copied") : _t("error|failed_copy"));
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setTooltip(undefined), COPIED_TOOLTIP_MS);
    };

    const onClick = (event: React.MouseEvent): void => {
        if (window.getSelection()?.toString()) return;
        event.preventDefault();
        void copy();
    };

    const onKeyDown = (event: React.KeyboardEvent): void => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        void copy();
    };

    return (
        <Tooltip description={tooltip ?? ""} placement="top" open={tooltip !== undefined}>
            <code
                className={className ? `${className} mx_LeveragersCopyableCode` : "mx_LeveragersCopyableCode"}
                role="button"
                tabIndex={0}
                // Its name is its own text: a label repeating it would show what is hidden elsewhere.
                // oxlint-disable-next-line jsx-a11y/role-supports-aria-props -- on every role since ARIA 1.3
                aria-description={_t("action|copy")}
                onClick={onClick}
                onKeyDown={onKeyDown}
            >
                {children}
            </code>
        </Tooltip>
    );
}
