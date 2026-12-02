// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import TodosScreen from './todos_screen';

export default function TodosWrapper() {
    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {...DefaultTheme.colors, background: 'transparent'},
            }}
        >
            <TodosScreen/>
        </NavigationContainer>
    );
}