// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// collab 轨道「库存」屏（对齐 webapp collab_stock_panel，与库存分析卡拆分）。
//
// 数据链路（团队范围安全的两步查询）：① erpnext_warehouse_list（Warehouse
// 在 team-scoped 集合 → 只返回本团队仓库）；② 逐仓 erpnext_stock_balance
// （Bin 本身无 team 字段，但按本团队仓库过滤后其库存天然限定在团队范围内）。
// 展示：仓库分组 → 物料/实际数量/可用数量/库存价值。栈头右上角「+」跳
// AI 助手录入（收货/发料对话里说）。
//
// 库存分析卡（断货/慢动/老化视角）走 APPS_INVENTORY，两卡独立。

import {useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchCollabList} from './api';

import type {Options} from 'react-native-navigation';

type StockRow = {
    item_code: string;
    warehouse: string;
    actual_qty: number;
    projected_qty: number;
    stock_value?: number;
};

const BOT_CHAT_TOPBAR_HIDDEN = {topBar: {visible: false}};

const formatQty = (v: any): string => {
    const n = Number(v);
    if (!Number.isFinite(n)) {
        return '—';
    }
    return String(Math.round(n * 100) / 100);
};

// 零库存行不显示（对齐 webapp CollabStockPanel）
const isNonZeroStock = (r: StockRow) => Number(r.actual_qty) !== 0;

const CollabStockScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);

    const [rows, setRows] = useState<StockRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const openAiAssistant = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {botUsername: 'huaxian_bot', title: 'AI助手', direct: true}, BOT_CHAT_TOPBAR_HIDDEN as Options);
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: intl.formatMessage({id: 'apps.collab.stock', defaultMessage: '库存'}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={openAiAssistant}
                    style={{paddingHorizontal: 8, paddingVertical: 6}}
                    hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                    testID='collab_stock.add'
                >
                    <CompassIcon
                        name='plus'
                        size={26}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, theme, intl, openAiAssistant]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);

        (async () => {
            try {
                // ① 本团队仓库（team 过滤）
                const warehouses = await fetchCollabList(serverUrl, 'erpnext_warehouse_list', {limit: '50'});

                // ② 逐仓库存（仓库范围=团队范围；顺序请求避免 ERP 并发压力）
                const all: StockRow[] = [];
                for (const wh of warehouses) {
                    // eslint-disable-next-line no-await-in-loop
                    const bal = await fetchCollabList(serverUrl, 'erpnext_stock_balance', {
                        warehouse: String((wh as any).name ?? ''),
                    });
                    all.push(...(bal as StockRow[]));
                }
                const nonzero = all.filter(isNonZeroStock);
                if (!cancelled) {
                    setRows(nonzero);
                }
            } catch (e: any) {
                if (!cancelled) {
                    setError(String(e?.message || e));
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [serverUrl]);

    // 按仓库分组
    const groups: Array<[string, StockRow[]]> = [];
    const byWarehouse = new Map<string, StockRow[]>();
    for (const row of rows) {
        const list = byWarehouse.get(row.warehouse) ?? [];
        list.push(row);
        byWarehouse.set(row.warehouse, list);
    }
    for (const entry of byWarehouse.entries()) {
        groups.push(entry);
    }

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            {loading && (
                <View style={style.centerBox}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                    <Text style={style.hint}>
                        {intl.formatMessage({id: 'collab_erp.loading', defaultMessage: '加载中...'})}
                    </Text>
                </View>
            )}

            {error && (
                <View style={style.centerBox}>
                    <Text style={style.errorText}>{error}</Text>
                </View>
            )}

            {!loading && !error && rows.length === 0 && (
                <View style={style.centerBox}>
                    <Text style={style.hint}>
                        {intl.formatMessage({
                            id: 'collab_erp.empty.stock',
                            defaultMessage: '还没有库存记录——采购入库（对话里说「收XX的货」）后出现',
                        })}
                    </Text>
                </View>
            )}

            {!loading && !error && groups.length > 0 && (
                <ScrollView contentContainerStyle={style.scrollContent}>
                    {groups.map(([warehouse, list]) => (
                        <View
                            key={warehouse}
                            style={style.group}
                        >
                            <Text style={style.warehouse}>{warehouse}</Text>
                            <View style={[style.row, style.rowHead]}>
                                <Text style={[style.cell, style.cellHead, {flex: 2.5}]}>{'物料'}</Text>
                                <Text style={[style.cell, style.cellHead, {flex: 1, textAlign: 'right'}]}>{'数量'}</Text>
                                <Text style={[style.cell, style.cellHead, {flex: 1, textAlign: 'right'}]}>{'可用'}</Text>
                                <Text style={[style.cell, style.cellHead, {flex: 1, textAlign: 'right'}]}>{'价值'}</Text>
                            </View>
                            {list.map((row) => (
                                <View
                                    key={`${row.warehouse}-${row.item_code}`}
                                    style={style.row}
                                >
                                    <Text
                                        style={[style.cell, {flex: 2.5}]}
                                        numberOfLines={1}
                                        ellipsizeMode='tail'
                                    >
                                        {row.item_code}
                                    </Text>
                                    <Text style={[style.cell, style.cellNum, {flex: 1}]}>
                                        {formatQty(row.actual_qty)}
                                    </Text>
                                    <Text style={[style.cell, style.cellNum, {flex: 1}]}>
                                        {formatQty(row.projected_qty)}
                                    </Text>
                                    <Text style={[style.cell, style.cellNum, {flex: 1}]}>
                                        {row.stock_value !== undefined && row.stock_value !== null ? formatQty(row.stock_value) : '—'}
                                    </Text>
                                </View>
                            ))}
                        </View>
                    ))}
                </ScrollView>
            )}
        </SafeAreaView>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 32,
    },
    centerBox: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
    },
    hint: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
        marginTop: 8,
    },
    errorText: {
        ...typography('Body', 100),
        color: theme.errorTextColor,
        textAlign: 'center',
    },
    group: {
        marginBottom: 20,
    },
    warehouse: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        marginBottom: 4,
    },
    row: {
        flexDirection: 'row',
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
        gap: 8,
    },
    rowHead: {
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.14),
    },
    cell: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.8),
    },
    cellHead: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    cellNum: {
        textAlign: 'right',
    },
}));

export default CollabStockScreen;
