// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人打样单列表（挂在客户下，与联系人/订单同存 my-crm 插件）
// 对齐 webapp collab_samples_tab：状态筛选 全部/进行中/已完成，卡片 客户→数量→金额→交期
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, Alert, FlatList, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {deleteCrmSample, fetchCrmSamples, type CrmSample, type CrmSampleStatus} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

/** 打样状态：卡片徽章标签（对齐 webapp；cancelled 仅旧数据展示） */
const SAMPLE_STATUS_KEYS: Array<{key: CrmSampleStatus; labelId: string; defaultLabel: string}> = [
    {key: 'in_progress', labelId: 'my_samples.status_in_progress', defaultLabel: '进行中'},
    {key: 'completed', labelId: 'my_samples.status_completed', defaultLabel: '已完成'},
    {key: 'cancelled', labelId: 'my_samples.status_cancelled', defaultLabel: '已取消'},
];

/** 状态筛选（对齐 webapp：全部/进行中/已完成，无已取消项） */
const SAMPLE_TABS: Array<{key: 'all' | 'in_progress' | 'completed'; labelId: string; defaultLabel: string; statuses: CrmSampleStatus[] | null}> = [
    {key: 'all', labelId: 'my_samples.status_all', defaultLabel: '全部', statuses: null},
    {key: 'in_progress', labelId: 'my_samples.status_in_progress', defaultLabel: '进行中', statuses: ['in_progress']},
    {key: 'completed', labelId: 'my_samples.status_completed', defaultLabel: '已完成', statuses: ['completed']},
];

const statusMeta = (status: CrmSampleStatus, intl: IntlShape) => {
    const found = SAMPLE_STATUS_KEYS.find((s) => s.key === status) || SAMPLE_STATUS_KEYS[0];
    return {label: intl.formatMessage({id: found.labelId, defaultMessage: found.defaultLabel})};
};

/** 徽章颜色（进行中→主题蓝、已完成→绿、已取消→灰） */
const statusColor = (status: CrmSampleStatus, theme: Theme) => {
    if (status === 'completed') {
        return theme.onlineIndicator;
    }
    if (status === 'cancelled') {
        return theme.centerChannelColor;
    }
    return theme.buttonBg;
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
    statusBadge: {
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    statusText: {
        ...typography('Body', 50, 'SemiBold'),
    },
    deleteBtn: {
        padding: 4,
        marginLeft: 8,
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

/** 删除后本地过滤（提到模块级避免 setSamples 内三层嵌套回调） */
const filterOutById = (samples: CrmSample[], id: string) => samples.filter((s) => s.id !== id);

const MySamplesScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const [samples, setSamples] = useState<CrmSample[]>([]);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'completed'>('all');
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'my_crm.samples', defaultMessage: '打样管理'})});
    }, [navigation, intl]);

    const loadSamples = useCallback(async () => {
        try {
            const data = await fetchCrmSamples(serverUrl);
            setSamples(data);
        } catch {
            setSamples([]);
        } finally {
            setLoading(false);
        }
    }, [serverUrl]);

    useFocusEffect(
        useCallback(() => {
            loadSamples();
        }, [loadSamples]),
    );

    /** 右上角 + 号：进 AI 助手 DM，自动选中对应胶囊并预填提示词（对齐 webapp） */
    const openAssistantChat = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {
            botUsername: 'huaxian_bot',
            title: 'AI助手',
            direct: true,
            presetChip: 'sample',
        }, {topBar: {visible: false}});
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openAssistantChat}
                    testID='my_samples.add_button'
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

    // 对齐 webapp collab_samples_tab：搜索只匹配 品名+客户
    const keyword = search.trim().toLowerCase();
    const activeTab = SAMPLE_TABS.find((t) => t.key === statusFilter) || SAMPLE_TABS[0];
    const filtered = samples.filter((s) => {
        if (activeTab.statuses && !activeTab.statuses.includes(s.status)) {
            return false;
        }
        if (!keyword) {
            return true;
        }
        const hay = `${s.title} ${s.contact_name || ''}`.toLowerCase();
        return hay.includes(keyword);
    });

    const handlePress = useCallback((sample: CrmSample) => {
        navigation.navigate(Screens.MY_CRM_SAMPLE_FORM, {mode: 'edit', sample});
    }, [navigation]);

    const performDelete = useCallback(async (sample: CrmSample) => {
        const result = await deleteCrmSample(serverUrl, sample.id);
        if (result.ok) {
            setSamples((prev) => filterOutById(prev, sample.id));
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_samples.delete_failed', defaultMessage: '删除失败'}),
            );
        }
    }, [intl, serverUrl]);

    const handleDelete = useCallback((sample: CrmSample) => {
        Alert.alert(
            intl.formatMessage({id: 'my_samples.delete_title', defaultMessage: '删除打样单'}),
            intl.formatMessage({id: 'my_samples.delete_message', defaultMessage: '确定删除「{title}」？'}, {title: sample.title}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_samples.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: () => performDelete(sample),
                },
            ],
        );
    }, [intl, performDelete]);

    // 对齐 webapp collab_samples_tab 卡片：客户→数量→金额→交期，客户行纯文本
    const renderItem = useCallback(({item}: {item: CrmSample}) => {
        const meta = statusMeta(item.status, intl);
        const badgeColor = statusColor(item.status, theme);
        const badgeBg = changeOpacity(badgeColor, item.status === 'cancelled' ? 0.08 : 0.12);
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
                    <View style={[styles.statusBadge, {backgroundColor: badgeBg}]}>
                        <Text style={[styles.statusText, {color: badgeColor}]}>{meta.label}</Text>
                    </View>
                    <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => handleDelete(item)}
                        testID={`my_samples.sample_delete.${item.id}`}
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={18}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>
                {item.contact_name ? (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'my_samples.field.contact', defaultMessage: '客户'})}
                        </Text>
                        <Text
                            style={styles.cardValue}
                            numberOfLines={1}
                        >
                            {item.contact_name}
                        </Text>
                    </View>
                ) : null}
                {item.quantity > 0 && (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'my_samples.field.quantity', defaultMessage: '数量'})}
                        </Text>
                        <Text style={styles.cardValue}>{item.quantity}</Text>
                    </View>
                )}
                {item.amount > 0 && (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'my_samples.field.amount', defaultMessage: '金额'})}
                        </Text>
                        <Text style={styles.cardValue}>{`¥${item.amount}`}</Text>
                    </View>
                )}
                {item.expected_date ? (
                    <View style={styles.cardRow}>
                        <Text style={styles.cardLabel}>
                            {intl.formatMessage({id: 'my_samples.due_date', defaultMessage: '预计交期'})}
                        </Text>
                        <Text style={styles.cardValue}>
                            {item.expected_date}
                        </Text>
                    </View>
                ) : null}
            </TouchableOpacity>
        );
    }, [styles, theme, handlePress, handleDelete, intl]);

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
            {/* 状态 Tab 条（同 ERP 项目页：全部/进行中/已完成） */}
            <View style={styles.tabs}>
                {SAMPLE_TABS.map((tab) => {
                    const active = statusFilter === tab.key;
                    return (
                        <TouchableOpacity
                            key={tab.key}
                            style={[styles.tab, active && styles.tabActive]}
                            onPress={() => setStatusFilter(tab.key)}
                            testID={`my_samples.filter.${tab.key}`}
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
                    placeholder={intl.formatMessage({id: 'my_samples.search_placeholder', defaultMessage: '搜索品名 / 客户'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.32)}
                    testID='my_samples.search'
                />
            </View>

            <FlatList
                data={filtered}
                renderItem={renderItem}
                keyExtractor={(item: CrmSample) => item.id}
                contentContainerStyle={filtered.length === 0 ? styles.emptyContainer : styles.listContent}
                ListEmptyComponent={
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'my_samples.empty', defaultMessage: '暂无数据'})}
                    </Text>
                }
                showsVerticalScrollIndicator={false}
                testID='my_samples.list'
            />
        </SafeAreaView>
    );
};

export default MySamplesScreen;
