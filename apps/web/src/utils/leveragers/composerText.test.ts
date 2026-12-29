/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPartCreator } from "../../editor/__mocks__";
import EditorModel from "../../editor/model";
import { DraftSaver, putTextBack, registerComposer } from "./composerText";

const KEY = "mx_cider_state_!room:example.org";
const pc = createPartCreator();

/** What a composer reads when it opens. */
function storedDraft(): any {
    return JSON.parse(localStorage.getItem(KEY)!);
}

afterEach(() => localStorage.clear());

describe("putTextBack", () => {
    it("writes in the composer of that conversation only", () => {
        const models = ["other", KEY].map((key) => {
            const model = new EditorModel([], pc, () => {});
            return {
                model,
                forget: registerComposer({ getKey: () => key, getModel: () => model, getEditor: () => null }),
            };
        });
        putTextBack(KEY, "Hello\nthere", pc);
        expect(models[0].model.isEmpty).toBe(true);
        expect(models[1].model.serializeParts()).toEqual([
            { type: "plain", text: "Hello" },
            { type: "newline", text: "\n" },
            { type: "plain", text: "there" },
        ]);
        expect(localStorage.getItem(KEY)).toBeNull();
        models.forEach(({ forget }) => forget());
    });

    it("keeps the message being replied to in the stored draft", () => {
        localStorage.setItem(KEY, JSON.stringify({ parts: [], replyEventId: "$event" }));
        putTextBack(KEY, "Hello", pc);
        expect(storedDraft()).toEqual({ parts: [{ type: "plain", text: "Hello" }], replyEventId: "$event" });
    });

    it("replaces a draft it cannot read", () => {
        localStorage.setItem(KEY, "{");
        putTextBack(KEY, "Hello", pc);
        expect(storedDraft()).toEqual({ parts: [{ type: "plain", text: "Hello" }] });
    });
});

describe("DraftSaver", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        return () => {
            vi.useRealTimers();
        };
    });

    it("saves at most once a second while typing", () => {
        const save = vi.fn();
        const saver = new DraftSaver(save);
        for (let i = 0; i < 20; i++) {
            saver.saveSoon();
            vi.advanceTimersByTime(100);
        }
        expect(save).toHaveBeenCalledTimes(2);
    });

    it("does not save what is already saved, nor after it was stopped", () => {
        const save = vi.fn();
        const saver = new DraftSaver(save);
        saver.start();
        window.dispatchEvent(new Event("pagehide"));
        expect(save).not.toHaveBeenCalled();

        saver.saveSoon();
        saver.stop();
        window.dispatchEvent(new Event("pagehide"));
        vi.advanceTimersByTime(5000);
        expect(save).not.toHaveBeenCalled();
    });

    it("goes on when the browser refuses to store", () => {
        const saver = new DraftSaver(() => {
            throw new Error("QuotaExceededError");
        });
        saver.saveSoon();
        expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    });
});
