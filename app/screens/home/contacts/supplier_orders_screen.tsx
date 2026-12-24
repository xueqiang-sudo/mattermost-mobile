// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * 供应商订单/项目查看屏（对标 webapp 外部联系人组头的「订单」「项目」全屏视图）。
 * RNN 推送页，props 由 goToScreen 的 passProps 传入：{teamId, teamName, initialTab}
 * 数据走 frappe-sync 插件 my-suppliers 接口（客户视角，仅返回自己公司的单据）。
 */

import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {type Edge, SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {fetchSupplierOrders, fetchSupplierProjects} from '@screens/home/apps/api';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

type Props = {

    /** 供应商（对方）的 ERP 团队 ID */
    teamId?: string;

    /** 供应商公司名（topBar 标题兜底） */
    teamName?: string;

    /** 初始 tab：orders | projects */
    initialTab?: 'orders' | 'projects';
};

type TabType = 'orders' | 'projects';

const edges: Edge[] = ['bottom', 'left', 'right'];

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    contactBotButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginHorizontal: 16,
        marginTop: 12,
        paddingVertical: 10,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    contactBotText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    tabs: {
        flexDirection: 'row',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.16),
    },
    tab: {
        flex: 1,
        paddingVertical: 12,
        alignItems: 'center',
    },
    tabActive: {
        borderBottomWidth: 2,
        borderBottomColor: theme.buttonBg,
    },
    tabText: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    tabTextActive: {
        color: theme.buttonBg,
    },
    scrollContent: {
        padding: 16,
    },
    card: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 16,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    cardTitle: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    cardRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 4,
    },
    cardLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    cardValue: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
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
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 16,
        textAlign: 'center',
    },
}));

const SupplierOrdersScreen = ({teamId, initialTab}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyleSheet(theme);

    const [activeTab, setActiveTab] = useState<TabType>(initialTab ?? 'orders');
    const [orders, setOrders] = useState<any[]>([]);
    const [projects, setProjects] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const loadData = async () => {
            if (!teamId || !serverUrl) {
                setOrders([]);
                setProjects([]);
                setLoading(false);
                return;
            }
            setLoading(true);
            try {
                const [ordersData, projectsData] = await Promise.all([
                    fetchSupplierOrders(serverUrl, teamId),
                    fetchSupplierProjects(serverUrl, teamId),
                ]);
                setOrders(ordersData);
                setProjects(projectsData);
            } catch {
                setOrders([]);
                setProjects([]);
            } finally {
                setLoading(false);
            }
        };
        loadData();
    }, [serverUrl, teamId]);

    const data = activeTab === 'orders' ? orders : projects;

    const formatDate = (dateStr: string) => {
        if (!dateStr) {
            return '-';
        }
        try {
            const date = new Date(dateStr);
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        } catch {
            return dateStr;
        }
    };

    const formatMoney = (val: number) => {
        if (val == null) {
            return '-';
        }
        return `¥${Number(val).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
    };

    const renderItem = useCallback(({item}: {item: any}) => {
        if (activeTab === 'orders') {
            return (
                <View style={styles.card}>
                    <Text style={styles.cardTitle}>{item.name || item.title}</Text>
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'contacts.supplier_erp.amount', defaultMessage: '金额'})}
                        </Text>
                        <Text style={styles.cardValue}>{formatMoney(item.grand_total || item.amount)}</Text>
                    </View>
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'contacts.supplier_erp.status', defaultMessage: '状态'})}
                        </Text>
                        {item.status && (
                            <View style={styles.statusBadge}>
                                <Text style={styles.statusText}>{item.status}</Text>
                            </View>
                        )}
                    </View>
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'contacts.supplier_erp.date', defaultMessage: '日期'})}
                        </Text>
                        <Text style={styles.cardValue}>{formatDate(item.transaction_date || item.date)}</Text>
                    </View>
                </View>
            );
        }
        return (
            <View style={styles.card}>
                <Text style={styles.cardTitle}>{item.project_name || item.name}</Text>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>
                        {intl.formatMessage({id: 'contacts.supplier_erp.progress', defaultMessage: '进度'})}
                    </Text>
                    <Text style={styles.cardValue}>
                        {typeof item.percent_complete === 'number' ? `${item.percent_complete}%` : '-'}
                    </Text>
                </View>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>
                        {intl.formatMessage({id: 'contacts.supplier_erp.status', defaultMessage: '状态'})}
                    </Text>
                    {item.status && (
                        <View style={styles.statusBadge}>
                            <Text style={styles.statusText}>{item.status}</Text>
                        </View>
                    )}
                </View>
                <View style={styles.cardRow}>
                    <Text style={styles.cardLabel}>
                        {intl.formatMessage({id: 'contacts.supplier_erp.end_date', defaultMessage: '截止日期'})}
                    </Text>
                    <Text style={styles.cardValue}>{formatDate(item.expected_end_date || item.end_date)}</Text>
                </View>
            </View>
        );
    }, [activeTab, intl, styles]);

    if (loading) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={edges}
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
            edges={edges}
        >
            {/* 联系供应商机器人：进全局 AI 助手 DM（与 supplier_detail_screen 一致） */}
            <TouchableOpacity
                style={styles.contactBotButton}
                onPress={() => goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {
                    botUsername: 'huaxian_bot',
                    title: 'AI助手',
                    direct: true,
                }, {topBar: {visible: false}})}
                activeOpacity={0.7}
            >
                <CompassIcon
                    name='robot-happy'
                    size={20}
                    color={theme.buttonBg}
                />
                <Text style={styles.contactBotText}>
                    {intl.formatMessage({id: 'contacts.supplier_erp.contact_bot', defaultMessage: '联系机器人'})}
                </Text>
            </TouchableOpacity>
            <View style={styles.tabs}>
                <TouchableOpacity
                    style={[styles.tab, activeTab === 'orders' && styles.tabActive]}
                    onPress={() => setActiveTab('orders')}
                >
                    <Text style={[styles.tabText, activeTab === 'orders' && styles.tabTextActive]}>
                        {intl.formatMessage({id: 'contacts.supplier_erp.tab_orders', defaultMessage: '订单'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.tab, activeTab === 'projects' && styles.tabActive]}
                    onPress={() => setActiveTab('projects')}
                >
                    <Text style={[styles.tabText, activeTab === 'projects' && styles.tabTextActive]}>
                        {intl.formatMessage({id: 'contacts.supplier_erp.tab_projects', defaultMessage: '项目'})}
                    </Text>
                </TouchableOpacity>
            </View>
            <FlatList
                data={data}
                renderItem={renderItem}
                keyExtractor={(item: {name?: string; id?: string}, index: number) => item.name || item.id || String(index)}
                contentContainerStyle={data.length === 0 ? {flex: 1} : styles.scrollContent}
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <CompassIcon
                            name={activeTab === 'orders' ? 'file-text-outline' : 'folder-outline'}
                            size={64}
                            color={changeOpacity(theme.centerChannelColor, 0.24)}
                        />
                        <Text style={styles.emptyText}>
                            {intl.formatMessage({
                                id: activeTab === 'orders' ? 'contacts.supplier_erp.empty_orders' : 'contacts.supplier_erp.empty_projects',
                                defaultMessage: activeTab === 'orders' ? '暂无订单' : '暂无项目',
                            })}
                        </Text>
                    </View>
                }
            />
        </SafeAreaView>
    );
};

export default SupplierOrdersScreen;
