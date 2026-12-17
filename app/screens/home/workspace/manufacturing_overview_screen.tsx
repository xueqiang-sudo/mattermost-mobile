// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 生产制造总览：统计块 + 产线（Plant Floor）分组在产状态 + 快捷入口
// 数据：Workstation（骨架）+ SSR 在产（上机中/生产中）+ Job Card 作业中，按机台归并

import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    RefreshControl,
    ScrollView,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {erpCount, fetchJobCards, fetchSpinningStartupRecords, fetchWorkstations} from './erp_api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {
    navigation: StackNavigationProp<any>;
};

type Stats = {
    workOrdersInProcess: number;
    ssrToday: number;
    ssrProducing: number;
    jobCardsActive: number;
};

type FloorGroup = {
    floor: string;
    workstations: Array<{
        name: string;
        displayName: string;
        ssr?: any;
        jobCards: any[];
    }>;
};

const PHASE_COLORS: Record<string, string> = {
    '待上机': '#9ca3af',
    '上机中': '#3b82f6',
    '生产中': '#22c55e',
    '已完成': '#16a34a',
};

// 提取为模块级函数，避免 map 嵌套超过 3 层（max-nested-callbacks）
const getOperationNames = (jobCards: any[]): string[] => {
    return jobCards.map((j) => j.operation).filter(Boolean);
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
    },
    statsRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 16,
    },
    statBox: {
        flex: 1,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 10,
        padding: 12,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    statValue: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.buttonBg,
    },
    statLabel: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 2,
        textAlign: 'center',
    },
    sectionTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginTop: 8,
        marginBottom: 8,
    },
    floorCard: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    floorName: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    wsRow: {
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    wsHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    wsDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    wsName: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    phaseBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
    },
    phaseText: {
        ...typography('Body', 50, 'SemiBold'),
    },
    wsDetail: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 4,
    },
    quickRow: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 8,
    },
    quickButton: {
        flex: 1,
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
        borderRadius: 10,
        padding: 14,
        alignItems: 'center',
    },
    quickText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    emptyText: {
        color: changeOpacity(theme.centerChannelColor, 0.32),
        ...typography('Body', 100, 'Regular'),
        paddingVertical: 16,
        textAlign: 'center',
    },
}));

const ManufacturingOverviewScreen = ({navigation}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);

    const [stats, setStats] = useState<Stats | null>(null);
    const [floors, setFloors] = useState<FloorGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'erp.manufacturing', defaultMessage: '生产制造'})});
    }, [navigation, intl]);

    const loadData = useCallback(async () => {
        try {
            const today = new Date();
            const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            const [workOrdersInProcess, ssrToday, ssrProducing, jobCardsActive, workstations, ssrActive, jobCardsRunning] = await Promise.all([
                erpCount(serverUrl, 'Work Order', [['status', '=', 'In Process'], ['docstatus', '<', 2]]),
                erpCount(serverUrl, 'Spinning Startup Record', [['startup_date', '=', todayStr]]),
                erpCount(serverUrl, 'Spinning Startup Record', [['startup_phase', '=', '生产中']]),
                erpCount(serverUrl, 'Job Card', [['status', 'in', ['Open', 'Material Transferred', 'Work In Progress']], ['docstatus', '<', 2]]),
                fetchWorkstations(serverUrl, [['disabled', '=', 0]]),
                fetchSpinningStartupRecords(serverUrl, [['startup_phase', 'in', ['上机中', '生产中']]]),
                fetchJobCards(serverUrl, [['status', 'in', ['Open', 'Material Transferred', 'Work In Progress']], ['docstatus', '<', 2]]),
            ]);

            setStats({workOrdersInProcess, ssrToday, ssrProducing, jobCardsActive});

            // 按机台归并 SSR 与 Job Card，再按产线（plant_floor）分组
            const ssrByWs = new Map<string, any>();
            for (const ssr of ssrActive) {
                if (ssr.workstation) {
                    ssrByWs.set(ssr.workstation, ssr);
                }
            }
            const jobsByWs = new Map<string, any[]>();
            for (const jc of jobCardsRunning) {
                if (jc.workstation) {
                    const list = jobsByWs.get(jc.workstation) || [];
                    list.push(jc);
                    jobsByWs.set(jc.workstation, list);
                }
            }

            const ungrouped = intl.formatMessage({id: 'erp.manufacturing.ungrouped', defaultMessage: '未分组'});
            const groups = new Map<string, FloorGroup>();
            for (const ws of workstations) {
                const floor = ws.plant_floor || ungrouped;
                let group = groups.get(floor);
                if (!group) {
                    group = {floor, workstations: []};
                    groups.set(floor, group);
                }
                group.workstations.push({
                    name: ws.name,
                    displayName: ws.workstation_name || ws.name,
                    ssr: ssrByWs.get(ws.name),
                    jobCards: jobsByWs.get(ws.name) || [],
                });
            }

            // 有在产数据但不在机台清单里的（兜底，正常不会出现）
            const known = new Set(workstations.map((w: any) => w.name));
            for (const [wsName, ssr] of ssrByWs.entries()) {
                if (!known.has(wsName)) {
                    let group = groups.get(ungrouped);
                    if (!group) {
                        group = {floor: ungrouped, workstations: []};
                        groups.set(ungrouped, group);
                    }
                    group.workstations.push({
                        name: wsName,
                        displayName: wsName,
                        ssr,
                        jobCards: jobsByWs.get(wsName) || [],
                    });
                }
            }

            setFloors(Array.from(groups.values()));
        } catch (e: any) {
            Alert.alert(
                intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                e?.message || String(e),
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [serverUrl, intl]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const handleSsrPress = useCallback((ssrName: string) => {
        navigation.navigate('ErpSsrDetail', {name: ssrName});
    }, [navigation]);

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
                {stats && (
                    <View style={styles.statsRow}>
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{stats.workOrdersInProcess}</Text>
                            <Text style={styles.statLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.work_orders', defaultMessage: '进行中工单'})}</Text>
                        </View>
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{stats.ssrToday}</Text>
                            <Text style={styles.statLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.ssr_today', defaultMessage: '今日开机'})}</Text>
                        </View>
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{stats.ssrProducing}</Text>
                            <Text style={styles.statLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.producing', defaultMessage: '生产中机台'})}</Text>
                        </View>
                        <View style={styles.statBox}>
                            <Text style={styles.statValue}>{stats.jobCardsActive}</Text>
                            <Text style={styles.statLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.active_jobs', defaultMessage: '在产工序'})}</Text>
                        </View>
                    </View>
                )}

                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: 'erp.manufacturing.floors', defaultMessage: '产线在产状态'})}
                </Text>
                {floors.length === 0 ? (
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'erp.manufacturing.empty', defaultMessage: '暂无机台数据'})}
                    </Text>
                ) : floors.map((group) => (
                    <View
                        key={group.floor}
                        style={styles.floorCard}
                    >
                        <Text style={styles.floorName}>{group.floor}</Text>
                        {group.workstations.map((ws) => {
                            const phase = ws.ssr?.startup_phase;
                            const phaseColor = phase ? (PHASE_COLORS[phase] || theme.buttonBg) : changeOpacity(theme.centerChannelColor, 0.24);
                            const opNames = getOperationNames(ws.jobCards);
                            return (
                                <View
                                    key={ws.name}
                                    style={styles.wsRow}
                                >
                                    <TouchableOpacity
                                        style={styles.wsHeader}
                                        activeOpacity={ws.ssr ? 0.7 : 1}
                                        onPress={ws.ssr ? () => handleSsrPress(ws.ssr.name) : undefined}
                                    >
                                        <View style={[styles.wsDot, {backgroundColor: phaseColor}]}/>
                                        <Text style={styles.wsName}>{ws.displayName}</Text>
                                        {phase && (
                                            <View style={[styles.phaseBadge, {backgroundColor: changeOpacity(phaseColor, 0.12)}]}>
                                                <Text style={[styles.phaseText, {color: phaseColor}]}>{phase}</Text>
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                    {ws.ssr ? (
                                        <Text
                                            style={styles.wsDetail}
                                            numberOfLines={1}
                                        >
                                            {`${ws.ssr.name} · ${ws.ssr.production_item || '-'}${ws.ssr.first_check_result ? ` · 首检${ws.ssr.first_check_result}` : ''}`}
                                        </Text>
                                    ) : (
                                        <Text style={styles.wsDetail}>
                                            {intl.formatMessage({id: 'erp.manufacturing.idle', defaultMessage: '空闲'})}
                                        </Text>
                                    )}
                                    {opNames.length > 0 && (
                                        <Text
                                            style={styles.wsDetail}
                                            numberOfLines={1}
                                        >
                                            {`${intl.formatMessage({id: 'erp.job_card.field.operation', defaultMessage: '工序'})}: ${opNames.slice(0, 3).join('、')}${opNames.length > 3 ? ` 等${opNames.length}道` : ''}`}
                                        </Text>
                                    )}
                                </View>
                            );
                        })}
                    </View>
                ))}

                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: 'erp.manufacturing.quick', defaultMessage: '快捷入口'})}
                </Text>
                <View style={styles.quickRow}>
                    <TouchableOpacity
                        style={styles.quickButton}
                        activeOpacity={0.7}
                        onPress={() => navigation.navigate('ErpWorkOrders')}
                    >
                        <Text style={styles.quickText}>{intl.formatMessage({id: 'erp.manufacturing.plan', defaultMessage: '生产计划'})}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.quickButton}
                        activeOpacity={0.7}
                        onPress={() => navigation.navigate('ErpSsr')}
                    >
                        <Text style={styles.quickText}>{intl.formatMessage({id: 'erp.ssr', defaultMessage: '开机单'})}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.quickButton}
                        activeOpacity={0.7}
                        onPress={() => navigation.navigate('ErpJobCards')}
                    >
                        <Text style={styles.quickText}>{intl.formatMessage({id: 'erp.job_cards', defaultMessage: '作业卡'})}</Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>
        </SafeAreaView>
    );
};

export default ManufacturingOverviewScreen;
