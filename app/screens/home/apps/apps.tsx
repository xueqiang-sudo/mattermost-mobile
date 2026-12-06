// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 应用 Tab — 分组列表样式（仿"我的"页面布局）

import {useIsFocused, useNavigation} from '@react-navigation/native';
import {type StackNavigationProp} from '@react-navigation/stack';
import React, {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {Freeze} from 'react-freeze';
import {useIntl} from 'react-intl';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Animated, {useAnimatedStyle, withTiming} from 'react-native-reanimated';
import {type Edge, SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';
import {isSystemAdmin} from '@utils/user';

import {getDashboardAccess} from './api';
import {type AppsStackParamList} from './apps_stack_param_list';

import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const edges: Edge[] = ['bottom', 'left', 'right'];

type Props = {
    currentUser?: UserModel;
    currentTeam?: TeamModel;
    rnnHomeComponentId?: string;
};

type AppItem = {
    key: string;
    icon: string;
    labelId: string;
    defaultLabel: string;
    subtitle?: {labelId: string; defaultLabel: string};
    screen: string;
    params?: Record<string, any>;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    flex: {
        flex: 1,
    },
    scrollContent: {
        paddingBottom: 32,
    },
    section: {
        paddingVertical: 8,
    },
    divider: {
        height: 1,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        marginVertical: 8,
        marginHorizontal: 16,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    itemIcon: {
        width: 36,
        height: 36,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    itemContent: {
        flex: 1,
    },
    itemTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    itemSubtitle: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 2,
    },
    chevron: {
        marginLeft: 8,
    },
}));

const AppsScreen = ({currentUser, currentTeam, rnnHomeComponentId}: Props) => {
    const theme = useTheme();
    const intl = useIntl();
    const isFocused = useIsFocused();
    const navigation = useNavigation<StackNavigationProp<AppsStackParamList>>();
    const style = getStyleSheet(theme);
    const serverUrl = useServerUrl();

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'tab_bar.apps.label', defaultMessage: '应用'})});
    }, [navigation, intl]);

    const isSysAdmin = useMemo(() => isSystemAdmin(currentUser?.roles || ''), [currentUser]);

    // 老库存入库：仅 ERP 企业显示（erp_address 非空，该字段不在本地 WatermelonDB 模型上）
    // 依赖 currentTeamId：切换企业（抽屉选择团队）后重新判定，否则停留在首挂载时的结果
    const currentTeamId = currentTeam?.id;
    const [isErpTeam, setIsErpTeam] = useState(false);
    useEffect(() => {
        if (!serverUrl) {
            return;
        }
        let cancelled = false;
        const checkErpTeam = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const teamId = currentTeamId || await getCurrentTeamId(database);
                const access = await getDashboardAccess(serverUrl, teamId || undefined);
                if (!cancelled) {
                    setIsErpTeam(Boolean(access?.erp_address));
                }
            } catch {
                if (!cancelled) {
                    setIsErpTeam(false);
                }
            }
        };
        checkErpTeam();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, currentTeamId]);

    const appItems: AppItem[] = useMemo(() => {
        const items: AppItem[] = [
            {
                key: 'smart_notebook',
                icon: 'notebook-outline',
                labelId: 'apps.smart_notebook',
                defaultLabel: '智能笔记',
                subtitle: {labelId: 'apps.smart_notebook_sub', defaultLabel: '写笔记 · 笔记列表'},
                screen: Screens.APPS_NOTEBOOK,
            },
            {
                key: 'repo',
                icon: 'folder-outline',
                labelId: 'apps.repo',
                defaultLabel: '资料库',
                subtitle: {labelId: 'apps.repo_sub', defaultLabel: '知识库 · 云盘'},
                screen: Screens.APPS_REPO,
            },
            {
                key: 'role_management',
                icon: 'account-multiple-outline',
                labelId: 'apps.role_management',
                defaultLabel: '角色管理',
                screen: Screens.APPS_ROLE_MANAGEMENT,
            },
            {
                key: 'conversations',
                icon: 'forum-outline',
                labelId: 'apps.conversations',
                defaultLabel: '工作简报',
                screen: Screens.APPS_CONVERSATIONS,
            },
            {
                key: 'stats',
                icon: 'chart-line',
                labelId: 'apps.stats',
                defaultLabel: '统计日志',
                subtitle: {labelId: 'apps.stats_sub', defaultLabel: '邀请统计 · 调试日志'},
                screen: Screens.APPS_STATS,
            },
        ];
        if (isErpTeam) {
            items.push({
                key: 'legacy_stock',
                icon: 'archive-outline',
                labelId: 'apps.legacy_stock',
                defaultLabel: '老库存入库',
                screen: Screens.APPS_LEGACY_STOCK,
            });
        }
        return items;
    }, [isErpTeam]);

    const animatedStyle = useAnimatedStyle(() => ({
        opacity: withTiming(1, {duration: 150}),
        transform: [{translateX: withTiming(0, {duration: 150})}],
    }), []);

    return (
        <Freeze freeze={!isFocused}>
            <SafeAreaView
                edges={edges}
                style={[style.flex, {backgroundColor: theme.centerChannelBg}]}
                testID='apps.screen'
            >
                <Animated.View style={[style.flex, animatedStyle]}>
                    <ScrollView
                        style={[style.flex, {backgroundColor: theme.centerChannelBg}]}
                        contentContainerStyle={style.scrollContent}
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={style.section}>
                            {appItems.map((item) => (
                                <TouchableOpacity
                                    key={item.key}
                                    style={style.item}
                                    onPress={() => navigation.navigate(item.screen as any, item.params)}
                                    activeOpacity={0.7}
                                >
                                    <View style={[style.itemIcon, {backgroundColor: changeOpacity(theme.buttonBg, 0.1)}]}>
                                        <CompassIcon name={item.icon} size={20} color={theme.buttonBg}/>
                                    </View>
                                    <View style={style.itemContent}>
                                        <Text style={style.itemTitle}>
                                            {intl.formatMessage({id: item.labelId, defaultMessage: item.defaultLabel})}
                                        </Text>
                                        {item.subtitle ? (
                                            <Text style={style.itemSubtitle}>
                                                {intl.formatMessage({id: item.subtitle.labelId, defaultMessage: item.subtitle.defaultLabel})}
                                            </Text>
                                        ) : null}
                                    </View>
                                    <CompassIcon
                                        name='chevron-right'
                                        size={20}
                                        color={changeOpacity(theme.centerChannelColor, 0.3)}
                                        style={style.chevron}
                                    />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </ScrollView>
                </Animated.View>
            </SafeAreaView>
        </Freeze>
    );
};

export default AppsScreen;