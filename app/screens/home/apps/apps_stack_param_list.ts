// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Screens} from '@constants';

export type AppsStackParamList = {
    [Screens.APPS_HOME]: undefined;
    [Screens.APPS_WEBVIEW]: {
        appKey: string;
        title: string;
    };
    [Screens.APPS_MES]: undefined;
    [Screens.APPS_PROMOTION]: undefined;
    [Screens.APPS_ROLE_MANAGEMENT]: undefined;
    [Screens.APPS_PRICE_LIST]: undefined;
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
    [Screens.NOTE_DETAIL]: {
        noteId: string;
        noteTitle: string;
        teamId: string;
        scope: string;
        title: string;
    };
    [Screens.NOTE_ADD]: {
        teamId: string;
        scope: string;
        title: string;
        onNoteAdded?: () => void;
    };
    [Screens.APPS_SMART_NOTEBOOK]: undefined;
    [Screens.SMART_NOTE_DETAIL]: {
        postId: string;
        channelId: string;
        postTitle: string;
    };
    [Screens.QUICK_NOTE_DETAIL]: {
        postId: string;
        channelId: string;
        title?: string;
        content?: string;
    };
    [Screens.APPS_CONVERSATIONS]: undefined;
    [Screens.APPS_REPO]: undefined;
    [Screens.APPS_STATS]: undefined;
    [Screens.APPS_APPROVALS]: undefined;
    [Screens.APPS_FINANCE]: undefined;
    [Screens.APPS_HOT_PRODUCTS]: undefined;
    [Screens.APPS_INVENTORY]: undefined;
    [Screens.APPS_SALES]: undefined;
    [Screens.APPS_WAREHOUSE_INOUT]: {scanResult?: string} | undefined;
    [Screens.MY_SUPPLIERS]: undefined;
    SupplierDetail: {
        teamId: string;
        teamName: string;
    };
    [Screens.WORKSPACE_TODOS]: undefined;
    [Screens.WORKSPACE_SCHEDULES]: undefined;
};
