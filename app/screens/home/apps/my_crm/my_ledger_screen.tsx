// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人流水账列表：提示卡 + 收支筛选胶囊（订单管理同款）+ 年/月选择（全年=只看年）
// + 期间汇总 + AI 记账入口（右上角机器人）+ 手动编辑（点卡片）
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchCrmLedger, type CrmLedgerDirection, type CrmLedgerEntry, type CrmLedgerPartyType} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

const formatAmount = (amount: number) => amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});

/** 往来方筛选（与表单三态一致；全部=不过滤） */
const PARTY_FILTERS = [
    {key: 'all', id: 'my_ledger.filter_all', defaultMessage: '全部'},
    {key: 'customer', id: 'my_ledger.party_customer', defaultMessage: '客户'},
    {key: 'supplier', id: 'my_ledger.party_supplier', defaultMessage: '供应商'},
    {key: 'other', id: 'my_ledger.party_other', defaultMessage: '其他'},
] as const;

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

    // 收支筛选 / 月份选择：订单管理同款胶囊（灰底，激活主题色实底+白字）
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

    // 年份步进
    yearRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 8,
    },
    yearBtn: {
        padding: 4,
    },
    yearText: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginHorizontal: 12,
        minWidth: 56,
        textAlign: 'center',
    },

    // 月份胶囊（全年 + 1~12月，横向滚动；ScrollView 默认 flexGrow:1 需归零）
    monthBar: {
        flexDirection: 'row',
        flexGrow: 0,
        flexShrink: 0,
        marginTop: 8,
    },
    monthBarContent: {
        flexDirection: 'row',
        flexGrow: 0,
        paddingHorizontal: 12,
        gap: 8,
    },
    monthChip: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 14,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    monthChipActive: {
        backgroundColor: theme.buttonBg,
    },
    monthChipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    monthChipTextActive: {
        color: theme.buttonColor,
    },

    // 期间汇总（跟随年/月选择）
    summaryCard: {
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 8,
        padding: 16,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    summaryPeriod: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        marginBottom: 8,
    },
    summaryRow: {
        flexDirection: 'row',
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
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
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

const pad2 = (n: number) => String(n).padStart(2, '0');

const MyLedgerScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const now = new Date();
    const [entries, setEntries] = useState<CrmLedgerEntry[]>([]);
    const [loading, setLoading] = useState(true);

    // 日期选择：年 + 月（0 = 全年，只看该年）
    const [year, setYear] = useState(now.getFullYear());
    const [month, setMonth] = useState<number>(now.getMonth() + 1);
    const [directionFilter, setDirectionFilter] = useState<'all' | CrmLedgerDirection>('all');
    const [partyFilter, setPartyFilter] = useState<'all' | CrmLedgerPartyType>('all');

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

    // 期间条目：选月按 YYYY-MM 前缀，全年按 YYYY 前缀
    const dateEntries = useMemo(() => {
        if (month > 0) {
            const prefix = `${year}-${pad2(month)}`;
            return entries.filter((e) => (e.entry_date || '').slice(0, 7) === prefix);
        }
        const yearStr = String(year);
        return entries.filter((e) => (e.entry_date || '').slice(0, 4) === yearStr);
    }, [entries, year, month]);

    // 往来方筛选（汇总跟随往来方但不跟随收支Tab，保持收入/支出/结余三列口径）
    const partyEntries = useMemo(() => (
        partyFilter === 'all' ? dateEntries : dateEntries.filter((e) => e.counterparty_type === partyFilter)
    ), [dateEntries, partyFilter]);

    const summary = useMemo(() => {
        let income = 0;
        let expense = 0;
        for (const e of partyEntries) {
            if (e.direction === 'income') {
                income += e.amount;
            } else {
                expense += e.amount;
            }
        }
        return {income, expense, balance: income - expense};
    }, [partyEntries]);

    const filtered = partyEntries.filter((e) => directionFilter === 'all' || e.direction === directionFilter);

    // 月份胶囊标签（本地化短月名，如 zh「1月」/ en「Jan」）
    const monthLabel = useCallback((m: number) => (
        new Date(year, m - 1, 1).toLocaleDateString(intl.locale, {month: 'short'})
    ), [year, intl.locale]);

    const periodLabel = month > 0 ? `${year}-${pad2(month)}` : `${year}`;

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
    ), [styles, handlePress, intl]);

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

    const emptyNode = entries.length === 0 ? (
        <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: 'my_ledger.empty', defaultMessage: '暂无流水，点击右上角 + 记一笔'})}
            </Text>
        </View>
    ) : (
        <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: 'my_ledger.no_match', defaultMessage: '本期暂无流水'})}
            </Text>
        </View>
    );

    return (
        <SafeAreaView
            style={styles.container}
            edges={['bottom', 'left', 'right']}
        >
            {/* 收支筛选（订单管理同款胶囊） */}
            <View style={styles.tabs}>
                {(['all', 'income', 'expense'] as const).map((dir) => (
                    <TouchableOpacity
                        key={dir}
                        style={[styles.tab, directionFilter === dir && styles.tabActive]}
                        onPress={() => setDirectionFilter(dir)}
                        testID={`my_ledger.filter.${dir}`}
                    >
                        <Text style={[styles.tabText, directionFilter === dir && styles.tabTextActive]}>
                            {directionFilterLabel(intl, dir)}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            {/* 年份步进 + 月份选择（全年 = 只看该年） */}
            <View style={styles.yearRow}>
                <TouchableOpacity
                    style={styles.yearBtn}
                    onPress={() => setYear((y) => y - 1)}
                    testID='my_ledger.prev_year'
                >
                    <CompassIcon
                        name='chevron-left'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
                <Text style={styles.yearText}>{year}</Text>
                <TouchableOpacity
                    style={styles.yearBtn}
                    onPress={() => setYear((y) => y + 1)}
                    testID='my_ledger.next_year'
                >
                    <CompassIcon
                        name='chevron-right'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            </View>
            <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                style={styles.monthBar}
                contentContainerStyle={styles.monthBarContent}
            >
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
                    const active = month === m;
                    return (
                        <TouchableOpacity
                            key={m}
                            style={[styles.monthChip, active && styles.monthChipActive]}
                            onPress={() => setMonth(m)}
                            testID={`my_ledger.month.${m}`}
                        >
                            <Text style={[styles.monthChipText, active && styles.monthChipTextActive]}>
                                {m === 0 ?
                                    intl.formatMessage({id: 'my_ledger.month_all', defaultMessage: '全年'}) :
                                    monthLabel(m)}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {/* 分类筛选（横向胶囊，月份栏同款） */}
            <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                style={styles.monthBar}
                contentContainerStyle={styles.monthBarContent}
            >
                {PARTY_FILTERS.map((pf) => {
                    const active = partyFilter === pf.key;
                    return (
                        <TouchableOpacity
                            key={pf.key}
                            style={[styles.monthChip, active && styles.monthChipActive]}
                            onPress={() => setPartyFilter(pf.key)}
                            testID={`my_ledger.party_filter.${pf.key}`}
                        >
                            <Text style={[styles.monthChipText, active && styles.monthChipTextActive]}>
                                {intl.formatMessage(pf)}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {/* 期间汇总（跟随年/月/往来方选择） */}
            <View style={styles.summaryCard}>
                <Text style={styles.summaryPeriod}>
                    {partyFilter === 'all' ?
                        periodLabel :
                        `${periodLabel} · ${intl.formatMessage(PARTY_FILTERS.find((pf) => pf.key === partyFilter) || PARTY_FILTERS[0])}`}
                </Text>
                <View style={styles.summaryRow}>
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
            </View>

            {filtered.length === 0 ? emptyNode : (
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
