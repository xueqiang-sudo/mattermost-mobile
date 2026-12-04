// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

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
    return (
        <NavigationContainer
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
