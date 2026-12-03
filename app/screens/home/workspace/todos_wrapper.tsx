// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {createStackNavigator} from '@react-navigation/stack';
import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import TodosScreen from './todos_screen';

const Stack = createStackNavigator();

export default function TodosWrapper() {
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
                <Stack.Screen name='Todos' component={TodosScreen}/>
            </Stack.Navigator>
        </NavigationContainer>
    );
}