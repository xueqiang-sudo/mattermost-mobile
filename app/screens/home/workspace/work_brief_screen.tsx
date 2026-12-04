// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 工作简报 — 老板视角的团队工作汇总（复用 fact-extractor 群摘要，无需主动查询）
// RNN 推送页（无底部导航条），两种模式：
//   总览（无 memberId）：周期切换 + 活跃人员 + 周期内活跃会话的摘要流
//   人员简报（带 memberId）：该人员所有会话在周期内的每日摘要

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchActiveDates, fetchFactQuery, listConversations} from '../apps/workbench_api';

type PeriodType = 'day' | 'week' | 'month';

type BriefChannel = {
    id: string;
    name: string;
    type: string;
    memberIds: string[];
};

type BriefEntry = {
    key: string;
    channelId: string;
    date: string;
    memory: string;
    loading: boolean;
};

type UserProfile = {
    id: string;
    username: string;
    first_name?: string;
    last_name?: string;
    nickname?: string;
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {flex: 1},
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 48,
        paddingHorizontal: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    headerBtn: {padding: 8},
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginLeft: 4,
        flex: 1,
    },
    periodTabs: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 12,
        borderRadius: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        padding: 2,
    },
    periodTab: {
        flex: 1,
        paddingVertical: 6,
        alignItems: 'center',
        borderRadius: 6,
    },
    periodTabActive: {backgroundColor: theme.buttonBg},
    periodTabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.7),
    },
    periodTabTextActive: {color: theme.buttonColor},
    sectionTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginHorizontal: 16,
        marginTop: 16,
        marginBottom: 8,
    },
    membersRow: {
        paddingLeft: 16,
    },
    memberItem: {
        alignItems: 'center',
        marginRight: 16,
    },
    memberAvatar: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    memberAvatarText: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.buttonBg,
    },
    memberName: {
        ...typography('Body', 50),
        color: theme.centerChannelColor,
    },
    card: {
        marginHorizontal: 16,
        marginBottom: 10,
        borderRadius: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        padding: 12,
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    cardTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    cardDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
    },
    summaryText: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.85),
        marginTop: 6,
        lineHeight: 20,
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        paddingVertical: 40,
        textAlign: 'center',
    },
    loadingContainer: {paddingVertical: 24, alignItems: 'center'},
}));

// ---- 日期工具（本地时区 YYYY-MM-DD） ----

const dateKey = (d: Date) => {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 周期内的日期列表（含今天，升序）：日报=今天；周报=最近7天；月报=本月1日至今 */
const getPeriodDates = (type: PeriodType): string[] => {
    const now = new Date();
    const dates: string[] = [];
    if (type === 'day') {
        dates.push(dateKey(now));
    } else if (type === 'week') {
        for (let i = 6; i >= 0; i--) {
            const d = new Date(now);
            d.setDate(d.getDate() - i);
            dates.push(dateKey(d));
        }
    } else {
        const first = new Date(now.getFullYear(), now.getMonth(), 1);
        const dayCount = Math.floor((now.getTime() - first.getTime()) / 86400000) + 1;
        for (let i = 0; i < dayCount; i++) {
            const d = new Date(first);
            d.setDate(d.getDate() + i);
            dates.push(dateKey(d));
        }
    }
    return dates;
};

/** 按月分组（fetchActiveDates 按月查询） */
const groupDatesByMonth = (dates: string[]): Map<string, string[]> => {
    const byMonth = new Map<string, string[]>();
    for (const ds of dates) {
        const month = ds.slice(0, 7); // YYYY-MM
        const arr = byMonth.get(month) ?? [];
        arr.push(ds);
        byMonth.set(month, arr);
    }
    return byMonth;
};

/** 查询某月（YYYY-MM）的频道活跃日期，失败返回空 */
const fetchMonthActiveDates = (serverUrl: string, teamId: string, channelIds: string[], month: string) => {
    const year = Number(month.slice(0, 4));
    const mon = Number(month.slice(5, 7));
    return fetchActiveDates(serverUrl, teamId, channelIds, year, mon).catch(() => new Map<string, string[]>());
};

/** DM/GM 频道显示名（用成员名解析，资料缺失时降级） */
const resolveChannelDisplayName = (ch: BriefChannel, profiles: Map<string, UserProfile>, excludeId?: string): string => {
    if (ch.type === 'D' && ch.name === ch.id) {
        const other = excludeId ? ch.memberIds.find((id) => id !== excludeId) : ch.memberIds[0];
        const name = getDisplayName(profiles.get(other || ''));
        if (name) {
            return name;
        }
    }
    if (ch.type === 'G' && (ch.name === ch.id || !ch.name)) {
        const names = ch.memberIds.slice(0, 3).map((id) => getDisplayName(profiles.get(id))).filter(Boolean);
        if (names.length > 0) {
            return names.join('、');
        }
    }
    return ch.name;
};

const PERIOD_LABELS: Record<PeriodType, string> = {
    day: '日报',
    week: '周报',
    month: '月报',
};

/** profiles 就绪后按成员名重命名频道（setChannels 的 transformer） */
const renameChannelsWithProfiles = (profiles: Map<string, UserProfile>, excludeId?: string) => (prev: BriefChannel[]) =>
    prev.map((ch) => ({
        ...ch,
        name: resolveChannelDisplayName(ch, profiles, excludeId),
    }));

async function drainQueue<T>(queue: T[], fn: (item: T) => Promise<void>) {
    while (queue.length > 0) {
        const item = queue.shift();
        if (item) {
            // eslint-disable-next-line no-await-in-loop
            await fn(item);
        }
    }
}

/** 并发受控的批量请求（沿用会话查询的 5 并发模式） */
async function runWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
    const queue = items.slice();
    const workers: Array<Promise<void>> = [];
    const workerCount = Math.min(limit, queue.length);
    for (let i = 0; i < workerCount; i++) {
        workers.push(drainQueue(queue, fn));
    }
    await Promise.all(workers);
}

/** 拉取单条摘要（频道+日期）并追加到列表 */
async function fetchOneBrief(
    task: {channelId: string; date: string},
    serverUrl: string,
    teamId: string,
    mountedRef: {current: boolean},
    setEntries: React.Dispatch<React.SetStateAction<BriefEntry[]>>,
) {
    try {
        const data = await fetchFactQuery(serverUrl, teamId, task.channelId, 'channel_history', {date: task.date});
        const memory = data.results?.[0]?.memory || '';
        if (!memory || !mountedRef.current) {
            return;
        }
        setEntries((prev) => [...prev, {
            key: `${task.channelId}|${task.date}`,
            channelId: task.channelId,
            date: task.date,
            memory,
            loading: false,
        }]);
    } catch {
        // 单条失败忽略
    }
}

const getDisplayName = (u?: UserProfile) => {
    if (!u) {
        return '';
    }
    return u.nickname || (u.first_name ? `${u.first_name}${u.last_name || ''}` : '') || u.username;
};

type Props = {

    /** 人员简报模式：目标用户 */
    memberId?: string;
    memberName?: string;
};

const WorkBriefScreen = ({memberId, memberName}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);

    const [periodType, setPeriodType] = useState<PeriodType>('day');
    const [channels, setChannels] = useState<BriefChannel[]>([]);
    const [profiles, setProfiles] = useState<Map<string, UserProfile>>(new Map());
    const [entries, setEntries] = useState<BriefEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const isMemberMode = Boolean(memberId);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const periodDates = useMemo(() => getPeriodDates(periodType), [periodType]);

    const load = useCallback(async (showSpinner: boolean) => {
        if (showSpinner) {
            setLoading(true);
        }
        setChannels([]);
        setEntries([]);
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            if (!teamId) {
                setLoading(false);
                return;
            }

            // ① 会话频道（总览=全员 DM/GM；人员模式=该用户的会话）+ 团队公开频道（仅总览）
            const conversations = await listConversations(serverUrl, teamId, memberId || undefined);
            const briefChannels: BriefChannel[] = conversations.map((ch) => ({
                id: ch.id,
                name: ch.display_name || ch.id,
                type: ch.type,
                memberIds: ch.member_ids || [],
            }));
            if (!isMemberMode) {
                try {
                    const client = NetworkManager.getClient(serverUrl);
                    const teamChannels = await client.getChannels(teamId, 0, 200);
                    for (const ch of teamChannels as Array<{id: string; display_name?: string; type: string}>) {
                        if (!briefChannels.some((c) => c.id === ch.id)) {
                            briefChannels.push({id: ch.id, name: ch.display_name || ch.id, type: ch.type, memberIds: []});
                        }
                    }
                } catch {
                    // 公开频道拉取失败不影响会话简报
                }
            }

            // ② 用户资料（频道显示名 + 活跃人员名字；命名由 profiles effect 处理）
            const allUserIds = new Set<string>();
            for (const ch of briefChannels) {
                for (const uid of ch.memberIds) {
                    allUserIds.add(uid);
                }
            }
            if (allUserIds.size > 0) {
                try {
                    const client = NetworkManager.getClient(serverUrl);
                    const ids = Array.from(allUserIds);
                    const batches: string[][] = [];
                    for (let i = 0; i < ids.length; i += 200) {
                        batches.push(ids.slice(i, i + 200));
                    }
                    const userLists = await Promise.all(batches.map((batch) => client.getProfilesByIds(batch)));
                    const allUsers: UserProfile[] = userLists.flat();
                    setProfiles(new Map(allUsers.map((u) => [u.id, u])));
                } catch {
                    // 非关键
                }
            }

            // ③ 活跃日期（按月查询后合并，只保留周期内）
            const channelIds = briefChannels.map((c) => c.id);
            const activeByChannel = new Map<string, Set<string>>();
            if (channelIds.length > 0) {
                const monthEntries = Array.from(groupDatesByMonth(periodDates).entries());
                const monthMaps = await Promise.all(
                    monthEntries.map(([month]) => fetchMonthActiveDates(serverUrl, teamId, channelIds, month)),
                );
                monthMaps.forEach((map, idx) => {
                    const monthSet = new Set(monthEntries[idx][1]);
                    for (const [chId, dates] of map) {
                        const existing = activeByChannel.get(chId) ?? new Set<string>();
                        for (const ds of dates) {
                            if (monthSet.has(ds)) {
                                existing.add(ds);
                            }
                        }
                        activeByChannel.set(chId, existing);
                    }
                });
            }

            // ④ 周期内活跃的频道（有摘要数据的）
            const activeChannels = briefChannels.filter((ch) => {
                const dates = activeByChannel.get(ch.id);
                return dates && dates.size > 0;
            });
            setChannels(activeChannels);

            setLoading(false);

            // ⑤ 拉取摘要（频道 × 活跃日期，并发 5）
            const tasks: Array<{channelId: string; date: string}> = [];
            for (const ch of activeChannels) {
                for (const ds of activeByChannel.get(ch.id) || []) {
                    tasks.push({channelId: ch.id, date: ds});
                }
            }
            await runWithConcurrency(tasks, 5, (task) => fetchOneBrief(task, serverUrl, teamId, mountedRef, setEntries));
        } catch {
            setLoading(false);
        }
    }, [serverUrl, memberId, periodDates, isMemberMode]);

    // 频道显示名：profiles 加载完成后解析 DM/GM 成员名（首载降级用 display_name）
    useEffect(() => {
        setChannels(renameChannelsWithProfiles(profiles, memberId));
    }, [profiles, memberId]);

    useEffect(() => {
        load(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverUrl, memberId, periodType]);

    // ---- 活跃人员（仅总览） ----
    const activeMembers = useMemo(() => {
        if (isMemberMode) {
            return [];
        }
        const memberSet = new Set<string>();
        for (const ch of channels) {
            for (const uid of ch.memberIds) {
                memberSet.add(uid);
            }
        }
        return Array.from(memberSet).map((id) => profiles.get(id)).filter(Boolean) as UserProfile[];
    }, [channels, profiles, isMemberMode]);

    const handleMemberPress = useCallback((user: UserProfile) => {
        goToScreen(Screens.WORK_BRIEF, getDisplayName(user), {
            memberId: user.id,
            memberName: getDisplayName(user),
        }, {topBar: {visible: false}});
    }, []);

    // ---- 渲染 ----
    const renderPeriodTabs = () => (
        <View style={styles.periodTabs}>
            {(['day', 'week', 'month'] as PeriodType[]).map((pt) => (
                <TouchableOpacity
                    key={pt}
                    style={[styles.periodTab, periodType === pt && styles.periodTabActive]}
                    onPress={() => setPeriodType(pt)}
                >
                    <Text style={[styles.periodTabText, periodType === pt && styles.periodTabTextActive]}>
                        {intl.formatMessage({id: `work_brief.${pt}`, defaultMessage: PERIOD_LABELS[pt]})}
                    </Text>
                </TouchableOpacity>
            ))}
        </View>
    );

    const renderHeader = () => (
        <View style={styles.header}>
            <TouchableOpacity
                style={styles.headerBtn}
                onPress={() => popTopScreen()}
            >
                <CompassIcon
                    name='arrow-left'
                    size={24}
                    color={theme.centerChannelColor}
                />
            </TouchableOpacity>
            <Text
                style={styles.headerTitle}
                numberOfLines={1}
            >
                {memberName || intl.formatMessage({id: 'work_brief.title', defaultMessage: '工作简报'})}
            </Text>
        </View>
    );

    const entriesByChannel = useMemo(() => {
        const map = new Map<string, BriefEntry[]>();
        for (const e of entries) {
            const arr = map.get(e.channelId) ?? [];
            arr.push(e);
            map.set(e.channelId, arr);
        }
        for (const arr of map.values()) {
            arr.sort((a, b) => (a.date < b.date ? 1 : -1));
        }
        return map;
    }, [entries]);

    const renderBriefList = () => {
        if (loading) {
            return (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            );
        }
        if (isEmpty) {
            return (
                <Text style={styles.emptyText}>
                    {intl.formatMessage({id: 'work_brief.empty', defaultMessage: '暂无简报数据'})}
                </Text>
            );
        }
        return channels.map(renderChannelCard);
    };

    const renderChannelCard = (ch: BriefChannel) => {
        const list = entriesByChannel.get(ch.id) || [];
        return (
            <View
                key={ch.id}
                style={styles.card}
            >
                <View style={styles.cardHeader}>
                    <Text
                        style={styles.cardTitle}
                        numberOfLines={1}
                    >
                        {ch.name}
                    </Text>
                    {list.length > 0 && (
                        <Text style={styles.cardDate}>{list[0].date.slice(5)}</Text>
                    )}
                </View>
                {list.length === 0 ? (
                    <Text style={styles.cardDate}>
                        {intl.formatMessage({id: 'work_brief.no_summary', defaultMessage: '暂无摘要'})}
                    </Text>
                ) : list.map((e) => (
                    <Text
                        key={e.key}
                        style={styles.summaryText}
                    >
                        {periodType === 'day' ? '' : `【${e.date.slice(5)}】`}{e.memory}
                    </Text>
                ))}
            </View>
        );
    };

    const isEmpty = !loading && channels.length === 0;

    return (
        <SafeAreaView
            edges={['top', 'left', 'right']}
            style={[styles.container, {backgroundColor: theme.centerChannelBg}]}
        >
            {renderHeader()}
            {renderPeriodTabs()}
            <ScrollView
                contentContainerStyle={{paddingBottom: 24}}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={() => {
                            setRefreshing(true);
                            load(false).finally(() => setRefreshing(false));
                        }}
                        tintColor={theme.centerChannelColor}
                    />
                }
            >
                {/* 活跃人员（总览模式） */}
                {!isMemberMode && activeMembers.length > 0 && (
                    <View>
                        <Text style={styles.sectionTitle}>
                            {intl.formatMessage({id: 'work_brief.active_members', defaultMessage: '活跃人员'})}
                            {` (${activeMembers.length})`}
                        </Text>
                        <ScrollView
                            horizontal={true}
                            showsHorizontalScrollIndicator={false}
                            style={styles.membersRow}
                        >
                            {activeMembers.map((u) => (
                                <TouchableOpacity
                                    key={u.id}
                                    style={styles.memberItem}
                                    onPress={() => handleMemberPress(u)}
                                >
                                    <View style={styles.memberAvatar}>
                                        <Text style={styles.memberAvatarText}>
                                            {getDisplayName(u).slice(0, 1)}
                                        </Text>
                                    </View>
                                    <Text
                                        style={styles.memberName}
                                        numberOfLines={1}
                                    >
                                        {getDisplayName(u)}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                )}

                {/* 会话简报 */}
                {channels.length > 0 && (
                    <Text style={styles.sectionTitle}>
                        {intl.formatMessage({id: 'work_brief.briefs', defaultMessage: '简报'})}
                        {` (${channels.length})`}
                    </Text>
                )}
                {renderBriefList()}
            </ScrollView>
        </SafeAreaView>
    );
};

export default WorkBriefScreen;
