// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// AI Agent Screen — 豆包风格
// 动态 Tab: [我的助手] [+ERP]

import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Animated,
    Dimensions,
    StyleSheet,
    Text,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useFocusEffect, useIsFocused, useNavigation} from '@react-navigation/native';

import {makeBotGroupChannel} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {goToScreen} from '@screens/navigation';
import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';
import {checkErpSuppliers, getDashboardAccess, type DashboardAccess} from '../apps/api';

// ---- Types ----

type TabKey = 'assistant' | 'erp';

type Props = {
    rnnHomeComponentId?: string;
};

const SCREEN_WIDTH = Dimensions.get('window').width;
const DRAWER_WIDTH = SCREEN_WIDTH * 0.75;
// ---- Component ----

const AIAgentScreen = ({rnnHomeComponentId: _rnnHomeComponentId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);
    const navigation = useNavigation();
    const isFocused = useIsFocused();
    const navigatedAwayRef = useRef(false);

    // ---- Reset navigatedAway flag when screen regains focus ----
    useFocusEffect(useCallback(() => {
        navigatedAwayRef.current = false;
    }, []));

    // Tab state
    const [activeTab, setActiveTab] = useState<TabKey>('assistant');

    // User type: erp_team | erp_client | normal
    const [userType, setUserType] = useState<'erp_team' | 'erp_client' | 'normal'>('normal');
    const [initLoading, setInitLoading] = useState(true);

    // Default bot (我的助手)
    const [botChannelId, setBotChannelId] = useState('');
    const [hasDefaultBot, setHasDefaultBot] = useState(false);

    // ERP bots
    const [erpBots, setErpBots] = useState<any[]>([]);
    const [selectedErpBotIndex, setSelectedErpBotIndex] = useState(0);
    const [erpBotChannelId, setErpBotChannelId] = useState('');
    const [showErpDropdown, setShowErpDropdown] = useState(false);

    // Drawer
    const [drawerOpen, setDrawerOpen] = useState(false);
    const drawerAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
    const overlayAnim = useRef(new Animated.Value(0)).current;
    const drawerAnimatingRef = useRef(false);

    // ---- Init ----
    useEffect(() => {
        const init = async () => {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            if (!teamId) { setInitLoading(false); return; }

            // Determine user type
            let type: 'erp_team' | 'erp_client' | 'normal' = 'normal';
            let dashboardAccess: DashboardAccess | null = null;
            try {
                dashboardAccess = await getDashboardAccess(serverUrl, teamId);
                if (dashboardAccess?.erp_address) {
                    type = 'erp_team';
                }
            } catch { /* ignore */ }

            // Check suppliers (ERP client)
            let hasSuppliers = false;
            try {
                hasSuppliers = await checkErpSuppliers(serverUrl);
            } catch { /* ignore */ }

            if (type !== 'erp_team' && hasSuppliers) {
                type = 'erp_client';
            }
            setUserType(type);

            // Fetch bots
            const client = NetworkManager.getClient(serverUrl);
            const users = await client.getProfilesInTeam(teamId, 0, 200);
            const allBots = (users || []).filter((u: any) => u.is_bot && !u.delete_at);

            if (allBots.length > 0) {
                // Default bot = first bot
                const defaultResult = await makeBotGroupChannel(serverUrl, allBots[0].id, teamId, false);
                if (defaultResult.data?.id) {
                    setBotChannelId(defaultResult.data.id);
                    setHasDefaultBot(true);
                }

                // ERP clients: remaining bots are ERP bots
                if (type === 'erp_client' && allBots.length > 1) {
                    setErpBots(allBots.slice(1));
                    const firstErpResult = await makeBotGroupChannel(serverUrl, allBots[1].id, teamId, false);
                    if (firstErpResult.data?.id) {
                        setErpBotChannelId(firstErpResult.data.id);
                    }
                } else if (type === 'erp_client' && allBots.length === 1) {
                    // One supplier, use the same bot as ERP
                    setErpBots(allBots);
                    setErpBotChannelId(defaultResult.data?.id || '');
                }
            }

            setInitLoading(false);
        };
        init();
    }, [serverUrl, intl]);

    // ---- ERP bot switch ----
    const handleErpBotSelect = useCallback(async (index: number) => {
        setSelectedErpBotIndex(index);
        setShowErpDropdown(false);
        const bot = erpBots[index];
        if (!bot) return;
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            const result = await makeBotGroupChannel(serverUrl, bot.id, teamId, false);
            if (result.data?.id) {
                setErpBotChannelId(result.data.id);
            }
        } catch { /* ignore */ }
    }, [erpBots, serverUrl]);

    // ---- Drawer animation ----
    // 注意：必须用 JS driver（useNativeDriver: false）。native driver 下每次
    // drawerOpen 状态切换触发的重渲染会把原生 transform 重置回 translateX=0
    // （抽屉视觉上弹回/卡住），而 JS 侧动画值仍是关闭位置，造成脱同步。
    const openDrawer = useCallback(() => {
        debugLog('DRAWER', 'AI openDrawer called, animating=' + drawerAnimatingRef.current + ' drawerOpen=' + drawerOpen);
        if (drawerAnimatingRef.current) return;
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        setDrawerOpen(true);
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: 0, duration: 250, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 1, duration: 250, useNativeDriver: false}),
        ]).start(() => {
            debugLog('DRAWER', 'AI open animation done');
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim, drawerOpen]);

    const closeDrawer = useCallback(() => {
        debugLog('DRAWER', 'AI closeDrawer called, animating=' + drawerAnimatingRef.current + ' drawerOpen=' + drawerOpen);
        if (drawerAnimatingRef.current) return;
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: -DRAWER_WIDTH, duration: 200, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 0, duration: 200, useNativeDriver: false}),
        ]).start(() => {
            debugLog('DRAWER', 'AI close animation done, setting drawerOpen=false');
            setDrawerOpen(false);
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim, drawerOpen]);

    // ---- Tabs ----
    const tabs = useMemo(() => {
        const t: {key: TabKey; labelId: string; defaultMessage: string}[] = [
            {key: 'assistant', labelId: 'ai_agent.tab_assistant', defaultMessage: '我的助手'},
        ];
        if (userType === 'erp_client' && erpBots.length > 0) {
            t.push({key: 'erp', labelId: 'ai_agent.tab_erp', defaultMessage: 'ERP'});
        }
        return t;
    }, [userType, erpBots]);

    // ---- Header: inject drawer button + tab bar + right button into navigation header ----
    useLayoutEffect(() => {
        // RNN push 后 screen 失焦 / navigatedAwayRef 标记，跳过 setOptions
        if (!isFocused || navigatedAwayRef.current) return;
        navigation.setOptions({
            headerLeft: () => (
                <TouchableOpacity style={{paddingLeft: 8}} onPress={() => {
                    debugLog('DRAWER', 'AI header menu button press, drawerOpen=' + drawerOpen);
                    drawerOpen ? closeDrawer() : openDrawer();
                }}>
                    <CompassIcon name='menu' size={24} color={theme.centerChannelColor}/>
                </TouchableOpacity>
            ),
            headerTitle: () => (
                <View style={{flexDirection: 'row', gap: 4}}>
                    {tabs.map((tab) => (
                        <TouchableOpacity
                            key={tab.key}
                            style={[style.tabBtn, activeTab === tab.key && style.tabBtnActive]}
                            onPress={() => setActiveTab(tab.key)}
                        >
                            <Text style={[style.tabText, activeTab === tab.key && style.tabTextActive]}>
                                {intl.formatMessage({id: tab.labelId, defaultMessage: tab.defaultMessage})}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
            ),
            headerRight: () => {
                if (activeTab === 'erp' && erpBots.length > 1) {
                    return (
                        <TouchableOpacity
                            style={style.erpSelector}
                            onPress={() => setShowErpDropdown(prev => !prev)}
                        >
                            <Text style={style.erpSelectorText} numberOfLines={1}>
                                {erpBots[selectedErpBotIndex]?.nickname || erpBots[selectedErpBotIndex]?.username || 'ERP'}
                            </Text>
                            <CompassIcon name='chevron-down' size={16} color={theme.centerChannelColor}/>
                        </TouchableOpacity>
                    );
                }
                return null;
            },
        });
    }, [isFocused, navigation, theme, activeTab, tabs, erpBots, selectedErpBotIndex, intl, drawerOpen, closeDrawer, openDrawer]);

    // ---- Welcome message ----
    const assistantWelcomeDesc = useMemo(() => {
        if (userType === 'erp_team') {
            return intl.formatMessage({id: 'ai_agent.welcome_erp_team', defaultMessage: '我可以帮你安排日程、管理待办、查询知识库、处理订单、查看库存和价格。'});
        }
        if (userType === 'erp_client') {
            return intl.formatMessage({id: 'ai_agent.welcome_erp_client', defaultMessage: '我可以帮你安排日程、管理待办、查询知识库。需要查订单/库存/价格？请切换到 ERP Tab。'});
        }
        return intl.formatMessage({id: 'ai_agent.welcome_normal', defaultMessage: '我可以帮你安排日程、管理待办、查询知识库。'});
    }, [userType, intl]);

    const erpWelcomeDesc = useMemo(() => intl.formatMessage(
        {id: 'ai_agent.welcome_erp', defaultMessage: '你好，能帮你查询订单、库存、价格。发送消息即可查询。'},
    ), [intl]);

    const suggestionKeys = ['ai_agent.suggestion_1', 'ai_agent.suggestion_2', 'ai_agent.suggestion_3'];
    const suggestionIcons = ['📝', '📊', '📅'];

    // ---- Render: assistant welcome ----
    const renderAssistantWelcome = () => (
        <View style={style.welcomeContainer}>
            <View style={style.avatarWrap}>
                <CompassIcon name='robot-happy' size={48} color={theme.buttonBg}/>
            </View>
            <Text style={style.welcomeTitle}>
                {intl.formatMessage({id: 'ai_agent.welcome', defaultMessage: '你好，我是 AI 助手'})}
            </Text>
            <Text style={style.welcomeDesc}>
                {assistantWelcomeDesc}
            </Text>
            {suggestionKeys.map((key, idx) => (
                <TouchableOpacity key={key} style={style.suggestionCard} activeOpacity={0.7}>
                    <Text style={style.suggestionText}>
                        {suggestionIcons[idx] + '  ' + intl.formatMessage({id: key, defaultMessage: ['帮我写一份会议纪要', '帮我分析最近的项目进度', '整理今天的待办事项'][idx]})}
                    </Text>
                </TouchableOpacity>
            ))}
        </View>
    );

    // ---- Render: ERP welcome ----
    const renderErpWelcome = () => (
        <View style={style.welcomeContainer}>
            <View style={[style.avatarWrap, {backgroundColor: changeOpacity('#FF9800', 0.1)}]}>
                <CompassIcon name='domain' size={48} color='#FF9800'/>
            </View>
            <Text style={style.welcomeTitle}>
                {erpBots.length > 0 ? (erpBots[selectedErpBotIndex]?.nickname || erpBots[selectedErpBotIndex]?.username || 'ERP') : 'ERP'}
            </Text>
            <Text style={style.welcomeDesc}>
                {erpWelcomeDesc}
            </Text>
        </View>
    );

    // ---- Render: notebook empty ----
    // ---- Render: drawer ----
    const renderDrawer = () => (
        <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
            <SafeAreaView edges={['bottom']} style={style.drawerContent}>
                <TouchableWithoutFeedback onPress={() => {
                    debugLog('DRAWER', 'AI drawer blank area press');
                    closeDrawer();
                }}>
                    <View style={{flex: 1, paddingHorizontal: 16, paddingTop: 16}}>
                        <TouchableOpacity style={style.drawerItem} onPress={() => { navigatedAwayRef.current = true; closeDrawer(); goToScreen(Screens.WORKSPACE_SCHEDULES, intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'}), {}); }}>
                            <Text style={style.drawerItemText}>{'📅 ' + intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'})}</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableWithoutFeedback>
            </SafeAreaView>
        </Animated.View>
    );

    if (initLoading) {
        return (
            <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
                <View style={style.loadingContainer}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={['left', 'right']} style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
            {drawerOpen && (
                <TouchableWithoutFeedback onPress={() => {
                    debugLog('DRAWER', 'AI overlay (chat area) press');
                    closeDrawer();
                }}>
                    <Animated.View style={[style.overlay, {opacity: overlayAnim}]}/>
                </TouchableWithoutFeedback>
            )}

            {renderDrawer()}

            {/* ERP dropdown */}
            {showErpDropdown && activeTab === 'erp' && (
                <View style={style.erpDropdown}>
                    <TouchableWithoutFeedback onPress={() => setShowErpDropdown(false)}>
                        <View style={style.erpDropdownOverlay}/>
                    </TouchableWithoutFeedback>
                    <View style={style.erpDropdownList}>
                        {erpBots.map((bot, idx) => (
                            <TouchableOpacity
                                key={bot.id}
                                style={[style.erpDropdownItem, idx === selectedErpBotIndex && style.erpDropdownItemActive]}
                                onPress={() => handleErpBotSelect(idx)}
                            >
                                <Text style={style.erpDropdownItemText}>
                                    {bot.nickname || bot.username}
                                </Text>
                                {idx === selectedErpBotIndex && (
                                    <CompassIcon name='check' size={18} color={theme.buttonBg}/>
                                )}
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>
            )}

            {/* Content */}
            <View style={style.contentArea}>
                {activeTab === 'assistant' && (
                    botChannelId ? (
                        <ExtraKeyboardProvider>
                            <View style={style.channelContent}>
                                <View style={{flex: 1}}>
                                    <ChannelPostList channelId={botChannelId} nativeID={botChannelId}/>
                                </View>
                                <PostDraft
                                    channelId={botChannelId}
                                    isChannelScreen={true}
                                    canShowPostPriority={false}
                                    location={Screens.CHANNEL}
                                />
                            </View>
                        </ExtraKeyboardProvider>
                    ) : renderAssistantWelcome()
                )}

                {activeTab === 'erp' && (
                    erpBotChannelId ? (
                        <ExtraKeyboardProvider>
                            <View style={style.channelContent}>
                                <View style={{flex: 1}}>
                                    <ChannelPostList channelId={erpBotChannelId} nativeID={erpBotChannelId}/>
                                </View>
                                <PostDraft
                                    channelId={erpBotChannelId}
                                    isChannelScreen={true}
                                    canShowPostPriority={false}
                                    location={Screens.CHANNEL}
                                />
                            </View>
                        </ExtraKeyboardProvider>
                    ) : renderErpWelcome()
                )}
            </View>
        </SafeAreaView>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {flex: 1},
    loadingContainer: {flex: 1, alignItems: 'center', justifyContent: 'center'},

    // Top nav
    topNav: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 4,
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    navBtn: {padding: 8, minWidth: 40},
    tabBar: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 4,
    },
    tabBtn: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
    },
    tabBtnActive: {backgroundColor: changeOpacity(theme.buttonBg, 0.12)},
    tabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
    tabTextActive: {color: theme.buttonBg},

    // ERP selector
    erpSelector: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
        backgroundColor: changeOpacity('#FF9800', 0.1),
        gap: 4,
    },
    erpSelectorText: {
        ...typography('Body', 50, 'SemiBold'),
        color: '#E65100',
        maxWidth: 60,
    },
    erpDropdown: {
        position: 'absolute',
        top: 0, left: 0, right: 0, bottom: 0,
        zIndex: 30,
    },
    erpDropdownOverlay: {
        position: 'absolute',
        top: 0, left: 0, right: 0, bottom: 0,
    },
    erpDropdownList: {
        position: 'absolute',
        top: 4,
        right: 12,
        minWidth: 180,
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        shadowColor: '#000',
        shadowOffset: {width: 0, height: 4},
        shadowOpacity: 0.15,
        shadowRadius: 12,
        elevation: 8,
        paddingVertical: 4,
    },
    erpDropdownItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
    },
    erpDropdownItemActive: {backgroundColor: changeOpacity(theme.buttonBg, 0.06)},
    erpDropdownItemText: {
        flex: 1,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },

    // Welcome area
    welcomeContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    avatarWrap: {
        width: 80, height: 80, borderRadius: 40,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        alignItems: 'center', justifyContent: 'center',
        marginBottom: 16,
    },
    welcomeTitle: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    welcomeDesc: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.6),
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 24,
        paddingHorizontal: 8,
    },
    suggestionCard: {
        width: '100%',
        paddingVertical: 14, paddingHorizontal: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12, marginBottom: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    suggestionText: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },

    // Channel content
    contentArea: {flex: 1},
    channelContent: {flex: 1},

    // Drawer
    drawer: {
        position: 'absolute', top: 0, left: 0, bottom: 0,
        width: DRAWER_WIDTH, backgroundColor: theme.centerChannelBg,
        zIndex: 20, elevation: 20,
        shadowColor: '#000', shadowOffset: {width: 2, height: 0},
        shadowOpacity: 0.3, shadowRadius: 10,
    },
    drawerContent: {flex: 1, paddingHorizontal: 16, paddingTop: 16},
    drawerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor, marginBottom: 16,
    },
    drawerItem: {paddingVertical: 12},
    drawerItemText: {...typography('Body', 100), color: theme.centerChannelColor},

    // Overlay
    overlay: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 15,
    },
}));

export default AIAgentScreen;