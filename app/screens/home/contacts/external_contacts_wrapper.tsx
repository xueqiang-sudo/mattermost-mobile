// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {DefaultTheme, NavigationContainer, type NavigationContainerRef, type ParamListBase} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {useRef} from 'react';

import {Screens} from '@constants';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {popTopScreen} from '@screens/navigation';
import {observeCurrentUser} from '@queries/servers/user';
import {observeCurrentTeam} from '@queries/servers/team';

import ExternalContactsScreen from './external_contacts';

import type {WithDatabaseArgs} from '@typings/database/database';
import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const Stack = createStackNavigator();

const enhance = withObservables([], ({database}: WithDatabaseArgs) => ({
    currentUser: observeCurrentUser(database),
    currentTeam: observeCurrentTeam(database),
}));

function ExternalContactsNavigator({currentUser, currentTeam}: {currentUser?: UserModel; currentTeam?: TeamModel}) {
    // 系统返回手势：本 wrapper 由 goToScreen（RNN）推入。栈根（canGoBack=
    // false）时返回事件未被消费会落穿原生 → App 最小化——栈根 popTopScreen
    // 退回来源页；内部栈有历史时退内部栈，对齐 topBar 返回键
    const navigationRef = useRef<NavigationContainerRef<ParamListBase>>(null);
    useAndroidHardwareBackHandler(Screens.CONTACTS_EXTERNAL, () => {
        const nav = navigationRef.current;
        if (nav && nav.canGoBack()) {
            nav.goBack();
        } else {
            popTopScreen();
        }
    });

    return (
        <NavigationContainer
            ref={navigationRef}
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <Stack.Navigator
                screenOptions={{
                    // 顶栏用 RNN topBar（含返回键/标题/+按钮），
                    // stack 自带 header 不再显示（避免双 header）
                    headerShown: false,
                }}
            >
                <Stack.Screen
                    name='ExternalContactsMain'
                >
                    {() => <ExternalContactsScreen currentUser={currentUser} currentTeam={currentTeam}/>}
                </Stack.Screen>
            </Stack.Navigator>
        </NavigationContainer>
    );
}

const Enhanced = withDatabase(enhance(ExternalContactsNavigator));

export default Enhanced;
