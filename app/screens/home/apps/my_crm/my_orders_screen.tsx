// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人订单列表（挂在客户/供应商下的订单台账，与联系人同存 my-crm 插件）
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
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
const ORDER_STATUSES: Array<{key: CrmOrderStatus | 'all'; label: string; color: string}> = [
    {key: 'all', label: '全部', color: ''},
    {key: 'pending', label: '待确认', color: '#F59E0B'},
    {key: 'in_progress', label: '进行中', color: '#2196F3'},
    {key: 'completed', label: '已完成', color: '#4CAF50'},
    {key: 'cancelled', label: '已取消', color: '#9E9E9E'},
];

const statusMeta = (status: CrmOrderStatus) => {
    return ORDER_STATUSES.find((s) => s.key === status) || ORDER_STATUSES[0];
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
    filterRow: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        marginBottom: 8,
        gap: 8,
    },
    filterChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    filterChipActive: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
    },
    filterChipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    filterChipTextActive: {
        color: theme.buttonBg,
    },
    searchInput: {
        marginHorizontal: 16,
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

    const handleAdd = useCallback(() => {
        navigation.navigate(Screens.MY_CRM_ORDER_FORM, {
            mode: 'create',
            contactId: scopedContactId,
            contactName: scopedContactName,
        });
    }, [navigation, scopedContactId, scopedContactName]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleAdd}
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
    }, [navigation, handleAdd, theme]);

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
        const meta = statusMeta(item.status);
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
                        {`${item.contact_type === 'supplier' ? '供应商' : '客户'} · ${item.contact_name}`}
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
    }, [styles, handlePress, openContact]);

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
            <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
            >
                {ORDER_STATUSES.map((s) => (
                    <TouchableOpacity
                        key={s.key}
                        style={[styles.filterChip, statusFilter === s.key && styles.filterChipActive]}
                        onPress={() => setStatusFilter(s.key)}
                        testID={`my_orders.filter.${s.key}`}
                    >
                        <Text style={[styles.filterChipText, statusFilter === s.key && styles.filterChipTextActive]}>{s.label}</Text>
                    </TouchableOpacity>
                ))}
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
                    <CompassIcon
                        name='file-text-outline'
                        size={48}
                        color={changeOpacity(theme.centerChannelColor, 0.24)}
                    />
                    <Text style={styles.emptyText}>
                        {orders.length === 0 ?
                            intl.formatMessage({id: 'my_orders.empty', defaultMessage: '暂无订单，点右上角 + 新建'}) :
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
