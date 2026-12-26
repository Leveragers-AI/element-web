/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import React, {
    type JSX,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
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

interface Props {
    room: Room;
    /** The bubble came on screen, or its height changed. */
    onShown: () => void;
    onHidden: () => void;
}

/** Leveragers: while the agent of the room works, one sentence about what it is doing, in place of the typing dots. */
export function StepLineTile({ room, onShown, onHidden }: Props): JSX.Element | null {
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
    const agent = steps.getAgent();

    return (
        <li className="mx_WhoIsTypingTile mx_StepLineTile">
            <div className="mx_WhoIsTypingTile_avatars">
                <MemberAvatar
                    member={agent ? room.getMember(agent) : null}
                    size="24px"
                    resizeMethod="crop"
                    viewUserOnClick={true}
                    aria-live="off"
                />
            </div>
            <div className="mx_StepLineTile_space" ref={space}>
                <div className="mx_StepLineTile_bubble" role="status" ref={bubble}>
                    {lines.map((line) =>
                        line === current ? (
                            <span key={line.since} className="mx_StepLineTile_sentence" ref={sentence}>
                                {line.text}
                            </span>
                        ) : (
                            <span
                                key={line.since}
                                className="mx_StepLineTile_sentence mx_StepLineTile_sentence_leaving"
                                aria-hidden="true"
                            >
                                {line.text}
                            </span>
                        ),
                    )}
                    <span className="mx_StepLineTile_dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                    </span>
                </div>
            </div>
        </li>
    );
}
