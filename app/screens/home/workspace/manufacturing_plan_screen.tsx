// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 生产计划（生产制造主页，与 webapp manufacturing_panel/manufacturing_list 对齐）：
// tab 筛选 + 搜索 + 工单卡片（产品编码 + 产品名富化 + 进度条），
// 每张卡片两个按钮：[开机单] → 该工单全部 SSR 详情；[工序] → 工单详情。

import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    RefreshControl,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchItemNames, fetchWorkOrders} from './erp_api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {
    navigation: StackNavigationProp<any>;
};

type WOTab = {
    key: string;
    label: string;
    filters: any[][];
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loading: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tabs: {
        flexDirection: 'row',
        flexWrap: 'wrap',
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
    card: {
        marginHorizontal: 16,
        marginBottom: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 10,
        padding: 14,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    cardTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 4,
        gap: 8,
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
    },
    statusText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    cardRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 2,
        gap: 12,
    },
    cardLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    cardValue: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
        textAlign: 'right',
    },
    progressBar: {
        height: 4,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        borderRadius: 2,
        marginTop: 8,
        overflow: 'hidden',
    },
    progressFill: {
        height: 4,
        borderRadius: 2,
        backgroundColor: theme.buttonBg,
    },
    actionsRow: {
        flexDirection: 'row',
        marginTop: 10,
        gap: 8,
    },
    actionBtn: {
        paddingHorizontal: 16,
        paddingVertical: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
    },
    actionText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
    },
    emptyText: {
        color: changeOpacity(theme.centerChannelColor, 0.32),
        ...typography('Body', 100, 'Regular'),
        paddingVertical: 16,
        textAlign: 'center',
    },
}));

// 状态徽标颜色（与 webapp statusClass 同口径）
const STATUS_COLORS: Record<string, {bg: number; key: string}> = {
    Completed: {bg: 0.12, key: 'onlineIndicator'},
    Closed: {bg: 0.12, key: 'onlineIndicator'},
    'In Process': {bg: 0.12, key: 'buttonBg'},
    'Not Started': {bg: 0.08, key: 'centerChannelColor'},
    Draft: {bg: 0.08, key: 'centerChannelColor'},
    Cancelled: {bg: 0.08, key: 'centerChannelColor'},
    Stopped: {bg: 0.12, key: 'errorTextColor'},
};

function getStatusColor(status: string, theme: Theme): string {
    const config = STATUS_COLORS[status];
    if (!config) {
        return theme.buttonBg;
    }
    return (theme as any)[config.key] || theme.buttonBg;
}

// 状态文案走 i18n（erp.status.*，与 erp_screens formatOrderStatus 同口径，未知状态回退原文）
const formatStatus = (val: any, intl: any) => {
    if (!val) {
        return '-';
    }
    const key = `erp.status.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: String(val)});
};

const formatDate = (val: any) => {
    if (!val) {
        return '-';
    }
    return String(val).slice(0, 10);
};

const ManufacturingPlanScreen = ({navigation}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);

    const [data, setData] = useState<any[]>([]);
    const [itemNames, setItemNames] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const [search, setSearch] = useState('');

    const tabs: WOTab[] = useMemo(() => ([
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: [['status', 'not in', ['Cancelled', 'Draft']]]},
        {key: 'in_process', label: intl.formatMessage({id: 'erp.in_process', defaultMessage: 'In Process'}), filters: [['status', '=', 'In Process']]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
        {key: 'not_started', label: intl.formatMessage({id: 'erp.not_started', defaultMessage: 'Not Started'}), filters: [['status', '=', 'Not Started']]},
    ]), [intl]);

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'erp.manufacturing.plan', defaultMessage: 'Work Orders'})});
    }, [navigation, intl]);

    const loadData = useCallback(async (tabIndex: number) => {
        try {
            const filters = tabs[tabIndex]?.filters || [];
            const result = await fetchWorkOrders(serverUrl, filters);
            setData(Array.isArray(result) ? result : []);

            // 产品编码 → 产品名富化（失败回退仅展示编码，fetchItemNames 内部已兜底）
            const map = await fetchItemNames(serverUrl, (result || []).map((i: any) => i.production_item));
            setItemNames(map);
        } catch (e: any) {
            if (e?.message === 'ERP_ACCESS_DENIED') {
                Alert.alert(
                    intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                    intl.formatMessage({id: 'erp.access_denied', defaultMessage: 'No ERP access. Please contact your administrator to link your phone number with ERP credentials.'}),
                );
            } else {
                Alert.alert(
                    intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                    e?.message || String(e),
                );
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [serverUrl, intl, tabs]);

    useEffect(() => {
        loadData(activeTab);
    }, [activeTab, loadData]);

    const handleTabChange = (index: number) => {
        setActiveTab(index);
        setLoading(true);
        loadData(index);
    };

    const handleRefresh = () => {
        setRefreshing(true);
        loadData(activeTab);
    };

    // 搜索范围：工单号 + 产品编码 + 产品名
    const filteredData = search ? data.filter((item) => {
        const searchStr = [item.name, item.production_item, itemNames[item.production_item] || ''].
            join(' ').toLowerCase();
        return searchStr.includes(search.toLowerCase());
    }) : data;

    const renderItem = useCallback(({item}: {item: any}) => {
        const statusColor = item.status ? getStatusColor(String(item.status), theme) : theme.buttonBg;
        const itemName = itemNames[item.production_item] || '-';
        const progress = (item.qty > 0 && item.produced_qty != null) ?
            Math.min(100, Math.round((item.produced_qty / item.qty) * 100)) : null;

        const handleSsrPress = () => {
            navigation.navigate('ErpSsrForWo', {workOrder: item.name});
        };
        const handleOpsPress = () => {
            navigation.navigate('ErpWorkOrderDetail', {name: item.name});
        };

        return (
            <View style={styles.card}>
                <TouchableOpacity
                    style={styles.cardTitleRow}
                    activeOpacity={0.7}
                    onPress={handleOpsPress}
                >
                    <Text
                        style={styles.cardTitle}
                        numberOfLines={1}
                    >
                        {item.name}
                    </Text>
                    {item.status && (
                        <View style={[styles.statusBadge, {backgroundColor: changeOpacity(statusColor, 0.12)}]}>
                            <Text style={[styles.statusText, {color: statusColor}]}>{formatStatus(item.status, intl)}</Text>
                        </View>
                    )}
                </TouchableOpacity>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>{intl.formatMessage({id: 'erp.field.product_code', defaultMessage: 'Product Code'})}</Text>
                    <Text
                        style={styles.cardValue}
                        numberOfLines={1}
                    >
                        {item.production_item || '-'}
                    </Text>
                </View>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>{intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})}</Text>
                    <Text
                        style={styles.cardValue}
                        numberOfLines={2}
                    >
                        {itemName}
                    </Text>
                </View>
                {item.qty != null && item.produced_qty != null && (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>{intl.formatMessage({id: 'erp.field.progress', defaultMessage: 'Progress'})}</Text>
                        <Text style={styles.cardValue}>{`${item.produced_qty} / ${item.qty}`}</Text>
                    </View>
                )}
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>{intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'})}</Text>
                    <Text style={styles.cardValue}>{formatDate(item.planned_start_date)}</Text>
                </View>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>{intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'})}</Text>
                    <Text style={styles.cardValue}>{formatDate(item.planned_end_date)}</Text>
                </View>
                {progress != null && (
                    <View style={styles.progressBar}>
                        <View style={[styles.progressFill, {width: `${progress}%`}]}/>
                    </View>
                )}
                <View style={styles.actionsRow}>
                    <TouchableOpacity
                        style={styles.actionBtn}
                        activeOpacity={0.7}
                        onPress={handleSsrPress}
                    >
                        <Text style={styles.actionText}>{intl.formatMessage({id: 'erp.ssr', defaultMessage: 'Startup Records'})}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.actionBtn}
                        activeOpacity={0.7}
                        onPress={handleOpsPress}
                    >
                        <Text style={styles.actionText}>{intl.formatMessage({id: 'erp.job_card.field.operation', defaultMessage: 'Operation'})}</Text>
                    </TouchableOpacity>
                </View>
            </View>
        );
    }, [styles, theme, itemNames, intl, navigation]);

    if (loading) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={['bottom', 'left', 'right']}
            >
                <View style={styles.loading}>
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
            <View style={styles.tabs}>
                {tabs.map((tab, i) => (
                    <TouchableOpacity
                        key={tab.key}
                        style={[styles.tab, i === activeTab && styles.tabActive]}
                        onPress={() => handleTabChange(i)}
                        activeOpacity={0.8}
                    >
                        <Text style={[styles.tabText, i === activeTab && styles.tabTextActive]}>{tab.label}</Text>
                    </TouchableOpacity>
                ))}
            </View>
            <View style={styles.searchContainer}>
                <TextInput
                    style={styles.searchInput}
                    placeholder={intl.formatMessage({id: 'erp.placeholder.search_work_orders', defaultMessage: 'Search work orders...'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.32)}
                    value={search}
                    onChangeText={setSearch}
                />
            </View>
            <FlatList
                data={filteredData}
                renderItem={renderItem}
                keyExtractor={(item) => item.name || String(Math.random())}
                contentContainerStyle={{paddingBottom: 20}}
                ListEmptyComponent={
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'erp.empty_list', defaultMessage: 'No data'})}
                    </Text>
                }
                refreshControl={(
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={handleRefresh}
                    />
                )}
            />
        </SafeAreaView>
    );
};

export default ManufacturingPlanScreen;
