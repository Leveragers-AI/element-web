/*
Copyright 2024 New Vector Ltd.
Copyright 2020 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { KnownMembership, type Room, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { type Phase, SetupEncryptionStore } from "../../../stores/SetupEncryptionStore";
import { IdentityConfirm } from "../../views/leveragers/IdentityConfirm";

interface IProps {
    onFinished: () => void;

    /**
     * True if the user has any encrypted rooms.
     */
    anyEncryptedRooms?: boolean;
}

interface IState {
    phase?: Phase;
}

/**
 * Prompts the user to verify their device when they first log in.
 */
export default class CompleteSecurity extends React.Component<IProps, IState> {
    public constructor(props: IProps) {
        super(props);
        const store = SetupEncryptionStore.sharedInstance();
        store.start();
        this.state = { phase: store.phase };
    }

    public componentDidMount(): void {
        const store = SetupEncryptionStore.sharedInstance();
        store.on("update", this.onStoreUpdate);
    }

    private onStoreUpdate = (): void => {
        const store = SetupEncryptionStore.sharedInstance();
        this.setState({ phase: store.phase });
    };

    public componentWillUnmount(): void {
        const store = SetupEncryptionStore.sharedInstance();
        store.off("update", this.onStoreUpdate);
        store.stop();
    }

    public render(): React.ReactNode {
        // Leveragers: our own screen (plain layout, required confirmation, every step in the page) instead of
        // Element's dialog with "Confirm your digital identity".
        return <IdentityConfirm onFinished={this.props.onFinished} anyEncryptedRooms={this.props.anyEncryptedRooms} />;
    }

    public static anyEncryptedRooms(client: MatrixClient | null): boolean {
        if (!client) {
            return false;
        }

        return !!client.getRooms().some(roomIsJoinedEncryptedNonSpace);
    }
}

function roomIsJoinedEncryptedNonSpace(room: Room): boolean {
    // Note: Intended to be identical to matrix-rust-sdk's
    // matrix_sdk::sliding_sync::client::Client::has_encrypted_rooms
    return room.hasEncryptionStateEvent() && !room.isSpaceRoom() && room.getMyMembership() === KnownMembership.Join;
}
