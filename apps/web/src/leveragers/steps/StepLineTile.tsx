/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, {
    type CSSProperties,
    type JSX,
    type PropsWithChildren,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import classNames from "classnames";
import { type Room } from "matrix-js-sdk/src/matrix";

import MemberAvatar from "../../components/views/avatars/MemberAvatar";
import { stepLinesOf } from "./StepLines";

/** How long a sentence stays before the next one takes its place: the time to read it. */
const readingTime = (text: string): number => Math.max(2200, 900 + 45 * text.length);

interface Line {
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
        const show = (): void => setLines(text ? [...(current ? [current] : []), { text, since: Date.now() }] : []);
        const wait = text && current ? current.since + readingTime(current.text) - Date.now() : 0;
        if (wait <= 0) return show();
        const timer = setTimeout(show, wait);
        return () => clearTimeout(timer);
    }, [text, current]);

    return text ? lines : [];
}

/** They keep moving when the sentence does not: a step that lasts never looks frozen. */
function Dots(): JSX.Element {
    // Every set of dots is at the same point of the wave: it goes on from one sentence to the next.
    const [phase] = useState(() => -(performance.now() % 1200));
    return (
        <span
            className="mx_StepLineTile_dots"
            aria-hidden="true"
            style={{ "--mx-step-line-phase": `${phase}ms` } as CSSProperties}
        >
            <span />
            <span />
            <span />
        </span>
    );
}

/** The dots follow the last word, which never leaves them alone on a line. */
function Sentence({ text }: { text: string }): JSX.Element {
    const end = text.lastIndexOf(" ") + 1;
    return (
        <>
            {text.slice(0, end)}
            <span className="mx_StepLineTile_end">
                {text.slice(end)}
                <Dots />
            </span>
        </>
    );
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
    return (
        <li className={classNames("mx_StepLineTile", className, { mx_StepLineTile_continues: continues })}>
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
            <div className="mx_StepLineTile_bubble" role="img" aria-label={label}>
                <Dots />
            </div>
        </AgentTile>
    );
}

interface Props {
    room: Room;
    /** Asked again with each sentence: a message is not recent for long. */
    agentContinues: () => boolean;
    /** The bubble came on screen, or its height changed. */
    onShown: () => void;
    onHidden: () => void;
}

/** Leveragers: while the agent of the room works, one sentence about what it is doing, in place of the typing dots. */
export function StepLineTile({ room, agentContinues, onShown, onHidden }: Props): JSX.Element | null {
    const steps = stepLinesOf(room);
    const lines = useReadableLines(useSyncExternalStore(steps.watch, steps.getText));
    const current = lines.at(-1);
    const visible = !!current;

    const space = useRef<HTMLDivElement>(null);
    const bubble = useRef<HTMLDivElement>(null);
    const sentence = useRef<HTMLSpanElement>(null);

    // The sentence takes its final width at once and only the bubble around it moves: no word changes line on the way.
    const layOut = useCallback((): void => {
        if (!space.current || !bubble.current || !sentence.current) return;
        const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(bubble.current);
        const sides = parseFloat(paddingLeft) + parseFloat(paddingRight);
        sentence.current.style.width = "max-content";
        const natural = Math.ceil(sentence.current.getBoundingClientRect().width);
        const width = Math.min(natural, space.current.clientWidth - sides);
        sentence.current.style.width = `${width}px`;
        const height = sentence.current.offsetHeight + parseFloat(paddingTop) + parseFloat(paddingBottom);
        bubble.current.style.width = `${width + sides}px`;
        bubble.current.style.height = `${height}px`;
    }, []);

    useLayoutEffect(layOut, [layOut, current]);

    useEffect(() => {
        if (!visible) return;
        // Follows the column when it narrows, and the bubble while its height moves.
        const observer = new ResizeObserver(() => {
            layOut();
            onShown();
        });
        observer.observe(space.current!);
        return () => {
            observer.disconnect();
            onHidden();
        };
    }, [visible, layOut, onShown, onHidden]);

    if (!visible) return null;

    return (
        <AgentTile room={room} agent={steps.getAgent()} continues={agentContinues()}>
            <div className="mx_StepLineTile_space" ref={space}>
                <div className="mx_StepLineTile_bubble" role="status" ref={bubble}>
                    {lines.map((line) =>
                        line === current ? (
                            <span key={line.since} className="mx_StepLineTile_sentence" ref={sentence}>
                                <Sentence text={line.text} />
                            </span>
                        ) : (
                            <span
                                key={line.since}
                                className="mx_StepLineTile_sentence mx_StepLineTile_sentence_leaving"
                                aria-hidden="true"
                            >
                                <Sentence text={line.text} />
                            </span>
                        ),
                    )}
                </div>
            </div>
        </AgentTile>
    );
}
