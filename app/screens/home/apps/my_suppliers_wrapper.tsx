// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// Wrapper: 给 RNN 独立推栈提供局部 NavigationContainer

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import MySuppliersScreen from './my_suppliers_screen';

export default function MySuppliersWrapper() {
    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {
                    ...DefaultTheme.colors,
                    background: 'transparent',
                },
            }}
        >
            <MySuppliersScreen/>
        </NavigationContainer>
    );
}