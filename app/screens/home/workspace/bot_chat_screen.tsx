// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, teamId, direct, presetChip}
// 统一 AI 助手（huaxian_bot）：
//   - DM 模式（direct）技能胶囊条（bot_chat_skill_bar，对齐 webapp 2026-12-23
//     决策）：六台账+询价为选中态技能（消息带 props.ai_skill），外部订单
//     即点即查（插件聚合回帖）；询价/外部订单仅 ERP 团队客户显示；
//     能力横幅仅 ERP 用户显示；presetChip 供首页 +号进入自动选中技能
//   - 2026-12-22 起录入/查询走 LLM + mcp-collab 写入工具（mm_ 块协议已下线）
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {makeBotGroupChannel, makeDirectChannel, markChannelAsRead} from '@actions/remote/channel';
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

import {fetchMySuppliers, type SupplierInfo} from '../apps/api';
import BotChatSkillBar, {type SkillId} from './bot_chat_skill_bar';

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 建群所在团队（供应商会话传供应商 teamId，每个供应商独立群组；默认当前团队） */
    teamId?: string;

    /** DM 模式：与 bot 建全局私聊（跨团队唯一），不再按团队建两人群。
     *  上下文由消息级解析：选中技能后消息带 props.ai_skill（gateway 转
     *  [skill:xxx] 前缀，LLM 按技能路由），有供应商时带
     *  props.mm_supplier_teams（询价遍历各团队价格表）。 */
    direct?: boolean;

    /** 进入时自动选中的技能 key（customer/supplier/product/sample/
     *  order/ledger，非ERP用户）：胶囊高亮 + 字段引导行直接可见。
     *  首页台账列表页 + 号进入时传（对齐 webapp consumePendingAiSkill）。 */
    presetChip?: string;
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

    // ---- 欢迎词（仅 ERP 用户，header 下方纯文本，无盒子无折叠） ----
    welcome: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 4,
    },
    welcomeTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 4,
    },
    welcomeLine: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        lineHeight: 20,
    },
}));

const BotChatScreen = ({botUsername, title, teamId, direct, presetChip}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    const pageTitle = title || botUsername || '';

    // ---- 频道：与 bot 的两人群组（direct=true 时为全局 DM） ----
    const [channelId, setChannelId] = useState('');
    const [initError, setInitError] = useState(false);
    const channelIdRef = useRef('');

    // ---- 身份判定（横幅/胶囊均依赖）：dashboard/access 的 is_erp_synced_team ----
    const [isErp, setIsErp] = useState<boolean | null>(null);

    // ---- 供应商列表（ERP 团队客户判定 + 询价/外部订单数据源）----
    const [suppliers, setSuppliers] = useState<SupplierInfo[]>([]);

    // ---- 欢迎词（仅 ERP 用户）：原能力横幅的十行内容改成纯文本欢迎词
    // 展示（无盒子无折叠），文案沿用 bot_chat.banner.erp.* 键 ----
    const welcomeLines = useMemo(() => {
        const lines: Array<[string, string]> = [
            ['erp.l1', '价格：颜色编号+规格报价（003雪花白 中弹多少钱）'],
            ['erp.l2', '经营：销售额、毛利、应收应付、逾期发票、现金流、损益'],
            ['erp.l3', '分析：营收趋势、账龄分布、热销排行、待发货'],
            ['erp.l4', '库存：批次库存与可用量（0009 还剩多少）'],
            ['erp.l5', '找料：按规格颜色匹配（帮我找 75D高弹米白）'],
            ['erp.l6', '销售/采购：订单、发票、报价单、送货单、采购单、供应商'],
            ['erp.l7', '客户：档案、下单数、欠款风险'],
            ['erp.l8', '项目：项目与任务进展'],
            ['erp.l9', '人事：考勤、请假、薪资'],
            ['erp.l10', '提醒：明天9点提醒我开会'],
        ];
        return lines.map(([id, def]) => intl.formatMessage({id: `bot_chat.banner.${id}`, defaultMessage: def}));
    }, [intl]);

    // ---- 技能胶囊条（非ERP用户，对齐 webapp bot_chat_skill_bar）----
    const [selectedSkill, setSelectedSkill] = useState<SkillId | ''>('');
    const [preset, setPreset] = useState<{text: string; token: number} | undefined>();
    const presetTokenRef = useRef(0);

    // 供应商团队 id 列表（逗号分隔）：随消息 props.mm_supplier_teams 发出，
    // 询价时 LLM 遍历各团队价格表
    const supplierTeamIds = useMemo(
        () => suppliers.map((s) => s.team_id).filter(Boolean).join(','),
        [suppliers],
    );

    // 技能选中/取消/切换：选中后本频道消息带 props.ai_skill
    const handleSkillChange = useCallback((skill: SkillId | '') => {
        setSelectedSkill(skill);
    }, []);

    // 示例句点击：填入输入框（PostDraft presetMessage）
    const handlePrefill = useCallback((text: string) => {
        presetTokenRef.current += 1;
        setPreset({text, token: presetTokenRef.current});
    }, []);

    // 发帖 props：选中技能带 ai_skill；有供应商带 mm_supplier_teams
    const postProps = useMemo(() => {
        const props: Record<string, unknown> = {};
        if (selectedSkill) {
            props.ai_skill = selectedSkill;
        }
        if (supplierTeamIds) {
            props.mm_supplier_teams = supplierTeamIds;
        }
        return Object.keys(props).length > 0 ? props : undefined;
    }, [selectedSkill, supplierTeamIds]);

    useEffect(() => {
        if (!direct) {
            return;
        }
        fetchMySuppliers(serverUrl).then(setSuppliers).catch(() => setSuppliers([]));

        // 身份判定：dashboard/access 的 is_erp_synced_team（当前团队），
        // 决定横幅内容（仅 ERP 显示）与非ERP技能胶囊条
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

    // ---- 入口预选：首页台账列表页 + 号进入时传 presetChip → 自动选中
    // 对应技能胶囊（六实体 1:1 映射，胶囊高亮 + 字段引导行直接可见，
    // 对齐 webapp consumePendingAiSkill） ----
    useEffect(() => {
        if (!presetChip || isErp !== false) {
            return;
        }
        setSelectedSkill(presetChip as SkillId);
        // 仅进入时执行一次
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [presetChip, isErp]);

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

            {/* 欢迎词（仅 ERP 用户，header 下方纯文本，无盒子无折叠）：
                非ERP用户不显示，技能胶囊条在输入框上方（见下方 BotChatSkillBar） */}
            {direct && isErp === true && (
                <View style={style.welcome}>
                    <Text style={style.welcomeTitle}>
                        {intl.formatMessage({id: 'bot_chat.welcome.title', defaultMessage: '你好，我可以帮你：'})}
                    </Text>
                    {welcomeLines.map((l) => (
                        <Text
                            key={l}
                            style={style.welcomeLine}
                        >
                            {`· ${l}`}
                        </Text>
                    ))}
                </View>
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
                        {/* 技能胶囊条（非ERP用户，输入框上方，对齐 webapp
                            bot_chat_skill_bar）：六台账+询价为选中态技能
                            （消息带 props.ai_skill），外部订单即点即查；
                            询价/外部订单仅 ERP 团队客户（有供应商）显示 */}
                        {direct && isErp === false && (
                            <BotChatSkillBar
                                channelId={channelId}
                                serverUrl={serverUrl}
                                selectedSkill={selectedSkill}
                                onSkillChange={handleSkillChange}
                                onPrefill={handlePrefill}
                                hasSuppliers={suppliers.length > 0}
                            />
                        )}
                        <PostDraft
                            channelId={channelId}
                            isChannelScreen={true}
                            canShowPostPriority={false}
                            location={Screens.CHANNEL}
                            postProps={postProps}
                            presetMessage={preset}
                        />
                    </View>
                </ExtraKeyboardProvider>
            </View>
        </SafeAreaView>
    );
};

export default BotChatScreen;
