/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, {
    type CSSProperties,
    type JSX,
    type PropsWithChildren,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import classNames from "classnames";
import { type Room } from "matrix-js-sdk/src/matrix";

import MemberAvatar from "../../components/views/avatars/MemberAvatar";
import { _t } from "../../languageHandler";
import { agentAtWorkIn } from "./AgentAtWork";
import { stepLinesOf } from "./StepLines";

const DOTS: Line = { text: "", since: 0 };

/** How long a sentence stays before the next one takes its place: the time to read it. */
const readingTime = (text: string): number => Math.max(2200, 900 + 45 * text.length);

interface Line {
    /** Empty: the three dots, which the first sentence replaces. */
    text: string;
    /** When it came on screen. */
    since: number;
}

/**
 * The sentence on screen, last, after the one that is leaving. A new sentence waits until the current one has been read,
 * and only the latest waits; no sentence at all takes effect at once.
 */
function useReadableLines(text: string | undefined): Line[] {
    // A room that is opened again shows the sentence it had at once, not the dots first.
    const [lines, setLines] = useState<Line[]>(() => (text ? [{ text, since: Date.now() }] : []));
    const current = lines.at(-1);

    useEffect(() => {
        if (text === current?.text) return;
        const show = (): void => setLines(text ? [current ?? DOTS, { text, since: Date.now() }] : []);
        const wait = text && current ? current.since + readingTime(current.text) - Date.now() : 0;
        if (wait <= 0) return show();
        const timer = setTimeout(show, wait);
        return () => clearTimeout(timer);
    }, [text, current]);

    return text ? lines : [];
}

function Dots(): JSX.Element {
    return (
        <span className="mx_StepLineTile_dots" aria-hidden="true">
            <span />
            <span />
            <span />
        </span>
    );
}

const MINUTE_MS = 60_000;

/** After a minute, how long the job has lasted: a step that lasts never looks frozen. */
function Elapsed({ since }: { since: number }): JSX.Element | null {
    const [now, setNow] = useState(() => Date.now());
    const minutes = Math.floor((now - since) / MINUTE_MS);

    useEffect(() => {
        const timer = setTimeout(() => setNow(Date.now()), since + (minutes + 1) * MINUTE_MS - Date.now());
        return () => clearTimeout(timer);
    }, [since, minutes]);

    if (minutes < 1) return null;
    return <span className="mx_StepLineTile_elapsed">{_t("leveragers_agent_steps|minutes", { minutes })}</span>;
}

interface AgentProps {
    room: Room;
    agent?: string;
    /** The agent wrote the last message: its next one joins it, without the avatar. */
    continues: boolean;
}

/** The place of the agent's next message: same avatar, same edges. */
function AgentTile({
    room,
    agent,
    continues,
    className,
    children,
}: PropsWithChildren<AgentProps & { className?: string }>): JSX.Element {
    // The dots and the first sentence are two tiles: on the clock of the page, the avatar and the dots do not start over
    // from one to the other.
    const [clock] = useState(
        () => ({ "--mx-step-line-clock": `${-Math.round(performance.now())}ms` }) as CSSProperties,
    );

    return (
        <li
            className={classNames("mx_StepLineTile", className, { mx_StepLineTile_continues: continues })}
            style={clock}
        >
            {!continues && (
                <div className="mx_StepLineTile_avatar">
                    <MemberAvatar
                        member={agent ? room.getMember(agent) : null}
                        size="30px"
                        resizeMethod="crop"
                        viewUserOnClick={true}
                        aria-live="off"
                    />
                </div>
            )}
            {children}
        </li>
    );
}

/** Leveragers: the agent of the room works and has not said on what yet. `label` is read aloud. */
export function StepLineWaitingTile({ label, ...agent }: AgentProps & { label: string }): JSX.Element {
    return (
        <AgentTile {...agent} className="mx_StepLineTile_waiting">
            <div className="mx_StepLineTile_line" role="img" aria-label={label}>
                <Dots />
            </div>
        </AgentTile>
    );
}

interface Props {
    room: Room;
    /** Asked again with each sentence: a message is not recent for long. */
    agentContinues: () => boolean;
    /** The line came on screen, or its height changed. */
    onShown: () => void;
    onHidden: () => void;
}

/** Leveragers: while the agent of the room works, one sentence about what it is doing, in place of the typing dots. */
export function StepLineTile({ room, agentContinues, onShown, onHidden }: Props): JSX.Element | null {
    const steps = stepLinesOf(room);
    const lines = useReadableLines(useSyncExternalStore(steps.watch, steps.getText));
    const current = lines.at(-1);
    const visible = !!current;

    const line = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!visible) return;
        // A long sentence takes two lines in a narrow window.
        const observer = new ResizeObserver(onShown);
        observer.observe(line.current!);
        return () => {
            observer.disconnect();
            onHidden();
        };
    }, [visible, onShown, onHidden]);

    if (!visible) return null;

    const began = agentAtWorkIn(room).getSince();
    return (
        <AgentTile room={room} agent={steps.getAgent()} continues={agentContinues()}>
            <div className="mx_StepLineTile_line" ref={line}>
                <div className="mx_StepLineTile_sentences" role="status">
                    {lines.map(({ text, since }) => (
                        <span
                            key={since}
                            className={classNames("mx_StepLineTile_sentence", {
                                mx_StepLineTile_sentence_leaving: since !== current.since,
                                mx_StepLineTile_sentence_next: since === current.since && lines.length > 1,
                            })}
                            aria-hidden={since !== current.since || undefined}
                        >
                            {text || <Dots />}
                        </span>
                    ))}
                </div>
                {began !== undefined && <Elapsed key={began} since={began} />}
            </div>
        </AgentTile>
    );
}
