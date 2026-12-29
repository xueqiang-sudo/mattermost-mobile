// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记搜索结果独立屏（对齐 webapp 搜索结果模式）：
// 关联图谱为主结果（entity-graph，CONTAINS 严格匹配无语义兜底；单击节点=详情
// 面板、双击节点=整图替换为该实体的一跳邻居，对齐 webapp 单击/双击语义）
// + 笔记原文命中区（点卡片跳当日视图）。
// header 由 RNN topBar 提供（左上角返回键 → 回智能笔记日期列表）。

import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, Keyboard, ScrollView, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {popTopScreen} from '@screens/navigation';
import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import GraphDetailPanel from './graph_detail_panel';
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
    query?: string;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const NotebookSearchScreen = ({channelId, query}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    // 系统返回手势：本屏由 goToScreen（RNN）推入，原生返回未被消费会落穿
    // 导致 App 最小化——补 JS 拦截，对齐 RNN header 返回键（popTopScreen）
    useAndroidHardwareBackHandler(Screens.NOTEBOOK_SEARCH, () => {
        popTopScreen();
    });

    const [loading, setLoading] = useState(Boolean((query || '').trim()));
    const [notes, setNotes] = useState<Post[]>([]);
    const [notesOpen, setNotesOpen] = useState(true);
    const [detailEntity, setDetailEntity] = useState<GraphEntity | null>(null);

    // 屏内搜索：输入框值 input + 已提交的搜索词 term（空词进入=只显示输入框和空态）
    const [input, setInput] = useState((query || '').trim());
    const [term, setTerm] = useState((query || '').trim());
    const [graphEntities, setGraphEntities] = useState<GraphEntity[]>([]);
    const [graphRelations, setGraphRelations] = useState<GraphRelation[]>([]);
    const [centerUuid, setCenterUuid] = useState<string | undefined>(undefined);
    const [expanding, setExpanding] = useState(false);

    // ── 搜索执行：笔记原文 + entity-graph 双路（对齐 webapp doSearch）；空词=空态 ──
    useEffect(() => {
        if (!term) {
            setNotes([]);
            setGraphEntities([]);
            setGraphRelations([]);
            setCenterUuid(undefined);
            setDetailEntity(null);
            setLoading(false);
            return undefined;
        }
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
            setDetailEntity(null);
            setLoading(false);
        };
        run();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, channelId, term]);

    // ── 屏内搜索提交（输入框回车/按钮）：收起键盘、提交搜索词 ──
    const onSearch = useCallback(() => {
        const q = input.trim();
        if (!q) {
            return;
        }
        Keyboard.dismiss();
        setTerm(q);
    }, [input]);

    // ── 单击节点 → 详情面板（不换图，对齐 webapp 单击语义） ──
    const handleEntitySelect = useCallback((uuid: string | null) => {
        if (!uuid) {
            setDetailEntity(null);
            return;
        }
        debugLog('[kgraph] search select → detail panel', uuid);
        setDetailEntity(graphEntities.find((e) => e.uuid === uuid) || null);
    }, [graphEntities]);

    // ── 双击节点 / 聚焦按钮 → 整图替换为该实体的一跳邻居（跳转语义不叠加，
    //    对齐 webapp 双击跳转：合并扩展实测图越点越乱） ──
    const handleEntityActivate = useCallback(async (uuid: string) => {
        if (uuid === centerUuid || expanding) {
            return;
        }
        debugLog('[kgraph] search activate → fetch subgraph', uuid);
        setDetailEntity(null);
        setExpanding(true);
        let userId = '';
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            userId = await getCurrentUserId(database);
        } catch {
            // ignore
        }
        try {
            if (userId) {
                const graph = await fetchEntityGraph(serverUrl, userId, {uuid});
                debugLog('[kgraph] search activate fetched', `${graph.entities.length} entities`);
                if (graph.entities.length > 0) {
                    setGraphEntities(graph.entities);
                    setGraphRelations(graph.relations);
                    setCenterUuid(uuid);
                }
            }
        } finally {
            setExpanding(false);
        }
    }, [serverUrl, expanding, centerUuid]);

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

    // 屏内搜索栏（列表页原顶部搜索栏搬来；输入回车或按钮提交）
    const renderSearchBar = () => (
        <View style={style.searchBar}>
            <View style={style.searchInputWrap}>
                <CompassIcon
                    name='magnify'
                    size={18}
                    color={changeOpacity(theme.centerChannelColor, 0.4)}
                />
                <TextInput
                    style={style.searchInput}
                    value={input}
                    onChangeText={setInput}
                    onSubmitEditing={onSearch}
                    autoFocus={!term}
                    placeholder={intl.formatMessage({id: 'smart_notebook.search_placeholder', defaultMessage: '搜索笔记和知识…'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                    returnKeyType='search'
                    testID='notebook_search.input'
                />
                {Boolean(input) && (
                    <TouchableOpacity onPress={() => setInput('')}>
                        <CompassIcon
                            name='close-circle'
                            size={18}
                            color={changeOpacity(theme.centerChannelColor, 0.5)}
                        />
                    </TouchableOpacity>
                )}
            </View>
            <TouchableOpacity
                style={style.searchTextBtn}
                onPress={onSearch}
                disabled={!input.trim()}
            >
                <Text
                    style={[
                        style.searchTextBtnLabel,
                        !input.trim() && style.searchTextBtnDisabled,
                    ]}
                >
                    {intl.formatMessage({id: 'smart_notebook.search_btn', defaultMessage: '搜索'})}
                </Text>
            </TouchableOpacity>
        </View>
    );

    if (loading) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={style.container}
            >
                {renderSearchBar()}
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
            {renderSearchBar()}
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
                            onSelectEntity={handleEntitySelect}
                            onEntityActivate={handleEntityActivate}
                            theme={theme}
                            height={420}
                        />
                        {detailEntity && (
                            <GraphDetailPanel
                                entity={detailEntity}
                                isCenter={detailEntity.uuid === centerUuid}
                                onActivate={() => handleEntityActivate(detailEntity.uuid)}
                                onClose={() => setDetailEntity(null)}
                            />
                        )}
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

                {/* 空态：未输入关键词 / 空结果 */}
                {!term && (
                    <View style={style.centerBox}>
                        <Text style={style.emptyText}>
                            {intl.formatMessage({id: 'smart_notebook.search_input_hint', defaultMessage: '输入关键词搜索笔记和知识'})}
                        </Text>
                    </View>
                )}
                {term && graphEntities.length === 0 && notes.length === 0 && (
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

    // 屏内搜索栏（自列表页原顶部搜索栏迁来）
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 8,
    },
    searchInputWrap: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        height: 38,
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
    searchTextBtn: {
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    searchTextBtnLabel: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    searchTextBtnDisabled: {
        opacity: 0.4,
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
