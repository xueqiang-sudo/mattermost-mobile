// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {createStackNavigator} from '@react-navigation/stack';
import React from 'react';

import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import AIAgentScreen from './ai_agent_screen';

export const AI_AGENT_SCREEN = 'AIAgentScreen';

type AIAgentStackParamList = {
    [AI_AGENT_SCREEN]: {rnnHomeComponentId?: string};
};

const Stack = createStackNavigator<AIAgentStackParamList>();

type Props = {
    rnnHomeComponentId?: string;
};

function AIAgentStack({rnnHomeComponentId}: Props) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    return (
        <Stack.Navigator
            screenOptions={{
                headerStyle: {backgroundColor: headerBg},
                headerTintColor: theme.centerChannelColor,
                headerBackTitleVisible: false,
            }}
            initialRouteName={AI_AGENT_SCREEN}
        >
            <Stack.Screen
                name={AI_AGENT_SCREEN}
                options={{headerShown: true, headerTitleAlign: 'center', title: 'AI助手'}}
            >
                {() => (
                    <AIAgentScreen rnnHomeComponentId={rnnHomeComponentId}/>
                )}
            </Stack.Screen>
        </Stack.Navigator>
    );
}

export default AIAgentStack;