// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

import {observeCurrentUser} from '@queries/servers/user';
import {observeCurrentTeam} from '@queries/servers/team';
import {useTheme} from '@context/theme';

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
    const theme = useTheme();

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
                    headerStyle: {backgroundColor: theme.centerChannelBg},
                    title: '',
                }}
            >
                <Stack.Screen
                    name='ExternalContactsMain'
                    options={{title: '外部联系人'}}
                >
                    {() => <ExternalContactsScreen currentUser={currentUser} currentTeam={currentTeam}/>}
                </Stack.Screen>
            </Stack.Navigator>
        </NavigationContainer>
    );
}

const Enhanced = withDatabase(enhance(ExternalContactsNavigator));

export default Enhanced;
