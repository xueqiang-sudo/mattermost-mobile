// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 机器人聊天页 — 与指定 bot 的两人群组（复用 makeBotGroupChannel）
// RNN 推送页（无底部导航条），props 由 goToScreen 的 passProps 传入：
//   {botUsername, title, showSchedulesDrawer, teamId}
// 日程安排（sche_bot）：左上角返回键 + 三横线（抽屉展示所有日程安排）
// AI助手（huaxian_bot）：仅返回键
// 供应商会话：同一 bot，但按供应商 teamId 建群（每个供应商独立群组）

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Animated,
    Dimensions,
    FlatList,
    StyleSheet,
    Text,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {makeBotGroupChannel} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {Screens} from '@constants';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';

const SCREEN_WIDTH = Dimensions.get('window').width;
const DRAWER_WIDTH = SCREEN_WIDTH * 0.75;

type BotChatProps = {

    /** bot 用户名（服务端已集成，会自动加入所有团队） */
    botUsername?: string;

    /** 页面标题（默认取 bot 名） */
    title?: string;

    /** 是否显示日程抽屉（左上角三横线，仅 sche_bot 用） */
    showSchedulesDrawer?: boolean;

    /** 建群所在团队（供应商会话传供应商 teamId，每个供应商独立群组；默认当前团队） */
    teamId?: string;
};

type Schedule = {
    id: string;
    name: string;
    next_run: string | null;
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
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginLeft: 4,
        flex: 1,
    },

    // ---- 抽屉 ----
    drawer: {
        position: 'absolute',
        top: 0,
        left: 0,
        bottom: 0,
        width: DRAWER_WIDTH,
        backgroundColor: theme.centerChannelBg,
        zIndex: 20,
        elevation: 20,
        shadowColor: '#000',
        shadowOffset: {width: 2, height: 0},
        shadowOpacity: 0.3,
        shadowRadius: 10,
    },
    drawerContent: {flex: 1, paddingHorizontal: 16, paddingTop: 16},
    drawerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    drawerItem: {
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    drawerItemName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    drawerItemTime: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 2,
    },
    drawerEmpty: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingVertical: 12,
    },
    overlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)',
        zIndex: 15,
    },
}));

const BotChatScreen = ({botUsername, title, showSchedulesDrawer, teamId}: BotChatProps) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const style = getStyles(theme);

    const pageTitle = title || botUsername || '';

    // ---- 频道：与 bot 的两人群组 ----
    const [channelId, setChannelId] = useState('');
    const [initError, setInitError] = useState(false);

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
                } else {
                    setInitError(true);
                }
            } catch {
                setInitError(true);
            }
        };
        init();
    }, [serverUrl, intl, botUsername, teamId]);

    // ---- 抽屉：所有日程安排 ----
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [schedules, setSchedules] = useState<Schedule[]>([]);
    const drawerAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
    const overlayAnim = useRef(new Animated.Value(0)).current;
    const drawerAnimatingRef = useRef(false);

    useEffect(() => {
        if (!showSchedulesDrawer) {
            return;
        }
        const load = async () => {
            try {
                const client = NetworkManager.getClient(serverUrl);
                const data = await client.doFetch(
                    '/plugins/com.mattermost.fact-extractor/api/schedules',
                    {method: 'get'},
                );
                const list = data?.result || data || [];
                setSchedules(Array.isArray(list) ? list : []);
            } catch {
                setSchedules([]);
            }
        };
        load();
    }, [serverUrl, showSchedulesDrawer]);

    // 注意：JS driver（native driver 在重渲染时可能重置 transform）
    const openDrawer = useCallback(() => {
        if (drawerAnimatingRef.current) {
            return;
        }
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        setDrawerOpen(true);
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: 0, duration: 250, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 1, duration: 250, useNativeDriver: false}),
        ]).start(() => {
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim]);

    const closeDrawer = useCallback(() => {
        if (drawerAnimatingRef.current) {
            return;
        }
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: -DRAWER_WIDTH, duration: 200, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 0, duration: 200, useNativeDriver: false}),
        ]).start(() => {
            setDrawerOpen(false);
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim]);

    const handleSchedulePress = useCallback(() => {
        closeDrawer();
        goToScreen(Screens.WORKSPACE_SCHEDULES, intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'}));
    }, [closeDrawer, intl]);

    // ---- 自绘 Header：返回键 + 标题（sche_bot 再加三横线日程抽屉） ----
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
            {showSchedulesDrawer && (
                <TouchableOpacity
                    style={style.headerBtn}
                    onPress={() => (drawerOpen ? closeDrawer() : openDrawer())}
                >
                    <CompassIcon
                        name='menu'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            )}
            <Text
                style={style.headerTitle}
                numberOfLines={1}
            >
                {pageTitle}
            </Text>
        </View>
    );

    const renderSchedule = ({item}: {item: Schedule}) => (
        <TouchableOpacity
            style={style.drawerItem}
            onPress={() => handleSchedulePress()}
        >
            <Text
                style={style.drawerItemName}
                numberOfLines={1}
            >{item.name}</Text>
            {item.next_run ? (
                <Text style={style.drawerItemTime}>
                    {String(item.next_run).replace('T', ' ').slice(0, 16)}
                </Text>
            ) : null}
        </TouchableOpacity>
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

            {showSchedulesDrawer && drawerOpen && (
                <TouchableWithoutFeedback onPress={closeDrawer}>
                    <Animated.View style={[style.overlay, {opacity: overlayAnim}]}/>
                </TouchableWithoutFeedback>
            )}

            {showSchedulesDrawer && (
                <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
                    <SafeAreaView
                        edges={['bottom']}
                        style={style.drawerContent}
                    >
                        <Text style={style.drawerTitle}>
                            {intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'})}
                        </Text>
                        <FlatList
                            data={schedules}
                            keyExtractor={(item) => item.id}
                            renderItem={renderSchedule}
                            ListEmptyComponent={
                                <Text style={style.drawerEmpty}>
                                    {intl.formatMessage({id: 'home.empty.schedules', defaultMessage: '暂无日程安排'})}
                                </Text>
                            }
                        />
                    </SafeAreaView>
                </Animated.View>
            )}

            <View style={style.contentArea}>
                <ExtraKeyboardProvider>
                    <View style={style.channelContent}>
                        <View style={{flex: 1}}>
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
