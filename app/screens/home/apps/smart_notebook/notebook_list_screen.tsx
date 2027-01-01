// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记日期列表页（对齐 webapp smart_notebook_tab 2026-12-25 重构 + 2026-12-31 档案 tab）：
// 按天聚合 sn_ 频道笔记（server /api/v4/notebook/dates）：只显示有笔记的日期 +
// 今天常驻置顶；点任意日期 → sn_ 频道当日视图（consume pending date）。
// 记录笔记（文本/音视频/文件）在频道输入框——本页只读 + 跳转。
// 搜索：笔记原文 + 档案命中双路（与 webapp 同口径，无语义兜底）。
// 档案 tab：按类型分组的目录（每组独立分页），点名字推档案页。

import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    DeviceEventEmitter,
    FlatList,
    StyleSheet,
    Text,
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

import NotebookArchive from './notebook_archive_screen';
import {NOTEBOOK_DAY_REQUESTED_EVENT, setPendingNotebookDate} from './notebook_jump';
import {
    fetchNotebookDates,
    fetchNotebookDaySummaries,
    getOrCreateSmartNotebookChannel,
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

    // 每日合并摘要（graphiti DaySummary，插件代理；对齐 webapp）
    const [daySummaries, setDaySummaries] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});

    // 列表 Tab：时间线（按日期分组的笔记）｜档案（类型分组目录，点名字推档案页）
    const [listTab, setListTab] = useState<'timeline' | 'archive'>('timeline');
    const [entityUserId, setEntityUserId] = useState('');

    const today = todayStr();

    // ── 搜索：栈头右上角图标 → 独立搜索屏（屏内自带输入框，对齐 webapp：
    //    CONTAINS 严格匹配无语义兜底） ──
    const openSearch = useCallback(() => {
        if (!channelId) {
            return;
        }
        goToScreen(Screens.NOTEBOOK_SEARCH, intl.formatMessage({id: 'smart_notebook.search_title', defaultMessage: '搜索笔记'}), {
            channelId,
            query: '',
        });
    }, [channelId, intl]);

    // 根级返回键：RNN wrapper（WORKSPACE_NOTEBOOK）里本屏是嵌套栈根节点、无默认返回箭头，
    // 显式放一个（popTopScreen 弹出整个 wrapper）；WorkspaceStack 内有栈父级、走默认返回。
    // 右上角搜索图标 → 独立搜索屏（屏内自带输入框，替代原列表顶部搜索栏）。
    useLayoutEffect(() => {
        const options: Record<string, unknown> = {
            headerRight: () => (
                <TouchableOpacity
                    onPress={openSearch}
                    style={{paddingHorizontal: 8, paddingVertical: 6}}
                    hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                    testID='notebook_list.search_entry'
                >
                    <CompassIcon
                        name='magnify'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            ),
        };
        if (!navigation.canGoBack()) {
            options.headerLeft = () => (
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
            );
        }
        navigation.setOptions(options);
    }, [navigation, theme, openSearch]);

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

    // ── 每日合并摘要（graphiti DaySummary，经插件代理；零 LLM 直读） ──
    useEffect(() => {
        if (!channelId) {
            return undefined;
        }
        let cancelled = false;
        (async () => {
            const map = await fetchNotebookDaySummaries(serverUrl);
            if (!cancelled) {
                setDaySummaries(map);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, channelId, days]);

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

    // ── 摘要行：优先显示每日合并摘要（graphiti DaySummary）；
    // 缺失（同步延迟/重建中/LLM 失败）回退「条数 + 首条预览」（对齐 webapp）──
    const summaryText = useCallback((d: NotebookDaySummary) => {
        if (d.count === 0) {
            return intl.formatMessage({id: 'smart_notebook.today_empty', defaultMessage: '还没有记录，点击去记一条'});
        }
        const countPart = intl.formatMessage({id: 'smart_notebook.notes_count', defaultMessage: '记了 {count} 条'}, {count: d.count});
        const daySummary = daySummaries[d.date];
        if (daySummary) {
            return daySummary.length > 120 ? `${daySummary.slice(0, 120)}…` : daySummary;
        }
        if (d.preview) {
            return `${countPart} · ${d.preview}`;
        }
        if (d.has_files) {
            return `${countPart} · 📎`;
        }
        return countPart;
    }, [intl, daySummaries]);

    // ── 首次进档案 Tab：补 userId（目录组件自带分页/过滤/重建） ──
    useEffect(() => {
        if (listTab !== 'archive' || entityUserId) {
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
            {error ? <Text style={style.errorText}>{error}</Text> : null}

            {/* 列表 Tab：时间线｜档案（搜索入口在栈头右上角） */}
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
                    style={[style.listTab, listTab === 'archive' && style.listTabActive]}
                    onPress={() => setListTab('archive')}
                    testID='notebook_list.tab_archive'
                >
                    <Text style={[style.listTabText, listTab === 'archive' && style.listTabTextActive]}>
                        {intl.formatMessage({id: 'smart_notebook.tab_archive', defaultMessage: '档案'})}
                    </Text>
                </TouchableOpacity>
            </View>

            {listTab === 'timeline' ? renderDayList() : (

                /* 档案目录：类型分组+每组独立分页+过滤+空态重建（点名字推档案页） */
                <View style={{flex: 1}}>
                    {entityUserId ? (
                        <NotebookArchive
                            userId={entityUserId}
                            channelId={channelId}
                        />
                    ) : (
                        <View style={style.centerBox}>
                            <ActivityIndicator
                                size='large'
                                color={theme.buttonBg}
                            />
                        </View>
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
