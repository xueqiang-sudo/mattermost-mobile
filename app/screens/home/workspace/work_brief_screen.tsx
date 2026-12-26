// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 工作简报 — 老板视角的团队工作汇总（服务端预聚合，单次 GET /api/brief）
// RNN 推送页（无底部导航条）：
//   总览：周期切换 + 活跃人员（点选某人页内过滤其会话，再点取消）+ 摘要流
//   人员简报（带 memberId prop）：服务端按 user_id 过滤该人员的会话摘要

import {useNavigation} from '@react-navigation/native';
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
import Markdown from '@components/markdown';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchTeamBrief} from '../apps/workbench_api';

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
    headerTitleWrap: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
        // 左右留白避开返回键，长标题省略号截断，仍保持视觉居中
        paddingHorizontal: 48,
    },
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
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
    membersWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: 16,
        rowGap: 8,
        columnGap: 8,
    },
    memberChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 6,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        maxWidth: 160,
    },
    memberChipSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.15),
    },
    memberChipText: {
        ...typography('Body', 75),
        color: theme.centerChannelColor,
    },
    memberChipTextSelected: {
        color: theme.buttonBg,
        ...typography('Body', 75, 'SemiBold'),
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

/** 活跃人员超过该数量时折叠，点「显示全部」展开 */
const MEMBER_COLLAPSE_THRESHOLD = 20;

/** profiles 就绪后按成员名重命名频道（setChannels 的 transformer） */
const renameChannelsWithProfiles = (profiles: Map<string, UserProfile>, excludeId?: string) => (prev: BriefChannel[]) =>
    prev.map((ch) => ({
        ...ch,
        name: resolveChannelDisplayName(ch, profiles, excludeId),
    }));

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
    const navigation = useNavigation();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);

    const [periodType, setPeriodType] = useState<PeriodType>('day');
    const [channels, setChannels] = useState<BriefChannel[]>([]);
    const [profiles, setProfiles] = useState<Map<string, UserProfile>>(new Map());
    const [entries, setEntries] = useState<BriefEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    // 页内选人：非空时只显示该人员所在会话（客户端过滤，不重新请求）
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    // 人多时默认折叠，点「显示全部」展开
    const [showAllMembers, setShowAllMembers] = useState(false);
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
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            if (!teamId) {
                setLoading(false);
                return;
            }

            // 单次请求拉取整个周期的预聚合简报（服务端 brief job 产物）
            const params = new URLSearchParams({
                team_id: teamId,
                from: periodDates[0],
                to: periodDates[periodDates.length - 1],
            });
            if (memberId) {
                params.set('user_id', memberId);
            }
            const data = await fetchTeamBrief(serverUrl, params);

            if (mountedRef.current) {
                setProfiles(new Map((data.members || []).map((u) => [u.id, u])));
                setChannels((data.channels || []).map((ch) => ({
                    id: ch.id,
                    name: ch.name || ch.id,
                    type: ch.type,
                    memberIds: ch.member_ids || [],
                })));
                const briefEntries: BriefEntry[] = [];
                for (const ch of data.channels || []) {
                    for (const e of ch.entries || []) {
                        if (e.memory) {
                            briefEntries.push({key: `${ch.id}|${e.date}`, channelId: ch.id, date: e.date, memory: e.memory});
                        }
                    }
                }
                setEntries(briefEntries);
            }
        } catch {
            // 接口失败显示空态
            if (mountedRef.current) {
                setChannels([]);
                setEntries([]);
            }
        } finally {
            setLoading(false);
        }
    }, [serverUrl, memberId, periodDates]);

    // 频道显示名：profiles 加载完成后解析 DM/GM 成员名（首载降级用 display_name）
    useEffect(() => {
        setChannels(renameChannelsWithProfiles(profiles, memberId));
    }, [profiles, memberId]);

    useEffect(() => {
        load(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverUrl, memberId, periodType]);

    // ---- 活跃人员（仅总览；机器人已在服务端过滤，按姓名排序） ----
    const activeMembers = useMemo(() => {
        if (isMemberMode) {
            return [];
        }
        const seen = new Set<string>();
        const list: UserProfile[] = [];
        for (const ch of channels) {
            for (const uid of ch.memberIds) {
                if (seen.has(uid)) {
                    continue;
                }
                seen.add(uid);
                const u = profiles.get(uid);
                if (u) {
                    list.push(u);
                }
            }
        }
        list.sort((a, b) => getDisplayName(a).localeCompare(getDisplayName(b), 'zh'));
        return list;
    }, [channels, profiles, isMemberMode]);

    // 页内选人：点选过滤该人员会话，再点一次取消；列表保持可见
    const handleMemberPress = useCallback((user: UserProfile) => {
        setSelectedMemberId((prev) => (prev === user.id ? null : user.id));
    }, []);

    const selectedMember = useMemo(() => (
        selectedMemberId ? profiles.get(selectedMemberId) : undefined
    ), [selectedMemberId, profiles]);

    // 选中某人时只显示其所在会话（客户端过滤，不重新请求）
    const visibleChannels = useMemo(() => {
        if (!selectedMemberId) {
            return channels;
        }
        return channels.filter((ch) => ch.memberIds.includes(selectedMemberId));
    }, [channels, selectedMemberId]);

    const membersCollapsed = !showAllMembers && activeMembers.length > MEMBER_COLLAPSE_THRESHOLD;
    const shownMembers = membersCollapsed ? activeMembers.slice(0, MEMBER_COLLAPSE_THRESHOLD) : activeMembers;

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
            <View
                style={styles.headerTitleWrap}
                pointerEvents='none'
            >
                <Text
                    style={styles.headerTitle}
                    numberOfLines={1}
                >
                    {selectedMember ? getDisplayName(selectedMember) : (memberName || intl.formatMessage({id: 'work_brief.title', defaultMessage: '工作简报'}))}
                </Text>
            </View>
            <TouchableOpacity
                style={styles.headerBtn}
                onPress={() => (navigation.canGoBack() ? navigation.goBack() : popTopScreen())}
            >
                <CompassIcon
                    name='arrow-left'
                    size={24}
                    color={theme.centerChannelColor}
                />
            </TouchableOpacity>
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
                    {selectedMember
                        ? intl.formatMessage({id: 'work_brief.member_empty', defaultMessage: '该人员在当前周期暂无简报'})
                        : intl.formatMessage({id: 'work_brief.empty', defaultMessage: '暂无简报数据'})}
                </Text>
            );
        }
        return visibleChannels.map(renderChannelCard);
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
                    // memory 是 markdown（含 #### 标题等），用 Markdown 渲染；
                    // 日期前缀单独一行，避免和标题行拼接导致 #### 解析失效
                    <Markdown
                        key={e.key}
                        value={periodType === 'day' ? e.memory : `【${e.date.slice(5)}】\n${e.memory}`}
                        baseTextStyle={styles.summaryText}
                        location={Screens.WORK_BRIEF}
                        theme={theme}
                        disableAtMentions={true}
                    />
                ))}
            </View>
        );
    };

    const isEmpty = !loading && visibleChannels.length === 0;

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
                {/* 活跃人员（总览模式，页内点选过滤） */}
                {!isMemberMode && activeMembers.length > 0 && (
                    <View>
                        <Text style={styles.sectionTitle}>
                            {intl.formatMessage({id: 'work_brief.active_members', defaultMessage: '活跃人员'})}
                            {` (${activeMembers.length})`}
                        </Text>
                        <View style={styles.membersWrap}>
                            {shownMembers.map((u) => {
                                const selected = u.id === selectedMemberId;
                                return (
                                    <TouchableOpacity
                                        key={u.id}
                                        style={[styles.memberChip, selected && styles.memberChipSelected]}
                                        onPress={() => handleMemberPress(u)}
                                    >
                                        <Text
                                            style={[styles.memberChipText, selected && styles.memberChipTextSelected]}
                                            numberOfLines={1}
                                        >
                                            {getDisplayName(u)}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                            {activeMembers.length > MEMBER_COLLAPSE_THRESHOLD && (
                                <TouchableOpacity
                                    style={styles.memberChip}
                                    onPress={() => setShowAllMembers((v) => !v)}
                                >
                                    <Text style={styles.memberChipText}>
                                        {showAllMembers
                                            ? intl.formatMessage({id: 'work_brief.collapse_members', defaultMessage: '收起'})
                                            : intl.formatMessage(
                                                {id: 'work_brief.show_all_members', defaultMessage: '显示全部 {count} 人'},
                                                {count: activeMembers.length},
                                            )}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                )}

                {/* 会话简报 */}
                {visibleChannels.length > 0 && (
                    <Text style={styles.sectionTitle}>
                        {intl.formatMessage({id: 'work_brief.briefs', defaultMessage: '简报'})}
                        {` (${visibleChannels.length})`}
                    </Text>
                )}
                {renderBriefList()}
            </ScrollView>
        </SafeAreaView>
    );
};

export default WorkBriefScreen;
