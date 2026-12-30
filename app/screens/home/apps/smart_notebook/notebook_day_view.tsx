// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// sn_ 频道页 — 智能笔记本「当日视图」：渲染改为标准 GM 帖子列表
// （ChannelPostList，消息/文件/图片与普通群组完全一致），dayFrom/dayTo
// 区间过滤只显示对应日期的帖子。日期数据（含历史日）在切日期时由
// /notebook/posts 端点拉取并持久化进本地库，标准列表从库观察渲染。
// 日期状态机沿用：列表页 pending date 消费、RNN 复用事件、新帖到达
// 归今天/看历史日期自动切回今天（跳过订阅首发射值）、标题日期同步 header。

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {DeviceEventEmitter, View} from 'react-native';

import {ActionType} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import ChannelPostList from '@screens/channel/channel_post_list';
import {debugLog} from '@store/debug_log';
import {makeStyleSheetFromTheme} from '@utils/theme';

import {
    consumePendingNotebookDate,
    getCurrentNotebookDayLabel,
    NOTEBOOK_DAY_CHANGED_EVENT,
    NOTEBOOK_DAY_REQUESTED_EVENT,
    setCurrentNotebookDayLabel,
    setNotebookBackdateDay,
} from './notebook_jump';
import {fetchNotebookPostsRaw} from './smart_notebook_api';

type Props = {
    channelId: string;
}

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

    // ── 拉取该日帖子并持久化进本地库（历史日的帖子可能从未同步过；
    //    /notebook/posts 端点服务端区间查询，标准列表从库观察渲染） ──
    const syncDay = useCallback(async (date: string) => {
        const {from, to} = dayBounds(date);
        try {
            const data = await fetchNotebookPostsRaw(serverUrl, channelId, from, to, date);
            if (!data || data.order.length === 0) {
                return;
            }
            const {operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const rawPosts = data.order.
                map((id) => data.posts[id]).
                filter(Boolean);
            if (rawPosts.length === 0) {
                return;
            }
            const models = await operator.handlePosts({
                posts: rawPosts,
                order: data.order,
                actionType: ActionType.POSTS.RECEIVED_IN_CHANNEL,
                prepareRecordsOnly: true,
            });
            await operator.batchRecords(models, 'notebookDaySync');
        } catch (e) {
            debugLog('[NotebookDayView] syncDay failed:', String(e));
        }
    }, [serverUrl, channelId]);

    useEffect(() => {
        syncDay(selectedDate);
    }, [selectedDate, syncDay]);

    // ── 历史日期补录状态（标记法）：选中历史日期时 createPost 读取该日期注入
    //    props.notebook_day（create_at 保持真实时间）；今天/卸载清空 ──
    useEffect(() => {
        setNotebookBackdateDay(selectedDate === todayStr() ? null : selectedDate);
        return () => {
            setNotebookBackdateDay(null);
        };
    }, [selectedDate]);

    // 看历史日期发消息=补录到该日期（新帖带 props.notebook_day 标记，本地过滤
    // 标记命中即显示，create_at 真实时间排该日末尾）——不切回今天

    // ── 频道切换重置（重新消费 pending date） ──
    // 初次挂载必须跳过：initial state 已消费过 pending date
    const firstRunRef = useRef(true);
    useEffect(() => {
        if (firstRunRef.current) {
            firstRunRef.current = false;
            return;
        }
        const pending = consumePendingNotebookDate();
        setSelectedDate(pending || todayStr());
    }, [channelId]);

    // ── 日期列表点条目：RNN 复用本屏（不重挂载）时靠事件 ──
    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(NOTEBOOK_DAY_REQUESTED_EVENT, (date: string) => {
            if (date && date !== todayStr()) {
                consumePendingNotebookDate(); // 清掉 pending，避免后续 fresh mount 误用
                setSelectedDate(date);
            }
        });
        return () => listener.remove();
    }, []);

    // ── 日期标题（今天/昨天/M月D日/YYYY年M月D日） ──
    const dayTitle = (() => {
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
    })();

    // 日期同步给频道 header 标题后缀（替代成员数 (N)）
    useEffect(() => {
        if (dayTitle !== getCurrentNotebookDayLabel()) {
            setCurrentNotebookDayLabel(dayTitle);
            DeviceEventEmitter.emit(NOTEBOOK_DAY_CHANGED_EVENT, dayTitle);
        }
    }, [dayTitle]);

    // 标准列表渲染（GM 同款）：dayFrom/dayTo 区间过滤 + 禁用加载更早
    const {from, to} = dayBounds(selectedDate);
    return (
        <View style={style.container}>
            <ChannelPostList
                channelId={channelId}
                nativeID={channelId}
                dayFrom={from}
                dayTo={to}
                dayDate={selectedDate}
                loadMoreDisabled={true}
            />
        </View>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
}));

export default NotebookDayView;
