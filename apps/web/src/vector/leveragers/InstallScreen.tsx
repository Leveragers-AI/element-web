/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../languageHandler";
import { BrandPanel, Icon } from "./BrandPanel";
import { installScreenCss } from "./installScreenStyles";
import {
    clearDeferredPrompt,
    getDeferredPrompt,
    type InstallCase,
    type InstallOs,
    rememberDismissal,
} from "./installScreenLogic";

type Screen = InstallCase | "success";

const ICON = "vector-icons/120.png";

const kbd = (sub: string): JSX.Element => <kbd>{sub}</kbd>;

function Cursor(): JSX.Element {
    return (
        <svg className="cursor" viewBox="0 0 18 18" aria-hidden="true">
            <path
                d="M2 1.5v13.2l3.4-3.1 2.3 5 2.2-1-2.2-4.9 4.6-.2z"
                fill="#111"
                stroke="#fff"
                strokeWidth="1.2"
                strokeLinejoin="round"
            />
        </svg>
    );
}

function AppWindow({
    title,
    controls,
    style,
    rows = 4,
}: {
    title: string;
    controls?: boolean;
    style?: React.CSSProperties;
    rows?: number;
}): JSX.Element {
    return (
        <div className="appwin" style={style}>
            <div className="tb">
                {controls ? (
                    <>
                        <span>{title}</span>
                        <span className="ctl">–▢✕</span>
                    </>
                ) : (
                    <>
                        <i />
                        <i />
                        <i />
                        <span style={{ marginLeft: 6 }}>{title}</span>
                    </>
                )}
            </div>
            <div className="bd">
                <div className="sd">
                    {Array.from({ length: rows }, (_, i) => (
                        <div className="r" key={i}>
                            <b />
                            <s />
                        </div>
                    ))}
                </div>
                <div className="mn">
                    <u />
                    <u className="me" />
                    {rows > 3 && <u />}
                </div>
            </div>
        </div>
    );
}

/** Animation du geste à faire (Dock, barre des tâches ou menu Fichier de Safari). Décorative. */
function Stage({ scene }: { scene: "mac" | "win" | "safari" }): JSX.Element {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        const fit = (): void => el.style.setProperty("--s", String(el.clientWidth / 480));
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const brand = "Agents by Leveragers";
    let content: JSX.Element;
    if (scene === "mac") {
        content = (
            <>
                <AppWindow title={brand} />
                <div className="dock">
                    <span />
                    <span />
                    <span />
                    <span className="me">
                        <img src={ICON} alt="" />
                    </span>
                    <span />
                </div>
                <div className="menu m1">
                    <div className="opt">
                        {_t("leveragers_install|demo|options")} <span>›</span>
                    </div>
                    <hr />
                    <div>{_t("leveragers_install|demo|show_all_windows")}</div>
                    <div>{_t("leveragers_install|demo|hide")}</div>
                    <div>{_t("leveragers_install|demo|quit")}</div>
                </div>
                <div className="menu m2">
                    <div className="keep">{_t("leveragers_install|demo|keep_in_dock")}</div>
                    <div>{_t("leveragers_install|demo|open_at_login")}</div>
                    <div>{_t("leveragers_install|demo|show_in_finder")}</div>
                </div>
                <div className="badge">✓ {_t("leveragers_install|demo|stays_in_dock")}</div>
            </>
        );
    } else if (scene === "win") {
        content = (
            <>
                <AppWindow title={brand} controls style={{ top: 26 }} />
                <div className="taskbar">
                    <span />
                    <span />
                    <span />
                    <span className="me">
                        <img src={ICON} alt="" />
                    </span>
                    <span />
                </div>
                <div className="menu win-menu m1">
                    <div>{brand}</div>
                    <hr />
                    <div className="pin">📌 {_t("leveragers_install|demo|pin_to_taskbar")}</div>
                    <div>✕ {_t("leveragers_install|demo|close_window")}</div>
                </div>
                <div className="badge">✓ {_t("leveragers_install|demo|stays_in_taskbar")}</div>
            </>
        );
    } else {
        content = (
            <>
                <div className="menubar">
                    <b />
                    <b>Safari</b>
                    <span className="fichier">{_t("leveragers_install|demo|file")}</span>
                    <span>{_t("leveragers_install|demo|edit")}</span>
                    <span>{_t("leveragers_install|demo|view")}</span>
                </div>
                <AppWindow
                    title={window.location.host}
                    rows={3}
                    style={{ top: 40, left: 90, width: 300, height: 170 }}
                />
                <div className="dock">
                    <span />
                    <span />
                    <span />
                    <span className="me">
                        <img src={ICON} alt="" />
                    </span>
                    <span />
                </div>
                <div className="menu m1">
                    <div>{_t("leveragers_install|demo|new_window")}</div>
                    <div>{_t("leveragers_install|demo|new_tab")}</div>
                    <hr />
                    <div className="add">{_t("leveragers_install|demo|add_to_dock")}</div>
                    <div>{_t("leveragers_install|demo|share")}</div>
                </div>
                <div className="sdialog">
                    <img src={ICON} alt="" />
                    <div>{_t("leveragers_install|demo|add_to_dock_title")}</div>
                    <div className="bt">
                        <span>{_t("leveragers_install|demo|cancel")}</span>
                        <span className="go">{_t("leveragers_install|demo|add")}</span>
                    </div>
                </div>
                <div className="badge">✓ {_t("leveragers_install|demo|in_dock")}</div>
            </>
        );
    }

    return (
        <div className="lvgI-stage-wrap" aria-hidden="true">
            <div className="lvgI-stage-box" ref={box}>
                <div className={`lvgI-stage s-${scene}`}>
                    {content}
                    <span className="ring" />
                    <Cursor />
                </div>
            </div>
        </div>
    );
}

function KeepStep({ os }: { os: InstallOs }): JSX.Element {
    return (
        <li>
            <span className="lvgI-n">2</span>
            <div>
                <strong>
                    {os === "mac"
                        ? _t("leveragers_install|keep_title_mac")
                        : _t("leveragers_install|keep_title_windows")}
                </strong>
                <span className="lvgI-d">
                    {os === "mac"
                        ? _t("leveragers_install|keep_body_mac", {}, { kbd })
                        : _t("leveragers_install|keep_body_windows", {}, { kbd })}
                </span>
            </div>
        </li>
    );
}

interface Props {
    initialCase: InstallCase;
    os: InstallOs;
    onContinue: () => void;
}

export function InstallScreen({ initialCase, os, onContinue }: Props): JSX.Element {
    const [screen, setScreen] = useState<Screen>(initialCase);
    const [busy, setBusy] = useState(false);
    const [noPrompt, setNoPrompt] = useState(false);
    const [copied, setCopied] = useState(false);
    const host = window.location.host;

    useEffect(() => {
        // Installée par un autre chemin (icône de la barre d'adresse) pendant que l'écran est ouvert.
        const onInstalled = (): void => setScreen("success");
        window.addEventListener("appinstalled", onInstalled);
        return () => window.removeEventListener("appinstalled", onInstalled);
    }, []);

    const install = async (): Promise<void> => {
        const prompt = getDeferredPrompt();
        // No install offer from the browser (private window, policy, already installed…):
        // the button shows how to install by hand instead of doing nothing.
        if (!prompt) {
            setNoPrompt(true);
            return;
        }
        setBusy(true);
        try {
            await prompt.prompt();
            const { outcome } = await prompt.userChoice;
            // La fenêtre de Chrome ne s'ouvre qu'une fois par évènement.
            clearDeferredPrompt();
            if (outcome === "accepted") setScreen("success");
        } catch (e) {
            logger.warn("Install prompt failed", e);
            clearDeferredPrompt();
            setNoPrompt(true);
        } finally {
            setBusy(false);
        }
    };

    const dismiss = (): void => {
        rememberDismissal();
        onContinue();
    };

    const copyAddress = async (): Promise<void> => {
        try {
            await navigator.clipboard.writeText(window.location.origin);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };

    const scene: "mac" | "win" | "safari" | null =
        screen === "safari" ? "safari" : screen === "chromium" || screen === "success" ? os : null;

    let main: JSX.Element;
    if (screen === "chromium") {
        main = (
            <>
                <h1 id="lvgI-title">{_t("leveragers_install|title_computer")}</h1>
                <p className="lvgI-lead">
                    {os === "mac" ? _t("leveragers_install|lead_mac") : _t("leveragers_install|lead_windows")}
                </p>
                <ul className="lvgI-perks">
                    <li>
                        <span className="lvgI-ic">
                            <Icon name="window" />
                        </span>
                        <span>{_t("leveragers_install|perk_window")}</span>
                    </li>
                    <li>
                        <span className="lvgI-ic">
                            <Icon name="bell" />
                        </span>
                        <span>{_t("leveragers_install|perk_notifications")}</span>
                    </li>
                    <li>
                        <span className="lvgI-ic">
                            <Icon name="check" />
                        </span>
                        <span>{_t("leveragers_install|perk_no_download")}</span>
                    </li>
                </ul>
                <div className="lvgI-howto">
                    <h3>{_t("leveragers_install|howto_heading")}</h3>
                    <ol className="lvgI-steps">
                        <li>
                            <span className="lvgI-n">1</span>
                            <div>
                                <strong>{_t("leveragers_install|install_title")}</strong>
                                <span className="lvgI-d">{_t("leveragers_install|install_body")}</span>
                                <button
                                    type="button"
                                    className="lvgI-btn lvgI-btn-primary"
                                    onClick={install}
                                    disabled={busy}
                                >
                                    {_t("leveragers_install|install_button")}
                                </button>
                                {noPrompt && (
                                    <p className="lvgI-hint" role="status">
                                        {_t("leveragers_install|install_unavailable")}
                                    </p>
                                )}
                            </div>
                        </li>
                        <KeepStep os={os} />
                    </ol>
                </div>
                <div className="lvgI-actions">
                    <button type="button" className="lvgI-btn lvgI-btn-secondary" onClick={dismiss}>
                        {_t("leveragers_install|continue_browser")}
                    </button>
                </div>
            </>
        );
    } else if (screen === "success") {
        main = (
            <>
                <p className="lvgI-done">
                    <Icon name="check" />
                    {_t("leveragers_install|success_label")}
                </p>
                <h1 id="lvgI-title">
                    {os === "mac"
                        ? _t("leveragers_install|success_title_mac")
                        : _t("leveragers_install|success_title_windows")}
                </h1>
                <p className="lvgI-lead">
                    {_t("leveragers_install|success_body")}{" "}
                    {os === "mac"
                        ? _t("leveragers_install|success_how_mac", {}, { kbd })
                        : _t("leveragers_install|success_how_windows", {}, { kbd })}
                </p>
                <p className="lvgI-lead">{_t("leveragers_install|success_close_tab")}</p>
                <div className="lvgI-actions">
                    <button type="button" className="lvgI-btn lvgI-btn-secondary" onClick={onContinue}>
                        {_t("leveragers_install|stay_browser")}
                    </button>
                </div>
            </>
        );
    } else if (screen === "installed") {
        main = (
            <>
                <h1 id="lvgI-title">{_t("leveragers_install|installed_title")}</h1>
                <p className="lvgI-lead">
                    {os === "mac"
                        ? _t("leveragers_install|installed_body_mac")
                        : _t("leveragers_install|installed_body_windows")}
                </p>
                <div className="lvgI-actions">
                    <button type="button" className="lvgI-btn lvgI-btn-secondary" onClick={dismiss}>
                        {_t("leveragers_install|continue_browser")}
                    </button>
                </div>
            </>
        );
    } else if (screen === "safari") {
        main = (
            <>
                <h1 id="lvgI-title">{_t("leveragers_install|safari_title")}</h1>
                <p className="lvgI-lead">{_t("leveragers_install|safari_lead")}</p>
                <div className="lvgI-howto">
                    <h3>{_t("leveragers_install|howto_heading")}</h3>
                    <ol className="lvgI-steps">
                        <li>
                            <span className="lvgI-n">1</span>
                            <div>
                                <strong>{_t("leveragers_install|safari_step1_title")}</strong>
                                <span className="lvgI-d">
                                    {_t("leveragers_install|safari_step1_body", {}, { kbd })}
                                </span>
                            </div>
                        </li>
                        <li>
                            <span className="lvgI-n">2</span>
                            <div>
                                <strong>{_t("leveragers_install|safari_step2_title")}</strong>
                                <span className="lvgI-d">
                                    {_t("leveragers_install|safari_step2_body", {}, { kbd })}
                                </span>
                            </div>
                        </li>
                    </ol>
                </div>
                <p className="lvgI-note">{_t("leveragers_install|safari_requirement")}</p>
                <div className="lvgI-actions">
                    <button type="button" className="lvgI-btn lvgI-btn-secondary" onClick={dismiss}>
                        {_t("leveragers_install|continue_browser")}
                    </button>
                </div>
            </>
        );
    } else {
        main = (
            <>
                <h1 id="lvgI-title">{_t("leveragers_install|firefox_title")}</h1>
                <p className="lvgI-lead">{_t("leveragers_install|firefox_body")}</p>
                <div className="lvgI-actions">
                    <button type="button" className="lvgI-btn lvgI-btn-primary" onClick={copyAddress}>
                        {copied ? _t("leveragers_install|address_copied") : _t("leveragers_install|copy_address")}
                    </button>
                    <button type="button" className="lvgI-btn lvgI-btn-secondary" onClick={dismiss}>
                        {_t("leveragers_install|continue_firefox")}
                    </button>
                </div>
            </>
        );
    }

    return (
        <div className="lvgInstall" role="dialog" aria-modal="true" aria-labelledby="lvgI-title">
            <BrandPanel>
                {scene ? <Stage key={scene} scene={scene} /> : <p>{_t("leveragers_install|brand_pitch")}</p>}
            </BrandPanel>
            <main className="lvgI-main">
                <section className="lvgI-content">
                    {main}
                    <p className="lvgI-trust">
                        <Icon name="lock" size={13} />
                        {_t("leveragers_install|trust", { host })}
                    </p>
                </section>
            </main>
        </div>
    );
}

/**
 * Affiche l'écran par-dessus la page et attend que la personne continue dans le navigateur.
 * L'écran a sa propre racine React, retirée ensuite : la racine d'Element n'est pas touchée.
 */
export function renderInstallScreen(initialCase: InstallCase, os: InstallOs): Promise<void> {
    return new Promise((resolve) => {
        const style = document.createElement("style");
        style.textContent = installScreenCss;
        const container = document.createElement("div");
        let root: Root | undefined;
        let finished = false;
        // Safe to call more than once; always hands over to the app, whatever went wrong.
        const done = (): void => {
            if (finished) return;
            finished = true;
            try {
                root?.unmount();
            } catch (e) {
                logger.warn("Install screen: unmount failed", e);
            }
            container.remove();
            style.remove();
            resolve();
        };
        try {
            document.head.appendChild(style);
            document.body.appendChild(container);
            root = createRoot(container, {
                // A render error would otherwise leave a blank page: React unmounts the tree and
                // nobody calls `done`. Deferred so the root is not unmounted from inside React.
                onUncaughtError: (error) => {
                    logger.warn("Install screen failed, opening the app", error);
                    setTimeout(done);
                },
            });
            root.render(
                <StrictMode>
                    <InstallScreen initialCase={initialCase} os={os} onContinue={done} />
                </StrictMode>,
            );
        } catch (e) {
            logger.warn("Install screen failed, opening the app", e);
            done();
        }
    });
}
