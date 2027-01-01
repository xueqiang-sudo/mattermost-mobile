// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// collab 轨道（非ERP轻用户）通用只读列表屏（对齐 webapp collab_erp_list_panel，
// 2027-01 统一 MCP/ERP 轨道）。首页 11 卡中的数据实体卡（客户/供应商/产品/
// 打样/销售订单/采购订单/委外）共用本屏：配置驱动的只读列表 + 搜索（客户端
// 过滤——轻团队数据量小，一次拉 200 条内存过滤足够）+ 栈头右上角「+」跳
// AI 助手录入（无胶囊无表单——自然语言 + LLM 语义路由）。增/改/删全部经 AI 消息。
//
// 数据链路：fetchCollabList(tool) → 插件 MCP 代理（注入 X-ERP-* + X-Team-Id）
// → mcp-erpnext collab 分支（team 分区 client：列表自动按本团队过滤）。

import {useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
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

type CollabColumn = {
    key: string;
    labelId: string;
    defaultLabel: string;

    /** 数值格式：金额（保留 2 位，去尾零） */
    money?: boolean;

    /** 列宽权重（flex 权重） */
    grow?: number;
};

type CollabListConfig = {

    /** mcp-erpnext 工具名（erpnext_* 列表工具） */
    tool: string;

    /** 栈头标题（卡名） */
    title: string;

    /** 客户端搜索覆盖的字段（工具返回行内字段名） */
    searchFields: string[];
    columns: CollabColumn[];

    /** 空态文案 */
    emptyId: string;
    emptyDefault: string;
};

// ── 各卡片配置（字段与 mcp-erpnext 工具返回对齐，逐条对齐 webapp）──
const CONFIGS: Record<string, CollabListConfig> = {
    customers: {
        tool: 'erpnext_customer_list',
        title: '客户管理',
        searchFields: ['name', 'customer_name'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.doc', defaultLabel: '编号', grow: 0.8},
            {key: 'customer_name', labelId: 'collab_erp.col.customer', defaultLabel: '客户', grow: 2},
            {key: 'customer_group', labelId: 'collab_erp.col.group', defaultLabel: '分组'},
            {key: 'territory', labelId: 'collab_erp.col.territory', defaultLabel: '地区'},
        ],
        emptyId: 'collab_erp.empty.customer',
        emptyDefault: '还没有客户——点右上角 + 去对话里添加',
    },
    suppliers: {
        tool: 'erpnext_supplier_list',
        title: '供应商管理',
        searchFields: ['name', 'supplier_name'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.doc', defaultLabel: '编号', grow: 0.8},
            {key: 'supplier_name', labelId: 'collab_erp.col.supplier', defaultLabel: '供应商', grow: 2},
            {key: 'supplier_group', labelId: 'collab_erp.col.group', defaultLabel: '分组'},
        ],
        emptyId: 'collab_erp.empty.supplier',
        emptyDefault: '还没有供应商——点右上角 + 去对话里添加',
    },
    products: {
        tool: 'erpnext_item_list',
        title: '产品管理',
        searchFields: ['name', 'item_name'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.item_code', defaultLabel: '编号', grow: 0.8},
            {key: 'item_name', labelId: 'collab_erp.col.item_name', defaultLabel: '品名', grow: 2},
            {key: 'item_group', labelId: 'collab_erp.col.group', defaultLabel: '分组'},
            {key: 'stock_uom', labelId: 'collab_erp.col.uom', defaultLabel: '单位'},
            {key: 'standard_rate', labelId: 'collab_erp.col.price', defaultLabel: '单价', money: true, grow: 0.8},
        ],
        emptyId: 'collab_erp.empty.product',
        emptyDefault: '还没有产品——点右上角 + 去对话里添加',
    },
    samples: {
        tool: 'erpnext_project_list',
        title: '打样管理',
        searchFields: ['name', 'project_name'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.doc', defaultLabel: '编号', grow: 0.8},
            {key: 'project_name', labelId: 'collab_erp.col.sample', defaultLabel: '打样', grow: 2},
            {key: 'status', labelId: 'collab_erp.col.status', defaultLabel: '状态'},
            {key: 'expected_end_date', labelId: 'collab_erp.col.expected', defaultLabel: '期望完成'},
        ],
        emptyId: 'collab_erp.empty.sample',
        emptyDefault: '还没有打样记录——点右上角 + 去对话里录入',
    },
    sales_orders: {
        tool: 'erpnext_sales_order_list',
        title: '销售订单',
        searchFields: ['name', 'customer'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.order', defaultLabel: '订单号', grow: 0.9},
            {key: 'customer', labelId: 'collab_erp.col.customer', defaultLabel: '客户', grow: 1.5},
            {key: 'transaction_date', labelId: 'collab_erp.col.date', defaultLabel: '日期'},
            {key: 'status', labelId: 'collab_erp.col.status', defaultLabel: '状态'},
            {key: 'grand_total', labelId: 'collab_erp.col.amount', defaultLabel: '金额', money: true, grow: 0.8},
        ],
        emptyId: 'collab_erp.empty.order',
        emptyDefault: '还没有订单——点右上角 + 去对话里下单',
    },
    purchase_orders: {
        tool: 'erpnext_purchase_order_list',
        title: '采购订单',
        searchFields: ['name', 'supplier'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.order', defaultLabel: '订单号', grow: 0.9},
            {key: 'supplier', labelId: 'collab_erp.col.supplier', defaultLabel: '供应商', grow: 1.5},
            {key: 'transaction_date', labelId: 'collab_erp.col.date', defaultLabel: '日期'},
            {key: 'status', labelId: 'collab_erp.col.status', defaultLabel: '状态'},
            {key: 'grand_total', labelId: 'collab_erp.col.amount', defaultLabel: '金额', money: true, grow: 0.8},
        ],
        emptyId: 'collab_erp.empty.purchase',
        emptyDefault: '还没有采购订单——点右上角 + 去对话里录入',
    },
    subcontract: {
        tool: 'erpnext_subcontracting_order_list',
        title: '委外',
        searchFields: ['name', 'supplier'],
        columns: [
            {key: 'name', labelId: 'collab_erp.col.order', defaultLabel: '单号', grow: 0.9},
            {key: 'supplier', labelId: 'collab_erp.col.supplier', defaultLabel: '委外商', grow: 1.5},
            {key: 'transaction_date', labelId: 'collab_erp.col.date', defaultLabel: '日期'},
            {key: 'status', labelId: 'collab_erp.col.status', defaultLabel: '状态'},
            {key: 'total_qty', labelId: 'collab_erp.col.qty', defaultLabel: '数量'},
        ],
        emptyId: 'collab_erp.empty.subcontract',
        emptyDefault: '还没有委外单——点右上角 + 去对话里录入（发料/收货/差异都可以说）',
    },
};

// 金额格式：保留 2 位小数去尾零（对齐 webapp 面板）
const formatMoney = (v: any): string => {
    const n = Number(v);
    if (!Number.isFinite(n)) {
        return '—';
    }
    return String(Math.round(n * 100) / 100);
};

// 客户端搜索匹配（行内任一搜索字段包含关键词）
const matchesSearch = (row: any, fields: string[], q: string) =>
    fields.some((f) => String(row[f] ?? '').toLowerCase().includes(q));

type Props = {
    configKey: string;
};

const BOT_CHAT_TOPBAR_HIDDEN = {topBar: {visible: false}};

const CollabErpListScreen = ({configKey}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);
    const config = CONFIGS[configKey];

    const [rows, setRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');

    // 栈头：标题=卡名，右上角「+」→ AI 助手会话录入（无胶囊无表单，
    // 与首页 AI助手卡同款跳转口径）
    const openAiAssistant = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {botUsername: 'huaxian_bot', title: 'AI助手', direct: true}, BOT_CHAT_TOPBAR_HIDDEN as Options);
    }, []);

    useLayoutEffect(() => {
        if (!config) {
            return;
        }
        navigation.setOptions({
            title: config.title,
            headerRight: () => (
                <TouchableOpacity
                    onPress={openAiAssistant}
                    style={{paddingHorizontal: 8, paddingVertical: 6}}
                    hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                    testID={`collab_list.add.${configKey}`}
                >
                    <CompassIcon
                        name='plus'
                        size={26}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, config, theme, openAiAssistant, configKey]);

    // 拉取（挂载一次；搜索为客户端过滤不发请求）
    useEffect(() => {
        if (!config) {
            return undefined;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        fetchCollabList(serverUrl, config.tool, {include_disabled: '1'}).
            then((data) => {
                if (!cancelled) {
                    setRows(data);
                }
            }).
            catch((e: any) => {
                if (!cancelled) {
                    setError(String(e?.message || e));
                    setRows([]);
                }
            }).
            finally(() => {
                if (!cancelled) {
                    setLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [serverUrl, config]);

    const q = (search || '').trim().toLowerCase();
    const visible = useMemo(() => {
        if (!q || !config) {
            return rows;
        }
        return rows.filter((row) => matchesSearch(row, config.searchFields, q));
    }, [rows, q, config]);

    const renderCell = (col: CollabColumn, row: any, head: boolean) => (
        <View
            key={col.key}
            style={{flex: col.grow ?? 1}}
        >
            <Text
                style={[style.cell, head && style.cellHead, col.money && style.cellMoney]}
                numberOfLines={1}
                ellipsizeMode='tail'
            >
                {head ?
                    intl.formatMessage({id: col.labelId, defaultMessage: col.defaultLabel}) :
                    (col.money ? formatMoney(row[col.key]) : String(row[col.key] ?? '')) || '—'}
            </Text>
        </View>
    );

    if (!config) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                <View style={style.centerBox}>
                    <Text style={style.hint}>{'invalid config'}</Text>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            {/* 搜索框（客户端过滤已拉取的 200 条） */}
            <View style={style.searchWrap}>
                <CompassIcon
                    name='magnify'
                    size={18}
                    color={changeOpacity(theme.centerChannelColor, 0.4)}
                />
                <TextInput
                    style={style.searchInput}
                    value={search}
                    onChangeText={setSearch}
                    placeholder={intl.formatMessage({id: 'collab_erp.search_placeholder', defaultMessage: '搜索...'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                    testID={`collab_list.search.${configKey}`}
                />
            </View>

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

            {!loading && !error && (
                <FlatList
                    data={visible}
                    keyExtractor={(item: any, idx: number) => String(item.name ?? idx)}
                    ListHeaderComponent={(
                        <View style={[style.row, style.rowHead]}>
                            {config.columns.map((col) => renderCell(col, null as any, true))}
                        </View>
                    )}
                    ListEmptyComponent={(
                        <View style={style.centerBox}>
                            <Text style={style.hint}>
                                {intl.formatMessage({id: config.emptyId, defaultMessage: config.emptyDefault})}
                            </Text>
                        </View>
                    )}
                    renderItem={({item}: {item: any}) => (
                        <View style={style.row}>
                            {config.columns.map((col) => renderCell(col, item, false))}
                        </View>
                    )}
                    contentContainerStyle={style.listContent}
                    keyboardShouldPersistTaps='handled'
                    showsVerticalScrollIndicator={false}
                    testID={`collab_list.list.${configKey}`}
                />
            )}
        </SafeAreaView>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    centerBox: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        minHeight: 160,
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
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },

    // ── 搜索框 ──
    searchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 38,
        marginHorizontal: 16,
        marginVertical: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        gap: 8,
    },
    searchInput: {
        flex: 1,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        padding: 0,
    },

    // ── 表格行 ──
    row: {
        flexDirection: 'row',
        paddingVertical: 10,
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
    cellMoney: {
        textAlign: 'right',
    },
}));

export default CollabErpListScreen;
