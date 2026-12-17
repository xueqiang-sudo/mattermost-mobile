// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 工单名下开机单（生产计划卡片「开机单」按钮进入，与 webapp manufacturing_ssr_list 对齐）：
// 按 work_order 过滤查 SSR 列表（SSR_QUERY_API.md 接口二），逐张拉明细
// （接口一：主字段 + 5 子表一次全返回）全部展开显示。

import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    RefreshControl,
    ScrollView,
    Text,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchItemNames, fetchSSRDetail, fetchSSRsByWorkOrder} from './erp_api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {
    navigation: StackNavigationProp<any>;
    route: {params: {workOrder: string}};
};

type SSRPhaseColors = Record<string, string>;

const PHASE_COLORS: SSRPhaseColors = {
    '待上机': '#9ca3af',
    '上机中': '#3b82f6',
    '生产中': '#22c55e',
    '已完成': '#16a34a',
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
    scrollContent: {
        padding: 16,
        paddingBottom: 32,
    },
    section: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 10,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    sectionTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginBottom: 8,
    },
    sectionTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    phaseBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
    },
    phaseText: {
        ...typography('Body', 50, 'SemiBold'),
    },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 2,
        gap: 12,
    },
    label: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    value: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
        textAlign: 'right',
    },
    subTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginTop: 8,
        marginBottom: 4,
    },
    subRow: {
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    emptyText: {
        color: changeOpacity(theme.centerChannelColor, 0.32),
        ...typography('Body', 100, 'Regular'),
        paddingVertical: 16,
        textAlign: 'center',
    },
}));

const formatDate = (val: any) => {
    if (!val) {
        return '-';
    }
    return String(val).slice(0, 10);
};

const formatDateTime = (val: any) => {
    if (!val) {
        return '-';
    }
    const d = new Date(val);
    if (isNaN(d.getTime())) {
        return String(val).slice(0, 16);
    }
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
};

const formatNumber = (val: any) => {
    if (val == null) {
        return '-';
    }
    return String(val);
};

/** 拉单张 SSR 明细，失败归 null（模块级函数，避免回调深层嵌套） */
async function fetchSSRDetailOrNull(serverUrl: string, name: string): Promise<any> {
    try {
        return await fetchSSRDetail(serverUrl, name);
    } catch {
        return null;
    }
}

const SSRsForWorkOrderScreen = ({navigation, route}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const workOrder = route.params?.workOrder || '';

    const [ssrs, setSsrs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'erp.ssr', defaultMessage: 'Startup Records'})});
    }, [navigation, intl]);

    const loadData = useCallback(async () => {
        try {
            const list = await fetchSSRsByWorkOrder(serverUrl, workOrder);
            const details = await Promise.all(
                (list || []).map((s: any) => fetchSSRDetailOrNull(serverUrl, s.name)),
            );
            const loaded = details.filter((d: any) => d != null);

            // 产品编码 → 产品名（失败回退仅编码）
            const map = await fetchItemNames(serverUrl, loaded.map((s: any) => s.production_item || ''));
            setSsrs(loaded.map((s: any) => ({...s, item_name: map[s.production_item || ''] || ''})));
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
    }, [serverUrl, workOrder, intl]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    // 主字段配置（与 webapp getSSRConfigs / mobile SSR 详情屏一致，SSR_QUERY_API.md 口径）
    const mainFields = [
        {key: 'work_order', label: intl.formatMessage({id: 'erp.ssr.field.work_order', defaultMessage: '工单'})},
        {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product_code', defaultMessage: 'Product Code'})},
        {key: 'item_name', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
        {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
        {key: 'batch_no', label: intl.formatMessage({id: 'erp.ssr.field.batch_no', defaultMessage: '生产批次'})},
        {key: 'startup_date', label: intl.formatMessage({id: 'erp.ssr.field.startup_date', defaultMessage: '开机日期'}), format: formatDate},
        {key: 'attempt_count', label: intl.formatMessage({id: 'erp.ssr.field.attempt_count', defaultMessage: '尝试次数'}), format: formatNumber},
        {key: 'env_air_temp', label: intl.formatMessage({id: 'erp.ssr.field.env_air_temp', defaultMessage: '风温(°C)'}), format: formatNumber},
        {key: 'env_air_speed', label: intl.formatMessage({id: 'erp.ssr.field.env_air_speed', defaultMessage: '风速(m/s)'}), format: formatNumber},
        {key: 'env_check_result', label: intl.formatMessage({id: 'erp.ssr.field.env_check_result', defaultMessage: '环境检测结果'})},
        {key: 'oil_observation', label: intl.formatMessage({id: 'erp.ssr.field.oil_observation', defaultMessage: '油剂观察'})},
        {key: 'first_qc_count', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_count', defaultMessage: '质检轮次'}), format: formatNumber},
        {key: 'first_check_result', label: intl.formatMessage({id: 'erp.ssr.field.first_check_result', defaultMessage: '首检结果'})},
        {key: 'first_qc_inspection', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_inspection', defaultMessage: '首批质检单'})},
        {key: 'actual_mb_ratio', label: intl.formatMessage({id: 'erp.ssr.field.actual_mb_ratio', defaultMessage: '母粒添加比(%)'}), format: formatNumber},
        {key: 'actual_spin_temp_zone1', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone1', defaultMessage: '纺温一区(°C)'}), format: formatNumber},
        {key: 'actual_spin_temp_zone2', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone2', defaultMessage: '纺温二区(°C)'}), format: formatNumber},
        {key: 'actual_spin_temp_zone3', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone3', defaultMessage: '纺温三区(°C)'}), format: formatNumber},
        {key: 'actual_spin_speed', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_speed', defaultMessage: '纺速(m/min)'}), format: formatNumber},
        {key: 'actual_roll_weight', label: intl.formatMessage({id: 'erp.ssr.field.actual_roll_weight', defaultMessage: '定重(kg)'}), format: formatNumber},
    ];

    // 5 子表配置（SSR_QUERY_API.md 子表口径）
    const subLists = [
        {
            title: intl.formatMessage({id: 'erp.ssr.sublist.attempts', defaultMessage: '上机尝试记录'}),
            dataKey: 'attempt_logs',
            fields: [
                {key: 'attempt_no', label: intl.formatMessage({id: 'erp.ssr.field.attempt_no', defaultMessage: '序号'}), format: formatNumber},
                {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '结果'})},
                {key: 'duration', label: intl.formatMessage({id: 'erp.ssr.field.duration', defaultMessage: '耗时(分钟)'}), format: formatNumber},
                {key: 'start_time', label: intl.formatMessage({id: 'erp.ssr.field.start_time', defaultMessage: '开始时间'}), format: formatDateTime},
                {key: 'end_time', label: intl.formatMessage({id: 'erp.ssr.field.end_time', defaultMessage: '结束时间'}), format: formatDateTime},
                {key: 'adjustment', label: intl.formatMessage({id: 'erp.ssr.field.adjustment', defaultMessage: '调整措施'})},
                {key: 'report_note', label: intl.formatMessage({id: 'erp.ssr.field.report_note', defaultMessage: '汇报说明'})},
            ],
        },
        {
            title: intl.formatMessage({id: 'erp.ssr.sublist.ratio_logs', defaultMessage: '配比微调记录'}),
            dataKey: 'ratio_logs',
            fields: [
                {key: 'item_code', label: intl.formatMessage({id: 'erp.field.item_code', defaultMessage: 'Item Code'})},
                {key: 'std_ratio', label: intl.formatMessage({id: 'erp.ssr.field.std_ratio', defaultMessage: '标准比例(%)'}), format: formatNumber},
                {key: 'actual_ratio', label: intl.formatMessage({id: 'erp.ssr.field.actual_ratio', defaultMessage: '实际比例(%)'}), format: formatNumber},
                {key: 'reason', label: intl.formatMessage({id: 'erp.ssr.field.reason', defaultMessage: '微调原因'})},
                {key: 'adjusted_by', label: intl.formatMessage({id: 'erp.ssr.field.adjusted_by', defaultMessage: '调整人'})},
            ],
        },
        {
            title: intl.formatMessage({id: 'erp.ssr.sublist.color_logs', defaultMessage: '对色记录'}),
            dataKey: 'color_logs',
            fields: [
                {key: 'round_no', label: intl.formatMessage({id: 'erp.ssr.field.round_no', defaultMessage: '轮次'}), format: formatNumber},
                {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '结果'})},
                {key: 'colorist', label: intl.formatMessage({id: 'erp.ssr.field.colorist', defaultMessage: '对色人'})},
                {key: 'match_time', label: intl.formatMessage({id: 'erp.ssr.field.match_time', defaultMessage: '对色时间'}), format: formatDateTime},
                {key: 'notes', label: intl.formatMessage({id: 'erp.ssr.field.notes', defaultMessage: '备注'})},
            ],
        },
        {
            title: intl.formatMessage({id: 'erp.ssr.sublist.first_qc_logs', defaultMessage: '首批质检记录'}),
            dataKey: 'first_qc_logs',
            fields: [
                {key: 'qc_round', label: intl.formatMessage({id: 'erp.ssr.field.qc_round', defaultMessage: '质检轮次'}), format: formatNumber},
                {key: 'check_result', label: intl.formatMessage({id: 'erp.ssr.field.check_result', defaultMessage: '本轮结果'})},
                {key: 'quality_inspection', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_inspection', defaultMessage: '首批质检单'})},
                {key: 'remarks', label: intl.formatMessage({id: 'erp.ssr.field.notes', defaultMessage: '备注'})},
            ],
        },
        {
            title: intl.formatMessage({id: 'erp.ssr.sublist.incident_logs', defaultMessage: '生产异常记录'}),
            dataKey: 'incident_logs',
            fields: [
                {key: 'incident_type', label: intl.formatMessage({id: 'erp.ssr.field.incident_type', defaultMessage: '异常类型'})},
                {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '结果'})},
                {key: 'incident_time', label: intl.formatMessage({id: 'erp.ssr.field.incident_time', defaultMessage: '发生时间'}), format: formatDateTime},
                {key: 'phenomenon', label: intl.formatMessage({id: 'erp.ssr.field.phenomenon', defaultMessage: '现象'})},
                {key: 'action_taken', label: intl.formatMessage({id: 'erp.ssr.field.action_taken', defaultMessage: '处理措施'})},
            ],
        },
    ];

    // 渲染一行「标签: 值」（模块级函数避免深嵌套）
    const renderRow = (field: {key: string; label: string; format?: (v: any) => string}, data: any) => (
        <View
            key={field.key}
            style={styles.row}
        >
            <Text style={styles.label}>{field.label}</Text>
            <Text style={styles.value}>
                {field.format ? field.format(data[field.key]) : String(data[field.key] ?? '-')}
            </Text>
        </View>
    );

    // 渲染一组字段行（fields.map 收进普通函数，避免 subLists.map→rows.map→fields.map 三层回调）
    const renderFieldList = (fields: Array<{key: string; label: string; format?: (v: any) => string}>, data: any) =>
        fields.map((field) => renderRow(field, data));

    const renderSSR = (ssr: any) => {
        const phase = ssr.startup_phase;
        const phaseColor = phase ? (PHASE_COLORS[phase] || theme.buttonBg) : changeOpacity(theme.centerChannelColor, 0.4);
        return (
            <View
                key={ssr.name}
                style={styles.section}
            >
                <View style={styles.sectionTitleRow}>
                    <Text
                        style={styles.sectionTitle}
                        numberOfLines={1}
                    >
                        {ssr.name}
                    </Text>
                    {phase && (
                        <View style={[styles.phaseBadge, {backgroundColor: changeOpacity(phaseColor, 0.12)}]}>
                            <Text style={[styles.phaseText, {color: phaseColor}]}>{phase}</Text>
                        </View>
                    )}
                </View>
                {mainFields.map((field) => renderRow(field, ssr))}
                {subLists.map((sub) => {
                    const rows = ssr[sub.dataKey] || [];
                    if (rows.length === 0) {
                        return null;
                    }
                    return (
                        <View key={sub.dataKey}>
                            <Text style={styles.subTitle}>{sub.title}</Text>
                            {rows.map((row: any, i: number) => (
                                <View
                                    key={i}
                                    style={styles.subRow}
                                >
                                    {renderFieldList(sub.fields, row)}
                                </View>
                            ))}
                        </View>
                    );
                })}
            </View>
        );
    };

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
            <ScrollView
                style={styles.container}
                contentContainerStyle={styles.scrollContent}
                refreshControl={(
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={() => {
                            setRefreshing(true);
                            loadData();
                        }}
                    />
                )}
                showsVerticalScrollIndicator={false}
            >
                {ssrs.length === 0 ? (
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'erp.mfg.ssr.empty', defaultMessage: 'No startup records for this work order'})}
                    </Text>
                ) : ssrs.map(renderSSR)}
            </ScrollView>
        </SafeAreaView>
    );
};

export default SSRsForWorkOrderScreen;
