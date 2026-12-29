/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, {
    type ComponentProps,
    type JSX,
    type ReactNode,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react";
import {
    type ShowSasCallbacks,
    type VerificationRequest,
    VerificationPhase,
    VerificationRequestEvent,
    VerifierEvent,
} from "matrix-js-sdk/src/crypto-api";
import { VerificationMethod } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import { SasEmoji } from "@element-hq/web-shared-components";

import { _t } from "../../../languageHandler";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import dispatcher from "../../../dispatcher/dispatcher";
import { Phase, SetupEncryptionStore } from "../../../stores/SetupEncryptionStore";
import Spinner from "../elements/Spinner";
import { type KeyParams } from "../dialogs/security/AccessSecretStorageDialog";
import { type KeyPromptRequest, setKeyPrompt } from "../../../utils/leveragers/keyPrompt";

/** After this long without an answer from the other device, we say so and offer to send the request again. */
export const REQUEST_SILENCE_MS = 45000;

/** Once the symbols are confirmed here, how long the other device has to do its part before we say what to do. */
export const OTHER_DEVICE_LATE_MS = 15000;

interface Props {
    /** Called when the person is through (device confirmed and "Open Agents" clicked). */
    onFinished: () => void;
    /** Shown in a window over the app (Settings, banner) instead of a full page. */
    inDialog?: boolean;
}

/** True when the screen is shown in a window over the app: no brand header, no sign out, no full page. */
const InDialog = createContext(false);

const svg = (body: ReactNode, size = 24, strokeWidth = 1.6): JSX.Element => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        {body}
    </svg>
);

// Leveragers (Arnaud, 21/12): Lucide icons (ISC licence, lucide-static 0.469.0): shield-check, monitor-smartphone,
// key-round.
export const ShieldIcon = (): JSX.Element =>
    svg(
        <>
            <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
            <path d="m9 12 2 2 4-4" />
        </>,
        26,
        1.75,
    );
const DevicesIcon = (): JSX.Element =>
    svg(
        <>
            <path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8" />
            <path d="M10 19v-3.96 3.15" />
            <path d="M7 19h5" />
            <rect width="6" height="10" x="16" y="12" rx="2" />
        </>,
        22,
        1.75,
    );
const KeyIcon = (): JSX.Element =>
    svg(
        <>
            <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
            <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
        </>,
        26,
        1.75,
    );
const ChevronIcon = (): JSX.Element => svg(<path d="m9 6 6 6-6 6" />, 18);
const BackIcon = (): JSX.Element => svg(<path d="M15 6 9 12l6 6" />, 18);
const CheckIcon = (): JSX.Element => svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, 30, 2);

function Mark({ size = 28 }: { size?: number }): JSX.Element {
    return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
                d="M25.4887 0H2.51132C1.12436 0 0 1.12436 0 2.51132V25.4887C0 26.8756 1.12436 28 2.51132 28H25.4887C26.8756 28 28 26.8756 28 25.4887V2.51132C28 1.12436 26.8756 0 25.4887 0Z"
                fill="#2CF8E5"
            />
            <path
                d="M10.6581 5.47342C11.1541 4.97743 12.0029 5.32902 12.0029 6.03093V20.4271C12.0029 21.1692 12.9333 21.4994 13.4017 20.9243L19.7955 13.0689C20.2639 12.4938 21.1943 12.8253 21.1943 13.5662V21.9866C21.1943 22.4223 20.8415 22.7752 20.4058 22.7752H7.35569C6.91998 22.7752 6.56714 22.4223 6.56714 21.9866V10.7849C6.56714 10.6041 6.62992 10.4283 6.74419 10.2876L10.6581 5.47342Z"
                fill="#0A082B"
            />
            <path
                d="M19.2042 9.68116C20.4345 9.68116 21.4318 8.68386 21.4318 7.45362C21.4318 6.22338 20.4345 5.22607 19.2042 5.22607C17.974 5.22607 16.9767 6.22338 16.9767 7.45362C16.9767 8.68386 17.974 9.68116 19.2042 9.68116Z"
                fill="#0A082B"
            />
        </svg>
    );
}

/** The two devices, each receiving the request: shows the person where to look. */
function DevicesArt(): JSX.Element {
    const card = (small: boolean): JSX.Element => (
        <div
            className={
                small ? "mx_LeveragersIdentity_notif mx_LeveragersIdentity_notif_small" : "mx_LeveragersIdentity_notif"
            }
        >
            <div className="mx_LeveragersIdentity_notifTop">
                <Mark size={small ? 9 : 11} />
                <b>Agents</b>
                <span>{_t("leveragers_identity|notif_time")}</span>
            </div>
            <span className="mx_LeveragersIdentity_notifTitle">{_t("leveragers_identity|notif_title")}</span>
            <span className="mx_LeveragersIdentity_notifBody">{_t("leveragers_identity|notif_body")}</span>
            <div className="mx_LeveragersIdentity_notifActions">
                <span>{_t("leveragers_identity|notif_decline")}</span>
                <span className="mx_LeveragersIdentity_notifOk">{_t("leveragers_identity|notif_accept")}</span>
            </div>
        </div>
    );
    return (
        <div className="mx_LeveragersIdentity_devices" aria-hidden="true">
            <div className="mx_LeveragersIdentity_laptop">
                <div className="mx_LeveragersIdentity_screen">
                    <div className="mx_LeveragersIdentity_app">
                        <div className="mx_LeveragersIdentity_appSide">
                            <i />
                            <i />
                            <i />
                            <i />
                        </div>
                        <div className="mx_LeveragersIdentity_appMain">
                            <i />
                            <i className="mx_LeveragersIdentity_appMine" />
                            <i />
                        </div>
                    </div>
                    {card(false)}
                </div>
                <div className="mx_LeveragersIdentity_base" />
            </div>
            <div className="mx_LeveragersIdentity_phone">
                <div className="mx_LeveragersIdentity_notch" />
                <span className="mx_LeveragersIdentity_time">9:41</span>
                {card(true)}
            </div>
        </div>
    );
}

/** A pending request for the recovery key, answered by the key screen. */
interface PendingKey extends KeyPromptRequest {
    resolve: (result: KeyParams | false) => void;
}

/**
 * Checks what the person typed, as a recovery key first, then as a passphrase if the key has one.
 *
 * A key is often pasted from a mail, with line breaks, non-breaking spaces or zero-width characters that
 * `decodeRecoveryKey` refuses (it only removes plain spaces): none of them is part of a key. A passphrase is tried as
 * typed.
 */
async function checkKeyEntry(pending: KeyPromptRequest, typed: string): Promise<KeyParams | null> {
    const value = typed.trim();
    if (!value) return null;
    try {
        const input = { recoveryKey: value.replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, "") };
        if (await pending.checkPrivateKey(input)) return input;
    } catch {
        // not a recovery key
    }
    if (pending.keyInfo.passphrase?.salt && pending.keyInfo.passphrase?.iterations) {
        try {
            const input = { passphrase: value };
            if (await pending.checkPrivateKey(input)) return input;
        } catch {
            // not the passphrase either
        }
    }
    return null;
}

async function hasCrossSigningKeys(): Promise<boolean> {
    try {
        return !!(await MatrixClientPeg.safeGet().getCrypto()?.getCrossSigningKeyId());
    } catch (e) {
        logger.error("Failed to read the cross-signing key", e);
        return false;
    }
}

/**
 * True once this computer is signed with the account's identity. Holding the keys is not enough: they are imported
 * before the signature is sent, so if that request fails the computer stays unconfirmed for everyone else. We then sign
 * it again.
 */
async function ensureThisDeviceSigned(): Promise<boolean> {
    try {
        const client = MatrixClientPeg.safeGet();
        const crypto = client.getCrypto()!;
        const userId = client.getSafeUserId();
        const deviceId = client.getDeviceId()!;
        const isSigned = async (): Promise<boolean> =>
            !!(await crypto.getDeviceVerificationStatus(userId, deviceId))?.crossSigningVerified;

        if (await isSigned()) return true;
        // A signature only shows here once our own keys are read again from the server, which this call does.
        await crypto.userHasCrossSigningKeys(userId);
        if (await isSigned()) return true;
        await crypto.crossSignDevice(deviceId);
        await crypto.userHasCrossSigningKeys(userId);
        return await isSigned();
    } catch (e) {
        logger.error("Failed to check that this device is signed", e);
        return false;
    }
}

interface PageProps {
    children: ReactNode;
    onBack?: () => void;
    footer?: boolean;
}

/** The plain layout of our passage and error pages: brand on top, one centred column, sign out at the bottom. */
export function Page({ children, onBack, footer }: PageProps): JSX.Element {
    const inDialog = useContext(InDialog);
    const back = onBack && (
        <button type="button" className="mx_LeveragersIdentity_back" onClick={onBack}>
            <BackIcon />
            <span>{_t("action|back")}</span>
        </button>
    );
    if (inDialog) {
        return (
            <div className="mx_LeveragersIdentity mx_LeveragersIdentity_inDialog">
                <div className="mx_LeveragersIdentity_box">
                    {back}
                    {children}
                </div>
            </div>
        );
    }
    return (
        <div className="mx_LeveragersIdentity">
            <header className="mx_LeveragersIdentity_header">
                <div className="mx_LeveragersIdentity_lockup">
                    <Mark />
                    <div>
                        <b>Agents</b>
                        <i>by Leveragers</i>
                    </div>
                </div>
            </header>
            <main className="mx_LeveragersIdentity_main">
                <div className="mx_LeveragersIdentity_box">
                    {back}
                    {children}
                </div>
            </main>
            <footer className="mx_LeveragersIdentity_footer">
                {footer && (
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_footLink"
                        onClick={() => dispatcher.dispatch({ action: "logout" })}
                    >
                        {_t("leveragers_identity|sign_out")}
                    </button>
                )}
            </footer>
        </div>
    );
}

/**
 * Leveragers: the screen shown at sign-in on a new computer, in place of Element's "Confirm your digital identity".
 * Confirming is required: there is no "later" and no reset of the identity (decided by Arnaud, 21/12): without another
 * device, the recovery key, which the Leveragers team hands out on request. Everything happens in the page: the request
 * sent to the other device, the symbols to compare and the recovery key, which Element showed in dialogs on top.
 */
export function IdentityConfirm({ onFinished, inDialog }: Props): JSX.Element {
    return (
        <InDialog.Provider value={!!inDialog}>
            <IdentityConfirmScreens onFinished={onFinished} />
        </InDialog.Provider>
    );
}

function IdentityConfirmScreens({ onFinished }: Props): JSX.Element {
    const inDialog = useContext(InDialog);
    const store = SetupEncryptionStore.sharedInstance();
    // Read from the store once it has started (below): before, it can still hold the end of a previous confirmation.
    const [phase, setPhase] = useState<Phase | undefined>();
    const [request, setRequest] = useState<VerificationRequest | null>(null);
    const [requestPhase, setRequestPhase] = useState<VerificationPhase | undefined>();
    // Kept with the request they belong to, so that a new request starts clean.
    const [sasOf, setSasOf] = useState<{ request: VerificationRequest; callbacks: ShowSasCallbacks } | null>(null);
    const [sasSentFor, setSasSentFor] = useState<VerificationRequest | null>(null);
    const [silentFor, setSilentFor] = useState<VerificationRequest | null>(null);
    const [lateFor, setLateFor] = useState<VerificationRequest | null>(null);
    // The other device has confirmed this one: its keys follow a moment later, if it is still awake.
    const [awaitingKeys, setAwaitingKeys] = useState(false);
    const [keysLate, setKeysLate] = useState(false);
    const [cancelled, setCancelled] = useState(false);
    const [sending, setSending] = useState(false);
    const [sendFailed, setSendFailed] = useState(false);
    const [pendingKey, setPendingKey] = useState<PendingKey | null>(null);
    const [keyText, setKeyText] = useState("");
    const [keyWrong, setKeyWrong] = useState(false);
    const [keyChecking, setKeyChecking] = useState(false);
    const [usingKey, setUsingKey] = useState(false);
    const [keysHere, setKeysHere] = useState(false);
    const [finishing, setFinishing] = useState(false);
    const [confirmed, setConfirmed] = useState(false);
    const [failed, setFailed] = useState(false);
    const startedSas = useRef(false);
    // True once the person gave the right key: a failure after that is worth a message, going back is not.
    const keyGiven = useRef(false);
    // The request on screen, for when the screen closes.
    const shownRequest = useRef<VerificationRequest | null>(null);
    // The requests we ended ourselves: what they still announce no longer counts.
    const endedRequests = useRef(new WeakSet<VerificationRequest>());
    // The end of our last cancellation: the next request waits for it, or the other device cancels both.
    const lastCancellation = useRef<Promise<void>>(Promise.resolve());
    // Changes each time the person moves on: a request still being sent for a previous attempt is then ended.
    const attempt = useRef(0);

    const endRequest = useCallback((ended: VerificationRequest | null): void => {
        if (!ended) return;
        endedRequests.current.add(ended);
        // A cancellation that fails does not hold the next request back.
        const previous = lastCancellation.current;
        const cancellation = ended.cancel().catch((e) => logger.error("Failed to cancel verification", e));
        lastCancellation.current = Promise.all([previous, cancellation]).then(() => {});
    }, []);

    // Do not leave a request on the other device when the screen closes: it would cancel the next one.
    useEffect(
        () => () => {
            attempt.current++;
            endRequest(shownRequest.current);
        },
        [endRequest],
    );

    // Follow the store: phase, and a request started from another device.
    useEffect(() => {
        const onUpdate = (): void => {
            if (store.phase === Phase.Finished) {
                onFinished();
                return;
            }
            setPhase(store.phase);
            const incoming = store.verificationRequest;
            const isOver = incoming && [VerificationPhase.Cancelled, VerificationPhase.Done].includes(incoming.phase);
            if (incoming && !isOver && !endedRequests.current.has(incoming)) setRequest(incoming);
        };
        store.on("update", onUpdate);
        // The store may have moved on between the first render and this subscription.
        onUpdate();
        return () => {
            store.off("update", onUpdate);
        };
    }, [store, onFinished]);

    // Ask for the recovery key in this page while it is shown.
    useEffect(() => {
        setKeyPrompt(
            (req) =>
                new Promise<KeyParams | false>((resolve) => {
                    setKeyText("");
                    setKeyWrong(false);
                    setPendingKey({ ...req, resolve });
                }),
        );
        return () => setKeyPrompt(null);
    }, []);

    // Follow the request: start the emoji comparison once the other device has accepted.
    useEffect(() => {
        shownRequest.current = request;
        if (!request) return;
        startedSas.current = false;
        let verifierWatched = false;
        const onShowSas = (): void => {
            const callbacks = request.verifier?.getShowSasCallbacks();
            if (callbacks) setSasOf({ request, callbacks });
        };
        const onChange = (): void => {
            if (endedRequests.current.has(request)) return;
            setRequestPhase(request.phase);
            if (request.phase === VerificationPhase.Cancelled) {
                setCancelled(true);
                setRequest(null);
                return;
            }
            if (request.phase === VerificationPhase.Done) {
                // The store only follows requests started from another device: go on ourselves once the
                // cross-signing keys can be read (the store would show Done at that point too).
                setAwaitingKeys(true);
                setRequest(null);
                return;
            }
            if (
                request.phase === VerificationPhase.Ready &&
                !request.verifier &&
                !startedSas.current &&
                request.otherPartySupportsMethod(VerificationMethod.Sas)
            ) {
                startedSas.current = true;
                request.startVerification(VerificationMethod.Sas).catch((e) => logger.error("Failed to start SAS", e));
            }
            if (request.verifier && !verifierWatched) {
                verifierWatched = true;
                request.verifier.on(VerifierEvent.ShowSas, onShowSas);
                onShowSas();
                request.verifier.verify().catch((e) => logger.error("Verification failed", e));
            }
        };
        request.on(VerificationRequestEvent.Change, onChange);
        onChange();
        return () => {
            request.off(VerificationRequestEvent.Change, onChange);
            request.verifier?.off(VerifierEvent.ShowSas, onShowSas);
        };
    }, [request]);

    // Say so when the other device does not answer.
    useEffect(() => {
        if (!request || requestPhase !== VerificationPhase.Requested) return;
        const id = window.setTimeout(() => setSilentFor(request), REQUEST_SILENCE_MS);
        return () => window.clearTimeout(id);
    }, [request, requestPhase]);

    // The same once the symbols are confirmed here: a phone that locks itself stops half way.
    useEffect(() => {
        if (!request || sasSentFor !== request) return;
        const id = window.setTimeout(() => setLateFor(request), OTHER_DEVICE_LATE_MS);
        return () => window.clearTimeout(id);
    }, [request, sasSentFor]);

    // Wait for the keys the other device sends, for as long as the screen is there: they come when it wakes up.
    useEffect(() => {
        if (!awaitingKeys) return;
        let reading = false;
        const read = async (): Promise<void> => {
            if (reading) return;
            reading = true;
            if (await hasCrossSigningKeys()) {
                setKeysHere(true);
                setAwaitingKeys(false);
            }
            reading = false;
        };
        void read();
        const everySecond = window.setInterval(() => void read(), 1000);
        const late = window.setTimeout(() => setKeysLate(true), OTHER_DEVICE_LATE_MS);
        return () => {
            window.clearInterval(everySecond);
            window.clearTimeout(late);
        };
    }, [awaitingKeys]);

    // The keys are here, from the other device or the recovery key: say "confirmed" only if this computer is signed.
    const finish = useCallback(async (): Promise<void> => {
        setFailed(false);
        setFinishing(true);
        const ok = await ensureThisDeviceSigned();
        setConfirmed(ok);
        setFailed(!ok);
        setFinishing(false);
    }, []);

    // While the recovery key is being used, the store says Done as soon as the keys are imported: wait for the end.
    const canFinish = !usingKey && (phase === Phase.Done || keysHere);
    useEffect(() => {
        if (canFinish) void finish();
    }, [canFinish, finish]);

    const sendRequest = async (): Promise<void> => {
        if (sending) return;
        const current = ++attempt.current;
        setSending(true);
        setCancelled(false);
        endRequest(request);
        await lastCancellation.current;
        if (attempt.current !== current) return;
        const client = MatrixClientPeg.safeGet();
        const crypto = client.getCrypto()!;
        let sent: VerificationRequest | null = null;
        try {
            sent = await crypto.requestOwnUserVerification();
        } catch (e) {
            logger.error("Failed to request verification", e);
            // The request still exists on our side, and may have left: it would cancel the next one.
            crypto
                .getVerificationRequestsToDeviceInProgress(client.getSafeUserId())
                .filter((r) => r.initiatedByMe)
                .forEach(endRequest);
        }
        if (attempt.current !== current) {
            endRequest(sent);
            return;
        }
        setRequest(sent);
        setSendFailed(!sent);
        setSending(false);
        setAwaitingKeys(false);
        setKeysLate(false);
    };

    const cancelRequest = (): void => {
        attempt.current++;
        endRequest(request);
        setRequest(null);
        setSending(false);
        setSendFailed(false);
        setCancelled(false);
        setAwaitingKeys(false);
        setKeysLate(false);
    };

    const onUseKey = async (): Promise<void> => {
        cancelRequest();
        setFailed(false);
        keyGiven.current = false;
        setUsingKey(true);
        // oxlint-disable-next-line react/hooks -- a method of the store, not a hook
        await store.usePassPhrase();
        // The store does not report its errors: look at what is there now.
        if (await hasCrossSigningKeys()) setKeysHere(true);
        else setFailed(keyGiven.current);
        setUsingKey(false);
    };

    const backToChoice = (): void => {
        setFailed(false);
        setKeysHere(false);
        store.returnAfterSkip();
    };

    const submitKey = async (): Promise<void> => {
        if (!pendingKey || keyChecking) return;
        setKeyChecking(true);
        const params = await checkKeyEntry(pendingKey, keyText);
        setKeyChecking(false);
        if (!params) {
            setKeyWrong(true);
            return;
        }
        keyGiven.current = true;
        pendingKey.resolve(params);
        setPendingKey(null);
    };

    const leaveKey = (): void => {
        pendingKey?.resolve(false);
        setPendingKey(null);
    };

    const sas = request && sasOf?.request === request ? sasOf.callbacks : null;
    const sasSent = !!request && sasSentFor === request;
    const late = sasSent && lateFor === request;
    const silent = !!request && silentFor === request && requestPhase === VerificationPhase.Requested;

    // ── Recovery key ──
    if (pendingKey) {
        return (
            <Page onBack={leaveKey}>
                <div className="mx_LeveragersIdentity_icon">
                    <KeyIcon />
                </div>
                <h1>{_t("leveragers_identity|key_title")}</h1>
                <p>{_t("leveragers_identity|key_description")}</p>
                <form
                    className="mx_LeveragersIdentity_form"
                    onSubmit={(ev) => {
                        ev.preventDefault();
                        void submitKey();
                    }}
                >
                    <label
                        className={
                            keyWrong
                                ? "mx_LeveragersIdentity_field mx_LeveragersIdentity_field_wrong"
                                : "mx_LeveragersIdentity_field"
                        }
                    >
                        <span>{_t("leveragers_identity|key_label")}</span>
                        <textarea
                            rows={2}
                            spellCheck={false}
                            autoComplete="off"
                            autoFocus
                            value={keyText}
                            placeholder="EsTx 1234 …"
                            onChange={(ev) => {
                                setKeyText(ev.target.value);
                                setKeyWrong(false);
                            }}
                            onKeyDown={(ev) => {
                                if (ev.key === "Enter" && !ev.shiftKey) {
                                    ev.preventDefault();
                                    void submitKey();
                                }
                            }}
                        />
                        {keyWrong && <span role="alert">{_t("leveragers_identity|key_wrong")}</span>}
                    </label>
                    <div className="mx_LeveragersIdentity_actions">
                        <button
                            type="submit"
                            className="mx_LeveragersIdentity_button"
                            disabled={!keyText.trim() || keyChecking}
                        >
                            {_t("leveragers_identity|key_confirm")}
                        </button>
                    </div>
                </form>
                <p className="mx_LeveragersIdentity_tip">{_t("leveragers_identity|key_help")}</p>
            </Page>
        );
    }

    // ── Confirmed ──
    if (confirmed) {
        return (
            <Page>
                <div className="mx_LeveragersIdentity_done">
                    <CheckIcon />
                </div>
                <h1>{_t("leveragers_identity|done_title")}</h1>
                <p>{_t("leveragers_identity|done_description")}</p>
                <div className="mx_LeveragersIdentity_actions">
                    <button type="button" className="mx_LeveragersIdentity_button" onClick={() => store.done()}>
                        {inDialog ? _t("action|continue") : _t("leveragers_identity|done_action")}
                    </button>
                </div>
            </Page>
        );
    }

    // ── The keys are right, but the last step did not go through ──
    if (failed) {
        return (
            <Page footer onBack={backToChoice}>
                <div className="mx_LeveragersIdentity_icon">
                    <ShieldIcon />
                </div>
                <h1>{_t("leveragers_identity|failed_title")}</h1>
                <p role="alert">{_t("leveragers_identity|failed_description")}</p>
                <div className="mx_LeveragersIdentity_actions">
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_button"
                        onClick={() => void (canFinish ? finish() : onUseKey())}
                    >
                        {_t("action|try_again")}
                    </button>
                </div>
            </Page>
        );
    }

    // Cancels what is left of the current attempt, and sends a new request
    const retryAction = (
        <div className="mx_LeveragersIdentity_actions">
            <button
                type="button"
                className="mx_LeveragersIdentity_button"
                disabled={sending}
                onClick={() => void sendRequest()}
            >
                {sending ? _t("leveragers_identity|sending") : _t("leveragers_identity|silent_resend")}
            </button>
        </div>
    );

    // ── Symbols to compare ──
    if (request && sas?.sas.emoji) {
        const symbols = (
            <SasEmoji
                className="mx_LeveragersIdentity_emoji"
                emoji={sas.sas.emoji.map((e) => e[0]) as ComponentProps<typeof SasEmoji>["emoji"]}
            />
        );
        // Confirmed here, but nothing from the other device: the symbols stay, to be compared there
        if (late) {
            return (
                <Page footer onBack={cancelRequest}>
                    <p className="mx_LeveragersIdentity_step">{_t("leveragers_identity|step", { n: 2 })}</p>
                    <h1>{_t("leveragers_identity|late_title")}</h1>
                    <p role="alert">{_t("leveragers_identity|late_description")}</p>
                    {symbols}
                    {retryAction}
                </Page>
            );
        }
        return (
            <Page>
                <p className="mx_LeveragersIdentity_step">{_t("leveragers_identity|step", { n: 2 })}</p>
                <h1>{_t("leveragers_identity|sas_title")}</h1>
                <p>{_t("leveragers_identity|sas_description")}</p>
                {symbols}
                <div className="mx_LeveragersIdentity_actions">
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_button"
                        disabled={sasSent}
                        onClick={() => {
                            setSasSentFor(request);
                            sas.confirm().catch((e) => logger.error("Failed to confirm SAS", e));
                        }}
                    >
                        {sasSent ? _t("leveragers_identity|sas_waiting") : _t("leveragers_identity|sas_match")}
                    </button>
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_button mx_LeveragersIdentity_button_ghost"
                        disabled={sasSent}
                        onClick={() => sas.mismatch()}
                    >
                        {_t("leveragers_identity|sas_no_match")}
                    </button>
                </div>
            </Page>
        );
    }

    // ── No answer from the other device, or the request could not be sent ──
    if (silent || (sendFailed && !request)) {
        return (
            <Page onBack={cancelRequest}>
                <div className="mx_LeveragersIdentity_icon">
                    <DevicesIcon />
                </div>
                <h1>{sendFailed ? _t("leveragers_identity|unsent_title") : _t("leveragers_identity|silent_title")}</h1>
                <p role={sendFailed ? "alert" : undefined}>
                    {sendFailed
                        ? _t("leveragers_identity|unsent_description")
                        : _t("leveragers_identity|silent_description")}
                </p>
                <div className="mx_LeveragersIdentity_actions">
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_button"
                        disabled={sending}
                        onClick={() => void sendRequest()}
                    >
                        {sending ? _t("leveragers_identity|sending") : _t("leveragers_identity|silent_resend")}
                    </button>
                    {!!store.keyInfo && (
                        <button type="button" className="mx_LeveragersIdentity_link" onClick={() => void onUseKey()}>
                            {_t("leveragers_identity|use_key")}
                        </button>
                    )}
                </div>
            </Page>
        );
    }

    // ── Waiting for the other device ──
    if (request) {
        return (
            <Page>
                <DevicesArt />
                <p className="mx_LeveragersIdentity_step">{_t("leveragers_identity|step", { n: 1 })}</p>
                <h1>{_t("leveragers_identity|waiting_title")}</h1>
                <p>{_t("leveragers_identity|waiting_description")}</p>
                <p className="mx_LeveragersIdentity_status">
                    <span className="mx_LeveragersIdentity_dot" />
                    {_t("leveragers_identity|waiting_status")}
                </p>
                <div className="mx_LeveragersIdentity_actions">
                    <button
                        type="button"
                        className="mx_LeveragersIdentity_button mx_LeveragersIdentity_button_ghost"
                        onClick={cancelRequest}
                    >
                        {_t("action|cancel")}
                    </button>
                </div>
            </Page>
        );
    }

    // ── Confirmed on both sides, but the other device went to sleep before sending the keys ──
    if (awaitingKeys && keysLate && !canFinish) {
        return (
            <Page footer onBack={cancelRequest}>
                <div className="mx_LeveragersIdentity_icon">
                    <DevicesIcon />
                </div>
                <h1>{_t("leveragers_identity|late_title")}</h1>
                <p role="alert">{_t("leveragers_identity|keys_late_description")}</p>
                {retryAction}
            </Page>
        );
    }

    // ── Choice ──
    if (phase === Phase.Intro && !usingKey && !canFinish && !finishing && !awaitingKeys) {
        const hasDevice = !!store.hasDevicesToVerifyAgainst;
        const hasKey = !!store.keyInfo;
        return (
            <Page footer>
                <div className="mx_LeveragersIdentity_icon">
                    <ShieldIcon />
                </div>
                <h1>{_t("leveragers_identity|intro_title")}</h1>
                <p>
                    {hasDevice
                        ? _t("leveragers_identity|intro_description")
                        : _t("leveragers_identity|alone_description")}
                </p>
                {cancelled && <p className="mx_LeveragersIdentity_notice">{_t("leveragers_identity|cancelled")}</p>}
                <button
                    type="button"
                    className="mx_LeveragersIdentity_option"
                    disabled={!hasDevice || sending}
                    onClick={() => void sendRequest()}
                >
                    <span className="mx_LeveragersIdentity_optionIcon">
                        <DevicesIcon />
                    </span>
                    <span className="mx_LeveragersIdentity_optionText">
                        <b>{_t("leveragers_identity|device_title")}</b>
                        <small>
                            {sending
                                ? _t("leveragers_identity|sending")
                                : hasDevice
                                  ? _t("leveragers_identity|device_description")
                                  : _t("leveragers_identity|device_none")}
                        </small>
                    </span>
                    {hasDevice && (
                        <span className="mx_LeveragersIdentity_optionChevron">
                            <ChevronIcon />
                        </span>
                    )}
                </button>
                {!hasDevice && (
                    <p className="mx_LeveragersIdentity_tip">
                        {hasKey ? _t("leveragers_identity|alone_tip") : _t("leveragers_identity|no_key_contact")}
                    </p>
                )}
                <div className="mx_LeveragersIdentity_actions">
                    {hasKey && (
                        <button
                            type="button"
                            className={hasDevice ? "mx_LeveragersIdentity_link" : "mx_LeveragersIdentity_button"}
                            onClick={() => void onUseKey()}
                        >
                            {_t("leveragers_identity|use_key")}
                        </button>
                    )}
                </div>
            </Page>
        );
    }

    // ── Loading, or keys being restored ──
    return (
        <Page>
            <Spinner />
        </Page>
    );
}
