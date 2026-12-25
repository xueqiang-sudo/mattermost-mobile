// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记 RNN 推送页（无底部导航栏）
// 首页「智能笔记」卡片进入；复用日期列表页（对齐 webapp 2026-12-25 重构），
// 跳频道当日视图前先 popTopScreen 弹出本页（popOnBack）。

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React from 'react';

import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import NotebookListScreen from './notebook_list_screen';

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
                    name='NotebookList'
                    options={{title: '智能笔记'}}
                >
                    {() => <NotebookListScreen popOnBack={true}/>}
                </Stack.Screen>
            </Stack.Navigator>
        </NavigationContainer>
    );
}
