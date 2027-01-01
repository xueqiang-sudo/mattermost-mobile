// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {Screens} from '@constants';

export type AppsStackParamList = {
    [Screens.APPS_HOME]: undefined;
    [Screens.APPS_WEBVIEW]: {
        appKey: string;
        title: string;
    } | undefined;
    [Screens.APPS_CLOUD_DRIVE]: undefined;
    [Screens.APPS_KNOWLEDGE_BASE]: {
        kbWrite?: boolean;
    } | undefined;
    [Screens.KB_DETAIL]: {
        docId: string;
        docTitle?: string;
        onDocUpdated?: () => void;
    };
    [Screens.KB_ADD]: {
        teamId: string;
        onDocAdded?: () => void;
    };
    [Screens.KB_EDIT]: {
        doc: any;
        onDocUpdated?: () => void;
    };
    [Screens.APPS_NOTEBOOK]: undefined;
    [Screens.APPS_SMART_NOTEBOOK]: undefined;
    [Screens.SMART_NOTEBOOK_GRAPH]: undefined;
    [Screens.NOTEBOOK_PROFILE]: undefined;
    [Screens.APPS_CONVERSATIONS]: undefined;
    [Screens.APPS_PROMOTION]: undefined;
    [Screens.APPS_ROLE_MANAGEMENT]: undefined;
    [Screens.APPS_REPO]: undefined;
    [Screens.APPS_STATS]: undefined;
    [Screens.DEBUG]: undefined;
    [Screens.APPS_LEGACY_STOCK]: undefined;
};