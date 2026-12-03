// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {createStackNavigator} from '@react-navigation/stack';
import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import SchedulesScreen from './schedules_screen';

const Stack = createStackNavigator();

export default function SchedulesWrapper() {
    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <Stack.Navigator
                screenOptions={{headerShown: false}}
            >
                <Stack.Screen name='Schedules' component={SchedulesScreen}/>
            </Stack.Navigator>
        </NavigationContainer>
    );
}