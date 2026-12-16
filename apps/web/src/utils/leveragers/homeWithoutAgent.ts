/*
Copyright 2026 Leveragers.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { useContext, useState } from "react";

import { _t } from "../../languageHandler";
import Modal from "../../Modal";
import InfoDialog from "../../components/views/dialogs/InfoDialog";
import type SpaceStore from "../../stores/spaces/SpaceStore";
import { SDKContext } from "../../contexts/SDKContext";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { UPDATE_INVITED_SPACES, UPDATE_TOP_LEVEL_SPACES } from "../../stores/spaces";
import { useEventEmitter } from "../../hooks/useEventEmitter";

/**
 * In the Leveragers app a person works with agents, and an agent is reached through a space: a room is only ever
 * created inside a space. Someone with no space yet (a person nobody has given an agent to) would otherwise land on
 * Element's Home with buttons to create rooms in which no agent can ever be added. This file holds the texts shown
 * there instead, and the message that replaces the room creation window outside a space.
 */

/** The spaces the user can see in the space panel, joined or invited. */
type SpaceList = Pick<SpaceStore, "spacePanelSpaces" | "invitedSpaces">;

/**
 * Whether the user has no space at all, joined or invited: nobody has given them an agent yet.
 */
export function hasNoSpace(spaceStore: SpaceList): boolean {
    return spaceStore.spacePanelSpaces.length === 0 && spaceStore.invitedSpaces.length === 0;
}

/** Texts of the empty room list, see `RoomListViewSnapshot` in shared-components. */
export interface HomeEmptyState {
    emptyStateTitle: string | undefined;
    emptyStateDescription: string | undefined;
}

/**
 * The empty room list texts. Outside any space (the Home): "no agent yet" for someone with no space, otherwise a
 * pointer to the spaces. Inside a space: Element's own texts (both fields undefined, so a merge clears them).
 */
export function homeEmptyState(spaceStore: SpaceList & Pick<SpaceStore, "activeSpaceRoom">): HomeEmptyState {
    if (spaceStore.activeSpaceRoom) return { emptyStateTitle: undefined, emptyStateDescription: undefined };
    if (hasNoSpace(spaceStore)) {
        return {
            emptyStateTitle: _t("leveragers_home|no_agent_title"),
            emptyStateDescription: _t("leveragers_home|no_agent_description"),
        };
    }
    return {
        emptyStateTitle: _t("leveragers_home|no_rooms_here_title"),
        emptyStateDescription: _t("leveragers_home|agents_in_spaces"),
    };
}

/**
 * Shown instead of the room creation window when something asks for a room outside a space (a link to `#/new`, an
 * entry we have not hidden).
 */
export function showCreateRoomUnavailable(spaceStore: SpaceList = SDKContextClass.instance.spaceStore): void {
    const noSpace = hasNoSpace(spaceStore);
    Modal.createDialog(InfoDialog, {
        title: noSpace ? _t("leveragers_home|no_agent_title") : _t("leveragers_home|rooms_in_spaces_title"),
        description: noSpace ? _t("leveragers_home|no_agent_description") : _t("leveragers_home|agents_in_spaces"),
        hasCloseButton: true,
    });
}

/**
 * React hook: whether the user has no space at all, updated when a space is joined, left, or an invite arrives.
 */
export function useHasNoSpace(): boolean {
    const { spaceStore } = useContext(SDKContext) ?? SDKContextClass.instance;
    const [noSpace, setNoSpace] = useState(() => hasNoSpace(spaceStore));
    const refresh = (): void => setNoSpace(hasNoSpace(spaceStore));
    useEventEmitter(spaceStore, UPDATE_TOP_LEVEL_SPACES, refresh);
    useEventEmitter(spaceStore, UPDATE_INVITED_SPACES, refresh);
    return noSpace;
}
