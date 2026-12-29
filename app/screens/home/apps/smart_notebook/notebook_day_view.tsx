// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// sn_ 频道页 — 智能笔记本「当日视图」（对齐 webapp smart_notebook_channel 2026-12-25 重构）：
// 只渲染该日帖子（server /api/v4/notebook/posts 区间查询，其他日期不加载）；
// 输入框（频道 PostDraft，在 channel.tsx 中保留）为唯一录入入口；
// 新帖到达归今天的桶，正在看历史日期时自动切回今天。
// 只用系统频道 ChannelHeader（返回/标题/右上角入口），本组件不渲染页内 header；
// 日期以内容区小字标签显示。

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, DeviceEventEmitter, FlatList, Text, View} from 'react-native';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {observeLastPostInChannel} from '@queries/servers/post';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import NoteCard from './note_card';
import {
    consumePendingNotebookDate,
    getCurrentNotebookDayLabel,
    NOTEBOOK_DAY_CHANGED_EVENT,
    NOTEBOOK_DAY_REQUESTED_EVENT,
    setCurrentNotebookDayLabel,
} from './notebook_jump';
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

    // ── 拉取当日帖子（区间查询，其他日期的数据不加载） ──
    const loadDay = useCallback(async (date: string) => {
        setLoading(true);
        setError(null);
        try {
            const {from, to} = dayBounds(date);
            const posts = await fetchNotebookPosts(serverUrl, channelId, from, to);
            setDayPosts(posts);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [serverUrl, channelId]);

    useEffect(() => {
        loadDay(selectedDate);
    }, [selectedDate, loadDay]);

    // ── 频道切换重置（重新消费 pending date） ──
    // 初次挂载必须跳过：initial state 已消费过 pending date，这里再消费只会
    // 拿到 null 并把选中日期重置成今天（点历史日期总显示今天的根因）。
    const firstRunRef = useRef(true);
    useEffect(() => {
        if (firstRunRef.current) {
            firstRunRef.current = false;
            return;
        }
        const pending = consumePendingNotebookDate();
        setSelectedDate(pending || todayStr());
        setDayPosts([]);
    }, [channelId]);

    // ── 日期列表点条目：RNN 复用本屏（popTo/updateProps 不重挂载）时靠事件
    //    收到新日期；fresh mount 靠 initial state 消费（事件在监听注册前已发） ──
    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(NOTEBOOK_DAY_REQUESTED_EVENT, (date: string) => {
            if (date && date !== todayStr()) {
                consumePendingNotebookDate(); // 清掉 pending，避免后续 fresh mount 误用
                setSelectedDate(date);
            }
        });
        return () => listener.remove();
    }, []);

    // ── 新帖到达：归今天的桶；正在看历史日期时自动切回今天（对齐 webapp） ──
    // 订阅时的首发射值（当前最新帖）不算新帖：否则点历史日期挂载瞬间就被
    // 「切回今天」误触发，任何日期都显示今天的帖子（真机实测有文件时必现，
    // 最新帖=文件帖）
    useEffect(() => {
        let mounted = true;
        let firstEmission = true;
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const subscription = observeLastPostInChannel(database, channelId).subscribe((post) => {
            if (firstEmission) {
                firstEmission = false;
                return;
            }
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

    // 日期同步给频道 header 标题后缀（替代成员数 (N)；内容区不再显示日期）
    useEffect(() => {
        if (dayTitle !== getCurrentNotebookDayLabel()) {
            setCurrentNotebookDayLabel(dayTitle);
            DeviceEventEmitter.emit(NOTEBOOK_DAY_CHANGED_EVENT, dayTitle);
        }
    }, [dayTitle]);

    const renderItem = useCallback(({item}: {item: Post}) => (
        <NoteCard post={item}/>
    ), []);

    return (
        <View style={style.container}>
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
