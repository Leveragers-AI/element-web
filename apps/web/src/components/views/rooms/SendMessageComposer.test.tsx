/*
Copyright 2024 New Vector Ltd.
Copyright 2020 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { act, fireEvent, render, waitFor } from "test-utils-rtl";
import { type MatrixClient, MsgType, THREAD_RELATION_TYPE } from "matrix-js-sdk/src/matrix";
import userEvent from "@testing-library/user-event";
import { createTestClient, mkEvent, mkStubRoom, stubClient, mockPlatformPeg, tearDownAfterTest } from "test-utils";
import { addTextToComposer } from "./__mocks__/composer.ts";

import SendMessageComposer, { createMessageContent, isQuickReaction } from "./SendMessageComposer";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import { type RoomContextType, TimelineRenderingType, MainSplitContentType } from "../../../contexts/RoomContext";
import EditorModel from "../../../editor/model";
import { createPartCreator } from "../../../editor/__mocks__";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import DocumentOffset from "../../../editor/offset";
import { Layout } from "../../../settings/enums/Layout";
import { doMaybeLocalRoomAction } from "../../../utils/local-room";
import { ScopedRoomContextProvider } from "../../../contexts/ScopedRoomContext.tsx";
import { SDKContextClass } from "../../../contexts/SDKContextClass";
import { RoomUploadContextProvider, useRoomUploadViewModel } from "../../../viewmodels/room/RoomUploadViewModel.tsx";
import ContentMessages, { type ComposerDraft } from "../../../ContentMessages";
import { MessageComposerUrlPreviewViewModel } from "../../../viewmodels/composer/MessageComposerUrlPreviewViewModel.ts";
import { SDKContext } from "../../../contexts/SDKContext.ts";
import { UrlPreviewApi } from "../../../modules/UrlPreviewApi.ts";
import { attachUrlPreviews } from "../../../utils/messages";

vi.mock("../../../utils/local-room", () => ({
    doMaybeLocalRoomAction: vi.fn(),
}));

// Wrapped rather than replaced: every other test relies on the real attach behaviour, only the
// cancellation test below overrides it.
vi.mock("../../../utils/messages", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../../utils/messages")>();
    return { ...actual, attachUrlPreviews: vi.fn(actual.attachUrlPreviews) };
});

describe("<SendMessageComposer/>", () => {
    const defaultRoomContext: RoomContextType = {
        roomViewStore: SDKContextClass.instance.roomViewStore,
        roomLoading: true,
        peekAndSummaryLoading: false,
        shouldPeek: true,
        membersLoaded: false,
        numUnreadMessages: 0,
        canPeek: false,
        showApps: false,
        isPeeking: false,
        showRightPanel: true,
        joining: false,
        atEndOfLiveTimeline: true,
        showTopUnreadMessagesBar: false,
        statusBarVisible: false,
        canReact: false,
        canSendMessages: false,
        layout: Layout.Group,
        lowBandwidth: false,
        alwaysShowTimestamps: false,
        showTwelveHourTimestamps: false,
        userTimezone: undefined,
        readMarkerInViewThresholdMs: 3000,
        readMarkerOutOfViewThresholdMs: 30000,
        showHiddenEvents: false,
        showReadReceipts: true,
        showRedactions: true,
        showJoinLeaves: true,
        showAvatarChanges: true,
        showDisplaynameChanges: true,
        showUrlPreview: false,
        matrixClientIsReady: false,
        timelineRenderingType: TimelineRenderingType.Room,
        mainSplitContentType: MainSplitContentType.Timeline,
        liveTimeline: undefined,
        canSelfRedact: false,
        resizing: false,
        narrow: false,
        promptAskToJoin: false,
        isRoomEncrypted: false,
    };
    describe("createMessageContent", () => {
        it("sends plaintext messages correctly", async () => {
            const model = new EditorModel([], createPartCreator());
            const documentOffset = new DocumentOffset(11, true);
            await model.update("hello world", "insertText", documentOffset);

            const content = createMessageContent("@alice:test", model, undefined, undefined);

            expect(content).toEqual({
                "body": "hello world",
                "msgtype": "m.text",
                "m.mentions": {},
            });
        });

        it("sends markdown messages correctly", async () => {
            const model = new EditorModel([], createPartCreator());
            const documentOffset = new DocumentOffset(13, true);
            await model.update("hello *world*", "insertText", documentOffset);

            const content = createMessageContent("@alice:test", model, undefined, undefined);

            expect(content).toEqual({
                "body": "hello *world*",
                "msgtype": "m.text",
                "format": "org.matrix.custom.html",
                "formatted_body": "hello <em>world</em>",
                "m.mentions": {},
            });
        });

        it("strips /me from messages and marks them as m.emote accordingly", async () => {
            const model = new EditorModel([], createPartCreator());
            const documentOffset = new DocumentOffset(22, true);
            await model.update("/me blinks __quickly__", "insertText", documentOffset);

            const content = createMessageContent("@alice:test", model, undefined, undefined);

            expect(content).toEqual({
                "body": "blinks __quickly__",
                "msgtype": "m.emote",
                "format": "org.matrix.custom.html",
                "formatted_body": "blinks <strong>quickly</strong>",
                "m.mentions": {},
            });
        });

        it("allows emoting with non-text parts", async () => {
            const model = new EditorModel([], createPartCreator());
            const documentOffset = new DocumentOffset(16, true);
            await model.update("/me ✨sparkles✨", "insertText", documentOffset);
            expect(model.parts.length).toEqual(4); // Emoji count as non-text

            const content = createMessageContent("@alice:test", model, undefined, undefined);

            expect(content).toEqual({
                "body": "✨sparkles✨",
                "msgtype": "m.emote",
                "m.mentions": {},
            });
        });

        it("allows sending double-slash escaped slash commands correctly", async () => {
            const model = new EditorModel([], createPartCreator());
            const documentOffset = new DocumentOffset(32, true);

            await model.update("//dev/null is my favourite place", "insertText", documentOffset);

            const content = createMessageContent("@alice:test", model, undefined, undefined);

            expect(content).toEqual({
                "body": "/dev/null is my favourite place",
                "msgtype": "m.text",
                "m.mentions": {},
            });
        });
    });

    describe("functions correctly mounted", () => {
        const mockClient = createTestClient();
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue(mockClient);
        const mockRoom = mkStubRoom("myfakeroom", "myfakeroom", mockClient) as any;
        const mockEvent = mkEvent({
            type: "m.room.message",
            room: "myfakeroom",
            user: "myfakeuser",
            content: { msgtype: "m.text", body: "Replying to this" },
            event: true,
        });
        mockRoom.findEventById = vi.fn((eventId) => {
            return eventId === mockEvent.getId() ? mockEvent : null;
        });

        const spyDispatcher = vi.spyOn(defaultDispatcher, "dispatch");

        beforeEach(() => {
            localStorage.clear();
            // Note: unlike Jest, Vitest's mockReset() on a spy restores call-through to the
            // original implementation rather than stubbing it out, so re-apply a no-op
            // implementation to avoid a stray real dispatch crashing the test worker later.
            spyDispatcher.mockReset().mockImplementation(() => {});
        });

        const urlPreviewVm = new MessageComposerUrlPreviewViewModel({
            client: mockClient,
            visible: false,
            showTooltips: false,
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });
        afterAll(() => urlPreviewVm.dispose());
        const defaultProps = {
            room: mockRoom,
            toggleStickerPickerOpen: vi.fn(),
        };
        const getRawComponent = (props = {}, roomContext = defaultRoomContext, client = mockClient) => (
            <MatrixClientContext.Provider value={client}>
                <ScopedRoomContextProvider room={mockRoom} {...roomContext}>
                    <RoomUploadContextProvider>
                        <SendMessageComposer {...defaultProps} {...props} urlPreviewVm={urlPreviewVm} />
                    </RoomUploadContextProvider>
                </ScopedRoomContextProvider>
            </MatrixClientContext.Provider>
        );
        const getComponent = (props = {}, roomContext = defaultRoomContext, client = mockClient) => {
            return render(getRawComponent(props, roomContext, client), {
                wrapper: ({ children }) => (
                    <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
                ),
            });
        };

        it("renders text and placeholder correctly", () => {
            const { container } = getComponent({ placeholder: "placeholder string" });

            expect(container.querySelectorAll('[aria-label="placeholder string"]')).toHaveLength(1);

            addTextToComposer(container, "Test Text");

            expect(container.textContent).toBe("Test Text");
        });

        it("correctly persists state to and from localStorage", () => {
            const props = { replyToEvent: mockEvent };
            let { container, unmount } = getComponent(props);

            addTextToComposer(container, "Test Text");

            const key = "mx_cider_state_myfakeroom";

            expect(container.textContent).toBe("Test Text");
            expect(localStorage.getItem(key)).toBeNull();

            // ensure the right state was persisted to localStorage
            unmount();
            expect(JSON.parse(localStorage.getItem(key)!)).toStrictEqual({
                parts: [{ type: "plain", text: "Test Text" }],
                replyEventId: mockEvent.getId(),
            });

            // ensure the correct model is re-loaded
            ({ container, unmount } = getComponent(props));
            expect(container.textContent).toBe("Test Text");
            expect(spyDispatcher).toHaveBeenCalledWith({
                action: "reply_to_event",
                event: mockEvent,
                context: TimelineRenderingType.Room,
            });

            // now try with localStorage wiped out
            unmount();
            localStorage.removeItem(key);
            ({ container } = getComponent(props));
            expect(container.textContent).toBe("");
        });

        it("restores the draft when replaced by another composer for the same room in the same render", () => {
            const { container, rerender, unmount } = render(<div key="rightPanel">{getRawComponent()}</div>, {
                wrapper: ({ children }) => (
                    <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
                ),
            });
            addTextToComposer(container, "Notes from call");

            rerender(<div key="main">{getRawComponent()}</div>);
            expect(container.textContent).toBe("Notes from call");

            // the replacement composer should persist the draft again when it unmounts
            unmount();
            expect(JSON.parse(localStorage.getItem("mx_cider_state_myfakeroom")!)).toStrictEqual({
                parts: [{ type: "plain", text: "Notes from call" }],
            });
        });

        describe("a page that goes away without warning", () => {
            const key = "mx_cider_state_myfakeroom";
            const stored = () => JSON.parse(localStorage.getItem(key) ?? "{}").parts?.[0]?.text;

            beforeEach(() => {
                vi.useFakeTimers();
                return () => {
                    vi.useRealTimers();
                    sessionStorage.clear();
                };
            });

            it("saves the draft while it is being typed", () => {
                const { container } = getComponent();
                addTextToComposer(container, "Hello");
                vi.advanceTimersByTime(1000);
                expect(stored()).toBe("Hello");
            });

            it.each([
                ["the page is hidden", () => document.dispatchEvent(new Event("visibilitychange"))],
                ["the page is closed", () => window.dispatchEvent(new Event("pagehide"))],
            ])("saves the draft as soon as %s", (_, leave) => {
                const { container } = getComponent();
                addTextToComposer(container, "Hello");
                expect(stored()).toBeUndefined();
                leave();
                expect(stored()).toBe("Hello");
            });

            it("does not bring back a message that was sent", () => {
                const { container } = getComponent();
                addTextToComposer(container, "Hello");
                fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });
                expect(container.textContent).toBe("");
                vi.advanceTimersByTime(5000);
                document.dispatchEvent(new Event("visibilitychange"));
                expect(localStorage.getItem(key)).toBeNull();
            });

            it("saves the message being replied to, and forgets it when the reply is dropped", () => {
                const { rerender } = getComponent();
                rerender(getRawComponent({ replyToEvent: mockEvent }));
                vi.advanceTimersByTime(1000);
                expect(JSON.parse(localStorage.getItem(key)!).replyEventId).toBe(mockEvent.getId());
                rerender(getRawComponent());
                vi.advanceTimersByTime(1000);
                expect(localStorage.getItem(key)).toBeNull();
            });
        });

        it("persists state correctly without replyToEvent onbeforeunload", () => {
            const { container } = getComponent();

            addTextToComposer(container, "Hello World");

            const key = "mx_cider_state_myfakeroom";

            expect(container.textContent).toBe("Hello World");
            expect(localStorage.getItem(key)).toBeNull();

            // ensure the right state was persisted to localStorage
            window.dispatchEvent(new Event("beforeunload"));
            expect(JSON.parse(localStorage.getItem(key)!)).toStrictEqual({
                parts: [{ type: "plain", text: "Hello World" }],
            });
        });

        it("persists to session history upon sending", async () => {
            mockPlatformPeg({ overrideBrowserShortcuts: vi.fn().mockReturnValue(false) });

            const { container } = getComponent({ replyToEvent: mockEvent });

            addTextToComposer(container, "This is a message");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            await waitFor(() => {
                expect(spyDispatcher).toHaveBeenCalledWith({
                    action: "reply_to_event",
                    event: null,
                    context: TimelineRenderingType.Room,
                });
            });

            expect(container.textContent).toBe("");
            const str = sessionStorage.getItem(`mx_cider_history_${mockRoom.roomId}[0]`)!;
            expect(JSON.parse(str)).toStrictEqual({
                parts: [{ type: "plain", text: "This is a message" }],
                replyEventId: mockEvent.getId(),
            });
        });

        it("correctly sends a message", async () => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                    return fn(roomId);
                },
            );

            mockPlatformPeg({ overrideBrowserShortcuts: vi.fn().mockReturnValue(false) });
            const { container } = getComponent();

            addTextToComposer(container, "test message");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            // sending awaits attachUrlPreviews, so the message goes out a tick after the keypress
            await waitFor(() =>
                expect(mockClient.sendMessage).toHaveBeenCalledWith("myfakeroom", null, {
                    "body": "test message",
                    "msgtype": MsgType.Text,
                    "m.mentions": {},
                }),
            );
        });

        // Attaching the previews can take a while in an encrypted room, and the user may cancel the
        // pending message in the meantime; the message must then not be sent after all.
        it("does not send the message when attaching the previews reports a cancellation", async () => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                    return fn(roomId);
                },
            );
            vi.mocked(attachUrlPreviews).mockResolvedValueOnce(true);

            const { container } = getComponent();

            addTextToComposer(container, "cancelled message");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            await waitFor(() => expect(attachUrlPreviews).toHaveBeenCalled());
            // The client mock is shared across the suite, so look for this message specifically
            // rather than asserting that nothing at all was sent.
            expect(mockClient.sendMessage).not.toHaveBeenCalledWith(
                "myfakeroom",
                null,
                expect.objectContaining({ body: "cancelled message" }),
            );
        });

        it("correctly sends a reply using a slash command", async () => {
            stubClient();
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                    return fn(roomId);
                },
            );

            const replyToEvent = mkEvent({
                type: "m.room.message",
                user: "@bob:test",
                room: "!abc:test",
                content: { "m.mentions": {} },
                event: true,
            });

            mockPlatformPeg({ overrideBrowserShortcuts: vi.fn().mockReturnValue(false) });
            const { container } = getComponent({ replyToEvent });

            addTextToComposer(container, "/tableflip");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            await waitFor(() =>
                expect(mockClient.sendMessage).toHaveBeenCalledWith("myfakeroom", null, {
                    "body": "(╯°□°）╯︵ ┻━┻",
                    "msgtype": MsgType.Text,
                    "m.mentions": {
                        user_ids: ["@bob:test"],
                    },
                    "m.relates_to": {
                        "m.in_reply_to": {
                            event_id: replyToEvent.getId(),
                        },
                    },
                }),
            );
        });

        it("shows chat effects on message sending", async () => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                    return fn(roomId);
                },
            );

            mockPlatformPeg({ overrideBrowserShortcuts: vi.fn().mockReturnValue(false) });
            const { container } = getComponent();

            addTextToComposer(container, "🎉");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            await waitFor(() =>
                expect(mockClient.sendMessage).toHaveBeenCalledWith("myfakeroom", null, {
                    "body": "🎉",
                    "msgtype": MsgType.Text,
                    "m.mentions": {},
                }),
            );

            await waitFor(() =>
                expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({ action: `effects.confetti` }),
            );
        });

        it("not to send chat effects on message sending for threads", async () => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T,>(roomId: string, fn: (actualRoomId: string) => Promise<T>, _client?: MatrixClient) => {
                    return fn(roomId);
                },
            );

            mockPlatformPeg({ overrideBrowserShortcuts: vi.fn().mockReturnValue(false) });
            const { container } = getComponent({
                relation: {
                    rel_type: "m.thread",
                    event_id: "$yolo",
                    is_falling_back: true,
                },
            });

            addTextToComposer(container, "🎉");
            fireEvent.keyDown(container.querySelector(".mx_SendMessageComposer")!, { key: "Enter" });

            await waitFor(() =>
                expect(mockClient.sendMessage).toHaveBeenCalledWith("myfakeroom", "$yolo", {
                    "body": "🎉",
                    "msgtype": MsgType.Text,
                    "m.mentions": {},
                    "m.relates_to": {
                        event_id: "$yolo",
                        is_falling_back: true,
                        rel_type: "m.thread",
                    },
                }),
            );

            expect(defaultDispatcher.dispatch).not.toHaveBeenCalledWith({ action: `effects.confetti` });
        });

        describe("text offered to a file sent from the composer", () => {
            const sendContentList = vi.spyOn(ContentMessages.sharedInstance(), "sendContentListToRoom");
            const wrapper = ({ children }: { children: React.ReactNode }) => (
                <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
            );
            const paste = (textbox: Element, text: string, files: File[] = []) =>
                act(() => {
                    fireEvent.paste(textbox, {
                        clipboardData: {
                            types: files.length ? ["Files"] : [],
                            files,
                            getData: (type: string) => (type === "text/plain" ? text : undefined),
                        },
                    });
                });
            // Pasting a file is one of the ways to send one: it hands the composer's text to the upload.
            const pasteFile = (textbox: Element): ComposerDraft | undefined => {
                paste(textbox, "", [new File(["a"], "a.txt", { type: "text/plain" })]);
                return sendContentList.mock.lastCall?.[6];
            };
            const textbox = (container: HTMLElement) => container.querySelector('[role="textbox"]')!;

            beforeEach(() => {
                sessionStorage.clear();
                sendContentList.mockReset().mockResolvedValue(undefined);
            });

            const lines = (container: HTMLElement) =>
                [...container.querySelectorAll('[role="textbox"] > div')].map((line) => line.textContent);

            it("gives its text, empties itself, and puts the text back if the file is not sent", () => {
                const { container } = getComponent();
                addTextToComposer(container, "Summarise this");
                window.dispatchEvent(new Event("beforeunload")); // the draft is now stored

                const draft = pasteFile(textbox(container))!;
                expect(draft.getText()).toBe("Summarise this");

                const putBack = draft.getPutBack();
                act(() => draft.clear());
                expect(container.textContent).toBe("");
                expect(localStorage.getItem("mx_cider_state_myfakeroom")).toBeNull();
                expect(JSON.parse(sessionStorage.getItem("mx_cider_history_myfakeroom[0]")!)).toStrictEqual({
                    parts: [{ type: "plain", text: "Summarise this" }],
                });

                act(() => putBack("Summarise this 👍\npage by page"));
                expect(lines(container)).toEqual(["Summarise this 👍", "page by page"]);
            });

            it("leaves the caret after the text when the dialog gives focus back", async () => {
                const { container } = getComponent();
                const editor = textbox(container) as HTMLElement;
                const putBack = pasteFile(editor)!.getPutBack();
                const dialogButton = document.body.appendChild(document.createElement("button"));
                dialogButton.focus();
                act(() => putBack("Summarise this"));

                // As a browser does when a script focuses the field.
                editor.focus();
                document.getSelection()!.collapse(editor, 0);
                await waitFor(() => expect(document.getSelection()!.anchorOffset).toBe("Summarise this".length));
                dialogButton.remove();
            });

            it("puts the text back above what was typed since", () => {
                const { container } = getComponent();
                addTextToComposer(container, "First");
                const draft = pasteFile(textbox(container))!;
                const putBack = draft.getPutBack();
                act(() => draft.clear());
                addTextToComposer(container, "Second");

                act(() => putBack("First"));
                expect(lines(container)).toEqual(["First", "Second"]);
            });

            it("keeps the text for a conversation the user has left", () => {
                const { container, unmount } = getComponent();
                addTextToComposer(container, "First");
                const draft = pasteFile(textbox(container))!;
                const putBack = draft.getPutBack();
                act(() => draft.clear());
                unmount();

                putBack("First");
                const reopened = getComponent();
                expect(reopened.container.textContent).toBe("First");

                // Left with something else written: both are there on the way back.
                reopened.unmount();
                putBack("Before");
                expect(lines(getComponent().container)).toEqual(["Before", "First"]);
            });

            it.each([
                [
                    "a mention",
                    [
                        { type: "user-pill", text: "Paul", resourceId: "@paul:server" },
                        { type: "plain", text: " can you check?" },
                    ],
                ],
                ["a slash command", [{ type: "plain", text: "/shrug ok" }]],
            ])("keeps %s in the composer", (_, parts) => {
                localStorage.setItem("mx_cider_state_myfakeroom", JSON.stringify({ parts }));
                const { container } = getComponent();
                expect(container.textContent).not.toBe("");

                expect(pasteFile(textbox(container))!.getText()).toBe("");
            });

            it("gives the text of the thread composer to a file sent from the thread", () => {
                const { container } = render(
                    <>
                        {getRawComponent()}
                        {getRawComponent(
                            { relation: { rel_type: THREAD_RELATION_TYPE.name, event_id: "$thread" } },
                            { ...defaultRoomContext, timelineRenderingType: TimelineRenderingType.Thread },
                        )}
                    </>,
                    { wrapper },
                );
                const [main, thread] = container.querySelectorAll('[role="textbox"]');
                paste(main, "In the room");
                paste(thread, "In the thread");

                const draft = pasteFile(thread);
                expect(sendContentList.mock.lastCall![5]).toBe(TimelineRenderingType.Thread);
                expect(draft!.getText()).toBe("In the thread");
            });

            it("forgets its text when it goes away, but not the text of a composer still there", async () => {
                let uploadVm!: ReturnType<typeof useRoomUploadViewModel>;
                const Probe = (): null => {
                    uploadVm = useRoomUploadViewModel();
                    return null;
                };
                const tree = (keys: string[]) => (
                    <MatrixClientContext.Provider value={mockClient}>
                        <ScopedRoomContextProvider room={mockRoom} {...defaultRoomContext}>
                            <RoomUploadContextProvider>
                                <Probe />
                                {keys.map((key) => (
                                    <SendMessageComposer key={key} {...defaultProps} urlPreviewVm={urlPreviewVm} />
                                ))}
                            </RoomUploadContextProvider>
                        </ScopedRoomContextProvider>
                    </MatrixClientContext.Provider>
                );
                const file = new File(["a"], "a.txt", { type: "text/plain" });
                const { container, rerender } = render(tree(["old", "new"]), { wrapper });

                rerender(tree(["new"]));
                addTextToComposer(container, "Still here");
                await uploadVm.initiateViaInputFiles([file]);
                expect(sendContentList.mock.lastCall![6]!.getText()).toBe("Still here");

                rerender(tree([]));
                await uploadVm.initiateViaInputFiles([file]);
                expect(sendContentList.mock.lastCall![6]).toBeUndefined();
            });
        });
    });

    describe("isQuickReaction", () => {
        it("correctly detects quick reaction", async () => {
            const model = new EditorModel([], createPartCreator());
            await model.update("+😊", "insertText", new DocumentOffset(3, true));

            const isReaction = isQuickReaction(model);

            expect(isReaction).toBeTruthy();
        });

        it("correctly detects quick reaction with space", async () => {
            const model = new EditorModel([], createPartCreator());
            await model.update("+ 😊", "insertText", new DocumentOffset(4, true));

            const isReaction = isQuickReaction(model);

            expect(isReaction).toBeTruthy();
        });

        it("correctly rejects quick reaction with extra text", async () => {
            const model = new EditorModel([], createPartCreator());
            const model2 = new EditorModel([], createPartCreator());
            const model3 = new EditorModel([], createPartCreator());
            const model4 = new EditorModel([], createPartCreator());
            await model.update("+😊hello", "insertText", new DocumentOffset(8, true));
            await model2.update(" +😊", "insertText", new DocumentOffset(4, true));
            await model3.update("+ 😊😊", "insertText", new DocumentOffset(6, true));
            await model4.update("+smiley", "insertText", new DocumentOffset(7, true));

            expect(isQuickReaction(model)).toBeFalsy();
            expect(isQuickReaction(model2)).toBeFalsy();
            expect(isQuickReaction(model3)).toBeFalsy();
            expect(isQuickReaction(model4)).toBeFalsy();
        });
    });

    it("should call prepareToEncrypt when the user is typing", async () => {
        const cli = stubClient();
        const urlPreviewVm = new MessageComposerUrlPreviewViewModel({
            client: cli,
            visible: false,
            showTooltips: false,
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });
        tearDownAfterTest(urlPreviewVm);

        cli.isRoomEncrypted = vi.fn().mockReturnValue(true);
        const room = mkStubRoom("!roomId:server", "Room", cli);

        expect(cli.getCrypto()!.prepareToEncrypt).not.toHaveBeenCalled();

        const { container } = render(
            <MatrixClientContext.Provider value={cli}>
                <ScopedRoomContextProvider {...({ room } as unknown as RoomContextType)}>
                    <RoomUploadContextProvider>
                        <SendMessageComposer
                            room={room}
                            toggleStickerPickerOpen={vi.fn()}
                            urlPreviewVm={urlPreviewVm}
                        />
                    </RoomUploadContextProvider>
                </ScopedRoomContextProvider>
            </MatrixClientContext.Provider>,
            {
                wrapper: ({ children }) => (
                    <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
                ),
            },
        );

        const composer = container.querySelector<HTMLDivElement>(".mx_BasicMessageComposer_input")!;

        // Does not trigger on keydown as that'll cause false negatives for global shortcuts
        await userEvent.type(composer, "[ControlLeft>][KeyK][/ControlLeft]");
        expect(cli.getCrypto()!.prepareToEncrypt).not.toHaveBeenCalled();

        await userEvent.type(composer, "Hello");
        expect(cli.getCrypto()!.prepareToEncrypt).toHaveBeenCalled();
    });
});
