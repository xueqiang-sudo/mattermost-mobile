// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记 RNN 推送页（无底部导航栏）
// 首页「智能笔记」卡片进入；复用 Apps Tab 的 SmartNotebookChatScreen，
// 返回键改为弹出 RNN 页（popOnBack），抽屉/主题列表等交互不变。

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React from 'react';

import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import SmartNotebookChatScreen from './smart_notebook_chat_screen';

const Stack = createStackNavigator();

export default function SmartNotebookWrapper() {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <Stack.Navigator
                screenOptions={{
                    headerShown: true,
                    headerBackTitleVisible: false,
                    headerTintColor: theme.centerChannelColor,
                    headerStyle: {backgroundColor: headerBg},
                }}
            >
                <Stack.Screen
                    name='SmartNotebookChat'
                    options={{title: '智能笔记'}}
                >
                    {() => <SmartNotebookChatScreen popOnBack={true}/>}
                </Stack.Screen>
            </Stack.Navigator>
        </NavigationContainer>
    );
}
