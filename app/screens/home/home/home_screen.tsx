// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 首页门户 — 底部导航第一个 Tab
// 功能：ERP入口（进工作台子页）+ 2×4 功能宫格 + 热销榜/公司动态/待办 滚动区

import {Q} from '@nozbe/watermelondb';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {getErpPermissions, type ErpPermissionsResponse} from '@actions/remote/erp_permissions';
import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {MM_TABLES} from '@constants/database';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {fetchHotProducts, fetchUserTodos} from '@screens/home/apps/api';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import MarqueeList from './marquee_list';

import type {StackNavigationProp} from '@react-navigation/stack';
import type ChannelModel from '@typings/database/models/servers/channel';
import type ChannelInfoModel from '@typings/database/models/servers/channel_info';
import type TeamModel from '@typings/database/models/servers/team';

const {CHANNEL, CHANNEL_INFO} = MM_TABLES.SERVER;

type GridItem = {
    key: string;
    icon: string;
    labelId: string;
    defaultLabel: string;

    /** 目标路由；'erp' 项指向工作台子页（HOME_TAB_WORKSPACE） */
    screen: string;

    /** ERP DocType 权限映射（无则始终可用，仅做 ERP 团队判断） */
    doctype?: string;
};

// 2×4 功能宫格（顺序即展示顺序）
const GRID_ITEMS: GridItem[] = [
    {key: 'erp', icon: 'monitor', labelId: 'home.grid.erp', defaultLabel: 'ERP工作台', screen: Screens.HOME_TAB_WORKSPACE},
    {key: 'manufacturing', icon: 'cog-outline', labelId: 'erp.module.work_orders', defaultLabel: '生产制造', screen: Screens.ERP_WORK_ORDERS, doctype: 'Work Order'},
    {key: 'approvals', icon: 'check-circle-outline', labelId: 'workspace.card.approvals', defaultLabel: '审批', screen: Screens.APPS_APPROVALS, doctype: 'Quotation'},
    {key: 'sales_ranking', icon: 'chart-bar', labelId: 'home.grid.sales_ranking', defaultLabel: '销售排行榜', screen: Screens.APPS_SALES, doctype: 'Sales Order'},
    {key: 'schedules', icon: 'calendar-outline', labelId: 'home.grid.schedules', defaultLabel: '日程安排', screen: Screens.WORKSPACE_SCHEDULES},
    {key: 'orders', icon: 'file-text-outline', labelId: 'erp.module.sales_orders', defaultLabel: '我的订单', screen: Screens.ERP_SALES_ORDERS, doctype: 'Sales Order'},
    {key: 'projects', icon: 'folder-outline', labelId: 'erp.module.projects', defaultLabel: '我的项目', screen: Screens.ERP_PROJECTS, doctype: 'Project'},
    {key: 'performance', icon: 'chart-line', labelId: 'home.grid.performance', defaultLabel: '我的业绩', screen: Screens.APPS_FINANCE, doctype: 'Sales Invoice'},
];

type HotItem = {key: string; text: string; subText: string};
type NewsItem = {key: string; text: string};
type TodoItem = {key: string; text: string};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {flex: 1},
    content: {paddingHorizontal: 16, paddingTop: 12},
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
        paddingVertical: 8,
    },
    gridItem: {
        width: '25%',
        alignItems: 'center',
        paddingVertical: 10,
    },
    gridItemDisabled: {
        opacity: 0.4,
    },
    gridIconWrap: {
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 6,
    },
    gridLabel: {
        ...typography('Body', 50),
        color: theme.centerChannelColor,
        textAlign: 'center',
    },
    section: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 16,
        marginBottom: 8,
    },
    sectionIcon: {
        marginRight: 6,
    },
    sectionTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    sectionMore: {
        ...typography('Body', 50),
        color: theme.buttonBg,
    },
}));

type Props = {
    currentTeam?: TeamModel;
};

const HomeScreen = ({currentTeam}: Props) => {
    const navigation = useNavigation<StackNavigationProp<any>>();
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const styles = getStyleSheet(theme);

    const currentTeamId = useMemo(() => currentTeam?.id, [currentTeam?.id]);

    // ---- 权限（复用工作台逻辑）----
    const [isErpTeam, setIsErpTeam] = useState(false);
    const [erpPermissions, setErpPermissions] = useState<ErpPermissionsResponse | null>(null);

    useEffect(() => {
        const checkErpTeam = async () => {
            try {
                if (!currentTeamId) {
                    setIsErpTeam(false);
                    return;
                }
                const client = NetworkManager.getClient(serverUrl);
                const access = await client.doFetch(`/plugins/com.mattermost.frappe-sync/api/dashboard/access?team_id=${currentTeamId}`, {method: 'get'});
                const isErp = access?.is_erp_synced_team === true;
                setIsErpTeam(isErp);
            } catch {
                setIsErpTeam(Boolean((currentTeam as any)?.erp_address));
            }
        };
        checkErpTeam();
    }, [serverUrl, currentTeamId, currentTeam]);

    useFocusEffect(useCallback(() => {
        const loadPermissions = async () => {
            if (!isErpTeam) {
                setErpPermissions(null);
                return;
            }
            try {
                setErpPermissions(await getErpPermissions(serverUrl));
            } catch {
                setErpPermissions(null);
            }
        };
        loadPermissions();
    }, [serverUrl, isErpTeam]));

    const isItemEnabled = useCallback((item: GridItem): boolean => {
        // ERP工作台/日程安排不依赖 ERP 权限（工作台页内部自行处理卡片置灰）
        if (item.key === 'erp' || item.key === 'schedules') {
            return true;
        }
        if (!isErpTeam) {
            return false;
        }
        if (!item.doctype) {
            return true;
        }
        const perms = erpPermissions?.doctypes?.[item.doctype];
        return perms?.read === true;
    }, [isErpTeam, erpPermissions]);

    const handleItemPress = useCallback((item: GridItem) => {
        if (!isItemEnabled(item)) {
            Alert.alert(
                intl.formatMessage({id: 'workspace.erp_only_title', defaultMessage: '功能不可用'}),
                intl.formatMessage({id: item.key === 'schedules' ? 'workspace.no_permission_message' : 'workspace.erp_only_message', defaultMessage: '此功能仅对 ERP 企业开放。如需使用，请联系管理员开通 ERP 权限。'}),
                [{text: intl.formatMessage({id: 'ok', defaultMessage: '我知道了'})}],
            );
            return;
        }
        navigation.navigate(item.screen);
    }, [navigation, isItemEnabled, intl]);

    // ---- 滚动区数据：热销榜 ----
    const [hotItems, setHotItems] = useState<HotItem[]>([]);

    useEffect(() => {
        const load = async () => {
            try {
                if (!isErpTeam || !currentTeamId) {
                    setHotItems([]);
                    return;
                }
                const data = await fetchHotProducts(serverUrl, currentTeamId);
                setHotItems((data.products || []).slice(0, 6).map((p, idx) => ({
                    key: p.item_code || String(idx),
                    text: `${idx + 1}. ${p.item_name || p.item_code}`,
                    subText: `¥${(Math.abs(p.total_amount) / 10000).toFixed(1)}w`,
                })));
            } catch {
                setHotItems([]);
            }
        };
        load();
    }, [serverUrl, isErpTeam, currentTeamId]);

    // ---- 滚动区数据：公司动态（复用公司动态页的公开频道公告查询）----
    const [newsItems, setNewsItems] = useState<NewsItem[]>([]);

    useEffect(() => {
        const load = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const publicChannels = await database.get<ChannelModel>(CHANNEL).query(
                    Q.where('type', 'O'),
                ).fetch();
                if (publicChannels.length === 0) {
                    setNewsItems([]);
                    return;
                }
                const channelIds = publicChannels.map((ch) => ch.id);
                const channelInfos = await database.get<ChannelInfoModel>(CHANNEL_INFO).query(
                    Q.where('id', Q.oneOf(channelIds)),
                    Q.where('header', Q.notEq('')),
                ).fetch();
                const channelMap = new Map(publicChannels.map((ch) => [ch.id, ch]));
                setNewsItems(channelInfos.map((ci) => {
                    const channel = channelMap.get(ci.id);
                    return {
                        key: ci.id,
                        text: `${channel?.displayName || channel?.name || ''}：${(ci.header || '').replace(/\n/g, ' ')}`,
                    };
                }));
            } catch {
                setNewsItems([]);
            }
        };
        load();
    }, [serverUrl]);

    // ---- 滚动区数据：待办（与消息Tab右上角待办按钮同源）----
    const [todoItems, setTodoItems] = useState<TodoItem[]>([]);

    useEffect(() => {
        const load = async () => {
            try {
                if (!currentTeamId) {
                    setTodoItems([]);
                    return;
                }
                const todos = await fetchUserTodos(serverUrl, currentTeamId);
                setTodoItems((todos || []).slice(0, 8).map((t, idx) => ({
                    key: `${t.channel_id}-${t.lineNumber}-${idx}`,
                    text: t.text,
                })));
            } catch {
                setTodoItems([]);
            }
        };
        load();
    }, [serverUrl, currentTeamId]);

    // ---- 渲染 ----
    const renderGridItem = (item: GridItem) => {
        const disabled = !isItemEnabled(item);
        return (
            <TouchableOpacity
                key={item.key}
                style={[styles.gridItem, disabled && styles.gridItemDisabled]}
                onPress={() => handleItemPress(item)}
                activeOpacity={0.7}
                disabled={disabled}
                testID={`home.grid.${item.key}`}
            >
                <View style={styles.gridIconWrap}>
                    <CompassIcon
                        name={item.icon}
                        size={26}
                        color={theme.buttonBg}
                    />
                </View>
                <Text
                    style={styles.gridLabel}
                    numberOfLines={1}
                >
                    {intl.formatMessage({id: item.labelId, defaultMessage: item.defaultLabel})}
                </Text>
            </TouchableOpacity>
        );
    };

    const renderSection = (icon: string, titleId: string, titleDefault: string, more: () => void, children: React.ReactNode) => (
        <View>
            <View style={styles.section}>
                <CompassIcon
                    name={icon}
                    size={18}
                    color={theme.buttonBg}
                    style={styles.sectionIcon}
                />
                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: titleId, defaultMessage: titleDefault})}
                </Text>
                <TouchableOpacity onPress={more}>
                    <Text style={styles.sectionMore}>
                        {intl.formatMessage({id: 'home.section.more', defaultMessage: '更多 >'})}
                    </Text>
                </TouchableOpacity>
            </View>
            {children}
        </View>
    );

    const gotoWorkspaceScreen = useCallback((screen: string) => {
        navigation.navigate(screen);
    }, [navigation]);

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={[styles.container, {backgroundColor: theme.centerChannelBg}]}
        >
            <ScrollView
                style={styles.container}
                contentContainerStyle={[styles.content, {paddingBottom: 24}]}
                showsVerticalScrollIndicator={false}
            >
                {/* 功能宫格 2×4 */}
                <View style={styles.grid}>
                    {GRID_ITEMS.map(renderGridItem)}
                </View>

                {/* 热销榜 */}
                {renderSection('fire', 'erp.module.hot_products', '热销榜',
                    () => gotoWorkspaceScreen(Screens.APPS_HOT_PRODUCTS),
                    <MarqueeList
                        items={hotItems.map((it) => ({...it, onPress: () => gotoWorkspaceScreen(Screens.APPS_HOT_PRODUCTS)}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.erp', defaultMessage: '暂无 ERP 数据（仅 ERP 企业可见）'})}
                    />,
                )}

                {/* 公司动态 */}
                {renderSection('bullhorn-outline', 'workspace.news', '公司动态',
                    () => gotoWorkspaceScreen(Screens.WORKSPACE_NEWS),
                    <MarqueeList
                        items={newsItems.map((it) => ({...it, onPress: () => gotoWorkspaceScreen(Screens.WORKSPACE_NEWS)}))}
                        theme={theme}
                        visibleRows={1}
                        emptyText={intl.formatMessage({id: 'home.empty.news', defaultMessage: '暂无公司动态'})}
                    />,
                )}

                {/* 待办事项 */}
                {renderSection('check-all', 'workspace.todos', '待办事项',
                    () => gotoWorkspaceScreen(Screens.WORKSPACE_TODOS),
                    <MarqueeList
                        items={todoItems.map((it) => ({...it, onPress: () => gotoWorkspaceScreen(Screens.WORKSPACE_TODOS)}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.todos', defaultMessage: '暂无待办事项'})}
                    />,
                )}
            </ScrollView>
        </SafeAreaView>
    );
};

export default HomeScreen;
