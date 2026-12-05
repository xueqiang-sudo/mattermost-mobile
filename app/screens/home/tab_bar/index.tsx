// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {DeviceEventEmitter, Platform, Text, TouchableOpacity, View} from 'react-native';
import Animated, {KeyboardState, useAnimatedKeyboard, useAnimatedStyle, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {Events, Navigation as NavigationConstants, Screens, View as ViewConstants} from '@constants';
import NavigationStore from '@store/navigation_store';
import {
    changeOpacity,
    makeStyleSheetFromTheme,
    WECHAT_HOME_DIVIDER_OPACITY,
    WECHAT_HOME_SECONDARY_TEXT_OPACITY,
} from '@utils/theme';

import Apps from './apps';
import Home from './home';
import LegacyStock from './legacy_stock';
import Me from './me';
import Portal from './portal';

import type {BottomTabBarProps} from '@react-navigation/bottom-tabs';

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        backgroundColor: theme.sidebarTeamBarBg,
        alignContent: 'center',
        flexDirection: 'row',
        height: ViewConstants.BOTTOM_TAB_HEIGHT,
        justifyContent: 'center',
    },
    item: {
        alignItems: 'center',
        flex: 1,
        justifyContent: 'center',
    },
    label: {
        fontSize: 11,
        marginTop: 2,
    },
    separator: {
        borderTopColor: theme.dividerColor,
        borderTopWidth: 0.5,
    },
}));

const TabComponents: Record<string, any> = {
    [Screens.HOME_TAB_HOME]: Portal,
    [Screens.HOME_TAB_APPS]: Apps,
    [Screens.HOME_TAB_CHAT]: Home,
    [Screens.HOME_TAB_ME]: Me,
    [Screens.HOME_TAB_LEGACY_STOCK]: LegacyStock,
};

const TAB_LABELS: Record<string, {id: string; defaultMessage: string}> = {
    [Screens.HOME_TAB_HOME]: {id: 'tab_bar.home_tab.label', defaultMessage: '首页'},
    [Screens.HOME_TAB_APPS]: {id: 'tab_bar.apps.label', defaultMessage: '应用'},
    [Screens.HOME_TAB_CHAT]: {id: 'tab_bar.home.label', defaultMessage: '消息'},
    [Screens.HOME_TAB_ME]: {id: 'tab_bar.me.label', defaultMessage: '我的'},
    [Screens.HOME_TAB_LEGACY_STOCK]: {id: 'tab_bar.legacy_stock.label', defaultMessage: '老库存'},
};

function TabBar({state, descriptors, navigation, theme}: BottomTabBarProps & {theme: Theme}) {
    const intl = useIntl();
    const [visible, setVisible] = useState<boolean|undefined>();
    const style = getStyleSheet(theme);
    const safeareaInsets = useSafeAreaInsets();

    // iOS: 键盘弹出时把 tab bar 平移到键盘上方。
    // 不要用 KeyboardAvoidingView 包裹整个 Tab.Navigator —— PostDraft 内部的
    // ExtraKeyboard spacer（以及 AppsStack 各屏自带的 KAV）已经避让过键盘，
    // 再垫一次会导致输入框被顶到屏幕顶部（双重避让）。
    // Android 由 adjustResize 缩窗处理，无需平移。
    const keyboard = useAnimatedKeyboard({isStatusBarTranslucentAndroid: true});

    useEffect(() => {
        const event = DeviceEventEmitter.addListener(Events.TAB_BAR_VISIBLE, (show) => {
            setVisible(show);
        });

        return () => event.remove();
    }, []);

    useEffect(() => {
        const listner = DeviceEventEmitter.addListener(NavigationConstants.NAVIGATION_HOME, () => {
            NavigationStore.setVisibleTap(Screens.HOME_TAB_CHAT);
            navigation.navigate(Screens.HOME_TAB_CHAT);
        });

        return () => listner.remove();
    });

    useEffect(() => {
        const listner = DeviceEventEmitter.addListener(NavigationConstants.NAVIGATE_TO_TAB, ({screen, params = {}}: {screen: string; params: any}) => {
            const lastTab = state.history[state.history.length - 1];
            // eslint-disable-next-line max-nested-callbacks
            const routeIndex = state.routes.findIndex((r) => r.name === screen);
            const route = state.routes[routeIndex];
            // eslint-disable-next-line max-nested-callbacks
            const lastIndex = state.routes.findIndex((r) => r.key === lastTab.key);
            const direction = lastIndex < routeIndex ? 'right' : 'left';
            const event = navigation.emit({
                type: 'tabPress',
                target: screen,
                canPreventDefault: true,
            });

            if (!event.defaultPrevented) {
                // The `merge: true` option makes sure that the params inside the tab screen are preserved
                navigation.navigate({params: {direction, ...params}, name: route.name, merge: false});
                NavigationStore.setVisibleTap(route.name);
            }
        });

        return () => listner.remove();
    }, [state]);

    const animatedStyle = useAnimatedStyle(() => {
        // iOS 键盘打开/收起过程中跟随键盘高度平移；高度 < 70 视为外接硬键盘，不平移
        let kbOffset = 0;
        if (Platform.OS === 'ios' &&
            keyboard.state.value !== KeyboardState.CLOSED &&
            keyboard.state.value !== KeyboardState.UNKNOWN &&
            keyboard.height.value > 70) {
            kbOffset = keyboard.height.value;
        }

        // 键盘打开时平移量就是键盘高度本身：iOS 键盘上报的高度已包含底部安全区
        // （键盘背景延伸到 home indicator），tab bar 应直接贴在键盘顶部，不能再减
        // insets.bottom，否则会与键盘之间留空隙并遮住输入框底部。
        const showOffset = kbOffset > 0 ? -kbOffset : -safeareaInsets.bottom;

        if (visible === undefined) {
            return {transform: [{translateY: showOffset}]};
        }

        // 可见时直接跟随键盘高度（键盘本身有动画）；隐藏时动画滑出屏幕
        const height = visible ? showOffset : withTiming(ViewConstants.BOTTOM_TAB_HEIGHT + safeareaInsets.bottom, {duration: 150});
        return {
            transform: [{translateY: height}],
        };
    }, [visible, safeareaInsets.bottom, keyboard]);

    return (
        <Animated.View style={[style.container, style.separator, animatedStyle]}>
            {state.routes.map((route, index) => {
                const {options} = descriptors[route.key];

                const isFocused = state.index === index;

                const onPress = () => {
                    const lastTab = state.history[state.history.length - 1];
                    const lastIndex = state.routes.findIndex((r) => r.key === lastTab.key);
                    const direction = lastIndex < index ? 'right' : 'left';
                    const event = navigation.emit({
                        type: 'tabPress',
                        target: route.key,
                        canPreventDefault: true,
                    });
                    DeviceEventEmitter.emit('tabPress');
                    if (!isFocused && !event.defaultPrevented) {
                        // The `merge: true` option makes sure that the params inside the tab screen are preserved
                        navigation.navigate({params: {direction}, name: route.name, merge: false});
                        NavigationStore.setVisibleTap(route.name);
                    }
                };

                const onLongPress = () => {
                    navigation.emit({
                        type: 'tabLongPress',
                        target: route.key,
                    });
                };

                const renderOption = () => {
                    const Component = TabComponents[route.name];
                    const props = {isFocused, theme};
                    if (Component) {
                        return <Component {...props}/>;
                    }

                    return null;
                };

                const tabLabel = TAB_LABELS[route.name];
                const labelColor = isFocused ? theme.buttonBg : changeOpacity(theme.centerChannelColor, WECHAT_HOME_SECONDARY_TEXT_OPACITY);

                return (
                    <TouchableOpacity
                        key={route.name}
                        accessibilityRole='button'
                        accessibilityState={isFocused ? {selected: true} : {}}
                        accessibilityLabel={options.tabBarAccessibilityLabel}
                        testID={options.tabBarButtonTestID}
                        onPress={onPress}
                        onLongPress={onLongPress}
                        style={style.item}
                    >
                        <View style={{alignItems: 'center'}}>
                            {renderOption()}
                            {tabLabel ? (
                                <Text
                                    style={[style.label, {color: labelColor}]}
                                    numberOfLines={1}
                                >
                                    {intl.formatMessage(tabLabel)}
                                </Text>
                            ) : null}
                        </View>
                    </TouchableOpacity>
                );
            })}
        </Animated.View>
    );
}

export default TabBar;
