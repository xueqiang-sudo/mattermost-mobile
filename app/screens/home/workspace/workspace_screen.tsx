// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, DeviceEventEmitter, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type StyleProp, type TextStyle} from 'react-native';
import {SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';

import {getErpPermissions, type ErpPermissionsResponse} from '@actions/remote/erp_permissions';
import CompassIcon from '@components/compass_icon';
import {Events, Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import NetworkManager from '@managers/network_manager';
import {goToScreen} from '@screens/navigation';
import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {checkErpSuppliers, fetchApprovals, fetchHotProducts, fetchUserTodos, getDashboardAccess} from '../apps/api';
import {fetchAnnouncements} from '../channel_list/company_announcements/announcement_api';

import MarqueeList from './marquee_list';
import {erpCount, fetchSpinningStartupRecords} from './erp_api';

import type {Announcement} from '../channel_list/company_announcements/types';
import type {StackNavigationProp} from '@react-navigation/stack';
import type TeamModel from '@typings/database/models/servers/team';
import type {Options} from 'react-native-navigation';

type WorkspaceCard = {
    key: string;
    icon: string;
    labelId: string;
    defaultLabel: string;
    screen?: string;
    wide?: boolean;
    subtitle?: string;
    doctype?: string;
    analyticsDoctypes?: string[];
};

// MCP Tool role restrictions: some cards use MCP tools that require specific roles
// If a card's key is here, the user must have at least one of these roles to access it
const CARD_ROLE_RESTRICTIONS: Record<string, string[]> = {
    finance: ['General Manager', 'System Manager', 'Accountant'],
    sales: ['General Manager', 'System Manager', 'Sales Manager'],
};

// Map workspace card keys to their primary DocType for permission checking
const CARD_DOCTYPE_MAP: Record<string, string> = {
    hot_products: 'Item',
    approvals: 'Quotation',
    finance: 'Sales Invoice',
    sales: 'Sales Order',
    inventory: 'Stock Entry',
    customers: 'Customer',
    suppliers: 'Supplier',
    work_orders: 'Work Order',
    projects: 'Project',
    purchase_orders: 'Purchase Order',
};

const CARDS: WorkspaceCard[] = [
    {key: 'approvals', icon: 'check-circle-outline', labelId: 'workspace.card.approvals', defaultLabel: 'Approvals', screen: Screens.APPS_APPROVALS},
    {key: 'hot_products', icon: 'fire', labelId: 'erp.module.hot_products', defaultLabel: 'Hot Products', screen: Screens.APPS_HOT_PRODUCTS, analyticsDoctypes: ['Sales Order', 'Sales Invoice']},
    {key: 'work_orders', icon: 'cog-outline', labelId: 'erp.module.work_orders', defaultLabel: 'Manufacturing', screen: Screens.ERP_WORK_ORDERS, doctype: 'Work Order'},
    {key: 'manufacturing', icon: 'layers-outline', labelId: 'erp.module.manufacturing', defaultLabel: '生产制造', screen: Screens.ERP_MANUFACTURING, doctype: 'Spinning Startup Record'},
    {key: 'customers', icon: 'account-multiple-outline', labelId: 'erp.module.customers', defaultLabel: 'Customers', screen: Screens.ERP_CUSTOMERS, doctype: 'Customer'},
    {key: 'suppliers', icon: 'car-outline', labelId: 'erp.module.suppliers', defaultLabel: 'Suppliers', screen: Screens.ERP_SUPPLIERS, doctype: 'Supplier'},
    {key: 'sales_orders', icon: 'file-text-outline', labelId: 'erp.module.sales_orders', defaultLabel: 'Sales Orders', screen: Screens.ERP_SALES_ORDERS, doctype: 'Sales Order'},
    {key: 'purchase_orders', icon: 'credit-card-outline', labelId: 'erp.module.purchase_orders', defaultLabel: 'Purchase Orders', screen: Screens.ERP_PURCHASE_ORDERS, doctype: 'Purchase Order'},
    {key: 'projects', icon: 'folder-outline', labelId: 'erp.module.projects', defaultLabel: 'Projects', screen: Screens.ERP_PROJECTS, doctype: 'Project'},
    {key: 'stock', icon: 'products', labelId: 'erp.module.stock', defaultLabel: 'Stock', screen: Screens.ERP_STOCK, doctype: 'Item'},
    {key: 'warehouse_inout', icon: 'export-variant', labelId: 'erp.module.stock_out', defaultLabel: 'Stock Out', screen: Screens.APPS_WAREHOUSE_INOUT, doctype: 'Stock Entry'},
    {key: 'quality_inspection', icon: 'shield-outline', labelId: 'erp.module.quality_inspection', defaultLabel: '质检', screen: Screens.ERP_QUALITY_INSPECTION, doctype: 'Quality Inspection'},
    {key: 'subcontracting', icon: 'hand-right-outline', labelId: 'erp.module.subcontracting', defaultLabel: '委外', screen: Screens.ERP_SUBCONTRACTING, doctype: 'Subcontracting Order'},
    {key: 'finance', icon: 'currency-usd', labelId: 'erp.module.finance', defaultLabel: 'Finance', screen: Screens.APPS_FINANCE, analyticsDoctypes: ['GL Entry', 'Journal Entry']},
    {key: 'sales', icon: 'chart-line', labelId: 'erp.module.sales', defaultLabel: 'Sales', screen: Screens.APPS_SALES, analyticsDoctypes: ['Sales Order', 'Sales Invoice']},
    {key: 'inventory', icon: 'view-grid-plus-outline', labelId: 'erp.module.inventory', defaultLabel: 'Inventory', screen: Screens.APPS_INVENTORY, analyticsDoctypes: ['Item', 'Bin']},
];

// 所有用户（ERP 与非 ERP）都显示的常驻卡片
type CommonCard = {
    key: string;
    icon: string;
    labelId: string;
    defaultLabel: string;

    /** RNN 推送目标（无底部导航条）；无 rnn 为占位按钮 */
    rnn?: {name: string; title: string; passProps?: Record<string, unknown>; options?: Record<string, unknown>};

    /** react-navigation 栈内跳转目标（workspace 栈注册的页面，如客户/供应商管理） */
    stack?: {name: string; params?: Record<string, unknown>};
};

const BOT_CHAT_TOPBAR_HIDDEN = {topBar: {visible: false}};

// 日程安排：直达日程列表页（列表页右上角机器人进 AI 助手聊天，带日程技能）。
// 首页卡片与滚动区「更多 >」共用同一推屏定义。
const SCHEDULES_RNN = {
    name: Screens.WORKSPACE_SCHEDULES,
    title: '日程安排',
    options: BOT_CHAT_TOPBAR_HIDDEN,
};

// 常驻卡片（AI助手/智能笔记/日程安排；AI助手 RNN 推送 huaxian_bot 聊天页）
const COMMON_CARDS: CommonCard[] = [
    {
        key: 'ai',
        icon: 'robot-happy',
        labelId: 'home.grid.ai',
        defaultLabel: 'AI助手',
        rnn: {name: Screens.WORKSPACE_BOT_CHAT, title: 'AI助手', passProps: {botUsername: 'huaxian_bot', title: 'AI助手'}, options: BOT_CHAT_TOPBAR_HIDDEN},
    },

    // 智能笔记：RNN 推送笔记聊天页（隐藏 RNN topBar，用页面自带 header：
    // 返回键 + 三横线笔记抽屉 + 右上角主题列表）
    {key: 'notebook', icon: 'notebook-outline', labelId: 'home.grid.notebook', defaultLabel: '智能笔记', rnn: {name: Screens.WORKSPACE_NOTEBOOK, title: '智能笔记', options: BOT_CHAT_TOPBAR_HIDDEN}},

    // 日程安排：直达日程列表页（列表页右上角机器人进 AI 助手）
    {
        key: 'schedules',
        icon: 'calendar-outline',
        labelId: 'home.grid.schedules',
        defaultLabel: '日程安排',
        rnn: SCHEDULES_RNN,
    },
];

// 供应商卡片（仅 ERP 客户显示）：进供应商列表（含机器人会话/订单/项目）
// key 不能与 CARDS 里 ERP 团队的 'suppliers' 卡片相同，否则 renderRowItem 按 key 分流时冲突
const SUPPLIER_CARD: CommonCard = {
    key: 'my_suppliers',
    icon: 'account-multiple-outline',
    labelId: 'home.grid.suppliers',
    defaultLabel: '供应商',
    rnn: {name: Screens.MY_SUPPLIERS, title: '我的供应商'},
};

// 工作简报卡片（角色含 conversations tab 或管理员显示）：老板看团队工作汇总
const WORK_BRIEF_CARD: CommonCard = {
    key: 'work_brief',
    icon: 'chart-bar',
    labelId: 'home.grid.work_brief',
    defaultLabel: '工作简报',
    rnn: {name: Screens.WORK_BRIEF, title: '工作简报', options: BOT_CHAT_TOPBAR_HIDDEN},
};

// 非 ERP 团队占位卡片（功能后续接入；文档管理已实现，见 MY_DOCS_CARD）
const NON_ERP_PLACEHOLDER_CARDS: CommonCard[] = [
];

// 个人客户/供应商管理（独立 my-crm 插件，数据个人私有存服务器 KV）：
// 同一套页面按 type 区分；排在占位卡片之前，默认两行内可见
const MY_CRM_CARDS: CommonCard[] = [
    {
        key: 'customer_mgmt',
        icon: 'account-multiple-outline',
        labelId: 'home.grid.customer_mgmt',
        defaultLabel: '客户管理',
        stack: {name: Screens.MY_CRM_CONTACTS, params: {type: 'customer'}},
    },
    {
        key: 'supplier_mgmt',
        icon: 'car-outline',
        labelId: 'home.grid.supplier_mgmt',
        defaultLabel: '供应商',
        stack: {name: Screens.MY_CRM_CONTACTS, params: {type: 'supplier'}},
    },
];

// 个人流水账（首页直达列表页；finance 技能对话记账在列表页右上角机器人）
const MY_LEDGER_CARD: CommonCard = {
    key: 'ledger',
    icon: 'book-outline',
    labelId: 'home.grid.ledger',
    defaultLabel: '流水账',
    stack: {name: Screens.MY_CRM_LEDGER},
};

// 个人产品管理（首页直达列表页；prod_bot 对话录入自动入库，列表页右上角机器人进聊天）
const MY_PRODUCTS_CARD: CommonCard = {
    key: 'product_mgmt',
    icon: 'text-box-outline',
    labelId: 'home.grid.product_mgmt',
    defaultLabel: '产品管理',
    stack: {name: Screens.MY_CRM_PRODUCTS},
};

// 个人打样管理（首页直达列表页；prod_bot 对话录入，列表页右上角机器人进聊天）
const MY_SAMPLES_CARD: CommonCard = {
    key: 'sample_mgmt',
    icon: 'flask-outline',
    labelId: 'home.grid.sample_mgmt',
    defaultLabel: '打样管理',
    stack: {name: Screens.MY_CRM_SAMPLES},
};

// 个人订单管理（首页直达列表页；prod_bot 对话录入，列表页右上角机器人进聊天）
const MY_ORDERS_CARD: CommonCard = {
    key: 'order_mgmt',
    icon: 'file-text-outline',
    labelId: 'home.grid.order_mgmt',
    defaultLabel: '订单管理',
    stack: {name: Screens.MY_CRM_ORDERS},
};

// 个人文档管理（云盘私有空间 + 类型目录，文件上传/删除/预览复用云盘页）
// 个人文档管理（云盘私有空间根目录，用户自建文件夹分类；不再提供固定类型分页）
const MY_DOCS_CARD: CommonCard = {
    key: 'doc_mgmt',
    icon: 'content-copy',
    labelId: 'home.grid.doc_mgmt',
    defaultLabel: '文档管理',
    stack: {name: Screens.MY_DOCS_FOLDER, params: {personalMode: true, title: '文档管理'}},
};

type RecentMessage = {
    postId: string;
    channelId: string;
    channelName: string;
    senderName: string;
    message: string;
    createAt: number;
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    scrollContent: {
        padding: 16,
        flexGrow: 1,
    },
    scrollArea: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 16,
        paddingVertical: 2,
        backgroundColor: theme.sidebarBg,
        flexShrink: 0,
    },
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.sidebarText,
        textAlign: 'center',
    },
    grid: {
        gap: 12,
    },
    gridRow: {
        flexDirection: 'row',
        gap: 12,
    },
    card: {
        flex: 1,
        paddingVertical: 12,
        paddingHorizontal: 8,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
    },
    cardIconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 6,
    },
    cardDisabled: {
        opacity: 0.5,
    },
    cardWide: {
        width: '100%',
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 20,
    },
    // 字号由组件统一计算（gridCardLabelSize）：窄屏/大系统字体时所有卡片
    // 标签一起缩小，保证对齐一致；这里只保留颜色/字重/对齐。
    cardLabel: {
        color: theme.centerChannelColor,
        fontWeight: '600',
        textAlign: 'center',
    },
    cardSubtitle: {
        color: changeOpacity(theme.centerChannelColor, 0.56),
        ...typography('Body', 75, 'Regular'),
        marginTop: 2,
    },

    // ---- 滚动信息区（热销榜/公司动态/待办） ----
    section: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 20,
        marginBottom: 8,
    },
    sectionIcon: {
        marginRight: 6,
    },
    sectionTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    sectionMore: {
        ...typography('Body', 50),
        color: theme.buttonBg,
    },

    // ---- 生产制造概览 section ----
    mfgStatsRow: {
        flexDirection: 'row',
        gap: 6,
        marginBottom: 8,
    },
    mfgStatChip: {
        flex: 1,
        alignItems: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 8,
        paddingVertical: 8,
        paddingHorizontal: 2,
    },
    mfgStatValue: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.buttonBg,
    },
    mfgStatLabel: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 1,
    },
    mfgRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginBottom: 6,
    },
    mfgRowDot: {
        width: 7,
        height: 7,
        borderRadius: 4,
    },
    mfgRowText: {
        ...typography('Body', 75, 'Regular'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    mfgRowPhase: {
        ...typography('Body', 50, 'SemiBold'),
    },
    mfgEmptyText: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.32),
        paddingVertical: 12,
        textAlign: 'center',
    },

    // ---- Wide preview cards ----
    wideCard: {
        width: '100%',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 16,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    wideCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
    },
    wideCardTitle: {
        color: theme.centerChannelColor,
        ...typography('Body', 200, 'SemiBold'),
        marginLeft: 8,
    },
    wideCardMore: {
        color: theme.buttonBg,
        ...typography('Body', 75, 'SemiBold'),
        marginLeft: 'auto',
    },
    newsChannel: {
        color: theme.buttonBg,
        ...typography('Body', 75, 'SemiBold'),
        marginBottom: 6,
    },
    newsText: {
        color: changeOpacity(theme.centerChannelColor, 0.72),
        ...typography('Body', 100, 'Regular'),
        lineHeight: 20,
    },
    newsEmpty: {
        color: changeOpacity(theme.centerChannelColor, 0.4),
        ...typography('Body', 100, 'Regular'),
        fontStyle: 'italic',
    },

    // ---- Hot product row ----
    hotRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    hotRowLast: {
        borderBottomWidth: 0,
    },
    hotRank: {
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    hotRankText: {
        ...typography('Body', 50, 'SemiBold'),
        color: '#fff',
    },
    hotName: {
        flex: 1,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    hotQty: {
        color: changeOpacity(theme.centerChannelColor, 0.56),
        ...typography('Body', 75, 'Regular'),
        marginRight: 8,
    },
    hotAmount: {
        color: theme.buttonBg,
        ...typography('Body', 100, 'SemiBold'),
        minWidth: 60,
        textAlign: 'right',
    },
    hotEmpty: {
        color: changeOpacity(theme.centerChannelColor, 0.4),
        ...typography('Body', 100, 'Regular'),
        fontStyle: 'italic',
    },

    // ---- Message row ----
    msgRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    msgRowLast: {
        borderBottomWidth: 0,
    },
    msgAvatar: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: changeOpacity(theme.buttonBg, 0.15),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    msgAvatarText: {
        color: theme.buttonBg,
        ...typography('Body', 100, 'SemiBold'),
    },
    msgContent: {
        flex: 1,
    },
    msgTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 2,
    },
    msgChannel: {
        color: theme.buttonBg,
        ...typography('Body', 75, 'SemiBold'),
        flex: 1,
    },
    msgTime: {
        color: changeOpacity(theme.centerChannelColor, 0.4),
        ...typography('Body', 50, 'Regular'),
        marginLeft: 8,
    },
    msgSender: {
        color: theme.centerChannelColor,
        ...typography('Body', 75, 'SemiBold'),
        marginBottom: 2,
    },
    msgText: {
        color: changeOpacity(theme.centerChannelColor, 0.72),
        ...typography('Body', 75, 'Regular'),
        lineHeight: 18,
    },
    msgEmpty: {
        color: changeOpacity(theme.centerChannelColor, 0.4),
        ...typography('Body', 100, 'Regular'),
        fontStyle: 'italic',
    },
    msgScroll: {
        maxHeight: 220,
    },
}));

const RANK_COLORS = ['#E8A735', '#9CA3AF', '#CD7F32'];

function formatMoney(value: number, intl: ReturnType<typeof useIntl>): string {
    const abs = Math.abs(value || 0);
    if (abs >= 10000) {
        return intl.formatMessage({id: 'workspace.money.wan', defaultMessage: '¥{value}w'}, {value: (abs / 10000).toFixed(1)});
    }
    return `¥${abs.toLocaleString(undefined, {maximumFractionDigits: 0})}`;
}

function formatTimeAgo(ts: number, intl: ReturnType<typeof useIntl>): string {
    const now = Date.now();
    const diff = now - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) {return intl.formatMessage({id: 'workspace.time.just_now', defaultMessage: 'Just now'});}
    if (mins < 60) {return intl.formatMessage({id: 'workspace.time.mins_ago', defaultMessage: '{mins}m ago'}, {mins});}
    const hours = Math.floor(mins / 60);
    if (hours < 24) {return intl.formatMessage({id: 'workspace.time.hours_ago', defaultMessage: '{hours}h ago'}, {hours});}
    const days = Math.floor(hours / 24);
    if (days < 7) {return intl.formatMessage({id: 'workspace.time.days_ago', defaultMessage: '{days}d ago'}, {days});}
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
}

type Props = {
    currentTeam?: TeamModel;
};

const WorkspaceScreen = ({currentTeam}: Props) => {
    const navigation = useNavigation<StackNavigationProp<any>>();
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const insets = useSafeAreaInsets();

    const styles = getStyles(theme);

    // Chunk cards into rows of 4
    const numColumns = 4;

    // ---- 网格卡片统一字号 ----
    // 【需求】显示不下时所有卡片标签「一起」缩小（而非仅折行/超宽的那个缩小），
    // 图标与字体整体调小。按屏幕宽度和系统字体缩放统一计算一个字号：
    // 列宽 = (屏宽 - 页面左右留白 32 - 3×列间距 12) / 4，再减去卡片左右留白 16；
    // 按每列放 4 个中文字符（4.2 含少量余量）反推字号，夹在 [11, 14]。
    const {width: gridWindowWidth, fontScale: gridFontScale} = useWindowDimensions();
    const gridCardLabelSize = useMemo(() => {
        const SCREEN_INSET = 32; // scrollContent 左右 padding 16×2
        const GRID_GAP = 12;
        const CARD_INSET = 16; // 卡片左右 padding 8×2
        const horizontalGaps = GRID_GAP * (numColumns - 1);
        const columnWidth = (gridWindowWidth - (SCREEN_INSET + horizontalGaps)) / numColumns;
        const available = columnWidth - CARD_INSET;
        const sizeByWidth = Math.floor((available / 4.2) / Math.max(1, gridFontScale));
        return Math.max(11, Math.min(14, sizeByWidth));
    }, [gridWindowWidth, gridFontScale, numColumns]);
    const cardLabelStyle = useMemo(
        () => [styles.cardLabel, {fontSize: gridCardLabelSize}] as StyleProp<TextStyle>,
        [styles, gridCardLabelSize],
    );

    // ---- State ----
    const [isErpTeam, setIsErpTeam] = useState(false);
    const [erpChecked, setErpChecked] = useState(false);

    // 首页按钮网格折叠：按钮超过两行（numColumns * 2）时折叠为前两行 + 「更多」
    const [gridExpanded, setGridExpanded] = useState(false);

    // ERP 客户（不属于 ERP 团队但关联了供应商）：首页显示供应商卡片
    const [isErpClient, setIsErpClient] = useState(false);

    // 工作简报权限（角色含 conversations tab 或管理员）：显示工作简报卡片
    const [workBriefAllowed, setWorkBriefAllowed] = useState(false);
    const [approvalCount, setApprovalCount] = useState(0);
    const [approvalItems, setApprovalItems] = useState<Array<{key: string; text: string; subText: string}>>([]);
    const [erpPermissions, setErpPermissions] = useState<ErpPermissionsResponse | null>(null);

    // React to team changes
    const currentTeamId = useMemo(() => currentTeam?.id, [currentTeam]);

    // ---- Check if ERP team ----
    useEffect(() => {
        const checkErpTeam = async () => {
            try {
                const teamId = currentTeamId;
                debugLog('[WorkspaceScreen] checkErpTeam: teamId=', teamId, ' teamName=', currentTeam?.display_name);
                if (!teamId) {
                    setIsErpTeam(false);
                    return;
                }

                // Use dashboard access API (same as contacts module)
                try {
                    const client = NetworkManager.getClient(serverUrl);
                    const access = await client.doFetch(`/plugins/com.mattermost.frappe-sync/api/dashboard/access?team_id=${teamId}`, {
                        method: 'get',
                    });
                    const isErp = access?.is_erp_synced_team === true;
                    debugLog('[WorkspaceScreen] dashboard/access response: is_erp_synced_team=', isErp);
                    setIsErpTeam(isErp);

                    // 工作简报权限：角色可见 conversations tab 或管理员
                    const tabs: string[] = Array.isArray(access?.tabs) ? access.tabs : [];
                    setWorkBriefAllowed(access?.is_admin === true || tabs.includes('conversations'));
                } catch {
                    // Fallback: check erp_address field
                    const fallback = Boolean((currentTeam as any)?.erp_address);
                    debugLog('[WorkspaceScreen] dashboard/access failed, fallback erp_address=', fallback);
                    setIsErpTeam(fallback);
                    setWorkBriefAllowed(false);
                }
            } catch (e) {
                debugLog('[WorkspaceScreen] checkErpTeam error:', e);
            } finally {
                // ERP 团队判定完成前不渲染卡片区，避免 ERP 用户看到非 ERP 卡片闪现
                setErpChecked(true);
            }
        };
        checkErpTeam();
    }, [serverUrl, currentTeamId, currentTeam]);

    // ---- ERP 客户判定（关联供应商，首页显示供应商卡片） ----
    useEffect(() => {
        const checkClient = async () => {
            try {
                // ERP 团队成员不是"供应商视角客户"，无需供应商入口
                if (isErpTeam) {
                    setIsErpClient(false);
                    return;
                }
                setIsErpClient(await checkErpSuppliers(serverUrl));
            } catch {
                setIsErpClient(false);
            }
        };
        checkClient();
    }, [serverUrl, isErpTeam]);

    // ---- Fetch pending approvals（卡片角标数量 + 首页滚动区条目） ----
    useEffect(() => {
        const loadApprovals = async () => {
            try {
                const teamId = currentTeamId;
                if (!teamId) {return;}
                const data = await fetchApprovals(serverUrl, teamId);
                setApprovalCount(data.length);
                setApprovalItems((data || []).slice(0, 8).map((a, idx) => ({
                    key: `${a.doctype}-${a.name}-${idx}`,
                    text: a.party || a.doctype || a.name,
                    subText: a.grand_total ? `¥${(Math.abs(a.grand_total) / 10000).toFixed(1)}w` : (a.name || ''),
                })));
            } catch { /* ignore */ }
        };
        loadApprovals();
    }, [serverUrl, currentTeamId]);

    // ---- Load ERP permissions (on focus, uses cache if fresh) ----
    useFocusEffect(useCallback(() => {
        const loadPermissions = async () => {
            debugLog('[WorkspaceScreen] loadPermissions: isErpTeam=', isErpTeam, ' currentTeamId=', currentTeamId);
            if (!isErpTeam) {
                debugLog('[WorkspaceScreen] Not ERP team, skip permissions load');
                setErpPermissions(null);
                return;
            }

            try {
                debugLog('[WorkspaceScreen] Calling getErpPermissions (cache-aware)');
                const permissions = await getErpPermissions(serverUrl);
                debugLog('[WorkspaceScreen] ERP permissions loaded:', JSON.stringify({
                    doctypes_count: permissions?.doctypes ? Object.keys(permissions.doctypes).length : 0,
                    roles: permissions?.roles,
                }));
                // Log detailed per-doctype permissions for debugging
                if (permissions?.doctypes) {
                    for (const [dt, perm] of Object.entries(permissions.doctypes)) {
                        debugLog('[WorkspaceScreen] DocPerm:', dt, ' → read=', (perm as any).read,
                            ' write=', (perm as any).write, ' create=', (perm as any).create);
                    }
                }
                setErpPermissions(permissions);
            } catch (error) {
                debugLog('[WorkspaceScreen] Failed to load ERP permissions:', error);
                setErpPermissions(null);
            }
        };
        loadPermissions();
    }, [serverUrl, isErpTeam, currentTeamId]));

    // ---- Handlers ----
    // ---- Helper: Check if button is enabled ----
    // 使用 ERP DocPerm 权限矩阵控制按钮可见性：
    // - 有 read 权限 → 显示按钮
    // - 无 read 权限 → 隐藏按钮（灰色）
    const isButtonEnabled = useCallback((card: WorkspaceCard): boolean => {
        // If not ERP team, all buttons disabled
        if (!isErpTeam) {
            return false;
        }

        // If no permissions loaded yet, disable all buttons until permissions arrive
        if (!erpPermissions) {
            return false;
        }

        // If user has no roles, disable all ERP features
        if (!erpPermissions.roles || erpPermissions.roles.length === 0) {
            return false;
        }

        // Check MCP Tool role restrictions for cards that use MCP tools
        const requiredRoles = CARD_ROLE_RESTRICTIONS[card.key];
        if (requiredRoles) {
            const hasRole = erpPermissions.roles.some((role) => requiredRoles.includes(role));
            if (!hasRole) {
                debugLog('[Workspace] isButtonEnabled: ', card.key, ' role restricted. Required:', requiredRoles, ' User roles:', erpPermissions.roles);
                return false;
            }
        }

        // Check DocPerm matrix for this card's DocType
        const doctype = CARD_DOCTYPE_MAP[card.key] || card.doctype;
        if (doctype) {
            const perms = erpPermissions.doctypes[doctype];
            if (!perms) {
                // DocType not in matrix → disabled (matrix should include all workspace doctypes)
                debugLog('[Workspace] isButtonEnabled: ', card.key, ' doctype=', doctype, ' NOT in matrix → disabled');
                return false;
            }
            const enabled = perms.read === true;
            debugLog('[Workspace] isButtonEnabled: ', card.key, ' doctype=', doctype, ' read=', perms.read, ' → ', enabled);
            return enabled;
        }

        // No DocType mapped (e.g. smart notebook, AI) → allow
        return true;
    }, [isErpTeam, erpPermissions]);

    const handleCardPress = useCallback((card: WorkspaceCard) => {
        // Check if ERP team - all workspace cards require ERP
        if (!isErpTeam) {
            Alert.alert(
                intl.formatMessage({id: 'workspace.erp_only_title', defaultMessage: '功能不可用'}),
                intl.formatMessage({id: 'workspace.erp_only_message', defaultMessage: '此功能仅对 ERP 企业开放。如需使用，请联系管理员开通 ERP 权限。'}),
                [{text: intl.formatMessage({id: 'ok', defaultMessage: '我知道了'})}],
            );
            return;
        }

        // Check if button is enabled (permission check)
        if (!isButtonEnabled(card)) {
            Alert.alert(
                intl.formatMessage({id: 'workspace.no_permission_title', defaultMessage: '无权限'}),
                intl.formatMessage({id: 'workspace.no_permission_message', defaultMessage: '您在 ERP 中没有此功能的权限，请联系管理员。'}),
                [{text: intl.formatMessage({id: 'ok', defaultMessage: '我知道了'})}],
            );
            return;
        }

        if (card.screen) {
            navigation.navigate(card.screen);
        }
    }, [navigation, isErpTeam, isButtonEnabled, intl]);

    // ---- Render: Normal card ----
    const renderCard = (card: WorkspaceCard) => {
        const label = intl.formatMessage({id: card.labelId, defaultMessage: card.defaultLabel});
        const showBadge = card.key === 'approvals' && approvalCount > 0;
        const enabled = isButtonEnabled(card);
        const isDisabled = !isErpTeam || !enabled;

        return (
            <TouchableOpacity
                key={card.key}
                style={[styles.card, isDisabled && styles.cardDisabled]}
                onPress={() => handleCardPress(card)}
                activeOpacity={0.7}
                disabled={isDisabled}
                testID={`workspace.card.${card.key}`}
            >
                <View style={[styles.cardIconContainer, {backgroundColor: changeOpacity(theme.buttonBg, 0.12)}]}>
                    <CompassIcon
                        name={card.icon}
                        size={24}
                        color={theme.buttonBg}
                    />
                </View>
                <Text
                    style={cardLabelStyle}
                    numberOfLines={1}
                    ellipsizeMode='tail'
                >
                    {label}
                    {showBadge ? ` (${approvalCount})` : ''}
                </Text>
                {card.subtitle ? <Text style={styles.cardSubtitle}>{card.subtitle}</Text> : null}
            </TouchableOpacity>
        );
    };

    // Placeholder to keep columns aligned when last row has fewer items
    const renderPlaceholder = (index: number) => (
        <View key={`placeholder-${index}`} style={styles.card}/>
    );

    // ---- 滚动信息区数据 ----
    const [hotItems, setHotItems] = useState<Array<{key: string; text: string; subText: string}>>([]);
    const [newsItems, setNewsItems] = useState<Announcement[]>([]);
    const [todoItems, setTodoItems] = useState<Array<{key: string; text: string}>>([]);
    const [scheduleItems, setScheduleItems] = useState<Array<{key: string; text: string; subText: string}>>([]);
    const [mfgStats, setMfgStats] = useState<{woInProcess: number; ssrToday: number; ssrProducing: number; jobsActive: number} | null>(null);
    const [mfgSsrItems, setMfgSsrItems] = useState<Array<{key: string; name: string; workstation: string; item: string; phase: string}>>([]);

    // 热销榜（仅 ERP 团队，取前 5 条）
    useEffect(() => {
        const load = async () => {
            try {
                if (!isErpTeam || !currentTeamId) {
                    setHotItems([]);
                    return;
                }
                const data = await fetchHotProducts(serverUrl, currentTeamId);
                setHotItems((data.products || []).slice(0, 5).map((p, idx) => ({
                    key: p.item_code || String(idx),
                    text: `${idx + 1}. ${p.item_name || p.item_code}`,
                    subText: `¥${(Math.abs(p.total_amount) / 10000).toFixed(1)}w`,
                })));
            } catch {
                setHotItems([]);
            }
        };
        load();
    }, [serverUrl, isErpTeam, currentTeamId]);

    // 公司动态：专门的公告 API（/api/v4/teams/{id}/announcements，置顶优先+时间倒序）
    const newsCanWriteRef = useRef(false);
    // 公司动态读取权限（announcement_read flag；控制首页滚动区显隐）
    const [newsReadAllowed, setNewsReadAllowed] = useState(false);

    const formatNewsDate = (ts: number) => {
        const d = new Date(ts);
        return `${d.getMonth() + 1}/${d.getDate()}`;
    };

    const loadNews = useCallback(async () => {
        try {
            if (!currentTeamId) {
                setNewsItems([]);
                return;
            }
            const data = await fetchAnnouncements(serverUrl, currentTeamId);
            // 置顶功能已下线：统一按发布时间倒序（最新在前）
            data.sort((a, b) => b.create_at - a.create_at);
            setNewsItems(data);
            const access = await getDashboardAccess(serverUrl, currentTeamId);
            newsCanWriteRef.current = access?.announcement_write === true;
            setNewsReadAllowed(access?.announcement_access === true);
        } catch {
            setNewsItems([]);
        }
    }, [serverUrl, currentTeamId]);

    useEffect(() => {
        loadNews();
    }, [loadNews]);

    // 公告发布/编辑/删除后刷新首页滚动区
    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(Events.ANNOUNCEMENTS_CHANGED, loadNews);
        return () => listener.remove();
    }, [loadNews]);

    const openAnnouncementDetail = useCallback((item: Announcement) => {
        navigation.navigate(Screens.ANNOUNCEMENT_DETAIL, {
            announcement: item,
            canWrite: newsCanWriteRef.current,
        });
    }, [navigation]);

    const openAnnouncementList = useCallback(() => {
        navigation.navigate(Screens.ANNOUNCEMENT_LIST, {
            canWrite: newsCanWriteRef.current,
        });
    }, [navigation]);

    // 生产制造概览（仅 ERP 团队且有开机单读权限）：统计 + 在产开机单前 3 条
    const ssrReadAllowed = isErpTeam && erpPermissions?.doctypes?.['Spinning Startup Record']?.read === true;
    useEffect(() => {
        if (!ssrReadAllowed) {
            setMfgStats(null);
            setMfgSsrItems([]);
            return;
        }
        const load = async () => {
            try {
                const today = new Date();
                const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                const [woInProcess, ssrToday, ssrProducing, jobsActive, producing] = await Promise.all([
                    erpCount(serverUrl, 'Work Order', [['status', '=', 'In Process'], ['docstatus', '<', 2]]),
                    erpCount(serverUrl, 'Spinning Startup Record', [['startup_date', '=', todayStr]]),
                    erpCount(serverUrl, 'Spinning Startup Record', [['startup_phase', '=', '生产中']]),
                    erpCount(serverUrl, 'Job Card', [['status', 'in', ['Open', 'Material Transferred', 'Work In Progress']], ['docstatus', '<', 2]]),
                    fetchSpinningStartupRecords(serverUrl, [['startup_phase', 'in', ['上机中', '生产中']]]),
                ]);
                setMfgStats({woInProcess, ssrToday, ssrProducing, jobsActive});
                setMfgSsrItems((producing || []).slice(0, 3).map((s: any, idx: number) => ({
                    key: s.name || String(idx),
                    name: s.name || '',
                    workstation: s.workstation || '-',
                    item: s.production_item || '-',
                    phase: s.startup_phase || '',
                })));
            } catch {
                setMfgStats(null);
                setMfgSsrItems([]);
            }
        };
        load();
    }, [serverUrl, ssrReadAllowed]);

    // 日程安排（所有用户；数据与日程页同源）
    useEffect(() => {
        const load = async () => {
            try {
                const client = NetworkManager.getClient(serverUrl);
                const data = await client.doFetch(
                    '/plugins/com.mattermost.fact-extractor/api/schedules',
                    {method: 'get'},
                );
                const list = data?.result || data || [];
                setScheduleItems((Array.isArray(list) ? list : []).slice(0, 8).map((s: any, idx: number) => ({
                    key: s.id || String(idx),
                    text: s.name || '',
                    subText: s.next_run ? String(s.next_run).replace('T', ' ').slice(0, 16) : '',
                })));
            } catch {
                setScheduleItems([]);
            }
        };
        load();
    }, [serverUrl]);

    // 待办（与消息 Tab 右上角待办按钮同源）：聚合该团队所有频道里与当前用户相关的待办
    const loadHomeTodos = useCallback(async () => {
        try {
            if (!currentTeamId) {
                setTodoItems([]);
                return;
            }
            const todos = await fetchUserTodos(serverUrl, currentTeamId);
            setTodoItems((todos || []).slice(0, 8).map((t, idx) => ({
                key: `${t.channel_id}-${t.lineNumber}-${idx}`,
                text: t.text,
            })));
        } catch {
            setTodoItems([]);
        }
    }, [serverUrl, currentTeamId]);

    useEffect(() => {
        loadHomeTodos();
    }, [loadHomeTodos]);

    // 待办变更联动：待办管理页（更多）或消息 Tab 待办列表里增删改后触发
    // TODO_LIST_UPDATED，首页待办区跟随刷新（否则返回首页仍是旧数据）
    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(Events.TODO_LIST_UPDATED, () => {
            loadHomeTodos();
        });
        return () => sub.remove();
    }, [loadHomeTodos]);

    // ---- 渲染：滚动信息区 ----
    const renderSection = (icon: string, titleId: string, titleDefault: string, more: () => void, children: React.ReactNode) => (
        <View>
            <View style={styles.section}>
                <CompassIcon
                    name={icon}
                    size={18}
                    color={theme.buttonBg}
                    style={styles.sectionIcon}
                />
                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: titleId, defaultMessage: titleDefault})}
                </Text>
                <TouchableOpacity onPress={more}>
                    <Text style={styles.sectionMore}>
                        {intl.formatMessage({id: 'home.section.more', defaultMessage: '更多 >'})}
                    </Text>
                </TouchableOpacity>
            </View>
            {children}
        </View>
    );

    // 滚动区「日程安排」更多/条目点击 → 与首页日程卡片一致，直达日程列表页
    const openScheduleChat = useCallback(() => {
        goToScreen(SCHEDULES_RNN.name, SCHEDULES_RNN.title, SCHEDULES_RNN.passProps || {}, SCHEDULES_RNN.options as Options);
    }, []);

    // ---- 渲染：常驻卡片（AI助手/智能笔记/日程安排 + 供应商(ERP客户) + 非 ERP 占位） ----
    const handleCommonCardPress = useCallback((card: CommonCard) => {
        if (card.rnn) {
            goToScreen(card.rnn.name, card.rnn.title, card.rnn.passProps || {}, card.rnn.options as Options || {});
            return;
        }

        if (card.stack) {
            navigation.navigate(card.stack.name, card.stack.params);
            return;
        }

        // 占位按钮：提示功能开发中
        Alert.alert(
            intl.formatMessage({id: 'home.placeholder.title', defaultMessage: '功能开发中'}),
            intl.formatMessage({id: 'home.placeholder.message', defaultMessage: '此功能即将上线，敬请期待。'}),
            [{text: intl.formatMessage({id: 'ok', defaultMessage: '我知道了'})}],
        );
    }, [intl, navigation]);

    const renderCommonCard = (card: CommonCard) => {
        const label = intl.formatMessage({id: card.labelId, defaultMessage: card.defaultLabel});
        return (
            <TouchableOpacity
                key={card.key}
                style={styles.card}
                onPress={() => handleCommonCardPress(card)}
                activeOpacity={0.7}
                testID={`workspace.card.${card.key}`}
            >
                <View style={[styles.cardIconContainer, {backgroundColor: changeOpacity(theme.buttonBg, 0.12)}]}>
                    <CompassIcon
                        name={card.icon}
                        size={24}
                        color={theme.buttonBg}
                    />
                </View>
                <Text
                    style={cardLabelStyle}
                    numberOfLines={1}
                    ellipsizeMode='tail'
                >
                    {label}
                </Text>
            </TouchableOpacity>
        );
    };

    // ---- 渲染主入口 ----
    // 只渲染有权限（可高亮）的 ERP 卡片；非 ERP 团队渲染 NON_ERP_CARDS
    const visibleErpCards = useMemo(
        () => CARDS.filter((card) => isButtonEnabled(card)),
        [isButtonEnabled],
    );

    const commonKeys = useMemo(
        () => new Set([
            ...COMMON_CARDS,
            ...NON_ERP_PLACEHOLDER_CARDS,
            ...MY_CRM_CARDS,
            MY_PRODUCTS_CARD,
            MY_SAMPLES_CARD,
            MY_ORDERS_CARD,
            MY_LEDGER_CARD,
            MY_DOCS_CARD,
            SUPPLIER_CARD,
            WORK_BRIEF_CARD,
        ].map((c) => c.key)),
        [],
    );

    const renderRowItem = (card: WorkspaceCard | CommonCard) => {
        if (commonKeys.has(card.key)) {
            return renderCommonCard(card as CommonCard);
        }
        return renderCard(card as WorkspaceCard);
    };

    // 「更多/收起」按钮：样式与功能卡片一致，点击切换网格折叠
    const renderToggleCard = () => (
        <TouchableOpacity
            key='grid_toggle'
            style={styles.card}
            onPress={() => setGridExpanded((v) => !v)}
            activeOpacity={0.7}
            testID='workspace.card.grid_toggle'
        >
            <View style={[styles.cardIconContainer, {backgroundColor: changeOpacity(theme.buttonBg, 0.12)}]}>
                <CompassIcon
                    name={gridExpanded ? 'chevron-up' : 'dots-horizontal'}
                    size={24}
                    color={theme.buttonBg}
                />
            </View>
            <Text
                style={cardLabelStyle}
                numberOfLines={1}
                ellipsizeMode='tail'
            >
                {gridExpanded
                    ? intl.formatMessage({id: 'home.grid.collapse', defaultMessage: '收起'})
                    : intl.formatMessage({id: 'home.grid.more', defaultMessage: '更多'})}
            </Text>
        </TouchableOpacity>
    );

    // 网格项 = 功能卡片 | 折叠开关
    type GridItem = WorkspaceCard | CommonCard | {toggle: true};
    const renderGridItem = (item: GridItem) => {
        if ('toggle' in item) {
            return renderToggleCard();
        }
        return renderRowItem(item);
    };

    // 常驻卡片（AI助手/智能笔记/日程）永远显示；ERP 客户加供应商卡片；
    // ERP 团队再拼上有权限的 ERP 卡片
    // 工作简报卡片放第一位（角色含 conversations tab 或管理员可见）
    const items: Array<WorkspaceCard | CommonCard> = [...(workBriefAllowed ? [WORK_BRIEF_CARD] : []), ...COMMON_CARDS];
    if (isErpClient) {
        items.push(SUPPLIER_CARD);
    }
    items.push(...(isErpTeam ? visibleErpCards : [...MY_CRM_CARDS, MY_PRODUCTS_CARD, MY_SAMPLES_CARD, MY_ORDERS_CARD, MY_LEDGER_CARD, MY_DOCS_CARD, ...NON_ERP_PLACEHOLDER_CARDS]));

    // 两行放不下（> numColumns * 2）时折叠：前两行 + 末格「更多」；展开后全部显示 + 末尾「收起」
    const needsCollapse = items.length > numColumns * 2;
    let gridItems: Array<WorkspaceCard | CommonCard | {toggle: true}>;
    if (!needsCollapse) {
        gridItems = items;
    } else if (gridExpanded) {
        gridItems = [...items, {toggle: true}];
    } else {
        gridItems = [...items.slice(0, numColumns * 2 - 1), {toggle: true}];
    }
    const rows: Array<Array<WorkspaceCard | CommonCard | {toggle: true}>> = [];
    for (let i = 0; i < gridItems.length; i += numColumns) {
        rows.push(gridItems.slice(i, i + numColumns));
    }

    return (
        <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']} testID='workspace.screen'>
            <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                {erpChecked && (
                    <View style={styles.grid}>
                        {rows.map((row, rowIndex) => (
                            <View key={rowIndex} style={styles.gridRow}>
                                {row.map(renderGridItem)}
                                {Array.from({length: numColumns - row.length}, (_, i) => renderPlaceholder(i))}
                            </View>
                        ))}
                    </View>
                )}

                {/* 热销榜（仅 ERP 团队） */}
                {isErpTeam && renderSection('fire', 'erp.module.hot_products', '热销榜',
                    () => navigation.navigate(Screens.APPS_HOT_PRODUCTS),
                    <MarqueeList
                        items={hotItems.map((it) => ({...it, onPress: () => navigation.navigate(Screens.APPS_HOT_PRODUCTS)}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.erp', defaultMessage: '暂无 ERP 数据'})}
                    />)}

                {/* 审批（仅 ERP 团队） */}
                {isErpTeam && renderSection('check-circle-outline', 'workspace.card.approvals', '审批',
                    () => navigation.navigate(Screens.APPS_APPROVALS),
                    <MarqueeList
                        items={approvalItems.map((it) => ({...it, onPress: () => navigation.navigate(Screens.APPS_APPROVALS)}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.approvals', defaultMessage: '暂无待审批单据'})}
                    />)}

                {/* 生产制造概览（ERP 团队且有开机单读权限） */}
                {ssrReadAllowed && renderSection('layers-outline', 'erp.module.manufacturing', '生产制造',
                    () => navigation.navigate(Screens.ERP_MANUFACTURING),
                    <>
                        {mfgStats && (
                            <View style={styles.mfgStatsRow}>
                                <View style={styles.mfgStatChip}>
                                    <Text style={styles.mfgStatValue}>{mfgStats.woInProcess}</Text>
                                    <Text style={styles.mfgStatLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.work_orders', defaultMessage: '进行中工单'})}</Text>
                                </View>
                                <View style={styles.mfgStatChip}>
                                    <Text style={styles.mfgStatValue}>{mfgStats.ssrToday}</Text>
                                    <Text style={styles.mfgStatLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.ssr_today', defaultMessage: '今日开机'})}</Text>
                                </View>
                                <View style={styles.mfgStatChip}>
                                    <Text style={styles.mfgStatValue}>{mfgStats.ssrProducing}</Text>
                                    <Text style={styles.mfgStatLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.producing', defaultMessage: '生产中机台'})}</Text>
                                </View>
                                <View style={styles.mfgStatChip}>
                                    <Text style={styles.mfgStatValue}>{mfgStats.jobsActive}</Text>
                                    <Text style={styles.mfgStatLabel}>{intl.formatMessage({id: 'erp.manufacturing.stat.active_jobs', defaultMessage: '在产工序'})}</Text>
                                </View>
                            </View>
                        )}
                        {mfgSsrItems.length === 0 ? (
                            <Text style={styles.mfgEmptyText}>
                                {intl.formatMessage({id: 'erp.manufacturing.empty_ssr', defaultMessage: '暂无在产开机单'})}
                            </Text>
                        ) : mfgSsrItems.map((it) => {
                            const phaseColor = it.phase === '生产中' ? '#22c55e' : '#3b82f6';
                            return (
                                <TouchableOpacity
                                    key={it.key}
                                    style={styles.mfgRow}
                                    activeOpacity={0.7}
                                    onPress={() => navigation.navigate(Screens.ERP_SSR_DETAIL, {name: it.name})}
                                >
                                    <View style={[styles.mfgRowDot, {backgroundColor: phaseColor}]}/>
                                    <Text style={styles.mfgRowText} numberOfLines={1}>
                                        {`${it.workstation} · ${it.item} · ${it.name}`}
                                    </Text>
                                    <Text style={[styles.mfgRowPhase, {color: phaseColor}]}>{it.phase}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </>)}

                {/* 日程安排 */}
                {renderSection('calendar-outline', 'ai_agent.schedules', '日程安排',
                    openScheduleChat,
                    <MarqueeList
                        items={scheduleItems.map((it) => ({...it, onPress: openScheduleChat}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.schedules', defaultMessage: '暂无日程安排'})}
                    />)}

                {/* 待办事项 */}
                {renderSection('check-all', 'workspace.todos', '待办事项',
                    () => navigation.navigate(Screens.WORKSPACE_TODOS),
                    <MarqueeList
                        items={todoItems.map((it) => ({...it, onPress: () => navigation.navigate(Screens.WORKSPACE_TODOS)}))}
                        theme={theme}
                        emptyText={intl.formatMessage({id: 'home.empty.todos', defaultMessage: '暂无待办事项'})}
                    />)}

                {/* 公司动态：条目 → 公告详情弹层；更多 → 公告列表（可发布/编辑）；读取权限控制显隐 */}
                {newsReadAllowed && renderSection('bullhorn-outline', 'workspace.news', '公司动态',
                    () => openAnnouncementList(),
                    <MarqueeList
                        items={newsItems.slice(0, 8).map((it) => ({
                            key: it.id,
                            text: it.title,
                            subText: `${formatNewsDate(it.create_at)}${it.author_name ? ` · ${it.author_name}` : ''}`,
                            onPress: () => openAnnouncementDetail(it),
                        }))}
                        theme={theme}
                        visibleRows={1}
                        emptyText={intl.formatMessage({id: 'home.empty.news', defaultMessage: '暂无公司动态'})}
                    />)}
            </ScrollView>
        </SafeAreaView>
    );
};

export default WorkspaceScreen;
