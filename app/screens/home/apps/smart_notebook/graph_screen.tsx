// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 知识图谱屏（对齐 webapp smart_notebook_graph_overlay：用户决策以图谱显示取代
// 实体关联列表展示）：加载全部实体+关系后过滤出中心实体及直接相连子图，
// 力导向布局 + 缩放平移（复用 knowledge_graph 组件）；点节点看摘要，
// 「聚焦」按钮切换中心实体重新过滤（对齐 webapp 双击跳转聚焦）。

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentUserId} from '@queries/servers/system';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import KnowledgeGraph from './knowledge_graph';
import {
    getGraphEntities,
    getGraphRelations,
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
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [allEntities, setAllEntities] = useState<GraphEntity[]>([]);
    const [allRelations, setAllRelations] = useState<GraphRelation[]>([]);

    // 当前中心实体（uuid/name 双匹配，对齐 webapp 子图过滤）
    const [centerKey, setCenterKey] = useState(entityUuid || entityName || '');
    const [selectedUuid, setSelectedUuid] = useState<string | null>(null);

    // ── Init ──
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
            if (!uid) {
                setError(intl.formatMessage({id: 'smart_notebook.error', defaultMessage: '无法加载知识图谱'}));
                setLoading(false);
                return;
            }
            try {
                // 实体分页拉全量（图谱需要全图过滤子图）
                const entities: GraphEntity[] = [];

                for (let offset = 0; offset < 1000; offset += 100) {
                    // eslint-disable-next-line no-await-in-loop
                    const result = await getGraphEntities(serverUrl, uid, 100, offset);
                    const batch = result.entities || [];
                    entities.push(...batch);
                    if (batch.length < 100) {
                        break;
                    }
                }
                const relationsResult = await getGraphRelations(serverUrl, uid, 200);
                const relations = relationsResult.relations || [];
                setAllEntities(entities);
                setAllRelations(relations);
            } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
            } finally {
                setLoading(false);
            }
        };
        init();
    }, [serverUrl, propUserId, intl]);

    // ── 子图过滤：中心实体 + 直接相连（对齐 webapp graph overlay） ──
    const {subEntities, subRelations} = useMemo(() => {
        const center = allEntities.find((e) => e.uuid === centerKey || e.name === centerKey);
        if (!center) {
            return {subEntities: [] as GraphEntity[], subRelations: [] as GraphRelation[]};
        }

        // 中心相关的关系（source/target 按名字或 uuid 双匹配）
        const related = allRelations.filter((r) => {
            const isCenterSource = r.source === center.uuid || r.source === center.name;
            const isCenterTarget = r.target === center.uuid || r.target === center.name;
            return isCenterSource || isCenterTarget;
        });

        // 相连实体名集合
        const neighborNames = new Set<string>();
        for (const r of related) {
            neighborNames.add(r.source === center.uuid || r.source === center.name ? r.target : r.source);
        }

        const entities = allEntities.filter((e) => (
            e.uuid === center.uuid ||
            e.name === center.name ||
            neighborNames.has(e.uuid) ||
            neighborNames.has(e.name)
        ));

        // 中心必须入选（即使关系里找不到相连实体也显示单节点）
        if (!entities.some((e) => e.uuid === center.uuid)) {
            entities.push(center);
        }
        return {subEntities: entities, subRelations: related};
    }, [allEntities, allRelations, centerKey]);

    const centerEntity = useMemo(
        () => subEntities.find((e) => e.uuid === centerKey || e.name === centerKey) || null,
        [subEntities, centerKey],
    );

    const selectedEntity = useMemo(
        () => subEntities.find((e) => e.uuid === selectedUuid) || null,
        [subEntities, selectedUuid],
    );

    // ── 节点选中：看摘要；「聚焦」切换中心重新过滤（对齐 webapp 双击跳转聚焦） ──
    const handleSelectEntity = useCallback((uuid: string | null) => {
        setSelectedUuid((prev) => (prev === uuid ? null : uuid));
    }, []);

    const focusSelected = useCallback(() => {
        if (!selectedEntity) {
            return;
        }
        setCenterKey(selectedEntity.uuid || selectedEntity.name);
        setSelectedUuid(null);
    }, [selectedEntity]);

    // 主题列表返回入口
    const openTopicList = useCallback(() => {
        goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {});
    }, [intl]);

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

    if (subEntities.length === 0) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                <View style={style.centerBox}>
                    <TouchableOpacity
                        style={style.backChip}
                        onPress={openTopicList}
                    >
                        <Text style={style.backChipText}>
                            {intl.formatMessage({id: 'smart_notebook.back_to_topic_list', defaultMessage: '返回主题列表'})}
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
            {/* 头部：中心实体名 + 统计 */}
            <View style={style.header}>
                <Text
                    style={style.centerName}
                    numberOfLines={1}
                >
                    {centerEntity?.name || centerKey}
                </Text>
                <Text style={style.stats}>
                    {intl.formatMessage(
                        {id: 'smart_notebook.graph_stats', defaultMessage: '{entities} 个实体 · {relations} 条关系'},
                        {entities: subEntities.length, relations: subRelations.length},
                    )}
                </Text>
            </View>

            {/* 图谱 */}
            <View style={style.graphBox}>
                <KnowledgeGraph
                    entities={subEntities}
                    relations={subRelations}
                    selectedUuid={selectedUuid}
                    onSelectEntity={handleSelectEntity}
                    theme={theme}
                />
            </View>

            {/* 选中节点详情条 + 聚焦 */}
            {selectedEntity && (
                <View style={style.detailBar}>
                    <View style={style.detailText}>
                        <Text
                            style={style.detailName}
                            numberOfLines={1}
                        >
                            {selectedEntity.name}
                        </Text>
                        {selectedEntity.summary ? (
                            <Text
                                style={style.detailSummary}
                                numberOfLines={2}
                            >
                                {selectedEntity.summary}
                            </Text>
                        ) : null}
                    </View>
                    <TouchableOpacity
                        style={style.focusBtn}
                        onPress={focusSelected}
                    >
                        <Text style={style.focusBtnText}>
                            {intl.formatMessage({id: 'smart_notebook.graph_focus', defaultMessage: '聚焦'})}
                        </Text>
                    </TouchableOpacity>
                </View>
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

    header: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 4,
    },
    centerName: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    stats: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 2,
    },
    graphBox: {
        flex: 1,
    },

    // 选中节点详情条
    detailBar: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 12,
        marginBottom: 12,
        padding: 12,
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.3),
        backgroundColor: changeOpacity(theme.buttonBg, 0.06),
        gap: 12,
    },
    detailText: {
        flex: 1,
    },
    detailName: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    detailSummary: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginTop: 2,
    },
    focusBtn: {
        backgroundColor: theme.buttonBg,
        borderRadius: 8,
        paddingHorizontal: 14,
        paddingVertical: 8,
    },
    focusBtnText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonColor,
    },
}));

export default GraphScreen;
