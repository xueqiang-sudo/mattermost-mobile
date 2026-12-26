// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记日期列表页（对齐 webapp smart_notebook_tab 2026-12-25 重构）：
// 按天聚合 sn_ 频道笔记（server /api/v4/notebook/dates）：只显示有笔记的日期 +
// 今天常驻置顶；点任意日期 → sn_ 频道当日视图（consume pending date）。
// 记录笔记（文本/音视频/文件）在频道输入框——本页只读 + 跳转。
// 搜索：笔记原文检索（server ILIKE 子串，与 webapp 同口径，无语义兜底）。

import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    DeviceEventEmitter,
    FlatList,
    Keyboard,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {NOTEBOOK_DAY_REQUESTED_EVENT, setPendingNotebookDate} from './notebook_jump';
import {
    fetchNotebookDates,
    getGraphEntities,
    getOrCreateSmartNotebookChannel,
    type GraphEntity,
    type NotebookDaySummary,
} from './smart_notebook_api';

const pad2 = (n: number) => String(n).padStart(2, '0');

const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const formatListTime = (timestamp: number): string => {
    const d = new Date(timestamp);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

type MonthGroup = {key: string; label: string; days: NotebookDaySummary[]};

const NotebookListScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);

    const [channelId, setChannelId] = useState<string | null>(null);
    const [teamId, setTeamId] = useState('');
    const [days, setDays] = useState<NotebookDaySummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});

    const [search, setSearch] = useState('');

    // 列表 Tab：时间线（按日期分组的笔记）｜实体列表（全量实体，分页自动加载）
    const [listTab, setListTab] = useState<'timeline' | 'entities'>('timeline');
    const [entities, setEntities] = useState<GraphEntity[]>([]);
    const [entitiesLoading, setEntitiesLoading] = useState(false);
    const [entitiesLoadingMore, setEntitiesLoadingMore] = useState(false);
    const [entitiesHasMore, setEntitiesHasMore] = useState(true);
    const entitiesOffsetRef = useRef(0);
    const entitiesLoadingRef = useRef(false);
    const entityUuidsRef = useRef<Set<string>>(new Set());
    const ENTITY_PAGE_SIZE = 30;
    const [entityUserId, setEntityUserId] = useState('');

    const today = todayStr();

    // 根级返回键：RNN wrapper（WORKSPACE_NOTEBOOK）里本屏是嵌套栈根节点、无默认返回箭头，
    // 显式放一个（popTopScreen 弹出整个 wrapper）；WorkspaceStack 内有栈父级、走默认返回。
    useLayoutEffect(() => {
        if (!navigation.canGoBack()) {
            navigation.setOptions({
                headerLeft: () => (
                    <TouchableOpacity
                        onPress={() => popTopScreen()}
                        style={{paddingHorizontal: 8, paddingVertical: 6}}
                        hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                        testID='notebook_list.root_back'
                    >
                        <CompassIcon
                            name='arrow-left'
                            size={24}
                            color={theme.centerChannelColor}
                        />
                    </TouchableOpacity>
                ),
            });
        }
    }, [navigation, theme]);

    // ── 频道就绪（ensure 跨团队绑定 / 首次创建 + 欢迎帖） ──
    useEffect(() => {
        let cancelled = false;
        const ensureChannel = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const tid = await getCurrentTeamId(database);
                if (!cancelled) {
                    setTeamId(tid || '');
                }
                const sn = await getOrCreateSmartNotebookChannel(
                    serverUrl,
                    intl.formatMessage({id: 'smart_notebook.channel_display_name', defaultMessage: '智能笔记'}),
                    intl.formatMessage({id: 'smart_notebook.welcome_post', defaultMessage: '📒 **欢迎使用智能笔记** **随手记** — 随时发送消息，自动同步到知识图谱，帮你构建个人知识网络。'}),
                );
                if (!cancelled && sn?.id) {
                    setChannelId(sn.id);
                }
            } catch {
                // 初始化失败走错误态
            }
        };
        ensureChannel();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, intl]);

    // ── 日期列表 ──
    const loadDays = useCallback(async () => {
        if (!channelId) {
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const data = await fetchNotebookDates(serverUrl, channelId);
            setDays(data);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [serverUrl, channelId]);

    useEffect(() => {
        loadDays();
    }, [loadDays]);

    // 聚焦本屏时刷新（AppsStack 场景：从频道切回应用 Tab 立即反映新记录）
    useFocusEffect(
        useCallback(() => {
            if (channelId) {
                loadDays();
            }
        }, [channelId, loadDays]),
    );

    // 今天常驻置顶（没笔记也显示引导条目）
    const withToday = useMemo(() => {
        if (days.length > 0 && days[0].date === today) {
            return days;
        }
        return [{date: today, count: 0, preview: '', has_files: false, last_at: 0}, ...days];
    }, [days, today]);

    // ── 按月分组（跨多年不炸列表；Map 保持插入序 = 日期倒序） ──
    const monthGroups = useMemo(() => {
        const groups: MonthGroup[] = [];
        const map = new Map<string, NotebookDaySummary[]>();
        for (const d of withToday) {
            const key = d.date.slice(0, 7); // YYYY-MM
            const arr = map.get(key) || [];
            arr.push(d);
            map.set(key, arr);
        }
        const isZh = (intl.locale || 'en').toLowerCase().startsWith('zh');
        for (const [key, list] of map) {
            const [y, m] = key.split('-').map(Number);
            const label = isZh ? `${y}年${m}月` : `${y}-${pad2(m)}`;
            groups.push({key, label, days: list});
        }
        return groups;
    }, [withToday, intl]);

    // 默认展开当前月，历史月折叠（首渲染时计算一次）
    useEffect(() => {
        const currentMonth = today.slice(0, 7);
        setCollapsedMonths(() => {
            const state: Record<string, boolean> = {};
            for (const g of monthGroups) {
                state[g.key] = g.key !== currentMonth;
            }
            return state;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [monthGroups.length > 0]);

    // ── 日期文案 ──
    const dayLabel = useCallback((date: string) => {
        if (date === today) {
            return intl.formatMessage({id: 'smart_notebook.today', defaultMessage: '今天'});
        }
        const [y, m, d] = date.split('-').map(Number);
        const now = new Date();
        const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        if (y === yesterday.getFullYear() && m === yesterday.getMonth() + 1 && d === yesterday.getDate()) {
            return intl.formatMessage({id: 'smart_notebook.yesterday', defaultMessage: '昨天'});
        }
        const isZh = (intl.locale || 'en').toLowerCase().startsWith('zh');
        if (y !== now.getFullYear()) {
            return isZh ? `${y}年${m}月${d}日` : `${m}/${d}/${y}`;
        }
        return isZh ? `${m}月${d}日` : `${m}/${d}`;
    }, [intl, today]);

    // ── 摘要行 ──
    const summaryText = useCallback((d: NotebookDaySummary) => {
        if (d.count === 0) {
            return intl.formatMessage({id: 'smart_notebook.today_empty', defaultMessage: '还没有记录，点击去记一条'});
        }
        const countPart = intl.formatMessage({id: 'smart_notebook.notes_count', defaultMessage: '记了 {count} 条'}, {count: d.count});
        if (d.preview) {
            return `${countPart} · ${d.preview}`;
        }
        if (d.has_files) {
            return `${countPart} · 📎`;
        }
        return countPart;
    }, [intl]);

    // ── 实体列表分页加载（点条目=原聊天窗⋯实体列表条目，跳图谱屏） ──
    // uuid 去重判定是否真有新数据：offset 超出总数时 Graphiti 会返回末页重复数据，
    // 旧实现按「返回非空」判定还有更多 → 无限追加重复项（永远滚不完）。
    const loadEntities = useCallback(async (refresh = false) => {
        if (!entityUserId || entitiesLoadingRef.current) {
            return;
        }
        if (!refresh && !entitiesHasMore) {
            return;
        }
        entitiesLoadingRef.current = true;
        if (refresh) {
            setEntitiesLoading(true);
            entitiesOffsetRef.current = 0;
            entityUuidsRef.current = new Set();
            setEntitiesHasMore(true);
        } else {
            setEntitiesLoadingMore(true);
        }
        try {
            const offset = refresh ? 0 : entitiesOffsetRef.current;
            const result = await getGraphEntities(serverUrl, entityUserId, ENTITY_PAGE_SIZE, offset);
            const batch = (result.entities || []).filter((e) => e.uuid);
            const fresh = batch.filter((e) => !entityUuidsRef.current.has(e.uuid));
            if (refresh) {
                setEntities(batch);
            } else {
                setEntities((prev) => [...prev, ...fresh]);
            }
            for (const e of batch) {
                entityUuidsRef.current.add(e.uuid);
            }
            entitiesOffsetRef.current = offset + batch.length;
            const total = typeof result.total === 'number' ? result.total : undefined;
            let hasMoreVal: boolean;
            if (batch.length === 0 || fresh.length === 0) {
                // 空页或全是重复项（offset 超界）→ 到底
                hasMoreVal = false;
            } else if (total !== undefined) {
                hasMoreVal = entitiesOffsetRef.current < total;
            } else {
                hasMoreVal = batch.length >= ENTITY_PAGE_SIZE;
            }
            setEntitiesHasMore(hasMoreVal);
        } catch {
            // 静默失败，下拉/滚动重试
        } finally {
            setEntitiesLoading(false);
            setEntitiesLoadingMore(false);
            entitiesLoadingRef.current = false;
        }
    }, [serverUrl, entityUserId, entitiesHasMore]);

    // 首次进实体 Tab：补 userId 后加载第一页
    useEffect(() => {
        if (listTab !== 'entities' || entityUserId) {
            return;
        }
        const init = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const uid = await getCurrentUserId(database);
                setEntityUserId(uid);
            } catch {
                // ignore
            }
        };
        init();
    }, [listTab, entityUserId, serverUrl]);

    useEffect(() => {
        if (listTab === 'entities' && entityUserId && entities.length === 0) {
            loadEntities(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listTab, entityUserId, entities.length]);

    // 点实体条目 → 知识图谱（与原聊天窗 ⋯ 实体列表条目一致）
    const openEntityGraph = useCallback((entity: GraphEntity) => {
        goToScreen(Screens.SMART_NOTEBOOK_GRAPH, entity.name, {
            entityUuid: entity.uuid,
            entityName: entity.name,
            entitySummary: entity.summary || '',
            userId: entityUserId,
        });
    }, [entityUserId]);

    // ── 跳转 sn_ 频道当日视图 ──
    // 只调 switchToChannelById：它内部自带完整导航（dismissAllModalsAndPopToScreen →
    // CHANNEL 屏不在 RNN 栈中则 goToScreen 推屏，channel 屏从数据库自读 channelId/channelName），
    // 返回键自然回到本页。切勿再手动 popTopScreen/发 tab 切换事件——与 RNN 弹出/推屏竞争会卡死导航。
    const openDay = useCallback((date: string) => {
        if (!channelId) {
            return;
        }
        setPendingNotebookDate(date);

        // fresh mount 走 initial state 消费；RNN 复用屏（不重挂载）走事件
        DeviceEventEmitter.emit(NOTEBOOK_DAY_REQUESTED_EVENT, date);
        switchToChannelById(serverUrl, channelId, teamId || undefined);
    }, [channelId, teamId, serverUrl]);

    const toggleMonth = useCallback((key: string) => {
        setCollapsedMonths((prev) => ({...prev, [key]: !prev[key]}));
    }, []);

    // ── 搜索：跳独立搜索结果屏（带 header 返回键；图谱主结果+笔记折叠在屏内渲染，
    //    搜索逻辑对齐 webapp：CONTAINS 严格匹配无语义兜底）；搜索时收起键盘 ──
    const doSearch = useCallback(() => {
        const q = search.trim();
        if (!q || !channelId) {
            return;
        }
        Keyboard.dismiss();
        goToScreen(Screens.NOTEBOOK_SEARCH, intl.formatMessage({id: 'smart_notebook.search_results', defaultMessage: '搜索结果'}), {
            channelId,
            query: q,
        });
    }, [search, channelId, intl]);

    // ── 渲染：日期列表模式 ──
    const renderDayList = () => (
        <>
            {loading && (
                <View style={style.centerBox}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                    <Text style={style.loadingText}>
                        {intl.formatMessage({id: 'smart_notebook.loading', defaultMessage: '加载中...'})}
                    </Text>
                </View>
            )}
            {!loading && monthGroups.length === 0 && (
                <View style={style.centerBox}>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.today_empty', defaultMessage: '还没有记录，点击去记一条'})}
                    </Text>
                </View>
            )}
            {!loading && (
                <FlatList
                    data={monthGroups}
                    keyExtractor={(item: MonthGroup) => item.key}
                    renderItem={({item: group}: {item: MonthGroup}) => (
                        <View>
                            <TouchableOpacity
                                style={style.groupHeader}
                                onPress={() => toggleMonth(group.key)}
                            >
                                <CompassIcon
                                    name={collapsedMonths[group.key] ? 'chevron-right' : 'chevron-down'}
                                    size={18}
                                    color={changeOpacity(theme.centerChannelColor, 0.56)}
                                />
                                <Text style={style.groupTitle}>{group.label}</Text>
                            </TouchableOpacity>
                            {!collapsedMonths[group.key] && group.days.map((d) => (
                                <TouchableOpacity
                                    key={d.date}
                                    style={style.dayItem}
                                    onPress={() => openDay(d.date)}
                                    testID={`notebook_list.day.${d.date}`}
                                >
                                    <View style={style.dayRow}>
                                        <Text style={style.dayDate}>{dayLabel(d.date)}</Text>
                                        {d.last_at > 0 && (
                                            <Text style={style.dayTime}>{formatListTime(d.last_at)}</Text>
                                        )}
                                    </View>
                                    <Text
                                        style={style.daySummary}
                                        numberOfLines={1}
                                    >
                                        {summaryText(d)}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                    contentContainerStyle={style.listContent}
                    showsVerticalScrollIndicator={false}
                />
            )}
        </>
    );

    if (!channelId && loading) {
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
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            {/* 搜索栏 + 知识图谱入口（对齐 webapp 头部行） */}
            <View style={style.searchBar}>
                <View style={style.searchInputWrap}>
                    <CompassIcon
                        name='magnify'
                        size={18}
                        color={changeOpacity(theme.centerChannelColor, 0.4)}
                    />
                    <TextInput
                        style={style.searchInput}
                        value={search}
                        onChangeText={(text: string) => {
                            setSearch(text);
                        }}
                        onSubmitEditing={doSearch}
                        placeholder={intl.formatMessage({id: 'smart_notebook.search_placeholder', defaultMessage: '搜索笔记和知识…'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        returnKeyType='search'
                        testID='notebook_list.search'
                    />
                    {Boolean(search) && (
                        <TouchableOpacity onPress={() => setSearch('')}>
                            <CompassIcon
                                name='close-circle'
                                size={18}
                                color={changeOpacity(theme.centerChannelColor, 0.5)}
                            />
                        </TouchableOpacity>
                    )}
                </View>
                {/* 文本搜索按钮（用户决策：替代图标按钮，与键盘 return 并存） */}
                <TouchableOpacity
                    style={style.searchTextBtn}
                    onPress={doSearch}
                    disabled={!search.trim()}
                >
                    <Text
                        style={[
                            style.searchTextBtnLabel,
                            !search.trim() && style.searchTextBtnDisabled,
                        ]}
                    >
                        {intl.formatMessage({id: 'smart_notebook.search_btn', defaultMessage: '搜索'})}
                    </Text>
                </TouchableOpacity>
            </View>

            {error ? <Text style={style.errorText}>{error}</Text> : null}

            {/* 列表 Tab：时间线｜实体列表 */}
            <View style={style.listTabBar}>
                <TouchableOpacity
                    style={[style.listTab, listTab === 'timeline' && style.listTabActive]}
                    onPress={() => setListTab('timeline')}
                    testID='notebook_list.tab_timeline'
                >
                    <Text style={[style.listTabText, listTab === 'timeline' && style.listTabTextActive]}>
                        {intl.formatMessage({id: 'smart_notebook.tab_timeline', defaultMessage: '时间线'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[style.listTab, listTab === 'entities' && style.listTabActive]}
                    onPress={() => setListTab('entities')}
                    testID='notebook_list.tab_entities'
                >
                    <Text style={[style.listTabText, listTab === 'entities' && style.listTabTextActive]}>
                        {intl.formatMessage({id: 'smart_notebook.tab_entities', defaultMessage: '实体列表'})}
                    </Text>
                </TouchableOpacity>
            </View>

            {listTab === 'timeline' ? renderDayList() : (
                /* 实体列表：分页 + 滚动自动加载更多（点条目跳图谱） */
                <View style={{flex: 1}}>
                    {entitiesLoading && (
                        <View style={style.centerBox}>
                            <ActivityIndicator size='large' color={theme.buttonBg}/>
                        </View>
                    )}
                    {!entitiesLoading && (
                        <FlatList
                            data={entities}
                            keyExtractor={(item: GraphEntity) => item.uuid}
                            renderItem={({item}: {item: GraphEntity}) => (
                                <TouchableOpacity
                                    style={style.entityRow}
                                    onPress={() => openEntityGraph(item)}
                                    activeOpacity={0.7}
                                    testID={`notebook_list.entity.${item.uuid}`}
                                >
                                    <Text style={style.entityName} numberOfLines={1}>
                                        {item.name}
                                    </Text>
                                    {item.summary ? (
                                        <Text style={style.entitySummary} numberOfLines={2}>
                                            {item.summary}
                                        </Text>
                                    ) : null}
                                </TouchableOpacity>
                            )}
                            onEndReached={() => loadEntities(false)}
                            onEndReachedThreshold={0.3}
                            refreshing={entitiesLoading}
                            onRefresh={() => loadEntities(true)}
                            ListFooterComponent={entitiesLoadingMore ? (
                                <View style={style.footerLoader}>
                                    <ActivityIndicator size='small' color={theme.buttonBg}/>
                                </View>
                            ) : null}
                            ListEmptyComponent={
                                <View style={style.centerBox}>
                                    <Text style={style.emptyText}>
                                        {intl.formatMessage({id: 'smart_notebook.topics.empty', defaultMessage: '暂无实体，写笔记后自动同步'})}
                                    </Text>
                                </View>
                            }
                            contentContainerStyle={style.listContent}
                            keyboardShouldPersistTaps='handled'
                            showsVerticalScrollIndicator={false}
                            testID='notebook_list.entity_list'
                        />
                    )}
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
    },
    errorText: {
        ...typography('Body', 75),
        color: theme.errorTextColor,
        backgroundColor: changeOpacity(theme.errorTextColor, 0.08),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },

    // ── 搜索栏 ──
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

    listContent: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 24,
    },

    // ── 月份分组 ──
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 10,
    },
    groupTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },

    // ── 日期条目 ──
    dayItem: {
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    dayRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 8,
    },
    dayDate: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    dayTime: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    daySummary: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginTop: 2,
    },

    // 列表 Tab 条
    listTabBar: {
        flexDirection: 'row',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    listTab: {
        flex: 1,
        paddingVertical: 12,
        alignItems: 'center',
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    listTabActive: {
        borderBottomColor: theme.buttonBg,
    },
    listTabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    listTabTextActive: {
        color: theme.buttonBg,
    },

    // 实体列表行
    entityRow: {
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    entityName: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    entitySummary: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginTop: 2,
    },
    footerLoader: {
        paddingVertical: 16,
        alignItems: 'center',
    },

    // 搜索图谱标题
    graphTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        paddingHorizontal: 16,
        paddingTop: 10,
    },

    // 笔记命中折叠区开关
    notesToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 16,
        paddingVertical: 10,
    },

    // 文本搜索按钮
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

    // ── 搜索结果 ──
    searchSection: {
        marginBottom: 16,
    },
    searchSectionTitle: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginBottom: 8,
    },
    searchNoteDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 4,
        marginTop: 12,
    },
}));

export default NotebookListScreen;
