// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人订单列表（挂在客户/供应商下的订单台账，与联系人同存 my-crm 插件）
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, Alert, FlatList, RefreshControl, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {deleteCrmOrder, fetchCrmOrders, type CrmOrder, type CrmOrderStatus} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmOrders: {contactId?: string; contactName?: string} | undefined;
};

/** 细状态定义：卡片徽章标签（大 Tab 只分全部/待处理/已完成，同 ERP 销售订单页） */
const ORDER_STATUS_KEYS: Array<{key: CrmOrderStatus; labelId: string; defaultLabel: string}> = [
    {key: 'pending', labelId: 'my_orders.status_pending', defaultLabel: 'Pending'},
    {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: 'In Progress'},
    {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: 'Completed'},
    {key: 'cancelled', labelId: 'my_orders.status_cancelled', defaultLabel: 'Cancelled'},
];

/** 大 Tab（同 ERP 销售订单页：全部 / 待处理 / 已完成；待处理含待处理+进行中细状态） */
const ORDER_TABS: Array<{key: 'all' | 'in_progress' | 'completed' | 'cancelled'; labelId: string; defaultLabel: string; statuses: CrmOrderStatus[] | null}> = [
    {key: 'all', labelId: 'my_orders.status_all', defaultLabel: 'All', statuses: null},

    // 兼容旧数据：历史订单可能残留 pending（mm_order_status 之前的映射），一并归入进行中
    {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: 'In Progress', statuses: ['pending', 'in_progress']},
    {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: 'Completed', statuses: ['completed']},
    {key: 'cancelled', labelId: 'my_orders.status_cancelled', defaultLabel: 'Cancelled', statuses: ['cancelled']},
];

const statusMeta = (status: CrmOrderStatus, intl: IntlShape) => {
    const found = ORDER_STATUS_KEYS.find((s) => s.key === status) || ORDER_STATUS_KEYS[0];
    return {label: intl.formatMessage({id: found.labelId, defaultMessage: found.defaultLabel})};
};

/** 徽章颜色按 ERP 语义映射 theme 色（待处理/进行中→主题蓝、已完成→绿、已取消→灰） */
const statusColor = (status: CrmOrderStatus, theme: Theme) => {
    if (status === 'completed') {
        return theme.onlineIndicator;
    }
    if (status === 'cancelled') {
        return theme.centerChannelColor;
    }
    return theme.buttonBg;
};

const formatAmount = (amount: number) => {
    if (!amount) {
        return '';
    }
    return amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});
};

/** 删除后本地过滤（提到模块级避免 setOrders 内三层嵌套回调） */
const filterOutById = (orders: CrmOrder[], id: string) => orders.filter((o) => o.id !== id);

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },

    // 状态 Tab 条（对齐 ERP 销售订单/项目页：圆角胶囊，激活主题色实底+白字，无数量）
    tabs: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingTop: 8,
        gap: 8,
    },
    tab: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    tabActive: {
        backgroundColor: theme.buttonBg,
    },
    tabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    tabTextActive: {
        color: theme.buttonColor,
    },
    searchContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    searchInput: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    listContent: {
        paddingBottom: 20,
    },
    card: {
        marginHorizontal: 16,
        marginBottom: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 10,
        padding: 14,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    deleteBtn: {
        padding: 4,
        marginLeft: 8,
    },
    statusBadge: {
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    statusText: {
        ...typography('Body', 50, 'SemiBold'),
    },

    // 「label 左、value 右」行（同 ERP 列表卡片）
    cardRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 2,
    },
    cardLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    cardValue: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
    },

    // 客户行可点击跳联系人详情，value 用主题蓝提示可点
    cardContactValue: {
        color: theme.buttonBg,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        marginTop: 12,
    },
}));

const MyOrdersScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmOrders'>>();

    const scopedContactId = route.params?.contactId;
    const scopedContactName = route.params?.contactName;

    const [orders, setOrders] = useState<CrmOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'completed' | 'cancelled'>('all');
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        const title = scopedContactName ?
            intl.formatMessage({id: 'my_crm.orders_of', defaultMessage: '{name}的订单'}, {name: scopedContactName}) :
            intl.formatMessage({id: 'my_crm.orders', defaultMessage: '订单管理'});
        navigation.setOptions({title});
    }, [navigation, intl, scopedContactName]);

    const loadOrders = useCallback(async () => {
        try {
            const all = await fetchCrmOrders(serverUrl);
            const data = scopedContactId ? all.filter((o) => o.contact_id === scopedContactId) : all;
            setOrders(data);
        } catch {
            setOrders([]);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [serverUrl, scopedContactId]);

    useFocusEffect(
        useCallback(() => {
            loadOrders();
        }, [loadOrders]),
    );

    /** 下拉刷新（同 ERP 列表页） */
    const handleRefresh = useCallback(() => {
        setRefreshing(true);
        loadOrders();
    }, [loadOrders]);

    /** 右上角 + 号：进 AI 助手 DM，自动选中对应胶囊并预填提示词（对齐 webapp） */
    const openAssistantChat = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {
            botUsername: 'huaxian_bot',
            title: 'AI助手',
            direct: true,
            presetChip: 'order',
        }, {topBar: {visible: false}});
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openAssistantChat}
                    testID='my_orders.add_button'
                >
                    <CompassIcon
                        name='plus'
                        size={24}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, openAssistantChat, theme]);

    const keyword = search.trim().toLowerCase();
    const activeTab = ORDER_TABS.find((t) => t.key === statusFilter) || ORDER_TABS[0];
    const filtered = orders.filter((o) => {
        if (activeTab.statuses && !activeTab.statuses.includes(o.status)) {
            return false;
        }
        if (!keyword) {
            return true;
        }
        const hay = `${o.title} ${o.order_no || ''} ${o.contact_name} ${o.remark || ''}`.toLowerCase();
        return hay.includes(keyword);
    });

    const handlePress = useCallback((order: CrmOrder) => {
        navigation.navigate(Screens.MY_CRM_ORDER_FORM, {mode: 'edit', order});
    }, [navigation]);

    const performDelete = useCallback(async (order: CrmOrder) => {
        const result = await deleteCrmOrder(serverUrl, order.id);
        if (result.ok) {
            setOrders((prev) => filterOutById(prev, order.id));
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_orders.delete_failed', defaultMessage: '删除失败'}),
            );
        }
    }, [intl, serverUrl]);

    const handleDelete = useCallback((order: CrmOrder) => {
        Alert.alert(
            intl.formatMessage({id: 'my_orders.delete_title', defaultMessage: '删除订单'}),
            intl.formatMessage({id: 'my_orders.delete_message', defaultMessage: '确定删除「{title}」？'}, {title: order.title}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_orders.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: () => performDelete(order),
                },
            ],
        );
    }, [intl, performDelete]);

    const openContact = useCallback((order: CrmOrder) => {
        navigation.navigate(Screens.MY_CRM_CONTACT_DETAIL, {
            contactId: order.contact_id,
            type: order.contact_type,
        });
    }, [navigation]);

    const renderItem = useCallback(({item}: {item: CrmOrder}) => {
        const meta = statusMeta(item.status, intl);
        const badgeColor = statusColor(item.status, theme);
        const badgeBg = changeOpacity(badgeColor, item.status === 'cancelled' ? 0.08 : 0.12);
        return (
            <TouchableOpacity
                style={styles.card}
                onPress={() => handlePress(item)}
                activeOpacity={0.7}
                testID={`my_orders.order.${item.id}`}
            >
                <View style={styles.cardHeader}>
                    <Text
                        style={styles.cardTitle}
                        numberOfLines={1}
                    >
                        {item.title}
                    </Text>
                    <View style={[styles.statusBadge, {backgroundColor: badgeBg}]}>
                        <Text style={[styles.statusText, {color: badgeColor}]}>{meta.label}</Text>
                    </View>
                    <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => handleDelete(item)}
                        testID={`my_orders.order_delete.${item.id}`}
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={18}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>
                <TouchableOpacity
                    onPress={() => openContact(item)}
                    style={styles.cardRow}
                >
                    <Text style={styles.cardLabel}>
                        {intl.formatMessage({id: 'my_orders.field.customer', defaultMessage: 'Customer'})}
                    </Text>
                    <Text
                        style={[styles.cardValue, styles.cardContactValue]}
                        numberOfLines={1}
                    >
                        {item.contact_name}
                    </Text>
                </TouchableOpacity>
                {Boolean(item.amount) && (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'})}
                        </Text>
                        <Text style={styles.cardValue}>{'¥'}{formatAmount(item.amount)}</Text>
                    </View>
                )}
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>
                        {intl.formatMessage({id: 'my_orders.field.date', defaultMessage: 'Date'})}
                    </Text>
                    <Text style={styles.cardValue}>{item.order_date}</Text>
                </View>
            </TouchableOpacity>
        );
    }, [intl, styles, theme, handlePress, handleDelete, openContact]);

    if (loading) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={['bottom', 'left', 'right']}
            >
                <View style={styles.loadingContainer}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            style={styles.container}
            edges={['bottom', 'left', 'right']}
        >
            {/* 状态 Tab 条（同 ERP 销售订单页：全部/待处理/已完成） */}
            <View style={styles.tabs}>
                {ORDER_TABS.map((tab) => {
                    const active = statusFilter === tab.key;
                    return (
                        <TouchableOpacity
                            key={tab.key}
                            style={[styles.tab, active && styles.tabActive]}
                            onPress={() => setStatusFilter(tab.key)}
                            testID={`my_orders.filter.${tab.key}`}
                        >
                            <Text style={[styles.tabText, active && styles.tabTextActive]}>
                                {intl.formatMessage({id: tab.labelId, defaultMessage: tab.defaultLabel})}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
            <View style={styles.searchContainer}>
                <TextInput
                    style={styles.searchInput}
                    value={search}
                    onChangeText={setSearch}
                    placeholder={intl.formatMessage({id: 'my_orders.search_placeholder', defaultMessage: '搜索品名 / 订单号 / 联系人'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.32)}
                    testID='my_orders.search'
                />
            </View>

            <FlatList
                data={filtered}
                renderItem={renderItem}
                keyExtractor={(item: CrmOrder) => item.id}
                contentContainerStyle={filtered.length === 0 ? styles.emptyContainer : styles.listContent}
                ListEmptyComponent={
                    orders.length === 0 ? (
                        <Text style={styles.emptyText}>
                            {intl.formatMessage({id: 'my_orders.empty', defaultMessage: '暂无订单，点击右上角 + 新建'})}
                        </Text>
                    ) : (
                        <Text style={styles.emptyText}>
                            {intl.formatMessage({id: 'my_orders.no_match', defaultMessage: '没有匹配的订单'})}
                        </Text>
                    )
                }
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={handleRefresh}
                    />
                }
                testID='my_orders.list'
            />
        </SafeAreaView>
    );
};

export default MyOrdersScreen;
