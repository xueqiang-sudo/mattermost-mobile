// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人流水账列表（对齐 webapp collab_ledger_tab）：顶部全量 收入/支出/结余 三徽章 +
// 卡片（金额徽章 + 记账日期标题 + 往来方/用途/备注 + 卡片内删除）+ AI 记账入口 + 点卡片编辑
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {deleteCrmLedgerEntry, fetchCrmLedger, type CrmLedgerEntry} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

const formatAmount = (amount: number) => amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});

/** 删除后本地过滤（提到模块级避免 setEntries 内三层嵌套回调） */
const filterOutById = (entries: CrmLedgerEntry[], id: string) => entries.filter((e) => e.id !== id);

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

    // 顶部全量收支合计徽章（对齐 webapp：收入/支出/结余）
    totalsRow: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 8,
        gap: 8,
    },
    totalBadge: {
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    totalBadgeIncome: {
        backgroundColor: changeOpacity('#4CAF50', 0.12),
    },
    totalBadgeExpense: {
        backgroundColor: changeOpacity('#F44336', 0.12),
    },
    totalBadgeBalance: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
    },
    totalBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
    },
    totalBadgeTextIncome: {
        color: '#4CAF50',
    },
    totalBadgeTextExpense: {
        color: '#F44336',
    },
    totalBadgeTextBalance: {
        color: theme.buttonBg,
    },

    errorBanner: {
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: changeOpacity(theme.errorTextColor, 0.4),
        backgroundColor: changeOpacity(theme.errorTextColor, 0.08),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    errorBannerText: {
        ...typography('Body', 75, 'Regular'),
        color: theme.errorTextColor,
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },

    // 卡片（对齐 webapp：头部金额徽章+日期标题+删除，meta 往来方/用途/备注）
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
        marginBottom: 4,
    },
    amountBadge: {
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 2,
        marginRight: 8,
    },
    amountBadgeIncome: {
        backgroundColor: changeOpacity('#4CAF50', 0.12),
    },
    amountBadgeExpense: {
        backgroundColor: changeOpacity('#F44336', 0.12),
    },
    amountBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
    },
    amountBadgeTextIncome: {
        color: '#4CAF50',
    },
    amountBadgeTextExpense: {
        color: '#F44336',
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    deleteBtn: {
        padding: 4,
    },
    cardField: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        marginTop: 2,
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
    },
}));

const MyLedgerScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const [entries, setEntries] = useState<CrmLedgerEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'my_ledger.title', defaultMessage: '流水账'})});
    }, [navigation, intl]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const data = await fetchCrmLedger(serverUrl);
                    if (mounted) {
                        setEntries(data);
                        setError(null);
                    }
                } catch (err) {
                    // 对齐 webapp collab_ledger_tab：加载失败显示错误条，不静默成空列表
                    if (mounted) {
                        setError(err instanceof Error ? err.message : String(err));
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
        }, [serverUrl]),
    );

    /** 右上角 + 号：进 AI 助手 DM，自动选中对应胶囊并预填提示词（对齐 webapp） */
    const openAssistantChat = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {
            botUsername: 'huaxian_bot',
            title: 'AI助手',
            direct: true,
            presetChip: 'ledger',
        }, {topBar: {visible: false}});
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openAssistantChat}
                    testID='my_ledger.add_button'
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

    const handlePress = useCallback((entry: CrmLedgerEntry) => {
        navigation.navigate(Screens.MY_CRM_LEDGER_FORM, {mode: 'edit', entry});
    }, [navigation]);

    // 全量收支合计（对齐 webapp：无期间概念）
    const totals = useMemo(() => {
        let income = 0;
        let expense = 0;
        for (const e of entries) {
            if (e.direction === 'income') {
                income += e.amount;
            } else {
                expense += e.amount;
            }
        }
        return {income, expense, balance: income - expense};
    }, [entries]);

    const performDelete = useCallback(async (entry: CrmLedgerEntry) => {
        const result = await deleteCrmLedgerEntry(serverUrl, entry.id);
        if (result.ok) {
            setEntries((prev) => filterOutById(prev, entry.id));
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_ledger.delete_failed', defaultMessage: '删除失败'}),
            );
        }
    }, [intl, serverUrl]);

    const handleDelete = useCallback((entry: CrmLedgerEntry) => {
        Alert.alert(
            intl.formatMessage({id: 'my_ledger.delete_title', defaultMessage: '删除确认'}),
            intl.formatMessage(
                {id: 'my_ledger.delete_message', defaultMessage: '确定删除「{amount}」吗？'},
                {amount: formatAmount(entry.amount)},
            ),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_ledger.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: () => performDelete(entry),
                },
            ],
        );
    }, [intl, performDelete]);

    const renderItem = useCallback(({item}: {item: CrmLedgerEntry}) => {
        const income = item.direction === 'income';
        return (
            <TouchableOpacity
                style={styles.card}
                onPress={() => handlePress(item)}
                activeOpacity={0.7}
                testID={`my_ledger.entry.${item.id}`}
            >
                <View style={styles.cardHeader}>
                    <View style={[styles.amountBadge, income ? styles.amountBadgeIncome : styles.amountBadgeExpense]}>
                        <Text style={[styles.amountBadgeText, income ? styles.amountBadgeTextIncome : styles.amountBadgeTextExpense]}>
                            {`${income ? '+' : '-'}¥${formatAmount(item.amount)}`}
                        </Text>
                    </View>
                    <Text
                        style={styles.cardTitle}
                        numberOfLines={1}
                    >
                        {item.entry_date}
                    </Text>
                    <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => handleDelete(item)}
                        testID={`my_ledger.entry_delete.${item.id}`}
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={18}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>
                {item.counterparty ? (
                    <Text style={styles.cardField} numberOfLines={1}>
                        {`${intl.formatMessage({id: 'my_ledger.counterparty', defaultMessage: '往来方'})}: ${item.counterparty}`}
                    </Text>
                ) : null}
                {item.category ? (
                    <Text style={styles.cardField} numberOfLines={1}>
                        {`${intl.formatMessage({id: 'my_ledger.category', defaultMessage: '用途'})}: ${item.category}`}
                    </Text>
                ) : null}
                {item.remark ? (
                    <Text style={styles.cardField} numberOfLines={1}>
                        {item.remark}
                    </Text>
                ) : null}
            </TouchableOpacity>
        );
    }, [styles, handlePress, handleDelete, intl, theme]);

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
            <View style={styles.totalsRow}>
                <View style={[styles.totalBadge, styles.totalBadgeIncome]}>
                    <Text style={[styles.totalBadgeText, styles.totalBadgeTextIncome]}>
                        {`${intl.formatMessage({id: 'my_ledger.income', defaultMessage: '收入'})} ¥${formatAmount(totals.income)}`}
                    </Text>
                </View>
                <View style={[styles.totalBadge, styles.totalBadgeExpense]}>
                    <Text style={[styles.totalBadgeText, styles.totalBadgeTextExpense]}>
                        {`${intl.formatMessage({id: 'my_ledger.expense', defaultMessage: '支出'})} ¥${formatAmount(totals.expense)}`}
                    </Text>
                </View>
                <View style={[styles.totalBadge, styles.totalBadgeBalance]}>
                    <Text style={[styles.totalBadgeText, styles.totalBadgeTextBalance]}>
                        {`${intl.formatMessage({id: 'my_ledger.balance', defaultMessage: '结余'})} ¥${formatAmount(totals.balance)}`}
                    </Text>
                </View>
            </View>

            {error ? (
                <View style={styles.errorBanner}>
                    <Text style={styles.errorBannerText}>{error}</Text>
                </View>
            ) : null}

            <FlatList
                data={entries}
                renderItem={renderItem}
                keyExtractor={(item: CrmLedgerEntry) => item.id}
                contentContainerStyle={entries.length === 0 ? styles.emptyContainer : styles.listContent}
                ListEmptyComponent={
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'my_ledger.empty', defaultMessage: '暂无数据'})}
                    </Text>
                }
                showsVerticalScrollIndicator={false}
                testID='my_ledger.list'
            />
        </SafeAreaView>
    );
};

export default MyLedgerScreen;
