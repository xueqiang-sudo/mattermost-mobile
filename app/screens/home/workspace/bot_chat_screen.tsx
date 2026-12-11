// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, teamId}
// 统一 AI 助手（huaxian_bot）：
//   - 2026-12-11 起无技能胶囊——六类台账已全部改为列表页表单手动增删改，
//     日程提醒由 OpenSquilla 按消息语义自动识别（消息不带 props.ai_skill）
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useEffect, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {markChannelAsViewed} from '@actions/local/channel';
import {makeBotGroupChannel, markChannelAsRead} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {Screens} from '@constants';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId, setCurrentChannelId} from '@queries/servers/system';
import {popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 建群所在团队（供应商会话传供应商 teamId，每个供应商独立群组；默认当前团队） */
    teamId?: string;
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {flex: 1},
    loadingContainer: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    errorText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.6),
        paddingVertical: 24,
        paddingHorizontal: 32,
        textAlign: 'center',
    },
    contentArea: {flex: 1},
    channelContent: {flex: 1},
    chatArea: {flex: 1},

    // ---- 自绘 header（RNN topBar 隐藏） ----
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 48,
        paddingHorizontal: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    headerBtn: {
        padding: 8,
    },

    // 【标题居中】绝对定位不受左右按钮数量影响，左右各预留一个按钮宽度的空间
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        position: 'absolute',
        left: 48,
        right: 48,
        textAlign: 'center',
    },
}));

const BotChatScreen = ({botUsername, title, teamId}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    const pageTitle = title || botUsername || '';

    // ---- 频道：与 bot 的两人群组 ----
    const [channelId, setChannelId] = useState('');
    const [initError, setInitError] = useState(false);
    const channelIdRef = useRef('');

    useEffect(() => {
        const init = async () => {
            if (!botUsername) {
                setInitError(true);
                return;
            }
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const teamIdToUse = teamId || await getCurrentTeamId(database);
                if (!teamIdToUse) {
                    setInitError(true);
                    return;
                }
                const client = NetworkManager.getClient(serverUrl);
                const bot = await client.getUserByUsername(botUsername);
                if (!bot?.id) {
                    setInitError(true);
                    return;
                }
                const result = await makeBotGroupChannel(serverUrl, bot.id, teamIdToUse, false);
                if (result.data?.id) {
                    setChannelId(result.data.id);
                    channelIdRef.current = result.data.id;

                    // 【未读修复】对齐标准频道打开流程（switchToChannelById）：
                    // 本页传 shouldSwitchToChannel=false，跳过了已读标记；ChannelPostList
                    // 只在「挂载后帖子数变化」时标记已读，打开时历史未读不会触发，
                    // 导致列表红点永远消不掉。这里手动 view：
                    // - markChannelAsRead：服务端 viewMyChannel + 本地清未读标志
                    // - markChannelAsViewed：完整本地已读（lastViewedAt/viewedAt 更新为
                    //   当前时间），修复 makeBotGroupChannel 旧版本把 lastViewedAt 清零
                    //   造成「全部消息未读」的残留
                    // 并设置 currentChannelId，让 websocket 收到新帖时不再把
                    // 正在查看的会话重新标记为未读。
                    markChannelAsRead(serverUrl, result.data.id, true);
                    markChannelAsViewed(serverUrl, result.data.id);
                    const {operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                    await setCurrentChannelId(operator, result.data.id);
                } else {
                    setInitError(true);
                }
            } catch {
                setInitError(true);
            }
        };
        init();
    }, [serverUrl, intl, botUsername, teamId]);

    // 卸载时清除「当前频道」指向，避免离开会话后 websocket 仍把它当作当前频道
    useEffect(() => {
        return () => {
            if (!channelIdRef.current) {
                return;
            }
            try {
                const {operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                setCurrentChannelId(operator, '');
            } catch {
                // 数据库已关闭等场景忽略
            }
        };
    }, [serverUrl]);

    const renderHeader = () => (
        <View style={style.header}>
            <TouchableOpacity
                style={style.headerBtn}
                onPress={() => popTopScreen()}
            >
                <CompassIcon
                    name='arrow-left'
                    size={24}
                    color={theme.centerChannelColor}
                />
            </TouchableOpacity>
            <Text
                style={style.headerTitle}
                numberOfLines={1}
            >
                {pageTitle}
            </Text>
            <View style={style.headerBtn}/>
        </View>
    );

    // ---- 渲染 ----
    if (initError) {
        return (
            <SafeAreaView
                edges={['top', 'left', 'right']}
                style={[style.container, {backgroundColor: theme.centerChannelBg}]}
            >
                {renderHeader()}
                <Text style={style.errorText}>
                    {intl.formatMessage({id: 'bot_chat.not_found', defaultMessage: '机器人暂不可用，请稍后重试'})}
                </Text>
            </SafeAreaView>
        );
    }

    if (!channelId) {
        return (
            <SafeAreaView
                edges={['top', 'left', 'right']}
                style={[style.container, {backgroundColor: theme.centerChannelBg}]}
            >
                {renderHeader()}
                <View style={style.loadingContainer}>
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
            edges={['top', 'left', 'right']}
            style={[style.container, {backgroundColor: theme.centerChannelBg}]}
        >
            {renderHeader()}

            <View style={style.contentArea}>
                <ExtraKeyboardProvider>
                    <View style={style.channelContent}>
                        <View style={style.chatArea}>
                            <ChannelPostList
                                channelId={channelId}
                                nativeID={channelId}
                            />
                        </View>
                        <PostDraft
                            channelId={channelId}
                            isChannelScreen={true}
                            canShowPostPriority={false}
                            location={Screens.CHANNEL}
                        />
                    </View>
                </ExtraKeyboardProvider>
            </View>
        </SafeAreaView>
    );
};

export default BotChatScreen;
