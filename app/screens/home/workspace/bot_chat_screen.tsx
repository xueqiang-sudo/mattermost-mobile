// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, teamId}
// 统一 AI 助手（huaxian_bot）：
//   - 2026-12-11 起无技能胶囊——六类台账已全部改为列表页表单手动增删改，
//     日程提醒由 OpenSquilla 按消息语义自动识别（消息不带 props.ai_skill）
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {markChannelAsViewed} from '@actions/local/channel';
import {makeBotGroupChannel, makeDirectChannel, markChannelAsRead} from '@actions/remote/channel';
import {createPost} from '@actions/remote/post';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {Screens} from '@constants';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId, getCurrentUserId, setCurrentChannelId} from '@queries/servers/system';
import {popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';

import {fetchMySuppliers, type SupplierInfo} from '../apps/api';
import {BotChatBanner} from './bot_chat_banner';

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 建群所在团队（供应商会话传供应商 teamId，每个供应商独立群组；默认当前团队） */
    teamId?: string;

    /** DM 模式：与 bot 建全局私聊（跨团队唯一），不再按团队建两人群。
     *  上下文（collab/ERP/供应商选择）由消息级解析：OpenSquilla 调插件
     *  /api/ai/user-context；输入框上方供应商选择条把所选团队写进
     *  post.props.erp_context_team 随消息发出。 */
    direct?: boolean;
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

    // ---- 供应商选择条（DM 模式输入框上方） ----
    supplierBar: {
        flexGrow: 0,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    supplierBarContent: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 8,
    },
    chip: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    chipActive: {
        backgroundColor: theme.buttonBg,
    },
    chipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    chipTextActive: {
        color: theme.buttonColor,
    },
}));

const BotChatScreen = ({botUsername, title, teamId, direct}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    const pageTitle = title || botUsername || '';

    // ---- 频道：与 bot 的两人群组（direct=true 时为全局 DM） ----
    const [channelId, setChannelId] = useState('');
    const [initError, setInitError] = useState(false);
    const channelIdRef = useRef('');

    // ---- 供应商选择条（仅 DM 模式）：选中后 post.props.erp_context_team 随消息发出 ----
    const [suppliers, setSuppliers] = useState<SupplierInfo[]>([]);
    const [selectedSupplier, setSelectedSupplier] = useState('');

    // ---- 能力说明横幅（群公告式）+ 供应商胶囊：身份判定 ----
    const [isErp, setIsErp] = useState<boolean | null>(null);

    useEffect(() => {
        if (!direct) {
            return;
        }
        fetchMySuppliers(serverUrl).then(setSuppliers).catch(() => setSuppliers([]));

        // 身份判定：dashboard/access 的 is_erp_synced_team（当前团队），
        // 决定横幅内容（ERP=ERP数据查询 / 非ERP=台账+供应商）
        const loadIdentity = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const currentTeamId = await getCurrentTeamId(database);
                const client = NetworkManager.getClient(serverUrl);
                const access = await client.doFetch(
                    `/plugins/com.mattermost.frappe-sync/api/dashboard/access${currentTeamId ? `?team_id=${currentTeamId}` : ''}`,
                    {method: 'get'},
                );
                setIsErp(access?.is_erp_synced_team === true);
            } catch {
                setIsErp(false);
            }
        };
        loadIdentity();
    }, [serverUrl, direct]);

    useEffect(() => {
        const init = async () => {
            if (!botUsername) {
                setInitError(true);
                return;
            }
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const client = NetworkManager.getClient(serverUrl);
                const bot = await client.getUserByUsername(botUsername);
                if (!bot?.id) {
                    setInitError(true);
                    return;
                }
                let result: {data?: {id?: string}; error?: any};
                if (direct) {
                    // 全局 DM：不依赖团队（跨团队唯一一条），凭证由消息级解析
                    result = await makeDirectChannel(serverUrl, bot.id, pageTitle, false);
                } else {
                    const teamIdToUse = teamId || await getCurrentTeamId(database);
                    if (!teamIdToUse) {
                        setInitError(true);
                        return;
                    }
                    result = await makeBotGroupChannel(serverUrl, bot.id, teamIdToUse, false);
                }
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
    }, [serverUrl, intl, botUsername, teamId, direct, pageTitle]);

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

    // ---- 供应商胶囊：选中即查（自动发一条带 erp_context_team 的查询消息，
    // bot 直接回订单和项目进度）；取消选中不发消息 ----
    const handleSupplierChipPress = useCallback(async (s: SupplierInfo) => {
        const active = selectedSupplier === s.team_id;
        if (active) {
            setSelectedSupplier('');
            return;
        }
        setSelectedSupplier(s.team_id);
        if (!channelId) {
            return;
        }
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const userId = await getCurrentUserId(database);
            const message = intl.formatMessage(
                {id: 'bot_chat.query.sup', defaultMessage: '查询我在{company}的订单和项目进度'},
                {company: s.team_name},
            );
            const post = {
                user_id: userId,
                channel_id: channelId,
                root_id: '',
                message,
                props: {erp_context_team: s.team_id},
            } as unknown as Post;
            await createPost(serverUrl, post);
        } catch {
            // 发送失败静默：胶囊已选中，用户可手动发问
        }
    }, [selectedSupplier, channelId, serverUrl, intl]);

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

            {/* 能力说明横幅（群公告式）：固定在 header 下方，点标题折叠 */}
            {direct && isErp !== null && (
                <BotChatBanner isErp={isErp}/>
            )}

            <View style={style.contentArea}>
                <ExtraKeyboardProvider>
                    <View style={style.channelContent}>
                        <View style={style.chatArea}>
                            <ChannelPostList
                                channelId={channelId}
                                nativeID={channelId}
                            />
                        </View>
                        {direct && suppliers.length > 0 && (
                            <ScrollView
                                style={style.supplierBar}
                                contentContainerStyle={style.supplierBarContent}
                                horizontal={true}
                                showsHorizontalScrollIndicator={false}
                                keyboardShouldPersistTaps="handled"
                            >
                                {suppliers.map((s) => {
                                    const active = selectedSupplier === s.team_id;
                                    return (
                                        <TouchableOpacity
                                            key={s.team_id}
                                            style={[style.chip, active && style.chipActive]}
                                            onPress={() => {
                                                handleSupplierChipPress(s);
                                            }}
                                            activeOpacity={0.7}
                                        >
                                            <Text
                                                style={[style.chipText, active && style.chipTextActive]}
                                                numberOfLines={1}
                                            >
                                                {s.team_name}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}
                        <PostDraft
                            channelId={channelId}
                            isChannelScreen={true}
                            canShowPostPriority={false}
                            location={Screens.CHANNEL}
                            postProps={selectedSupplier ? {erp_context_team: selectedSupplier} : undefined}
                        />
                    </View>
                </ExtraKeyboardProvider>
            </View>
        </SafeAreaView>
    );
};

export default BotChatScreen;
