// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// Wrapper: 给 RNN 独立推栈提供局部 NavigationContainer，
// 因为 contacts 内部使用了 @react-navigation/stack。

import {DefaultTheme, NavigationContainer, type NavigationContainerRef, type ParamListBase} from '@react-navigation/native';
import React, {useRef} from 'react';

import {Screens} from '@constants';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {popTopScreen} from '@screens/navigation';

import Contacts from './index';

type Props = {
    rnnHomeComponentId?: string;
};

export default function ContactsWrapper(props: Props) {
    // 系统返回手势：本 wrapper 由 goToScreen（RNN）推入。栈根（canGoBack=
    // false）时返回事件未被消费会落穿原生 → App 最小化——栈根 popTopScreen
    // 退回来源页；内部栈有历史（如搜索页）时退内部栈，对齐 topBar 返回键
    const navigationRef = useRef<NavigationContainerRef<ParamListBase>>(null);
    useAndroidHardwareBackHandler(Screens.CONTACTS, () => {
        const nav = navigationRef.current;
        if (nav && nav.canGoBack()) {
            nav.goBack();
        } else {
            popTopScreen();
        }
    });

    return (
        <NavigationContainer
            ref={navigationRef}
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
