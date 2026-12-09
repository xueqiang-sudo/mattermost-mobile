// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, showCollabMenu, initialSkill, teamId}
// 统一 AI 助手（huaxian_bot）：
//   - 输入框上方技能胶囊条，选中后随消息发 props.ai_skill（OpenSquilla 按技能路由）
//   - 录入类技能点选时预填模板，查询走「通用」由意图路由识别
//   - 右上角下拉菜单直达各功能列表页
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    TouchableWithoutFeedback,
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
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';

// ---- 技能定义：id 随消息 props.ai_skill 发送（OpenSquilla 侧按 [skill:id] 路由） ----
// 全部未选中 = 通用态（消息不带 ai_skill，OpenSquilla 按意图路由）；
// 再点一次选中胶囊即取消回通用态。录入类技能带模板（点选时预填输入框）
type AiSkill = {
    id: string;
    labelId: string;
    defaultLabel: string;
    templateId?: string;
    defaultTemplate?: string;

    /** 必填字段提示（选中胶囊时显示在输入框上方，与 OpenSquilla 必填规则同步） */
    requiredId?: string;
    defaultRequired?: string;
};

const AI_SKILLS: AiSkill[] = [
    {
        id: 'schedule',
        labelId: 'ai_skill.chip_schedule',
        defaultLabel: '日程',
        templateId: 'ai_skill.template_schedule',
        defaultTemplate: '提醒：',
        requiredId: 'ai_skill.required_schedule',
        defaultRequired: '日程必填：时间、提醒事项',
    },
    {
        id: 'product',
        labelId: 'ai_skill.chip_product',
        defaultLabel: '产品',
        templateId: 'ai_skill.template_product',
        defaultTemplate: '新产品：名称、类别、单价、属性…',
        requiredId: 'ai_skill.required_product',
        defaultRequired: '产品必填：名称',
    },
    {
        id: 'sample',
        labelId: 'ai_skill.chip_sample',
        defaultLabel: '打样',
        templateId: 'ai_skill.template_sample',
        defaultTemplate: '新建打样：品名、数量、交期、客户…',
        requiredId: 'ai_skill.required_sample',
        defaultRequired: '打样必填：品名、客户',
    },
    {
        id: 'order',
        labelId: 'ai_skill.chip_order',
        defaultLabel: '订单',
        templateId: 'ai_skill.template_order',
        defaultTemplate: '新订单：品名、数量、单价、客户…',
        requiredId: 'ai_skill.required_order',
        defaultRequired: '订单必填：品名、客户、数量、单价',
    },
    {
        id: 'ledger',
        labelId: 'ai_skill.chip_ledger',
        defaultLabel: '记账',
        templateId: 'ai_skill.template_ledger',
        defaultTemplate: '记一笔：',
        requiredId: 'ai_skill.required_ledger',
        defaultRequired: '记账必填：金额',
    },
    {
        id: 'customer',
        labelId: 'ai_skill.chip_customer',
        defaultLabel: '客户',
        templateId: 'ai_skill.template_customer',
        defaultTemplate: '新客户：名称、联系人、电话…',
        requiredId: 'ai_skill.required_customer',
        defaultRequired: '客户必填：名称（联系人、电话建议填）',
    },
    {
        id: 'supplier',
        labelId: 'ai_skill.chip_supplier',
        defaultLabel: '供应商',
        templateId: 'ai_skill.template_supplier',
        defaultTemplate: '新供应商：名称、联系人、电话…',
        requiredId: 'ai_skill.required_supplier',
        defaultRequired: '供应商必填：名称（联系人、电话建议填）',
    },
];

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 是否显示右上角下拉菜单（各功能列表页直达，AI 助手用） */
    showCollabMenu?: boolean;

    /** 进入时预选的技能（列表页 🤖 按钮带入，如 'sample'） */
    initialSkill?: string;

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
    headerMenuBtn: {
        padding: 8,
        marginLeft: 'auto',
    },

    // ---- 右上角下拉菜单（各功能列表页直达） ----
    collabMenuOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.2)',
        zIndex: 30,
    },
    collabMenu: {
        position: 'absolute',
        top: 52,
        right: 8,
        minWidth: 160,
        borderRadius: 10,
        backgroundColor: theme.centerChannelBg,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.12),
        paddingVertical: 4,
        elevation: 4,
    },
    collabMenuItem: {
        paddingHorizontal: 16,
        paddingVertical: 12,
    },
    collabMenuItemText: {
        ...typography('Body', 200, 'Regular'),
        color: theme.centerChannelColor,
    },

    // ---- 技能胶囊条（输入框上方） ----
    // ScrollView 默认 flexGrow:1 会撑满剩余高度，需归零只占内容高度
    skillBar: {
        flexDirection: 'row',
        flexGrow: 0,
        flexShrink: 0,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.08),
        backgroundColor: theme.centerChannelBg,
    },
    skillChip: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 14,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        marginRight: 6,
    },
    skillChipActive: {
        backgroundColor: theme.buttonBg,
    },
    skillChipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    skillChipTextActive: {
        color: theme.buttonColor,
    },

    // 必填字段提示行（选中技能时显示，与 OpenSquilla 必填规则同步）
    skillRequiredHint: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingHorizontal: 16,
        paddingVertical: 3,
        backgroundColor: theme.centerChannelBg,
    },
}));

const BotChatScreen = ({botUsername, title, showCollabMenu, initialSkill, teamId}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    const pageTitle = title || botUsername || '';

    // ---- 技能胶囊：选中 id 随消息 props.ai_skill 发送 ----
    const [selectedSkill, setSelectedSkill] = useState(initialSkill || '');
    const [presetMessage, setPresetMessage] = useState<{text: string; token: number} | undefined>();

    const handleChipPress = useCallback((skill: AiSkill) => {
        // 再点一次取消，回「通用」
        if (selectedSkill === skill.id) {
            setSelectedSkill('');
            return;
        }

        // 录入类技能：预填模板到输入框（PostDraft 按 token 变化覆盖）
        if (skill.templateId) {
            setPresetMessage({
                text: intl.formatMessage({id: skill.templateId, defaultMessage: skill.defaultTemplate || ''}),
                token: Date.now(),
            });
        }
        setSelectedSkill(skill.id);
    }, [intl, selectedSkill]);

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

    // ---- 右上角下拉菜单：各功能列表页直达 ----
    const [collabMenuVisible, setCollabMenuVisible] = useState(false);

    type MenuItem = {
        key: string;
        label: string;
        screen: string;
        params?: Record<string, unknown>;
    };

    const collabMenuItems: MenuItem[] = [
        {
            key: 'schedules',
            label: intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'}),
            screen: Screens.WORKSPACE_SCHEDULES,
        },
        {
            key: 'products',
            label: intl.formatMessage({id: 'my_crm.products_list', defaultMessage: '产品列表'}),
            screen: Screens.MY_CRM_PRODUCTS,
        },
        {
            key: 'samples',
            label: intl.formatMessage({id: 'my_crm.samples_list', defaultMessage: '打样列表'}),
            screen: Screens.MY_CRM_SAMPLES,
        },
        {
            key: 'orders',
            label: intl.formatMessage({id: 'my_crm.orders_list', defaultMessage: '订单列表'}),
            screen: Screens.MY_CRM_ORDERS,
        },
        {
            key: 'ledger',
            label: intl.formatMessage({id: 'my_crm.ledger', defaultMessage: '流水账'}),
            screen: Screens.MY_CRM_LEDGER,
        },
        {
            key: 'customers',
            label: intl.formatMessage({id: 'my_crm.title.customer', defaultMessage: '客户管理'}),
            screen: Screens.MY_CRM_CONTACTS,
            params: {type: 'customer'},
        },
        {
            key: 'suppliers',
            label: intl.formatMessage({id: 'my_crm.title.supplier', defaultMessage: '供应商管理'}),
            screen: Screens.MY_CRM_CONTACTS,
            params: {type: 'supplier'},
        },
    ];

    const openMenuItem = useCallback((item: MenuItem) => {
        setCollabMenuVisible(false);
        if (item.screen === Screens.WORKSPACE_SCHEDULES) {
            // 日程页是独立 RNN 推屏
            goToScreen(item.screen, item.label);
            return;
        }

        // my-crm 各列表页走统一 wrapper（根路由带返回键回本聊天页）
        goToScreen(
            Screens.MY_COLLAB_STACK,
            item.label,
            {initialRoute: item.screen, initialParams: item.params},
            {topBar: {visible: false}},
        );
    }, []);

    const renderCollabMenu = () => {
        if (!collabMenuVisible) {
            return null;
        }
        return (
            <TouchableWithoutFeedback onPress={() => setCollabMenuVisible(false)}>
                <View style={style.collabMenuOverlay}>
                    <TouchableWithoutFeedback>
                        <View style={style.collabMenu}>
                            {collabMenuItems.map((item) => (
                                <TouchableOpacity
                                    key={item.key}
                                    style={style.collabMenuItem}
                                    onPress={() => openMenuItem(item)}
                                >
                                    <Text style={style.collabMenuItemText}>
                                        {item.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>
        );
    };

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
            {showCollabMenu && (
                <TouchableOpacity
                    style={style.headerMenuBtn}
                    onPress={() => setCollabMenuVisible((v) => !v)}
                >
                    <CompassIcon
                        name='menu-down'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            )}
        </View>
    );

    const renderSkillBar = () => (
        <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            style={style.skillBar}
        >
            {AI_SKILLS.map((skill) => {
                const active = selectedSkill === skill.id;
                return (
                    <TouchableOpacity
                        key={skill.id}
                        style={[style.skillChip, active && style.skillChipActive]}
                        onPress={() => handleChipPress(skill)}
                        testID={`bot_chat.skill.${skill.id || 'general'}`}
                    >
                        <Text style={[style.skillChipText, active && style.skillChipTextActive]}>
                            {intl.formatMessage({id: skill.labelId, defaultMessage: skill.defaultLabel})}
                        </Text>
                    </TouchableOpacity>
                );
            })}
        </ScrollView>
    );

    /** 必填字段提示：选中技能时在输入框上方显示一行（发送前就知道缺什么不行） */
    const renderRequiredHint = () => {
        if (!selectedSkill) {
            return null;
        }
        const skill = AI_SKILLS.find((sk) => sk.id === selectedSkill);
        if (!skill?.requiredId) {
            return null;
        }
        return (
            <Text style={style.skillRequiredHint}>
                {intl.formatMessage({id: skill.requiredId, defaultMessage: skill.defaultRequired || ''})}
            </Text>
        );
    };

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
            {renderCollabMenu()}

            <View style={style.contentArea}>
                <ExtraKeyboardProvider>
                    <View style={style.channelContent}>
                        <View style={style.chatArea}>
                            <ChannelPostList
                                channelId={channelId}
                                nativeID={channelId}
                            />
                        </View>
                        {renderSkillBar()}
                        {renderRequiredHint()}
                        <PostDraft
                            channelId={channelId}
                            isChannelScreen={true}
                            canShowPostPriority={false}
                            location={Screens.CHANNEL}
                            postProps={selectedSkill ? {ai_skill: selectedSkill} : undefined}
                            presetMessage={presetMessage}
                        />
                    </View>
                </ExtraKeyboardProvider>
            </View>
        </SafeAreaView>
    );
};

export default BotChatScreen;
