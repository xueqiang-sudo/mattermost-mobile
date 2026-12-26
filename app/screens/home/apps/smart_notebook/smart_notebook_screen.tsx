// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    FlatList,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentUserId} from '@queries/servers/system';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    getGraphEntities,
    type GraphEntity,
} from './smart_notebook_api';

// ---- Component ----

type Props = {
    channelId?: string;
    queryResults?: {query: string; entities: GraphEntity[]};

    /** 日期列表搜索的语义命中实体：进入本屏后直接聚焦它的知识图谱 */
    focusEntity?: GraphEntity;
};

const SmartNotebookScreen = ({channelId: _propChannelId, queryResults: initialQueryResults, focusEntity}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [userId, setUserId] = useState('');
    const [initializing, setInitializing] = useState(true);

    // Topic list (graph entities)
    const [topics, setTopics] = useState<GraphEntity[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const hasMoreRef = useRef(true);
    const offsetRef = useRef(0);
    const topicUuidsRef = useRef<Set<string>>(new Set());
    const loadingRef = useRef(false);
    const PAGE_SIZE = 30;

    // Search
    const [searchActive, setSearchActive] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const searchInputRef = useRef<TextInput>(null);

    // Search results (topic-only)
    const searchResults = useMemo(() => searchQuery.trim()
        ? topics.filter(t =>
            t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (t.summary || '').toLowerCase().includes(searchQuery.toLowerCase()),
        )
        : [], [searchQuery, topics]);

    // ---- Init: get userId ----
    useEffect(() => {
        const init = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const uid = await getCurrentUserId(database);
                setUserId(uid);
            } catch {
                // silently handle
            } finally {
                setInitializing(false);
            }
        };
        init();
    }, [serverUrl]);

    // ---- Load topics (paginated) ----
    const loadTopics = useCallback(async (refresh = false) => {
        if (!userId) return;
        if (loadingRef.current) return;
        if (!refresh && !hasMoreRef.current) return;
        loadingRef.current = true;
        if (refresh) {
            setLoading(true);
            offsetRef.current = 0;
            topicUuidsRef.current = new Set();
            hasMoreRef.current = true;
            setHasMore(true);
        } else {
            setLoadingMore(true);
        }
        try {
            const offset = refresh ? 0 : offsetRef.current;
            const result = await getGraphEntities(serverUrl, userId, PAGE_SIZE, offset);
            const newTopics = (result.entities || []).filter((e) => e.uuid);
            // uuid 去重判定真实进度：offset 超出总数时 Graphiti 返回末页重复数据，
            // 旧实现按「返回非空」判定还有更多 → 无限追加重复项（永远滚不完）
            const fresh = newTopics.filter((e) => !topicUuidsRef.current.has(e.uuid));
            if (refresh) {
                setTopics(newTopics);
            } else {
                setTopics(prev => [...prev, ...fresh]);
            }
            for (const e of newTopics) {
                topicUuidsRef.current.add(e.uuid);
            }
            offsetRef.current = offset + newTopics.length;
            let hasMoreVal: boolean;
            if (newTopics.length === 0 || fresh.length === 0) {
                hasMoreVal = false;
            } else if (typeof result.total === 'number') {
                hasMoreVal = offsetRef.current < result.total;
            } else {
                hasMoreVal = newTopics.length >= PAGE_SIZE;
            }
            hasMoreRef.current = hasMoreVal;
            setHasMore(hasMoreVal);
        } catch {
            // silently handle
        } finally {
            setLoading(false);
            setLoadingMore(false);
            loadingRef.current = false;
        }
    }, [serverUrl, userId]);

    // Load on mount when userId is ready
    useEffect(() => {
        if (userId && topics.length === 0) {
            loadTopics(true);
        }
    }, [userId]);

    // ---- 搜索语义命中实体直达图谱（对齐 webapp：点实体开图谱 overlay） ----
    useEffect(() => {
        if (focusEntity && userId) {
            goToScreen(Screens.SMART_NOTEBOOK_GRAPH, focusEntity.name, {
                entityUuid: focusEntity.uuid,
                entityName: focusEntity.name,
                entitySummary: focusEntity.summary || '',
                userId,
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId]);

    // ---- 点主题 → 知识图谱（对齐 webapp：图谱显示取代关联列表） ----
    const openTopicDetail = useCallback((topic: GraphEntity) => {
        goToScreen(Screens.SMART_NOTEBOOK_GRAPH, topic.name, {
            entityUuid: topic.uuid,
            entityName: topic.name,
            entitySummary: topic.summary || '',
            userId,
        });
    }, [userId]);

    // ---- Render topic item ----
    const renderTopicItem = useCallback(({item}: {item: GraphEntity}) => (
        <TouchableOpacity
            style={style.topicCard}
            onPress={() => openTopicDetail(item)}
            activeOpacity={0.7}
        >
            <View style={style.topicHeader}>
                <View style={style.topicContent}>
                    <Text style={style.topicName} numberOfLines={1}>
                        {item.name}
                    </Text>
                    {item.summary ? (
                        <Text style={style.topicSummary} numberOfLines={2}>
                            {item.summary}
                        </Text>
                    ) : null}
                </View>
                <CompassIcon
                    name='chevron-right'
                    size={20}
                    color={changeOpacity(theme.centerChannelColor, 0.3)}
                />
            </View>
        </TouchableOpacity>
    ), [style, openTopicDetail, theme]);

    const topicKeyExtractor = useCallback((item: GraphEntity) => item.uuid, []);

    const topicListFooter = useMemo(() => loadingMore ? (
        <View style={style.footerLoader}>
            <ActivityIndicator size='small' color={theme.buttonBg}/>
        </View>
    ) : null, [loadingMore, style.footerLoader, theme]);

    // ---- Render: loading / error ----
    if (initializing) {
        return (
            <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
                <View style={style.loadingContainer}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                    <Text style={style.loadingText}>
                        {intl.formatMessage({id: 'smart_notebook.initializing', defaultMessage: '正在初始化...'})}
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    if (!userId) {
        return (
            <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
                <View style={style.emptyContainer}>
                    <CompassIcon name='alert-circle-outline' size={64} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.error', defaultMessage: '无法加载实体列表'})}
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    // ---- Render ----
    return (
        <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
            {/* /ask query results banner */}
            {initialQueryResults && (
                <View style={style.queryBanner}>
                    <View style={style.queryBannerHeader}>
                        <Text style={style.queryBannerText} numberOfLines={1}>
                            {intl.formatMessage(
                                {id: 'smart_notebook.query_banner', defaultMessage: '找到 {count} 个相关实体'},
                                {count: initialQueryResults.entities.length},
                            )}
                        </Text>
                    </View>
                </View>
            )}

            {/* Topic list */}
            {initialQueryResults ? (
                <FlatList
                    data={initialQueryResults.entities}
                    keyExtractor={topicKeyExtractor}
                    contentContainerStyle={style.listContent}
                    renderItem={renderTopicItem}
                    ListEmptyComponent={
                        <View style={style.emptyContainer}>
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'smart_notebook.no_query_results', defaultMessage: '未找到相关实体'})}
                            </Text>
                        </View>
                    }
                />
            ) : loading ? (
                <View style={style.loadingContainer}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                </View>
            ) : (
                <FlatList
                    data={topics}
                    keyExtractor={topicKeyExtractor}
                    refreshing={loading}
                    onRefresh={() => loadTopics(true)}
                    onEndReached={() => loadTopics(false)}
                    onEndReachedThreshold={0.1}
                    contentContainerStyle={style.listContent}
                    renderItem={renderTopicItem}
                    ListFooterComponent={topicListFooter}
                    ListEmptyComponent={
                        <View style={style.emptyContainer}>
                            <CompassIcon name='share-variant-outline' size={64} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'smart_notebook.topics.empty', defaultMessage: '暂无实体，写笔记后自动同步'})}
                            </Text>
                        </View>
                    }
                />
            )}

            {/* Bottom search bar */}
            {!searchActive && (
                <View style={style.bottomSearchBar}>
                    <TouchableOpacity
                        style={style.bottomSearchInput}
                        onPress={() => {
                            setSearchActive(true);
                            setTimeout(() => searchInputRef.current?.focus(), 100);
                        }}
                        activeOpacity={0.7}
                    >
                        <CompassIcon name='magnify' size={18} color={changeOpacity(theme.centerChannelColor, 0.4)}/>
                        <Text style={style.bottomSearchPlaceholder}>
                            {intl.formatMessage({id: 'smart_notebook.search_topics', defaultMessage: '搜索实体...'})}
                        </Text>
                    </TouchableOpacity>
                </View>
            )}

            {/* Full-screen search overlay */}
            {searchActive && (
                <View style={style.searchOverlay}>
                    <View style={style.searchOverlayHeader}>
                        <View style={style.searchOverlayInputWrap}>
                            <CompassIcon name='magnify' size={18} color={changeOpacity(theme.centerChannelColor, 0.4)}/>
                            <TextInput
                                ref={searchInputRef}
                                style={style.searchOverlayInput}
                                placeholder={intl.formatMessage({id: 'smart_notebook.search_topics', defaultMessage: '搜索实体...'})}
                                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.5)}
                                value={searchQuery}
                                onChangeText={setSearchQuery}
                                autoCapitalize='none'
                                autoCorrect={false}
                                autoFocus={true}
                            />
                            {searchQuery.length > 0 && (
                                <TouchableOpacity onPress={() => setSearchQuery('')}>
                                    <CompassIcon name='close-circle' size={18} color={changeOpacity(theme.centerChannelColor, 0.5)}/>
                                </TouchableOpacity>
                            )}
                        </View>
                        <TouchableOpacity
                            onPress={() => {
                                setSearchActive(false);
                                setSearchQuery('');
                            }}
                        >
                            <Text style={style.searchCancelBtn}>
                                {intl.formatMessage({id: 'smart_notebook.search_cancel', defaultMessage: '取消'})}
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {searchQuery.trim() ? (
                        <FlatList
                            data={searchResults}
                            keyExtractor={topicKeyExtractor}
                            contentContainerStyle={style.listContent}
                            renderItem={renderTopicItem}
                            ListEmptyComponent={
                                <View style={style.emptyContainer}>
                                    <Text style={style.emptyText}>
                                        {intl.formatMessage({id: 'smart_notebook.search_no_results', defaultMessage: '没有找到匹配的实体'})}
                                    </Text>
                                </View>
                            }
                        />
                    ) : null}
                </View>
            )}
        </SafeAreaView>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        flex: 1,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.6),
        marginTop: 16,
    },

    // ---- /ask query results banner ----
    queryBanner: {
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 4,
        padding: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    queryBannerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    queryBannerText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
        flex: 1,
    },

    listContent: {
        flexGrow: 1,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 80,
    },
    emptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 64,
    },
    emptyText: {
        ...typography('Body', 200),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 16,
        textAlign: 'center',
    },

    // ---- Topic card ----
    topicCard: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.1),
        overflow: 'hidden',
    },
    topicHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        padding: 16,
    },
    topicContent: {
        flex: 1,
    },
    topicName: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    topicSummary: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.7),
        marginTop: 4,
    },

    footerLoader: {
        paddingVertical: 16,
        alignItems: 'center',
    },

    // ---- Bottom search bar ----
    bottomSearchBar: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.1),
        backgroundColor: theme.centerChannelBg,
    },
    bottomSearchInput: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 36,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        gap: 8,
    },
    bottomSearchPlaceholder: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.4),
    },

    // ---- Full-screen search overlay ----
    searchOverlay: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: theme.centerChannelBg,
        zIndex: 10,
    },
    searchOverlayHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    searchOverlayInputWrap: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        height: 36,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        gap: 8,
    },
    searchOverlayInput: {
        flex: 1,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        padding: 0,
    },
    searchCancelBtn: {
        ...typography('Body', 100),
        color: theme.buttonBg,
    },
}));

export default SmartNotebookScreen;