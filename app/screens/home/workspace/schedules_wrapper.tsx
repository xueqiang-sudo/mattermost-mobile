// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import SchedulesScreen from './schedules_screen';

export default function SchedulesWrapper() {
    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <SchedulesScreen/>
        </NavigationContainer>
    );
}