// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// sn_ 频道页 — 智能笔记本「当日视图」（对齐 webapp smart_notebook_channel 2026-12-25 重构）：
// 只渲染该日帖子（server /api/v4/notebook/posts 区间查询，其他日期不加载）；
// 输入框（频道 PostDraft，在 channel.tsx 中保留）为唯一录入入口；
// 新帖到达归今天的桶，正在看历史日期时自动切回今天。

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {observeLastPostInChannel} from '@queries/servers/post';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import NoteCard from './note_card';
import {consumePendingNotebookDate} from './notebook_jump';
import {fetchNotebookPosts, type Post} from './smart_notebook_api';

type Props = {
    channelId: string;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** 本地日界（00:00 / 次日 00:00，毫秒） */
const dayBounds = (date: string): {from: number; to: number} => {
    const [y, m, d] = date.split('-').map(Number);
    const from = new Date(y, m - 1, d).getTime();
    return {from, to: from + 86400000};
};

const NotebookDayView = ({channelId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    // 挂载时消费日期列表传来的目标日期，无值默认今天
    const [selectedDate, setSelectedDate] = useState<string>(() => consumePendingNotebookDate() || todayStr());
    const selectedDateRef = useRef(selectedDate);
    selectedDateRef.current = selectedDate;
    const [dayPosts, setDayPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});

    // ── 作者档案（头像/昵称）按需补齐 ──
    // ref 持有已加载档案：函数身份稳定（不依赖 profiles state），避免「档案更新 →
    // loadProfiles 重建 → loadDay 重建 → effect 重跑」的连锁重拉；仅真正新增档案时 setState。
    const profilesRef = useRef<Record<string, UserProfile>>({});
    const loadProfiles = useCallback(async (posts: Post[]) => {
        const existing = profilesRef.current;
        const toFetch = Array.from(new Set(
            posts.map((p) => p.user_id).filter((id) => Boolean(id) && !existing[id]),
        ));
        if (toFetch.length === 0) {
            return;
        }
        try {
            const client = NetworkManager.getClient(serverUrl);
            const list = await client.getProfilesByIds(toFetch);
            const added = list.filter((u) => u?.id && !existing[u.id]);
            if (added.length > 0) {
                profilesRef.current = {...existing, ...Object.fromEntries(added.map((u) => [u.id, u]))};
                setProfiles(profilesRef.current);
            }
        } catch {
            // 档案缺失时头像走占位
        }
    }, [serverUrl]);

    // ── 拉取当日帖子（区间查询，其他日期的数据不加载） ──
    const loadDay = useCallback(async (date: string) => {
        setLoading(true);
        setError(null);
        try {
            const {from, to} = dayBounds(date);
            const posts = await fetchNotebookPosts(serverUrl, channelId, from, to);
            setDayPosts(posts);
            loadProfiles(posts);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [serverUrl, channelId, loadProfiles]);

    useEffect(() => {
        loadDay(selectedDate);
    }, [selectedDate, loadDay]);

    // ── 频道切换重置（重新消费 pending date） ──
    useEffect(() => {
        const pending = consumePendingNotebookDate();
        setSelectedDate(pending || todayStr());
        setDayPosts([]);
    }, [channelId]);

    // ── 新帖到达：归今天的桶；正在看历史日期时自动切回今天（对齐 webapp） ──
    useEffect(() => {
        let mounted = true;
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const subscription = observeLastPostInChannel(database, channelId).subscribe((post) => {
            if (!mounted || !post) {
                return;
            }
            const today = todayStr();
            if (selectedDateRef.current === today) {
                // 刷新当天视图（新笔记即时上屏）
                loadDay(today);
            } else {
                // 历史日期视图下发消息：自动切回今天（effect 里会重拉）
                setSelectedDate(today);
            }
        });
        return () => {
            mounted = false;
            subscription.unsubscribe();
        };
    }, [serverUrl, channelId, loadDay]);

    // ── 日期标题（今天/昨天/M月D日/YYYY年M月D日） ──
    const dayTitle = useMemo(() => {
        if (selectedDate === todayStr()) {
            return intl.formatMessage({id: 'smart_notebook.today', defaultMessage: '今天'});
        }
        const [y, m, d] = selectedDate.split('-').map(Number);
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
    }, [selectedDate, intl]);

    // ── 交互：返回列表 / 知识图谱 ──
    const backToList = useCallback(() => {
        goToScreen(Screens.WORKSPACE_NOTEBOOK, intl.formatMessage({id: 'smart_notebook.channel_display_name', defaultMessage: '智能笔记'}), {});
    }, [intl]);

    const openGraph = useCallback(() => {
        goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {});
    }, [intl]);

    const renderItem = useCallback(({item}: {item: Post}) => (
        <NoteCard
            post={item}
            profile={profiles[item.user_id]}
        />
    ), [profiles]);

    return (
        <View style={style.container}>
            {/* 头部：返回列表 + 日期标题 + 知识图谱 */}
            <View style={style.dayHeader}>
                <TouchableOpacity
                    style={style.backBtn}
                    onPress={backToList}
                >
                    <CompassIcon
                        name='arrow-left'
                        size={20}
                        color={theme.buttonBg}
                    />
                    <Text style={style.backBtnText}>
                        {intl.formatMessage({id: 'smart_notebook.back_to_list', defaultMessage: '返回列表'})}
                    </Text>
                </TouchableOpacity>
                <Text
                    style={style.dayTitle}
                    numberOfLines={1}
                >
                    {dayTitle}
                </Text>
                <TouchableOpacity
                    style={style.graphBtn}
                    onPress={openGraph}
                >
                    <CompassIcon
                        name='notebook-outline'
                        size={20}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            </View>

            {error ? <Text style={style.errorText}>{error}</Text> : null}

            {loading ? (
                <View style={style.loadingContainer}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            ) : (
                <FlatList
                    data={dayPosts}
                    renderItem={renderItem}
                    keyExtractor={(item: Post) => item.id}
                    contentContainerStyle={dayPosts.length === 0 ? style.emptyContainer : style.listContent}
                    ListEmptyComponent={
                        <View style={style.emptyBody}>
                            <Text style={style.emptyIcon}>{'📒'}</Text>
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'smart_notebook.day_empty', defaultMessage: '这一天还没有记录，在下方输入框记一条吧'})}
                            </Text>
                        </View>
                    }
                    showsVerticalScrollIndicator={false}
                    testID='notebook_day_view.list'
                />
            )}
        </View>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    dayHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
        gap: 8,
    },
    backBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    backBtnText: {
        ...typography('Body', 75),
        color: theme.buttonBg,
    },
    dayTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
        textAlign: 'center',
    },
    graphBtn: {
        padding: 4,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    listContent: {
        paddingHorizontal: 12,
        paddingTop: 12,
        paddingBottom: 16,
    },
    emptyContainer: {
        flexGrow: 1,
    },
    emptyBody: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    emptyIcon: {
        fontSize: 40,
        marginBottom: 12,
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
}));

export default NotebookDayView;
