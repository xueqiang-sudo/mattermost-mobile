// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Wrapper: RNN 独立推栈的日程列表页容器。
// Stack header 常开（标题+右上角机器人由 schedules_screen 的 setOptions 设置），
// 根路由左上角返回键 popTopScreen 退回来源页（首页/聊天页）。

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React, {useCallback} from 'react';
import {TouchableOpacity} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {useTheme} from '@context/theme';
import {popTopScreen} from '@screens/navigation';
import {getChatListBackdropColor} from '@utils/theme';

import SchedulesScreen from './schedules_screen';

const Stack = createStackNavigator();

export default function SchedulesWrapper() {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    const rootBack = useCallback(() => {
        popTopScreen();
    }, []);

    /** 根路由返回键：退掉整个 wrapper 回来源页 */
    const withRootBack = (title: string) => ({navigation}: {navigation: {canGoBack: () => boolean}}) => {
        if (navigation.canGoBack()) {
            return {title};
        }
        return {
            title,
            headerLeft: () => (
                <TouchableOpacity
                    onPress={rootBack}
                    style={{paddingHorizontal: 8, paddingVertical: 6}}
                    hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                    testID='schedules.root_back'
                >
                    <CompassIcon
                        name='arrow-left'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            ),
        };
    };

    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <Stack.Navigator
                screenOptions={{
                    headerStyle: {backgroundColor: headerBg},
                    headerTintColor: theme.centerChannelColor,
                    headerTitleAlign: 'center',
                    headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                    headerBackTitleVisible: false,
                }}
            >
                <Stack.Screen
                    name='Schedules'
                    component={SchedulesScreen}
                    options={withRootBack('日程安排')}
                />
            </Stack.Navigator>
        </NavigationContainer>
    );
}
