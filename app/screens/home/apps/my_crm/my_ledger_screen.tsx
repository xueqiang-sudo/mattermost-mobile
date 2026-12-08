// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人流水账列表（月度汇总 + 收支过滤 + AI 记账入口 + 手动记账）
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchCrmLedger, type CrmLedgerDirection, type CrmLedgerEntry} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

/** 与 finance_bot 的记账对话（RNN 推屏，同 AI助手卡片机制） */
const FINANCE_BOT_CHAT = {
    name: Screens.WORKSPACE_BOT_CHAT,
    title: 'AI Ledger',
    passProps: {botUsername: 'finance_bot', title: 'AI 记账'},
    options: {topBar: {visible: false}},
};

const formatAmount = (amount: number) => amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});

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
    aiEntry: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginHorizontal: 16,
        marginBottom: 12,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    aiEntryIcon: {
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: changeOpacity(theme.buttonBg, 0.16),
        alignItems: 'center',
        justifyContent: 'center',
    },
    aiEntryText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
        flex: 1,
    },
    aiEntryArrow: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.buttonBg, 0.6),
    },
    monthRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        marginBottom: 12,
    },
    monthBtn: {
        padding: 8,
    },
    monthText: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    summaryCard: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginBottom: 12,
        padding: 16,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    summaryItem: {
        flex: 1,
        alignItems: 'center',
    },
    summaryLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 4,
    },
    summaryValue: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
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
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 16,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    cardLeft: {
        flex: 1,
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 2,
    },
    cardSub: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    cardAmount: {
        ...typography('Body', 200, 'SemiBold'),
    },
    amountIncome: {
        color: '#4CAF50',
    },
    amountExpense: {
        color: '#F44336',
    },
    botBadge: {
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
        alignSelf: 'flex-start',
        marginTop: 4,
    },
    botBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 60,
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        marginTop: 12,
    },
}));

const directionFilterLabel = (intl: IntlShape, dir: 'all' | 'income' | 'expense') => {
    if (dir === 'income') {
        return intl.formatMessage({id: 'my_ledger.income', defaultMessage: '收入'});
    }
    if (dir === 'expense') {
        return intl.formatMessage({id: 'my_ledger.expense', defaultMessage: '支出'});
    }
    return intl.formatMessage({id: 'my_ledger.filter_all', defaultMessage: '全部'});
};

const monthStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

const MyLedgerScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const [entries, setEntries] = useState<CrmLedgerEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [month, setMonth] = useState(monthStr(new Date()));
    const [directionFilter, setDirectionFilter] = useState<'all' | CrmLedgerDirection>('all');
    const [search, setSearch] = useState('');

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
                    }
                } catch {
                    if (mounted) {
                        setEntries([]);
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

    const handleAdd = useCallback(() => {
        navigation.navigate(Screens.MY_CRM_LEDGER_FORM, {mode: 'create'});
    }, [navigation]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleAdd}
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
    }, [navigation, handleAdd, theme]);

    /** 打开与 finance_bot 的记账对话 */
    const openAiChat = useCallback(() => {
        goToScreen(
            FINANCE_BOT_CHAT.name,
            FINANCE_BOT_CHAT.title,
            FINANCE_BOT_CHAT.passProps,
            FINANCE_BOT_CHAT.options,
        );
    }, []);

    const handlePress = useCallback((entry: CrmLedgerEntry) => {
        navigation.navigate(Screens.MY_CRM_LEDGER_FORM, {mode: 'edit', entry});
    }, [navigation]);

    // 月份切换
    const shiftMonth = useCallback((delta: number) => {
        setMonth((prev) => {
            const [y, m] = prev.split('-').map(Number);
            const d = new Date(y, (m - 1) + delta, 1);
            return monthStr(d);
        });
    }, []);

    // 本月条目（entry_date 前 7 位 = YYYY-MM）
    const monthEntries = useMemo(() => entries.filter((e) => (e.entry_date || '').slice(0, 7) === month), [entries, month]);

    const summary = useMemo(() => {
        let income = 0;
        let expense = 0;
        for (const e of monthEntries) {
            if (e.direction === 'income') {
                income += e.amount;
            } else {
                expense += e.amount;
            }
        }
        return {income, expense, balance: income - expense};
    }, [monthEntries]);

    const keyword = search.trim().toLowerCase();
    const filtered = monthEntries.filter((e) => {
        if (directionFilter !== 'all' && e.direction !== directionFilter) {
            return false;
        }
        if (!keyword) {
            return true;
        }
        const hay = `${e.category || ''} ${e.counterparty || ''} ${e.remark || ''}`.toLowerCase();
        return hay.includes(keyword);
    });

    const renderItem = useCallback(({item}: {item: CrmLedgerEntry}) => (
        <TouchableOpacity
            style={styles.card}
            onPress={() => handlePress(item)}
            activeOpacity={0.7}
            testID={`my_ledger.entry.${item.id}`}
        >
            <View style={styles.cardLeft}>
                <Text
                    style={styles.cardTitle}
                    numberOfLines={1}
                >
                    {item.category || intl.formatMessage(item.direction === 'income' ? {id: 'my_ledger.income', defaultMessage: 'Income'} : {id: 'my_ledger.expense', defaultMessage: 'Expense'})}
                </Text>
                {(item.counterparty || item.entry_date) && (
                    <Text
                        style={styles.cardSub}
                        numberOfLines={1}
                    >
                        {[item.counterparty, item.entry_date].filter(Boolean).join(' · ')}
                    </Text>
                )}
                {item.from_bot && (
                    <View style={styles.botBadge}>
                        <Text style={styles.botBadgeText}>{'AI'}</Text>
                    </View>
                )}
            </View>
            <Text style={[styles.cardAmount, item.direction === 'income' ? styles.amountIncome : styles.amountExpense]}>
                {item.direction === 'income' ? '+' : '-'}{'¥'}{formatAmount(item.amount)}
            </Text>
        </TouchableOpacity>
    ), [styles, handlePress]);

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
            {/* AI 记账入口 */}
            <TouchableOpacity
                style={styles.aiEntry}
                onPress={openAiChat}
                activeOpacity={0.7}
                testID='my_ledger.ai_entry'
            >
                <View style={styles.aiEntryIcon}>
                    <CompassIcon
                        name='robot-happy'
                        size={22}
                        color={theme.buttonBg}
                    />
                </View>
                <Text style={styles.aiEntryText}>
                    {intl.formatMessage({id: 'my_ledger.ai_entry', defaultMessage: 'AI 记账：说句话就记一笔，自动入库'})}
                </Text>
                <Text style={styles.aiEntryArrow}>{'>'}</Text>
            </TouchableOpacity>

            {/* 月份切换 + 汇总 */}
            <View style={styles.monthRow}>
                <TouchableOpacity
                    style={styles.monthBtn}
                    onPress={() => shiftMonth(-1)}
                    testID='my_ledger.prev_month'
                >
                    <CompassIcon
                        name='chevron-left'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
                <Text style={styles.monthText}>{month}</Text>
                <TouchableOpacity
                    style={styles.monthBtn}
                    onPress={() => shiftMonth(1)}
                    testID='my_ledger.next_month'
                >
                    <CompassIcon
                        name='chevron-right'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            </View>
            <View style={styles.summaryCard}>
                <View style={styles.summaryItem}>
                    <Text style={styles.summaryLabel}>
                        {intl.formatMessage({id: 'my_ledger.income', defaultMessage: '收入'})}
                    </Text>
                    <Text style={[styles.summaryValue, styles.amountIncome]}>{'¥'}{formatAmount(summary.income)}</Text>
                </View>
                <View style={styles.summaryItem}>
                    <Text style={styles.summaryLabel}>
                        {intl.formatMessage({id: 'my_ledger.expense', defaultMessage: '支出'})}
                    </Text>
                    <Text style={[styles.summaryValue, styles.amountExpense]}>{'¥'}{formatAmount(summary.expense)}</Text>
                </View>
                <View style={styles.summaryItem}>
                    <Text style={styles.summaryLabel}>
                        {intl.formatMessage({id: 'my_ledger.balance', defaultMessage: '结余'})}
                    </Text>
                    <Text style={styles.summaryValue}>{'¥'}{formatAmount(summary.balance)}</Text>
                </View>
            </View>

            {/* 收支过滤 */}
            <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
            >
                {(['all', 'income', 'expense'] as const).map((dir) => (
                    <TouchableOpacity
                        key={dir}
                        style={[styles.filterChip, directionFilter === dir && styles.filterChipActive]}
                        onPress={() => setDirectionFilter(dir)}
                        testID={`my_ledger.filter.${dir}`}
                    >
                        <Text style={[styles.filterChipText, directionFilter === dir && styles.filterChipTextActive]}>
                            {directionFilterLabel(intl, dir)}
                        </Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>

            <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder={intl.formatMessage({id: 'my_ledger.search_placeholder', defaultMessage: '搜索分类 / 对方 / 备注'})}
                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                testID='my_ledger.search'
            />

            {filtered.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <CompassIcon
                        name='book-outline'
                        size={48}
                        color={changeOpacity(theme.centerChannelColor, 0.24)}
                    />
                    <Text style={styles.emptyText}>
                        {entries.length === 0 ?
                            intl.formatMessage({id: 'my_ledger.empty', defaultMessage: '暂无流水。点上方「AI 记账」或右上角 + 手动记账'}) :
                            intl.formatMessage({id: 'my_ledger.no_match', defaultMessage: '本月暂无匹配的流水'})}
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={filtered}
                    renderItem={renderItem}
                    keyExtractor={(item: CrmLedgerEntry) => item.id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_ledger.list'
                />
            )}
        </SafeAreaView>
    );
};

export default MyLedgerScreen;
