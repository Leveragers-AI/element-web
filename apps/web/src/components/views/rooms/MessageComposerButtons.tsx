/*
Copyright 2026 Element Creations Ltd.
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type IEventRelation,
    type MatrixEvent,
    type Room,
    type MatrixClient,
    THREAD_RELATION_TYPE,
    M_POLL_START,
} from "matrix-js-sdk/src/matrix";
import React, { type JSX, type ReactElement, useContext } from "react";
import {
    MicOnIcon,
    PlusIcon,
    PollsIcon,
    StickerIcon,
    TextFormattingIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { useViewModel } from "@element-hq/web-shared-components";

import { _t } from "../../../languageHandler";
import { CollapsibleButton, OverflowMenuContext } from "./CollapsibleButton";
import { type MenuProps } from "../../structures/ContextMenu";
import ErrorDialog from "../dialogs/ErrorDialog";
import { LocationButton } from "../location";
import Modal from "../../../Modal";
import PollCreateDialog from "../elements/PollCreateDialog";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import IconizedContextMenu, {
    IconizedContextMenuOption,
    IconizedContextMenuOptionList,
} from "../context_menus/IconizedContextMenu";
import { EmojiButton } from "./EmojiButton";
import { filterBoolean } from "../../../utils/arrays";
import { useSettingValue } from "../../../hooks/useSettings";
import AccessibleButton, { type ButtonEvent } from "../elements/AccessibleButton";
import { useScopedRoomContext } from "../../../contexts/ScopedRoomContext.tsx";
import { useRoomUploadViewModel } from "../../../viewmodels/room/RoomUploadViewModel.tsx";

interface IProps {
    addEmoji: (emoji: string) => boolean;
    haveRecording: boolean;
    isMenuOpen: boolean;
    isStickerPickerOpen: boolean;
    menuPosition?: MenuProps;
    relation?: IEventRelation;
    /** The event the composer is replying to, if any */
    replyToEvent?: MatrixEvent;
    setStickerPickerOpen: (isStickerPickerOpen: boolean) => void;
    showLocationButton: boolean;
    showPollsButton: boolean;
    showStickersButton: boolean;
    toggleButtonMenu: () => void;
    isRichTextEnabled: boolean;
    onComposerModeClick: () => void;
}

/**
 * Leveragers: the "+" at the start of the message box, as in our iPhone and Android apps. Its menu has all that Element
 * spreads over the bar and a "..." menu; only the voice message stays in the bar (VoiceMessageButton).
 */
const MessageComposerButtons: React.FC<IProps> = (props: IProps) => {
    const matrixClient = useContext(MatrixClientContext);
    const roomUploadVM = useRoomUploadViewModel();
    const roomUploadSnapshot = useViewModel(roomUploadVM);
    const { room } = useScopedRoomContext("room");

    const isWysiwygLabEnabled = useSettingValue("feature_wysiwyg_composer");

    if (!matrixClient || !room || props.haveRecording) {
        return null;
    }

    const options = filterBoolean([
        // This a textual list of buttons, so we can't use the UploadButton here.
        ...roomUploadSnapshot.options.map(({ type, icon: Icon, label }) => (
            <IconizedContextMenuOption
                onClick={() => {
                    props.toggleButtonMenu();
                    roomUploadVM.onUploadOptionSelected(type);
                }}
                icon={Icon && <Icon />}
                label={label}
                key={type}
            />
        )),
        isWysiwygLabEnabled ? (
            <ComposerModeButton
                key="composerModeButton"
                isRichTextEnabled={props.isRichTextEnabled}
                onClick={props.onComposerModeClick}
            />
        ) : (
            emojiButton(props)
        ),
        showStickersButton(props),
        props.showPollsButton ? pollButton(room, props.relation) : null,
        showLocationButton(props, room, matrixClient),
    ]);

    return (
        <div className="mx_MessageComposer_add" data-beside-text>
            <AccessibleButton
                className="mx_MessageComposer_button"
                onClick={props.toggleButtonMenu}
                title={_t("action|add")}
                aria-haspopup="menu"
                aria-expanded={props.isMenuOpen}
            >
                <PlusIcon />
            </AccessibleButton>
            {props.isMenuOpen && (
                <IconizedContextMenu
                    onFinished={props.toggleButtonMenu}
                    {...props.menuPosition}
                    wrapperClassName="mx_MessageComposer_Menu"
                    compact={true}
                >
                    <OverflowMenuContext.Provider value={props.toggleButtonMenu}>
                        <IconizedContextMenuOptionList>{options}</IconizedContextMenuOptionList>
                    </OverflowMenuContext.Provider>
                </IconizedContextMenu>
            )}
        </div>
    );
};

/** Leveragers: always in the bar, also with a text, talking to agents is the main use. */
export function VoiceMessageButton({ onClick }: { onClick: () => void }): JSX.Element {
    return (
        <AccessibleButton
            className="mx_MessageComposer_button"
            // It takes the place of the send button that goes: the second click of a double click is not for it
            onClick={(ev) => {
                if ((ev as React.MouseEvent).detail > 1) return;
                onClick();
            }}
            title={_t("composer|voice_message_button")}
        >
            <MicOnIcon />
        </AccessibleButton>
    );
}

function emojiButton(props: IProps): ReactElement {
    return (
        <EmojiButton
            key="emoji_button"
            addEmoji={props.addEmoji}
            menuPosition={props.menuPosition}
            className="mx_MessageComposer_button"
        />
    );
}

function showStickersButton(props: IProps): ReactElement | null {
    return props.showStickersButton ? (
        <CollapsibleButton
            id="stickersButton"
            key="controls_stickers"
            className="mx_MessageComposer_button"
            onClick={() => props.setStickerPickerOpen(!props.isStickerPickerOpen)}
            title={props.isStickerPickerOpen ? _t("composer|close_sticker_picker") : _t("common|sticker")}
        >
            <StickerIcon />
        </CollapsibleButton>
    ) : null;
}

function pollButton(room: Room, relation?: IEventRelation): ReactElement {
    return <PollButton key="polls" room={room} relation={relation} />;
}

interface IPollButtonProps {
    room: Room;
    relation?: IEventRelation;
}

class PollButton extends React.PureComponent<IPollButtonProps> {
    public static contextType = OverflowMenuContext;
    declare public context: React.ContextType<typeof OverflowMenuContext>;

    private onCreateClick = (): void => {
        this.context?.(); // close overflow menu
        const canSend = this.props.room.currentState.maySendEvent(
            M_POLL_START.name,
            MatrixClientPeg.safeGet().getSafeUserId(),
        );
        if (!canSend) {
            Modal.createDialog(ErrorDialog, {
                title: _t("composer|poll_button_no_perms_title"),
                description: _t("composer|poll_button_no_perms_description"),
            });
        } else {
            const threadId =
                this.props.relation?.rel_type === THREAD_RELATION_TYPE.name ? this.props.relation.event_id : undefined;

            Modal.createDialog(
                PollCreateDialog,
                {
                    room: this.props.room,
                    threadId,
                },
                "mx_CompoundDialog",
                false, // isPriorityModal
                true, // isStaticModal
            );
        }
    };

    public render(): React.ReactNode {
        // do not allow sending polls within threads at this time
        if (this.props.relation?.rel_type === THREAD_RELATION_TYPE.name) return null;

        return (
            <CollapsibleButton
                className="mx_MessageComposer_button"
                onClick={this.onCreateClick}
                title={_t("composer|poll_button")}
            >
                <PollsIcon />
            </CollapsibleButton>
        );
    }
}

function showLocationButton(props: IProps, room: Room, matrixClient: MatrixClient): ReactElement | null {
    const sender = room.getMember(matrixClient.getSafeUserId());

    return props.showLocationButton && sender ? (
        <LocationButton
            key="location"
            roomId={room.roomId}
            relation={props.relation}
            replyToEvent={props.replyToEvent}
            sender={sender}
            menuPosition={props.menuPosition}
        />
    ) : null;
}

interface WysiwygToggleButtonProps {
    isRichTextEnabled: boolean;
    onClick: (ev: ButtonEvent) => void;
}

function ComposerModeButton({ isRichTextEnabled, onClick }: WysiwygToggleButtonProps): JSX.Element {
    const title = isRichTextEnabled ? _t("composer|mode_plain") : _t("composer|mode_rich_text");

    return (
        <CollapsibleButton className="mx_MessageComposer_button" onClick={onClick} title={title}>
            <TextFormattingIcon />
        </CollapsibleButton>
    );
}
export default MessageComposerButtons;
