/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { getReplay, makeFetchTransport } from "@sentry/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startSentry, stopSentry } from "./clientMonitoringSentry";
import { HIDDEN, type Envelope } from "./secretScrub";

// Only the network is replaced. The recorder is the library's own, which records in a real browser only: it gives our
// function the element of each text without saying so in its documentation, and a new version may stop.
vi.mock("@sentry/browser", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    makeFetchTransport: vi.fn<typeof makeFetchTransport>(),
}));

describe("a replay, recorded by the library itself", () => {
    const sent: Envelope[] = [];

    beforeEach(() => {
        // Only the date: the library drops a replay of less than five seconds.
        vi.useFakeTimers({ toFake: ["Date"] });
        // The build writes the version in its place.
        vi.stubGlobal("process", { env: { VERSION: "test" } });
        sent.length = 0;
        vi.mocked(makeFetchTransport).mockReturnValue({
            send: async (envelope) => {
                sent.push(envelope);
                return { statusCode: 200 };
            },
            flush: async () => true,
        });
    });

    afterEach(async () => {
        await stopSentry({ sendLast: false });
        document.body.innerHTML = "";
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    /** The texts of the page, as they left it. */
    async function recorded(): Promise<string> {
        const recordings = sent
            .flatMap(([, items]) => items as unknown as [{ type: string }, Uint8Array<ArrayBuffer>][])
            .filter(([{ type }]) => type === "replay_recording")
            .map(([, payload]) => new Blob([payload.slice(payload.indexOf(10) + 1)]).stream());
        const texts = recordings.map((r) => new Response(r.pipeThrough(new DecompressionStream("deflate"))).text());
        return (await Promise.all(texts)).join("\n");
    }

    it("shows what the person sees, and hides a secret named in the text before it", async () => {
        document.body.innerHTML =
            "<p>Bonjour Camille</p><p><strong>Password:</strong> Soleil2024!x</p><form class='mx_KeyForm'>EsTR</form>";
        startSentry({
            dsn: "https://publickey@sentry.example/1",
            settings: { replay_session_sample_rate: 1, replay_error_sample_rate: 0, traces_sample_rate: 0 },
            user: { id: "@camille:chat.example" },
            server: "chat.example",
            liveSecrets: () => [],
        });
        const added = document.createElement("p");
        added.innerHTML = "Mot de passe du portail : <code>Lune2025!xyz</code>, à changer";
        document.body.append(added);
        vi.setSystemTime(Date.now() + 6000);
        await vi.waitFor(
            async () => {
                await getReplay()!.flush();
                expect(await recorded()).toContain("à changer");
            },
            { timeout: 10_000 },
        );

        const texts = await recorded();
        // Shown, so the library still gives the element: without it, everything would be hidden.
        expect(texts).toContain("Bonjour Camille");
        expect(texts).toContain(HIDDEN);
        expect(texts).not.toMatch(/Soleil2024|Lune2025|EsTR/);
    });
});
