/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { createRoot } from "react-dom/client";

import PlatformPeg from "../../PlatformPeg";
import { _t } from "../../languageHandler";
import { BrandPanel, Icon } from "./BrandPanel";
import { entryScreenCss } from "./installScreenStyles";

type SessionState = "recovery" | "signedOut" | "unavailable" | "pending";

const screenCss =
    entryScreenCss +
    `
.lvgInstall.lvgSession{display:block;overflow:auto;overflow-wrap:anywhere}
.lvgSession .lvgI-layout{display:flex;min-height:100%}
.lvgSession .lvgI-brand h2{font-size:clamp(30px,2.8vw,36px);max-width:11em;font-weight:700;letter-spacing:-.025em}
.lvgSession .lvgI-main{min-width:0}
.lvgSession h1:focus{outline:none}
.lvgSession .lvgI-content{max-width:26rem}
.lvgSession .lvgI-warning{margin-top:24px;padding:16px;display:grid;grid-template-columns:auto 1fr;gap:6px 10px;
  color:#713f12;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:.875rem;line-height:1.55}
.lvgSession .lvgI-warning svg{margin-top:2px}
.lvgSession .lvgI-warning p{grid-column:2}
.lvgSession .lvgI-btn{font-family:var(--sans);line-height:1.4;padding-block:12px;white-space:normal}
@media (max-width:1023px){
  .lvgSession .lvgI-layout{flex-direction:column;justify-content:center}
  .lvgSession .lvgI-brand{width:100%;padding:0;background:transparent}
  .lvgSession .lvgI-brand .lvgI-pitch,.lvgSession .lvgI-brand ul{display:none}
  .lvgSession .lvgI-brand .lvgI-lockup{align-items:center;margin-top:40px;text-align:center}
  .lvgSession .lvgI-brand .lvgI-name,.lvgSession .lvgI-brand .lvgI-by{color:var(--navy)}
  .lvgSession .lvgI-main{flex:none;align-items:flex-start;padding:28px 20px 40px}
}
@media (prefers-reduced-motion:reduce){.lvgSession .lvgI-btn{transition:none}}
`;

function screenCopy(state: SessionState): { title: string; lead: string; label: string } {
    switch (state) {
        case "recovery":
            return {
                title: _t("action|pool_recovery_title"),
                lead: _t("action|pool_recovery"),
                label: _t("action|sign_out"),
            };
        case "signedOut":
            return {
                title: _t("action|pool_signed_out"),
                lead: _t("action|pool_resume"),
                label: _t("action|pool_connect"),
            };
        case "pending":
            return { title: _t("action|pool_pending"), lead: _t("action|pool_wait"), label: _t("action|retry") };
        case "unavailable":
            return {
                title: _t("action|pool_error_title"),
                lead: _t("action|pool_unavailable"),
                label: _t("action|retry"),
            };
    }
}

/** Detach the previous account's UI synchronously, before mounting the standalone session screen. */
export function renderSessionScreen(state: SessionState, action: () => void): void {
    const container = document.createElement("div");
    document.body.replaceChildren(container);
    const { title, lead, label } = screenCopy(state);
    // The old React tree may still receive a final sync callback after it is
    // detached. Keep the title, URL and badge free of previous room metadata.
    document.body.dataset.poolSessionScreen = state;
    document.title = title;
    if (location.hash || location.search) history.replaceState(null, "", location.pathname);
    PlatformPeg.get()?.setNotificationCount(0);
    PlatformPeg.get()?.setErrorStatus(false);
    const recovery = state === "recovery";
    createRoot(container).render(
        <div className="lvgInstall lvgSession">
            <style>{screenCss}</style>
            <div className="lvgI-layout">
                <BrandPanel>
                    <p>{_t("action|pool_pitch")}</p>
                </BrandPanel>
                <main className="lvgI-main" aria-labelledby="session-title">
                    <section className="lvgI-content">
                        <h1 id="session-title" tabIndex={-1} ref={(node) => node?.focus({ preventScroll: true })}>
                            {title}
                        </h1>
                        <p className="lvgI-lead">{lead}</p>
                        {recovery && (
                            <div className="lvgI-warning" id="session-warning">
                                <Icon name="lock" size={18} />
                                <strong>{_t("action|pool_backup_title")}</strong>
                                <p>{_t("action|pool_backup")}</p>
                                <p>{_t("action|pool_backup_help")}</p>
                            </div>
                        )}
                        <div className="lvgI-actions">
                            <button
                                type="button"
                                className="lvgI-btn lvgI-btn-primary"
                                aria-describedby={recovery ? "session-warning" : undefined}
                                onClick={action}
                            >
                                {label}
                            </button>
                        </div>
                    </section>
                </main>
            </div>
        </div>,
    );
    document.documentElement.style.visibility = "";
}
