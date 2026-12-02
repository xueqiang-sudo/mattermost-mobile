// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// Wrapper: 给 RNN 独立推栈提供局部 NavigationContainer，
// 因为 contacts 内部使用了 @react-navigation/stack。

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import React from 'react';

import Contacts from './index';

type Props = {
    rnnHomeComponentId?: string;
};

export default function ContactsWrapper(props: Props) {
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
            <Contacts {...props}/>
        </NavigationContainer>
    );
}