// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

import {observeCurrentUser} from '@queries/servers/user';
import {observeCurrentTeam} from '@queries/servers/team';

import ExternalContactsScreen from './external_contacts';

import type {WithDatabaseArgs} from '@typings/database/database';
import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const enhance = withObservables([], ({database}: WithDatabaseArgs) => ({
    currentUser: observeCurrentUser(database),
    currentTeam: observeCurrentTeam(database),
}));

const Enhanced = withDatabase(enhance(
    ({currentUser, currentTeam}: {currentUser?: UserModel; currentTeam?: TeamModel}) => (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <ExternalContactsScreen currentUser={currentUser} currentTeam={currentTeam}/>
        </NavigationContainer>
    ),
));

export default Enhanced;