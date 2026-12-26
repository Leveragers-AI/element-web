/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { mkEvent } from "test-utils";

import shouldHideEvent from "./shouldHideEvent";

const MEGOLM = { algorithm: "m.megolm.v1.aes-sha2" };

describe("shouldHideEvent, encryption of a room", () => {
    const encryption = (content: object, prev_content?: object) =>
        mkEvent({
            event: true,
            type: "m.room.encryption",
            room: "!room:server.org",
            user: "@alice:server.org",
            skey: "",
            content: content as any,
            prev_content: prev_content as any,
        });

    it("hides encryption being turned on", () => {
        expect(shouldHideEvent(encryption(MEGOLM))).toBe(true);
    });

    it("still shows a change, an attempt to turn it off and an unknown algorithm", () => {
        expect(shouldHideEvent(encryption({ ...MEGOLM, rotation_period_msgs: 1 }, MEGOLM))).toBe(false);
        expect(shouldHideEvent(encryption({}, MEGOLM))).toBe(false);
        expect(shouldHideEvent(encryption({ algorithm: "unknown" }))).toBe(false);
    });
});
