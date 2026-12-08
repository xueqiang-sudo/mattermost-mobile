// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人订单列表（挂在客户/供应商下的订单台账，与联系人同存 my-crm 插件）
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchCrmOrders, type CrmOrder, type CrmOrderStatus} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmOrders: {contactId?: string; contactName?: string} | undefined;
};

/** 状态定义：标签 + 颜色 */
const ORDER_STATUS_KEYS: Array<{key: CrmOrderStatus | 'all'; labelId: string; defaultLabel: string; color: string}> = [
    {key: 'all', labelId: 'my_orders.status_all', defaultLabel: 'All', color: ''},
    {key: 'pending', labelId: 'my_orders.status_pending', defaultLabel: 'Pending', color: '#F59E0B'},
    {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: 'In Progress', color: '#2196F3'},
    {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: 'Completed', color: '#4CAF50'},
    {key: 'cancelled', labelId: 'my_orders.status_cancelled', defaultLabel: 'Cancelled', color: '#9E9E9E'},
];

const statusMeta = (status: CrmOrderStatus, intl: IntlShape) => {
    const found = ORDER_STATUS_KEYS.find((s) => s.key === status) || ORDER_STATUS_KEYS[0];
    return {...found, label: intl.formatMessage({id: found.labelId, defaultMessage: found.defaultLabel})};
};

const formatAmount = (amount: number) => {
    if (!amount) {
        return '';
    }
    return amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});
};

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
    // 状态 Tab 条（对齐 ERP 生产制造页：下划线指示 + 各状态数量）
    statusTabBar: {
        flexDirection: 'row',
        backgroundColor: theme.centerChannelBg,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    statusTab: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    statusTabActive: {
        borderBottomColor: theme.buttonBg,
    },
    statusTabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    statusTabTextActive: {
        color: theme.buttonBg,
    },
    statusTabCount: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        marginLeft: 3,
    },
    searchInput: {
        marginHorizontal: 16,
        marginTop: 16,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },
    card: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 16,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 6,
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    statusBadge: {
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    statusText: {
        ...typography('Body', 50, 'SemiBold'),
        color: '#FFFFFF',
    },
    cardContact: {
        ...typography('Body', 100, 'Regular'),
        color: theme.buttonBg,
        marginBottom: 4,
    },
    cardMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    metaText: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    amountText: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    dateText: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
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
    const [statusFilter, setStatusFilter] = useState<CrmOrderStatus | 'all'>('all');
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        const title = scopedContactName ?
            intl.formatMessage({id: 'my_crm.orders_of', defaultMessage: '{name}的订单'}, {name: scopedContactName}) :
            intl.formatMessage({id: 'my_crm.orders', defaultMessage: '订单管理'});
        navigation.setOptions({title});
    }, [navigation, intl, scopedContactName]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const all = await fetchCrmOrders(serverUrl);
                    const data = scopedContactId ? all.filter((o) => o.contact_id === scopedContactId) : all;
                    if (mounted) {
                        setOrders(data);
                    }
                } catch {
                    if (mounted) {
                        setOrders([]);
                    }
                } finally {
                    if (mounted) {
                        setLoading(false);
                    }
                }
            };
            load();
            return () => {
                mounted = false;
            };
        }, [serverUrl, scopedContactId]),
    );

    /** 右上角机器人：打开与 prod_bot 的录入对话（同 AI助手卡片机制） */
    const openBotChat = useCallback(() => {
        goToScreen(
            Screens.WORKSPACE_BOT_CHAT,
            '订单管理',
            {botUsername: 'prod_bot', title: '订单管理', showCollabMenu: true},
            {topBar: {visible: false}},
        );
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openBotChat}
                    testID='my_orders.bot_button'
                >
                    <CompassIcon
                        name='robot-happy'
                        size={24}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, openBotChat, theme]);

    const keyword = search.trim().toLowerCase();
    const filtered = orders.filter((o) => {
        if (statusFilter !== 'all' && o.status !== statusFilter) {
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

    const openContact = useCallback((order: CrmOrder) => {
        navigation.navigate(Screens.MY_CRM_CONTACT_DETAIL, {
            contactId: order.contact_id,
            type: order.contact_type,
        });
    }, [navigation]);

    const renderItem = useCallback(({item}: {item: CrmOrder}) => {
        const meta = statusMeta(item.status, intl);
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
                    <View style={[styles.statusBadge, {backgroundColor: meta.color || '#9E9E9E'}]}>
                        <Text style={styles.statusText}>{meta.label}</Text>
                    </View>
                </View>
                <TouchableOpacity
                    onPress={() => openContact(item)}
                    style={styles.cardContact}
                >
                    <Text
                        style={styles.cardContact}
                        numberOfLines={1}
                    >
                        {`${item.contact_type === 'supplier' ? intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: 'Supplier'}) : intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: 'Customer'})} · ${item.contact_name}`}
                    </Text>
                </TouchableOpacity>
                <View style={styles.cardMeta}>
                    {Boolean(item.amount) && (
                        <Text style={styles.amountText}>{'¥'}{formatAmount(item.amount)}</Text>
                    )}
                    <Text style={styles.metaText}>
                        {item.order_no ? `#${item.order_no}` : ''}
                    </Text>
                    <View style={{flex: 1}}/>
                    <Text style={styles.dateText}>{item.order_date}</Text>
                </View>
            </TouchableOpacity>
        );
    }, [intl, styles, handlePress, openContact]);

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
            {/* 状态 Tab 条（对齐 ERP 生产制造页样式，带各状态数量） */}
            <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                style={styles.statusTabBar}
            >
                {ORDER_STATUS_KEYS.map((s) => {
                    const count = s.key === 'all' ?
                        orders.length :
                        orders.filter((o) => o.status === s.key).length;
                    const active = statusFilter === s.key;
                    return (
                        <TouchableOpacity
                            key={s.key}
                            style={[styles.statusTab, active && styles.statusTabActive]}
                            onPress={() => setStatusFilter(s.key)}
                            testID={`my_orders.filter.${s.key}`}
                        >
                            <Text style={[styles.statusTabText, active && styles.statusTabTextActive]}>
                                {intl.formatMessage({id: s.labelId, defaultMessage: s.defaultLabel})}
                            </Text>
                            <Text style={styles.statusTabCount}>{count}</Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
            <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder={intl.formatMessage({id: 'my_orders.search_placeholder', defaultMessage: '搜索品名 / 订单号 / 联系人'})}
                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                testID='my_orders.search'
            />
            {filtered.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>
                        {orders.length === 0 ?
                            intl.formatMessage({id: 'my_orders.empty', defaultMessage: '暂无订单，请点击右上角机器人添加订单'}) :
                            intl.formatMessage({id: 'my_orders.no_match', defaultMessage: '没有匹配的订单'})}
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={filtered}
                    renderItem={renderItem}
                    keyExtractor={(item: CrmOrder) => item.id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_orders.list'
                />
            )}
        </SafeAreaView>
    );
};

export default MyOrdersScreen;
