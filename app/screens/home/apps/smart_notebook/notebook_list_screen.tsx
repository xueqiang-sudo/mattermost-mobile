// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记日期列表页（对齐 webapp smart_notebook_tab 2026-12-25 重构）：
// 按天聚合 sn_ 频道笔记（server /api/v4/notebook/dates）：只显示有笔记的日期 +
// 今天常驻置顶；点任意日期 → sn_ 频道当日视图（consume pending date）。
// 记录笔记（文本/音视频/文件）在频道输入框——本页只读 + 跳转。
// 搜索双路并行：原文命中（/notebook/search）+ 图谱语义命中（queryGraph 实体 chips）。

import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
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

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import NoteCard from './note_card';
import {setPendingNotebookDate} from './notebook_jump';
import {
    fetchNotebookDates,
    getOrCreateSmartNotebookChannel,
    queryGraph,
    searchNotebookPosts,
    type GraphEntity,
    type NotebookDaySummary,
    type Post,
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

    // ── 查询结果模式 ──
    const [search, setSearch] = useState('');
    const [searchActive, setSearchActive] = useState(false);
    const [searching, setSearching] = useState(false);
    const [noteResults, setNoteResults] = useState<Post[]>([]);
    const [entityResults, setEntityResults] = useState<GraphEntity[]>([]);
    const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});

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

    // ── 跳转 sn_ 频道当日视图 ──
    // 只调 switchToChannelById：它内部自带完整导航（dismissAllModalsAndPopToScreen →
    // CHANNEL 屏不在 RNN 栈中则 goToScreen 推屏，channel 屏从数据库自读 channelId/channelName），
    // 返回键自然回到本页。切勿再手动 popTopScreen/发 tab 切换事件——与 RNN 弹出/推屏竞争会卡死导航。
    const openDay = useCallback((date: string) => {
        if (!channelId) {
            return;
        }
        setPendingNotebookDate(date);
        switchToChannelById(serverUrl, channelId, teamId || undefined);
    }, [channelId, teamId, serverUrl]);

    const toggleMonth = useCallback((key: string) => {
        setCollapsedMonths((prev) => ({...prev, [key]: !prev[key]}));
    }, []);

    // ── 搜索：原文命中 + 图谱语义命中双路并行 ──
    const doSearch = useCallback(async (term: string) => {
        const q = term.trim();
        if (!q || !channelId) {
            return;
        }
        setSearchActive(true);
        setSearching(true);
        let userId = '';
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            userId = await getCurrentUserId(database);
        } catch {
            // 图谱路失败不阻塞
        }
        const [notes, entities] = await Promise.all([
            searchNotebookPosts(serverUrl, channelId, q),
            (async () => {
                if (!userId) {
                    return [] as GraphEntity[];
                }
                try {
                    const result = await queryGraph(serverUrl, userId, q, 10);
                    if (Array.isArray(result)) {
                        return result as GraphEntity[];
                    }
                    return (result?.entities || []) as GraphEntity[];
                } catch {
                    return [] as GraphEntity[];
                }
            })(),
        ]);
        setNoteResults(notes);
        setEntityResults(entities);
        setSearching(false);

        // 补齐搜索结果作者档案
        const profilesMap = {...profiles};
        const missing = Array.from(new Set(notes.map((p) => p.user_id).filter((id) => Boolean(id) && !profilesMap[id])));
        if (missing.length > 0) {
            try {
                const client = NetworkManager.getClient(serverUrl);
                const list = await client.getProfilesByIds(missing);
                for (const u of list) {
                    profilesMap[u.id] = u;
                }
                setProfiles(profilesMap);
            } catch {
                // 档案缺失走占位头像
            }
        }
    }, [serverUrl, channelId, profiles]);

    const clearSearch = useCallback(() => {
        setSearch('');
        setSearchActive(false);
        setNoteResults([]);
        setEntityResults([]);
    }, []);

    // ── 主题列表/图谱入口（对齐 webapp 头部知识图谱按钮） ──
    const goToTopicGraph = useCallback((entity: GraphEntity) => {
        goToScreen(Screens.APPS_SMART_NOTEBOOK, entity.name, {focusEntity: entity});
    }, []);

    const goToTopicGraphList = useCallback(() => {
        goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {});
    }, [intl]);

    // ── 渲染：搜索结果模式 ──
    const renderSearchResults = () => (
        <View style={{flex: 1}}>
            {searching && (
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
            {!searching && entityResults.length === 0 && noteResults.length === 0 && (
                <View style={style.centerBox}>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.search_empty', defaultMessage: '没有找到相关笔记和知识，换个关键词试试'})}
                    </Text>
                </View>
            )}
            {!searching && (entityResults.length > 0 || noteResults.length > 0) && (
                <FlatList
                    data={[{type: 'entities' as const}, {type: 'notes' as const}]}
                    keyExtractor={(item: {type: 'entities' | 'notes'}) => item.type}
                    renderItem={({item}: {item: {type: 'entities' | 'notes'}}) => {
                        if (item.type === 'entities') {
                            return (
                                <View style={style.searchSection}>
                                    <Text style={style.searchSectionTitle}>
                                        {intl.formatMessage({id: 'smart_notebook.search_entities', defaultMessage: '相关知识 · {count} 个实体'}, {count: entityResults.length})}
                                    </Text>
                                    <View style={style.entityChipRow}>
                                        {entityResults.map((e) => (
                                            <TouchableOpacity
                                                key={e.uuid || e.name}
                                                style={style.entityChip}
                                                onPress={() => goToTopicGraph(e)}
                                            >
                                                <Text
                                                    style={style.entityChipName}
                                                    numberOfLines={1}
                                                >
                                                    {e.name}
                                                </Text>
                                                {entitySubLabel(e) ? (
                                                    <Text
                                                        style={style.entityChipType}
                                                        numberOfLines={1}
                                                    >
                                                        {entitySubLabel(e)}
                                                    </Text>
                                                ) : null}
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                </View>
                            );
                        }
                        return (
                            <View style={style.searchSection}>
                                <Text style={style.searchSectionTitle}>
                                    {intl.formatMessage({id: 'smart_notebook.search_notes', defaultMessage: '笔记命中 · {count} 条'}, {count: noteResults.length})}
                                </Text>
                                {noteResults.map((post) => {
                                    const date = formatDateFromCreateAt(post.create_at);
                                    return (
                                        <TouchableOpacity
                                            key={post.id}
                                            onPress={() => openDay(date)}
                                        >
                                            <Text style={style.searchNoteDate}>{dayLabel(date)}</Text>
                                            <NoteCard
                                                post={post}
                                                profile={profiles[post.user_id]}
                                                highlight={search.trim()}
                                            />
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        );
                    }}
                    contentContainerStyle={style.listContent}
                    showsVerticalScrollIndicator={false}
                />
            )}
        </View>
    );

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
                            if (text === '' && searchActive) {
                                clearSearch();
                            }
                        }}
                        onSubmitEditing={() => doSearch(search)}
                        placeholder={intl.formatMessage({id: 'smart_notebook.search_placeholder', defaultMessage: '搜索笔记和知识…'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        returnKeyType='search'
                        testID='notebook_list.search'
                    />
                    {searchActive && (
                        <TouchableOpacity onPress={clearSearch}>
                            <CompassIcon
                                name='close-circle'
                                size={18}
                                color={changeOpacity(theme.centerChannelColor, 0.5)}
                            />
                        </TouchableOpacity>
                    )}
                </View>
                <TouchableOpacity
                    style={style.graphButton}
                    onPress={goToTopicGraphList}
                >
                    <CompassIcon
                        name='notebook-outline'
                        size={20}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            </View>

            {error ? <Text style={style.errorText}>{error}</Text> : null}

            {searchActive ? renderSearchResults() : renderDayList()}
        </SafeAreaView>
    );
};

/** 实体 chip 副标签：Graphiti 实体类型/摘要首词（对齐 webapp entitySubLabel） */
function entitySubLabel(e: GraphEntity): string {
    const type = String(e.attributes?.type || e.attributes?.entity_type || '').trim();
    if (type) {
        return type;
    }
    const summary = String(e.summary || '').trim();
    return summary ? summary.slice(0, 12) : '';
}

function formatDateFromCreateAt(createAt: number): string {
    const d = new Date(createAt);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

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
    graphButton: {
        padding: 8,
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

    // ── 搜索结果 ──
    searchSection: {
        marginBottom: 16,
    },
    searchSectionTitle: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginBottom: 8,
    },
    entityChipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    entityChip: {
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
        backgroundColor: changeOpacity(theme.buttonBg, 0.06),
        paddingHorizontal: 10,
        paddingVertical: 8,
        maxWidth: 200,
    },
    entityChipName: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
    },
    entityChipType: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 1,
    },
    searchNoteDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 4,
        marginTop: 12,
    },
}));

export default NotebookListScreen;
