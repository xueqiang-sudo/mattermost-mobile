// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 知识图谱屏（对齐 webapp smart_notebook_graph_overlay 最新实现）：
// 点实体列表条目/搜索图谱节点 → entity-graph?uuid= 端点直接取该实体的
// 一跳邻居子图（服务端查询，替代旧「拉全量实体+关系再前端过滤」——旧路径首查慢）；
// 单击节点 = 详情面板、双击节点 = 整图替换为该实体的一跳邻居（对齐 webapp
// 单击/双击语义，不叠加——合并扩展实测太乱）。
// 实体名由 RNN topBar 标题显示；中心实体绿色高亮带光圈（配色见 knowledge_graph）。

import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {getCurrentUserId} from '@queries/servers/system';
import {popTopScreen} from '@screens/navigation';
import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import GraphDetailPanel from './graph_detail_panel';
import KnowledgeGraph from './knowledge_graph';
import {
    fetchEntityGraph,
    type GraphEntity,
    type GraphRelation,
} from './smart_notebook_api';

type Props = {
    entityUuid?: string;
    entityName?: string;
    entitySummary?: string;
    userId?: string;
};

const GraphScreen = ({entityUuid, entityName, userId: propUserId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();

    // 系统返回手势：本屏由 goToScreen（RNN）推入，原生返回未被消费会落穿
    // 导致 App 最小化——补 JS 拦截，对齐 RNN header 返回键（popTopScreen）
    useAndroidHardwareBackHandler(Screens.SMART_NOTEBOOK_GRAPH, () => {
        popTopScreen();
    });
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [userId, setUserId] = useState(propUserId || '');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [entities, setEntities] = useState<GraphEntity[]>([]);
    const [relations, setRelations] = useState<GraphRelation[]>([]);
    const [centerUuid, setCenterUuid] = useState<string | null>(entityUuid || null);
    const [detailEntity, setDetailEntity] = useState<GraphEntity | null>(null);

    // ── 拉取某实体的一跳邻居子图（整图替换；uid 可显式传入——init 里
    //    setUserId 后闭包仍读旧值，需把当次解析的 uid 直接带进来） ──
    const loadGraph = useCallback(async (uuid: string, uid?: string) => {
        const effectiveUid = uid || userId;
        if (!uuid || !effectiveUid) {
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const graph = await fetchEntityGraph(serverUrl, effectiveUid, {uuid});
            setEntities(graph.entities);
            setRelations(graph.relations);
            setCenterUuid(graph.seeds[0] || uuid);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [serverUrl, userId]);

    // ── Init：补 userId 后按 uuid（或名称 query 兜底）拉子图 ──
    useEffect(() => {
        const init = async () => {
            let uid = propUserId;
            if (!uid) {
                try {
                    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                    uid = await getCurrentUserId(database);
                } catch {
                    uid = '';
                }
            }
            setUserId(uid);
            if (!uid) {
                setError(intl.formatMessage({id: 'smart_notebook.error', defaultMessage: '无法加载知识图谱'}));
                setLoading(false);
                return;
            }

            // 有 uuid 走 uuid；只有名称时用 query（CONTAINS 匹配种子）
            if (entityUuid) {
                loadGraph(entityUuid, uid);
            } else if (entityName) {
                setLoading(true);
                try {
                    const graph = await fetchEntityGraph(serverUrl, uid, {query: entityName});
                    setEntities(graph.entities);
                    setRelations(graph.relations);
                    setCenterUuid(graph.seeds[0] || null);
                } catch (e) {
                    setError(e instanceof Error ? e.message : String(e));
                } finally {
                    setLoading(false);
                }
            } else {
                setLoading(false);
            }
        };
        init();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverUrl, propUserId, entityUuid, entityName]);

    // ── 单击节点 → 详情面板（不换图，对齐 webapp 单击语义） ──
    const handleSelectEntity = useCallback((uuid: string | null) => {
        if (!uuid) {
            setDetailEntity(null);
            return;
        }
        debugLog('[kgraph] graph select → detail panel', uuid);
        setDetailEntity(entities.find((e) => e.uuid === uuid) || null);
    }, [entities]);

    // ── 双击节点 / 聚焦按钮 = 整图替换为该实体的一跳邻居（对齐 webapp 双击跳转，不叠加） ──
    const handleActivateEntity = useCallback((uuid: string) => {
        if (!uuid || uuid === centerUuid || loading) {
            return;
        }
        debugLog('[kgraph] graph activate → load subgraph', uuid);
        setDetailEntity(null);
        loadGraph(uuid);
    }, [centerUuid, loading, loadGraph]);

    if (loading) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                <View style={style.centerBox}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                    <Text style={style.loadingText}>
                        {intl.formatMessage({id: 'smart_notebook.loading', defaultMessage: '加载中...'})}
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    if (error) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                <View style={style.centerBox}>
                    <Text style={style.errorText}>{error}</Text>
                </View>
            </SafeAreaView>
        );
    }

    if (entities.length === 0) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                <View style={style.centerBox}>
                    <TouchableOpacity
                        style={style.backChip}
                        onPress={() => popTopScreen()}
                    >
                        <Text style={style.backChipText}>
                            {intl.formatMessage({id: 'smart_notebook.back_to_topic_list', defaultMessage: '返回实体列表'})}
                        </Text>
                    </TouchableOpacity>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.graph_empty', defaultMessage: '暂无图谱数据，写笔记后自动同步'})}
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            {/* 图谱（单击节点=详情面板、双击=整图替换；实体名由 RNN topBar 标题显示） */}
            <View style={style.graphBox}>
                <KnowledgeGraph
                    entities={entities}
                    relations={relations}
                    selectedUuid={centerUuid}
                    onSelectEntity={handleSelectEntity}
                    onEntityActivate={handleActivateEntity}
                    theme={theme}
                />
            </View>
            {detailEntity && (
                <GraphDetailPanel
                    entity={detailEntity}
                    isCenter={detailEntity.uuid === centerUuid}
                    onActivate={() => handleActivateEntity(detailEntity.uuid)}
                    onClose={() => setDetailEntity(null)}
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
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
    },
    loadingText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 12,
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
        marginTop: 16,
    },
    errorText: {
        ...typography('Body', 100),
        color: theme.errorTextColor,
        textAlign: 'center',
    },
    backChip: {
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginBottom: 8,
    },
    backChipText: {
        ...typography('Body', 75),
        color: theme.buttonBg,
    },
    graphBox: {
        flex: 1,
    },
}));

export default GraphScreen;
