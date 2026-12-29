// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useHardwareKeyboardEvents} from '@dedalix/hardware-keyboard';
import {createBottomTabNavigator, type BottomTabBarProps} from '@react-navigation/bottom-tabs';
import {DefaultTheme, NavigationContainer, StackActions, type NavigationContainerRef, type ParamListBase} from '@react-navigation/native';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {BackHandler, DeviceEventEmitter, Platform, StatusBar, StyleSheet, View} from 'react-native';
import {enableFreeze, enableScreens} from 'react-native-screens';
import tinyColor from 'tinycolor2';

import {autoUpdateTimezone} from '@actions/remote/user';
import LeftDrawer from '@components/left_drawer';
import PlusMenuOverlay from '@components/plus_menu_overlay';
import ServerVersion from '@components/server_version';
import TeamMembershipNotice from '@components/team_membership_notice';
import {Events, Launch, Screens} from '@constants';
import {ENABLE_INTERNAL_GROUPS} from '@constants/channel';
import {LeftDrawerProvider} from '@context/left_drawer';
import {PlusMenuProvider} from '@context/plus_menu';
import {useTheme} from '@context/theme';
import {useAppState} from '@hooks/device';
import SecurityManager from '@managers/security_manager';
import {getAllServers} from '@queries/app/servers';
import {findChannels, popToRoot} from '@screens/navigation';
import NavigationStore from '@store/navigation_store';
import {alertInvalidDeepLink, parseAndHandleDeepLink} from '@utils/deep_link';
import {logError} from '@utils/log';
import {alertChannelArchived, alertChannelRemove} from '@utils/navigation';
import {notificationError, type NotificationErrorType} from '@utils/notification';

import ChannelList from './channel_list';
import TabBar from './tab_bar';
import Me from './me';
import AppsStack from './apps';
import WorkspaceStack from './workspace';

import type {DeepLinkWithData, LaunchProps} from '@typings/launch';

if (Platform.OS === 'ios') {
    // We do this on iOS to avoid conflicts betwen ReactNavigation & Wix ReactNativeNavigation
    enableScreens(false);
}

enableFreeze(true);

type HomeProps = LaunchProps & {
    componentId: string;
};

const Tab = createBottomTabNavigator();

const updateTimezoneIfNeeded = async () => {
    try {
        const servers = await getAllServers();
        for (const server of servers) {
            if (server.url && server.lastActiveAt > 0) {
                autoUpdateTimezone(server.url);
            }
        }
    } catch (e) {
        logError('Localize change', e);
    }
};

const styles = StyleSheet.create({
    flex: {flex: 1},
});

// 系统返回手势路由：根是底部 Tab（backBehavior='none' 时容器级 canGoBack 恒
// false，Android 硬件返回会落穿到原生 → Activity 结束＝看似「直接最小化」，
// Xiaomi 真机实测）。从导航 state 向聚焦方向找「有历史可退的嵌套 Stack」，
// 手势返回时 pop 它——对齐各屏左上角返回按钮的 goBack 语义。
type NavStateLike = {
    key: string;
    index?: number;
    type?: string;
    routes?: Array<{key: string; state?: NavStateLike}>;
}

const findPoppableStackKey = (state?: NavStateLike): string | undefined => {
    if (!state) {
        return undefined;
    }
    const focused = state.routes?.[state.index ?? 0];
    if (focused?.state) {
        const nested = findPoppableStackKey(focused.state);
        if (nested) {
            return nested;
        }
    }
    if (state.type === 'stack' && (state.index ?? 0) > 0) {
        return state.key;
    }
    return undefined;
};

export function HomeScreen(props: HomeProps) {
    const theme = useTheme();
    const intl = useIntl();
    const appState = useAppState();
    const navigationRef = React.useRef<NavigationContainerRef<ParamListBase>>(null);

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            const nav = navigationRef.current;
            if (!nav) {
                return false;
            }
            const target = findPoppableStackKey(nav.getRootState() as NavStateLike);
            if (target) {
                nav.dispatch({...StackActions.pop(), target});
                return true;
            }
            return false;
        });
        return () => subscription.remove();
    }, []);

    useEffect(() => {
        SecurityManager.start();
    }, []);

    const handleFindChannels = useCallback(() => {
        if (!NavigationStore.getScreensInStack().includes(Screens.FIND_CHANNELS)) {
            const titleId = ENABLE_INTERNAL_GROUPS ? 'find_channels.title' : 'find_channels.title_no_internal';
            findChannels(
                intl.formatMessage({id: titleId, defaultMessage: 'Search groups, chats & contacts'}),
                theme,
            );
        }
    }, [intl, theme]);

    const events = useMemo(() => ({onFindChannels: handleFindChannels}), [handleFindChannels]);
    useHardwareKeyboardEvents(events);

    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(Events.NOTIFICATION_ERROR, (value: NotificationErrorType) => {
            notificationError(intl, value);
        });

        return () => {
            listener.remove();
        };
    }, [intl]);

    useEffect(() => {
        const leaveChannelListener = DeviceEventEmitter.addListener(Events.LEAVE_CHANNEL, (displayName: string) => {
            alertChannelRemove(displayName, intl);
        });

        const archivedChannelListener = DeviceEventEmitter.addListener(Events.CHANNEL_ARCHIVED, (displayName: string) => {
            alertChannelArchived(displayName, intl);
        });

        const crtToggledListener = DeviceEventEmitter.addListener(Events.CRT_TOGGLED, (isSameServer: boolean) => {
            if (isSameServer) {
                popToRoot();
            }
        });

        return () => {
            leaveChannelListener.remove();
            archivedChannelListener.remove();
            crtToggledListener.remove();
        };
    }, [intl]);

    useEffect(() => {
        if (appState === 'active') {
            updateTimezoneIfNeeded();
        }
    }, [appState]);

    useEffect(() => {
        if (props.launchType === Launch.DeepLink) {
            if (props.launchError) {
                alertInvalidDeepLink(intl);
                return;
            }

            const deepLink = props.extra as DeepLinkWithData;
            if (deepLink?.url) {
                parseAndHandleDeepLink(deepLink.url, intl, props.componentId, true).then((result) => {
                    if (result.error) {
                        alertInvalidDeepLink(intl);
                    }
                });
            }
        }

    // only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <View
            style={[styles.flex, {backgroundColor: theme.sidebarBg}]}
            nativeID={SecurityManager.getShieldScreenId(Screens.HOME, true)}
        >
            <StatusBar
                backgroundColor={theme.sidebarBg}
                barStyle={tinyColor(theme.sidebarBg).isDark() ? 'light-content' : 'dark-content'}
                translucent={Platform.OS === 'android'}
            />
            <LeftDrawerProvider>
                <PlusMenuProvider>
                    <NavigationContainer
                    ref={navigationRef}
                    theme={{
                        ...DefaultTheme,
                        dark: false,
                        colors: {
                            ...DefaultTheme.colors,
                            primary: theme.centerChannelColor,
                            background: 'transparent',
                            card: theme.centerChannelBg,
                            text: theme.centerChannelColor,
                            border: 'white',
                            notification: theme.mentionHighlightBg,
                        },
                    }}
                >
                    <Tab.Navigator
                        screenOptions={{
                            headerShown: false,
                            freezeOnBlur: false,
                            lazy: true,
                            tabBarHideOnKeyboard: false,
                        }}
                        backBehavior='none'
                        tabBar={(tabProps: BottomTabBarProps) => (
                            <TabBar
                                {...tabProps}
                                theme={theme}
                            />)}
                    >
                        <Tab.Screen
                            name={Screens.HOME_TAB_HOME}
                            options={{tabBarButtonTestID: 'tab_bar.home_tab.tab', freezeOnBlur: true, lazy: true}}
                        >
                            {() => <WorkspaceStack/>}
                        </Tab.Screen>
                        <Tab.Screen
                            name={Screens.HOME_TAB_APPS}
                            options={{tabBarButtonTestID: 'tab_bar.apps.tab', freezeOnBlur: true, lazy: true}}
                        >
                            {() => (
                                <AppsStack rnnHomeComponentId={props.componentId}/>
                            )}
                        </Tab.Screen>
                        <Tab.Screen
                            name={Screens.HOME_TAB_CHAT}
                            options={{tabBarButtonTestID: 'tab_bar.home.tab', freezeOnBlur: true}}
                        >
                            {() => <ChannelList {...props}/>}
                        </Tab.Screen>
                        <Tab.Screen
                            name={Screens.HOME_TAB_ME}
                            options={{tabBarButtonTestID: 'tab_bar.me.tab', freezeOnBlur: true, lazy: true}}
                        >
                            {() => <Me/>}
                        </Tab.Screen>
                    </Tab.Navigator>
                </NavigationContainer>
                <LeftDrawer/>
                <PlusMenuOverlay/>
                <ServerVersion/>
                <TeamMembershipNotice/>
                </PlusMenuProvider>
            </LeftDrawerProvider>
        </View>
    );
}

export default HomeScreen;
