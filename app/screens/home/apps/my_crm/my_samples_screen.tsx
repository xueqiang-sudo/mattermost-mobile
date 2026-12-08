// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人打样单列表（挂在客户下，与联系人/订单同存 my-crm 插件）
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

import {fetchCrmSamples, type CrmSample, type CrmSampleStatus} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmSamples: {contactId?: string; contactName?: string} | undefined;
};

/** 打样阶段：标签 + 颜色 */
const SAMPLE_STATUS_KEYS: Array<{key: CrmSampleStatus | 'all'; labelId: string; defaultLabel: string; color: string}> = [
    {key: 'all', labelId: 'my_samples.status_all', defaultLabel: 'All', color: ''},
    {key: 'pending', labelId: 'my_samples.status_pending', defaultLabel: 'Pending', color: '#F59E0B'},
    {key: 'quoted', labelId: 'my_samples.status_quoted', defaultLabel: 'Quoted', color: '#03A9F4'},
    {key: 'sampling', labelId: 'my_samples.status_sampling', defaultLabel: 'Sampling', color: '#2196F3'},
    {key: 'shipped', labelId: 'my_samples.status_shipped', defaultLabel: 'Shipped', color: '#9C27B0'},
    {key: 'confirmed', labelId: 'my_samples.status_confirmed', defaultLabel: 'Confirmed', color: '#4CAF50'},
    {key: 'rework', labelId: 'my_samples.status_rework', defaultLabel: 'Rework', color: '#F44336'},
    {key: 'cancelled', labelId: 'my_samples.status_cancelled', defaultLabel: 'Cancelled', color: '#9E9E9E'},
];

const statusMeta = (status: CrmSampleStatus, intl: IntlShape) => {
    const found = SAMPLE_STATUS_KEYS.find((s) => s.key === status) || SAMPLE_STATUS_KEYS[0];
    return {...found, label: intl.formatMessage({id: found.labelId, defaultMessage: found.defaultLabel})};
};

const formatAmount = (amount: number) => {
    if (!amount) {
        return '';
    }
    return amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});
};

/** 交样日期是否临近（3 天内）或已过期 */
const dateUrgency = (expectedDate?: string): 'none' | 'soon' | 'overdue' => {
    if (!expectedDate || expectedDate.length !== 10) {
        return 'none';
    }
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    if (expectedDate < todayStr) {
        return 'overdue';
    }
    const diff = new Date(expectedDate).getTime() - new Date(todayStr).getTime();
    return diff <= 3 * 86400000 ? 'soon' : 'none';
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
    dateTextUrgent: {
        color: '#F44336',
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

const MySamplesScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmSamples'>>();

    const scopedContactId = route.params?.contactId;
    const scopedContactName = route.params?.contactName;

    const [samples, setSamples] = useState<CrmSample[]>([]);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState<CrmSampleStatus | 'all'>('all');
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        const title = scopedContactName ?
            intl.formatMessage({id: 'my_crm.samples_of', defaultMessage: '{name}的打样'}, {name: scopedContactName}) :
            intl.formatMessage({id: 'my_crm.samples', defaultMessage: '打样管理'});
        navigation.setOptions({title});
    }, [navigation, intl, scopedContactName]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const all = await fetchCrmSamples(serverUrl);
                    const data = scopedContactId ? all.filter((s) => s.contact_id === scopedContactId) : all;
                    if (mounted) {
                        setSamples(data);
                    }
                } catch {
                    if (mounted) {
                        setSamples([]);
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
            '打样管理',
            {botUsername: 'prod_bot', title: '打样管理', showCollabMenu: true},
            {topBar: {visible: false}},
        );
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openBotChat}
                    testID='my_samples.bot_button'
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
    const filtered = samples.filter((s) => {
        if (statusFilter !== 'all' && s.status !== statusFilter) {
            return false;
        }
        if (!keyword) {
            return true;
        }
        const hay = `${s.title} ${s.contact_name} ${s.remark || ''}`.toLowerCase();
        return hay.includes(keyword);
    });

    const handlePress = useCallback((sample: CrmSample) => {
        navigation.navigate(Screens.MY_CRM_SAMPLE_DETAIL, {sampleId: sample.id});
    }, [navigation]);

    const renderItem = useCallback(({item}: {item: CrmSample}) => {
        const meta = statusMeta(item.status, intl);
        const urgency = dateUrgency(item.expected_date);
        return (
            <TouchableOpacity
                style={styles.card}
                onPress={() => handlePress(item)}
                activeOpacity={0.7}
                testID={`my_samples.sample.${item.id}`}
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
                    onPress={() => navigation.navigate(Screens.MY_CRM_CONTACT_DETAIL, {
                        contactId: item.contact_id,
                        type: 'customer' as never,
                    })}
                    style={styles.cardContact}
                >
                    <Text
                        style={styles.cardContact}
                        numberOfLines={1}
                    >
                        {`${intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: 'Customer'})} · ${item.contact_name}`}
                    </Text>
                </TouchableOpacity>
                <View style={styles.cardMeta}>
                    {Boolean(item.amount) && (
                        <Text style={styles.amountText}>{'¥'}{formatAmount(item.amount)}</Text>
                    )}
                    {Boolean(item.quantity) && (
                        <Text style={styles.metaText}>{'×'}{item.quantity}</Text>
                    )}
                    <View style={{flex: 1}}/>
                    {Boolean(item.expected_date) && (
                        <Text style={[styles.dateText, urgency !== 'none' && styles.dateTextUrgent]}>
                            {`${intl.formatMessage({id: 'my_samples.due_date', defaultMessage: 'Due'})} ${item.expected_date}`}
                        </Text>
                    )}
                </View>
            </TouchableOpacity>
        );
    }, [styles, handlePress, intl, navigation]);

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
                {SAMPLE_STATUS_KEYS.map((s) => {
                    const count = s.key === 'all' ?
                        samples.length :
                        samples.filter((sm) => sm.status === s.key).length;
                    const active = statusFilter === s.key;
                    return (
                        <TouchableOpacity
                            key={s.key}
                            style={[styles.statusTab, active && styles.statusTabActive]}
                            onPress={() => setStatusFilter(s.key)}
                            testID={`my_samples.filter.${s.key}`}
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
                placeholder={intl.formatMessage({id: 'my_samples.search_placeholder', defaultMessage: '搜索品名 / 客户'})}
                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                testID='my_samples.search'
            />
            {filtered.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>
                        {samples.length === 0 ?
                            intl.formatMessage({id: 'my_samples.empty', defaultMessage: '暂无打样，请点击右上角机器人添加打样'}) :
                            intl.formatMessage({id: 'my_samples.no_match', defaultMessage: '没有匹配的打样单'})}
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={filtered}
                    renderItem={renderItem}
                    keyExtractor={(item: CrmSample) => item.id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_samples.list'
                />
            )}
        </SafeAreaView>
    );
};

export default MySamplesScreen;
