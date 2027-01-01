// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, teamId, direct}
// 统一 AI 助手（huaxian_bot）：
//   - DM 模式（direct）：欢迎词双变体对齐 webapp bot_chat_erp_welcome
//     2027-01 定稿——ERP 团队 → 查询能力六行；collab 团队（非ERP轻用户）→
//     台账录入引导八行；其他团队不显示。技能胶囊（bot_chat_skill_bar）
//     已退役（对齐 webapp）：自然语言 + LLM 按工具描述语义路由，一句话
//     可含多个操作，胶囊时代的引导职责折进 collab 欢迎词八行
//   - 2026-12-22 起录入/查询走 LLM + mcp-collab 写入工具（mm_ 块协议已下线）
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {addChannelToDefaultCategory} from '@actions/local/category';
import {markChannelAsViewed} from '@actions/local/channel';
import {makeBotGroupChannel, makeDirectChannel, markChannelAsRead} from '@actions/remote/channel';
import {savePreference} from '@actions/remote/preference';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {Preferences, Screens} from '@constants';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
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

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 建群所在团队（供应商会话传供应商 teamId，每个供应商独立群组；默认当前团队） */
    teamId?: string;

    /** DM 模式：与 bot 建全局私聊（跨团队唯一），不再按团队建两人群。
     *  上下文由消息级解析：DM 帖带 props.erp_context_team（服务端按它解析
     *  team_id 与 ERP 凭证注入），有供应商时带 props.mm_supplier_teams
     *  （询价遍历各团队价格表）。 */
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

    // ---- 欢迎词（仅 ERP 用户）：消息列表头，随消息滚动 ----
    welcome: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 12,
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

    // ---- AI 生成声明（输入框上方常驻一行小灰字） ----
    aiDisclaimer: {
        alignItems: 'center',
        paddingVertical: 4,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
    },
    aiDisclaimerText: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.45),
    },
}));

const BotChatScreen = ({botUsername, title, teamId, direct}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    // 系统返回手势：本屏为 RNN 推屏（goToScreen WORKSPACE_BOT_CHAT），原生
    // 返回未被 RNN 消费会落穿导致 App 最小化——补 JS 拦截，行为对齐左上角
    // 返回按钮（popTopScreen）
    useAndroidHardwareBackHandler(Screens.WORKSPACE_BOT_CHAT, () => {
        popTopScreen();
    });

    const pageTitle = title || botUsername || '';

    // ---- 频道：与 bot 的两人群组（direct=true 时为全局 DM） ----
    const [channelId, setChannelId] = useState('');
    const [initError, setInitError] = useState(false);
    const channelIdRef = useRef('');

    // ---- 身份判定（欢迎词变体依赖）：dashboard/access 的 is_erp_synced_team / is_collab ----
    const [isErp, setIsErp] = useState<boolean | null>(null);
    const [isCollab, setIsCollab] = useState<boolean | null>(null);

    // ---- 当前团队 id：随 DM 消息 props.erp_context_team 发出（服务端
    // resolveTeamForDMPost 按它解析 DM 帖的团队上下文，见 postProps 注释）----
    const [currentTeamId, setCurrentTeamId] = useState('');

    // ---- 供应商列表（ERP 团队客户判定 + 询价/外部订单数据源）----
    const [suppliers, setSuppliers] = useState<SupplierInfo[]>([]);

    // ---- 欢迎词（双变体，对齐 webapp bot_chat_erp_welcome 2027-01 定稿）：
    // ERP 团队 → 查询能力六行（经营/分析、找料/人事、财务已按 2026-12-24
    // 决策移除）；collab 团队 → 台账录入引导八行（胶囊时代的字段清单/
    // 示例句折进欢迎词）；其他团队不显示 ----
    const welcomeLines = useMemo(() => {
        const erpLines: Array<[string, string]> = [
            ['erp.l1', '价格：颜色编号+规格报价（003雪花白 中弹多少钱）'],
            ['erp.l4', '库存：批次库存与可用量（0009 还剩多少）'],
            ['erp.l6', '销售/采购：订单、报价单、送货单、采购单、供应商'],
            ['erp.l7', '客户：档案、下单数、欠款风险'],
            ['erp.l8', '项目：项目与任务进展'],
            ['erp.l10', '提醒：明天9点提醒我开会'],
        ];
        const collabLines: Array<[string, string]> = [
            ['welcome.collab.l1', '添加客户：姓名+联系人+电话（例：添加客户 张三，电话13800000000，联系人张经理）'],
            ['welcome.collab.l2', '添加供应商：名称+联系人+电话'],
            ['welcome.collab.l3', '添加产品：品名+单价（例：添加产品 涤棉纱，单价15元/公斤）'],
            ['welcome.collab.l4', '销售/采购订单：客户（供应商）+品名+数量（例：帮东方进出口下单 涤棉纱 100公斤）'],
            ['welcome.collab.l5', '打样：品名+客户（例：打样 150D米白 客户阿里，交期月底）'],
            ['welcome.collab.l6', '记账：方向+金额（例：记账 支出5000 备用金；收入要带对方）'],
            ['welcome.collab.l7', '查询：我的客户/产品/订单/流水账、这个月支出多少'],
            ['welcome.collab.l8', '一句话可以包含多件事，直接说就行（例：添加客户李四电话xxx，再记一笔支出300运费）'],
        ];
        const lines = isCollab === true ? collabLines : erpLines;
        const prefix = isCollab === true ? 'bot_chat.welcome.collab.' : 'bot_chat.banner.';
        return lines.map(([id, def]) => intl.formatMessage({id: `${prefix}${id}`, defaultMessage: def}));
    }, [intl, isCollab]);

    // ---- 欢迎词渲染为消息列表头（ChannelPostList headerContent）：随消息
    // 滚动，不再固定占据 header 下方区域（原来占约半个屏幕） ----
    const welcomeHeader = useMemo(() => {
        if (!direct || (isErp !== true && isCollab !== true)) {
            return undefined;
        }
        return (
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
        );
    }, [direct, isErp, isCollab, intl, style, welcomeLines]);

    // 供应商团队 id 列表（逗号分隔）：随消息 props.mm_supplier_teams 发出，
    // 询价时 LLM 遍历各团队价格表
    const supplierTeamIds = useMemo(
        () => suppliers.map((s) => s.team_id).filter(Boolean).join(','),
        [suppliers],
    );

    // 发帖 props：有供应商带 mm_supplier_teams；DM 带当前团队
    // erp_context_team（对齐 webapp 2026-12-22 修复——DM 帖无团队上下文时
    // 服务端 resolveTeamForDMPost 兜底取第一个 collab 团队，多团队用户
    // 「添加客户」等台账录入会落错团队；显式传当前团队后服务端校验发送者
    // 成员身份并按该团队解析 team_id 与 ERP 凭证注入）
    const postProps = useMemo(() => {
        const props: Record<string, unknown> = {};
        if (supplierTeamIds) {
            props.mm_supplier_teams = supplierTeamIds;
        }
        if (direct && currentTeamId) {
            props.erp_context_team = currentTeamId;
        }
        return Object.keys(props).length > 0 ? props : undefined;
    }, [supplierTeamIds, direct, currentTeamId]);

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
                const myTeamId = await getCurrentTeamId(database);
                setCurrentTeamId(myTeamId || '');
                const client = NetworkManager.getClient(serverUrl);
                const access = await client.doFetch(
                    `/plugins/com.mattermost.frappe-sync/api/dashboard/access${myTeamId ? `?team_id=${myTeamId}` : ''}`,
                    {method: 'get'},
                );
                setIsErp(access?.is_erp_synced_team === true);
                setIsCollab(access?.is_collab === true && access?.is_erp_synced_team !== true);
            } catch {
                setIsErp(false);
                setIsCollab(false);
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

                    // 【消息 tab 可见性修复】AI 助手 DM（跨团队）在 mobile 消息 tab
                    // 内部群分类显示需要三个本地条件，频道已存在的路径不会全部具备
                    // （webapp 服务端渲染恒可见；参照智能笔记本频道的「打开时自愈」
                    // 模式，每次打开 AI 助手补齐）：
                    // 1. direct_messages 分类的 category_channel 行：createDirectChannel
                    //    在本地已有频道时提前返回不补分类 → DM 不进列表候选
                    // 2. bot 用户记录入库：classifyChannel 靠它把 bot DM 判为内部群，
                    //    缺失时掉到外部群或无法显示
                    // 3. DIRECT_CHANNEL_SHOW 偏好：曾被置 false 的 DM 被列表隐藏
                    try {
                        const currentUserId = await getCurrentUserId(database);
                        const userModels = await operator.handleUsers({users: [bot], prepareRecordsOnly: true}) || [];
                        const prefModels = await savePreference(serverUrl, [{
                            user_id: currentUserId || '',
                            category: Preferences.CATEGORIES.DIRECT_CHANNEL_SHOW,
                            name: bot.id,
                            value: 'true',
                        }], true);
                        const models = [...userModels, ...(prefModels.preferences || [])];
                        if (models.length) {
                            await operator.batchRecords(models, 'botChatEnsureVisibility');
                        }
                    } catch {
                        // 自愈失败不影响会话打开
                    }
                    if (direct) {
                        try {
                            await addChannelToDefaultCategory(serverUrl, result.data as any, false);
                        } catch {
                            // 同上
                        }
                    }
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

            <View style={style.contentArea}>
                <ExtraKeyboardProvider>
                    <View style={style.channelContent}>
                        <View style={style.chatArea}>
                            <ChannelPostList
                                channelId={channelId}
                                nativeID={channelId}
                                headerContent={welcomeHeader}
                            />
                        </View>
                        {/* AI 生成内容声明（审核合规，页面级常驻一处）：
                            会话级显著标识替代逐条消息徽章（DM 消息徽章已隐藏，
                            群聊/频道里 bot 回复仍逐条显示） */}
                        <View style={style.aiDisclaimer}>
                            <Text style={style.aiDisclaimerText}>
                                {intl.formatMessage({id: 'bot_chat.ai_disclaimer', defaultMessage: '内容由 AI 生成，仅供参考'})}
                            </Text>
                        </View>
                        <PostDraft
                            channelId={channelId}
                            isChannelScreen={true}
                            canShowPostPriority={false}
                            location={Screens.CHANNEL}
                            postProps={postProps}
                        />
                    </View>
                </ExtraKeyboardProvider>
            </View>
        </SafeAreaView>
    );
};

export default BotChatScreen;
