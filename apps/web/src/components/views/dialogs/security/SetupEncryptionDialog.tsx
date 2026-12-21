/*
Copyright 2024 New Vector Ltd.
Copyright 2020 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";

import BaseDialog from "../BaseDialog";
import { SetupEncryptionStore } from "../../../../stores/SetupEncryptionStore";
import { IdentityConfirm } from "../../leveragers/IdentityConfirm";

interface IProps {
    onFinished(): void;
}

export default class SetupEncryptionDialog extends React.Component<IProps> {
    public constructor(props: IProps) {
        super(props);
    }

    // Leveragers: the same screen as at sign-in (IdentityConfirm), in a window. Element's SetupEncryptionBody offered a
    // reset ("Can't confirm?") that Arnaud ruled out (21/12). The store is started here, as SetupEncryptionBody did.
    public componentDidMount(): void {
        SetupEncryptionStore.sharedInstance().start();
    }

    public componentWillUnmount(): void {
        SetupEncryptionStore.sharedInstance().stop();
    }

    public render(): React.ReactNode {
        return (
            <BaseDialog className="mx_LeveragersIdentityDialog" onFinished={this.props.onFinished} fixedWidth={false}>
                <IdentityConfirm inDialog onFinished={this.props.onFinished} />
            </BaseDialog>
        );
    }
}
