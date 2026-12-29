/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestClient, mkEvent, mkStubRoom, REPEATABLE_DATE } from "test-utils";

import { ExportType, type IExportOptions } from "./exportUtils";
import JSONExporter from "./JSONExport";

describe("JSONExport", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(REPEATABLE_DATE);
    });

    it("should have an Element-branded destination file name", () => {
        const roomName = "My / Test / Room: Welcome";
        const client = createTestClient();
        const stubOptions: IExportOptions = {
            attachmentsIncluded: false,
            maxSize: 50000000,
        };
        const stubRoom = mkStubRoom("!myroom:example.org", roomName, client);
        const exporter = new JSONExporter(stubRoom, ExportType.Timeline, stubOptions, () => {});

        expect(exporter.destinationFileName).toMatchSnapshot();
    });

    it("exports the text of a secret, without the secret", async () => {
        const client = createTestClient();
        const room = mkStubRoom("!myroom:example.org", "Room", client);
        const options: IExportOptions = { attachmentsIncluded: false, maxSize: 50000000 };
        const exporter = new JSONExporter(room, ExportType.Timeline, options, () => {});
        const text = { msgtype: "m.text", body: "🔑 Demo key" };
        const secret = { v: 1, kind: "secret", title: "Demo key", value: "demo-value", expires_at: 1798550640000 };
        const event = mkEvent({
            event: true,
            type: "m.room.message",
            room: room.roomId,
            user: "@kimi:example.org",
            content: { ...text, "com.leveragers.notice": secret },
        });

        const exported = await exporter["getJSONString"](event);
        expect(exported).toMatchObject({ event_id: event.getId(), content: text });
        expect(JSON.stringify(exported)).not.toContain("demo-value");
    });
});
