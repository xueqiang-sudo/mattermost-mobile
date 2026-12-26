// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记搜索结果独立屏（对齐 webapp 搜索结果模式）：
// 关联图谱为主结果（entity-graph，CONTAINS 严格匹配无语义兜底；点节点=该实体
// 变新中心并拉它的一跳邻居合并进图）+ 笔记原文命中折叠区（点卡片跳当日视图）。
// header 由 RNN topBar 提供（左上角返回键 → 回智能笔记日期列表）。

import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, ScrollView, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import KnowledgeGraph from './knowledge_graph';
import NoteCard from './note_card';
import {setPendingNotebookDate} from './notebook_jump';
import {
    fetchEntityGraph,
    searchNotebookPosts,
    type GraphEntity,
    type GraphRelation,
    type Post,
} from './smart_notebook_api';

type Props = {
    channelId: string;
    query: string;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const NotebookSearchScreen = ({channelId, query}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [loading, setLoading] = useState(true);
    const [notes, setNotes] = useState<Post[]>([]);
    const [notesOpen, setNotesOpen] = useState(false);
    const [graphEntities, setGraphEntities] = useState<GraphEntity[]>([]);
    const [graphRelations, setGraphRelations] = useState<GraphRelation[]>([]);
    const [centerUuid, setCenterUuid] = useState<string | undefined>(undefined);
    const [expanding, setExpanding] = useState(false);

    const term = query.trim();

    // ── 初始搜索：笔记原文 + entity-graph 双路（对齐 webapp doSearch） ──
    useEffect(() => {
        let cancelled = false;
        const run = async () => {
            setLoading(true);
            let userId = '';
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                userId = await getCurrentUserId(database);
            } catch {
                // userId 缺失时图谱路返回空
            }
            const [noteList, graph] = await Promise.all([
                searchNotebookPosts(serverUrl, channelId, term),
                userId ? fetchEntityGraph(serverUrl, userId, {query: term}) :Promise.resolve({entities: [] as GraphEntity[], relations: [] as GraphRelation[], seeds: [] as string[]}),
            ]);
            if (cancelled) {
                return;
            }
            setNotes(noteList);
            setGraphEntities(graph.entities);
            setGraphRelations(graph.relations);
            setCenterUuid(graph.seeds[0]);
            setLoading(false);
        };
        run();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, channelId, term]);

    // ── 图上点节点 → 该实体变新中心，拉它的一跳邻居合并进图（探索式挖关系） ──
    const handleEntityClick = useCallback(async (uuid: string | null) => {
        if (!uuid || expanding) {
            return;
        }
        setExpanding(true);
        let userId = '';
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            userId = await getCurrentUserId(database);
        } catch {
            // ignore
        }
        if (userId) {
            const graph = await fetchEntityGraph(serverUrl, userId, {uuid});
            if (graph.entities.length > 0) {
                const entityMap = new Map(graphEntities.map((e) => [e.uuid, e]));
                for (const e of graph.entities) {
                    entityMap.set(e.uuid, e);
                }
                const relationMap = new Map(graphRelations.map((r) => [r.uuid, r]));
                for (const r of graph.relations) {
                    relationMap.set(r.uuid, r);
                }
                setGraphEntities(Array.from(entityMap.values()));
                setGraphRelations(Array.from(relationMap.values()));
                setCenterUuid(uuid);
            }
        }
        setExpanding(false);
    }, [serverUrl, expanding, graphEntities, graphRelations]);

    // ── 笔记卡片 → sn_ 频道当日视图 ──
    const openDay = useCallback(async (date: string) => {
        let teamId = '';
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            teamId = await getCurrentTeamId(database);
        } catch {
            // ignore
        }
        setPendingNotebookDate(date);
        switchToChannelById(serverUrl, channelId, teamId || undefined);
    }, [serverUrl, channelId]);

    const dayLabel = useCallback((date: string) => {
        const today = new Date();
        const todayS = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
        if (date === todayS) {
            return intl.formatMessage({id: 'smart_notebook.today', defaultMessage: '今天'});
        }
        const [y, m, d] = date.split('-').map(Number);
        const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
        if (y === yesterday.getFullYear() && m === yesterday.getMonth() + 1 && d === yesterday.getDate()) {
            return intl.formatMessage({id: 'smart_notebook.yesterday', defaultMessage: '昨天'});
        }
        const isZh = (intl.locale || 'en').toLowerCase().startsWith('zh');
        if (y !== today.getFullYear()) {
            return isZh ? `${y}年${m}月${d}日` : `${m}/${d}/${y}`;
        }
        return isZh ? `${m}月${d}日` : `${m}/${d}`;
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

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            <ScrollView keyboardShouldPersistTaps='handled'>
                {/* 关联图谱（主结果） */}
                {graphEntities.length > 0 ? (
                    <View>
                        <Text style={style.graphTitle}>
                            {intl.formatMessage(
                                {id: 'smart_notebook.search_graph_title', defaultMessage: '「{query}」的关联'},
                                {query: term},
                            )}
                        </Text>
                        {expanding && (
                            <Text style={style.expandingHint}>
                                {intl.formatMessage({id: 'smart_notebook.loading', defaultMessage: '加载中...'})}
                            </Text>
                        )}
                        <KnowledgeGraph
                            entities={graphEntities}
                            relations={graphRelations}
                            selectedUuid={centerUuid ?? null}
                            onSelectEntity={handleEntityClick}
                            theme={theme}
                            height={420}
                        />
                    </View>
                ) : null}

                {/* 笔记原文命中（折叠区） */}
                {notes.length > 0 ? (
                    <View>
                        <TouchableOpacity
                            style={style.notesToggle}
                            onPress={() => setNotesOpen((prev) => !prev)}
                        >
                            <CompassIcon
                                name={notesOpen ? 'chevron-down' : 'chevron-right'}
                                size={18}
                                color={changeOpacity(theme.centerChannelColor, 0.56)}
                            />
                            <Text style={style.notesToggleText}>
                                {intl.formatMessage({id: 'smart_notebook.search_notes', defaultMessage: '笔记命中 · {count} 条'}, {count: notes.length})}
                            </Text>
                        </TouchableOpacity>
                        {notesOpen && notes.map((post) => {
                            const d = new Date(post.create_at);
                            const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
                            return (
                                <TouchableOpacity
                                    key={post.id}
                                    onPress={() => openDay(date)}
                                >
                                    <Text style={style.searchNoteDate}>{dayLabel(date)}</Text>
                                    <NoteCard
                                        post={post}
                                        highlight={term}
                                    />
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                ) : null}

                {/* 空结果 */}
                {graphEntities.length === 0 && notes.length === 0 && (
                    <View style={style.centerBox}>
                        <Text style={style.emptyText}>
                            {intl.formatMessage({id: 'smart_notebook.search_empty', defaultMessage: '没有找到相关笔记和知识，换个关键词试试'})}
                        </Text>
                    </View>
                )}
            </ScrollView>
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
    },
    graphTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        paddingHorizontal: 16,
        paddingTop: 10,
    },
    expandingHint: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        paddingHorizontal: 16,
        paddingTop: 4,
    },
    notesToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 16,
        paddingVertical: 10,
    },
    notesToggleText: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    searchNoteDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 4,
        marginTop: 12,
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },
}));

export default NotebookSearchScreen;
