// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {createStackNavigator} from '@react-navigation/stack';
import React, {createContext} from 'react';

import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import AppsScreen from './apps';
import AppWebView from './app_webview';
import AppsRepoScreen from './apps_repo_screen';
import AppsStatsScreen from './apps_stats_screen';
import DebugScreen from '@screens/debug/debug_screen';
import CloudDriveScreen from './cloud_drive/cloud_drive_screen';
import ConversationsScreen from './conversations/conversations_screen';
import KnowledgeBaseScreen from './knowledge_base/knowledge_base_screen';
import KbAddScreen from './knowledge_base/kb_add_screen';
import KbDetailScreen from './knowledge_base/kb_detail_screen';
import KbEditScreen from './knowledge_base/kb_edit_screen';
import SmartNotebookScreen from './smart_notebook/smart_notebook_screen';
import SmartNotebookChatScreen from './smart_notebook/smart_notebook_chat_screen';
import SmartNoteDetailScreen from './smart_notebook/smart_note_detail_screen';
import QuickNoteDetailScreen from './smart_notebook/quick_note_detail_screen';
import PromotionScreen from './promotion/promotion_screen';
import RoleManagementScreen from './role_management/role_management_screen';
import LegacyStockInScreen from './erp/legacy_stock_in_screen';
import {type AppsStackParamList} from './apps_stack_param_list';

import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const Stack = createStackNavigator<AppsStackParamList>();

export const AppsRnnHomeComponentIdContext = createContext<string | undefined>(undefined);

type AppsStackProps = {
    currentUser?: UserModel;
    currentTeam?: TeamModel;
    rnnHomeComponentId?: string;
};

export function AppsStack({currentUser, currentTeam, rnnHomeComponentId}: AppsStackProps) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    return (
        <AppsRnnHomeComponentIdContext.Provider value={rnnHomeComponentId}>
            <Stack.Navigator
                screenOptions={{
                    headerStyle: {backgroundColor: headerBg},
                    headerTintColor: theme.centerChannelColor,
                    headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                    headerBackTitleVisible: false,
                }}
                initialRouteName={Screens.APPS_HOME}
            >
                <Stack.Screen name={Screens.APPS_HOME} options={{title: '应用'}}>
                    {() => (
                        <AppsScreen
                            currentUser={currentUser}
                            currentTeam={currentTeam}
                            rnnHomeComponentId={rnnHomeComponentId}
                        />
                    )}
                </Stack.Screen>
                <Stack.Screen name={Screens.APPS_CLOUD_DRIVE} component={CloudDriveScreen} options={{title: '企业云盘'}}/>
                <Stack.Screen name={Screens.APPS_CONVERSATIONS} component={ConversationsScreen} options={{title: '会话查询'}}/>
                <Stack.Screen name={Screens.APPS_KNOWLEDGE_BASE} component={KnowledgeBaseScreen} options={{title: '知识库'}}/>
                <Stack.Screen name={Screens.KB_DETAIL} component={KbDetailScreen} options={{title: '文档详情'}}/>
                <Stack.Screen name={Screens.KB_ADD} component={KbAddScreen} options={{title: '新建文档'}}/>
                <Stack.Screen name={Screens.KB_EDIT} component={KbEditScreen} options={{title: '编辑文档'}}/>
                <Stack.Screen name={Screens.APPS_NOTEBOOK} component={SmartNotebookChatScreen} options={{headerShown: true, title: '智能笔记'}}/>
                <Stack.Screen name={Screens.APPS_SMART_NOTEBOOK} component={SmartNotebookScreen} options={{headerShown: false}}/>
                <Stack.Screen name={Screens.SMART_NOTE_DETAIL} component={SmartNoteDetailScreen} options={{title: '笔记详情'}}/>
                <Stack.Screen name={Screens.QUICK_NOTE_DETAIL} component={QuickNoteDetailScreen} options={{title: '快速笔记'}}/>
                <Stack.Screen name={Screens.APPS_PROMOTION} component={PromotionScreen} options={{title: '邀请统计'}}/>
                <Stack.Screen name={Screens.APPS_ROLE_MANAGEMENT} component={RoleManagementScreen} options={{title: '角色管理'}}/>
                <Stack.Screen name={Screens.APPS_REPO} component={AppsRepoScreen} options={{title: '资料库'}}/>
                <Stack.Screen name={Screens.APPS_STATS} component={AppsStatsScreen} options={{title: '统计日志'}}/>
                <Stack.Screen name={Screens.DEBUG} component={DebugScreen} options={{title: '调试日志'}}/>
                <Stack.Screen name={Screens.APPS_LEGACY_STOCK} component={LegacyStockInScreen} options={{title: '老库存入库'}}/>
            </Stack.Navigator>
        </AppsRnnHomeComponentIdContext.Provider>
    );
}