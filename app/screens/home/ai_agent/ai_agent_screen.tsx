// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// AI Agent Screen — 豆包风格
// 动态 Tab: [我的助手] [智能笔记] [+ERP]

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Animated,
    Dimensions,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {makeBotGroupChannel} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../channel/channel_post_list';
import {
    deletePost,
    getChannelPosts,
    getOrCreateSmartNotebookChannel,
    selectNote,
    type Post,
} from '../apps/smart_notebook/smart_notebook_api';
import {checkErpSuppliers, getDashboardAccess, type DashboardAccess} from '../apps/api';

// ---- Types ----

type NoteEntry = {
    noteId: string;
    preview: string;
    postCount: number;
    updatedAt: number;
};

type TabKey = 'assistant' | 'notebook' | 'erp';

type Props = {
    rnnHomeComponentId?: string;
};

const SCREEN_WIDTH = Dimensions.get('window').width;
const DRAWER_WIDTH = SCREEN_WIDTH * 0.75;
const NOTE_PREVIEW_LENGTH = 15;

// ---- Helpers ----

function isSystemPost(post: Post): boolean {
    return (post.type && post.type.startsWith('system_')) || post.props?.welcome_post;
}

function formatNoteDate(timestamp: number, intl: ReturnType<typeof useIntl>): string {
    const d = new Date(timestamp);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterday = today - 86400000;
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');

    if (timestamp >= today) return `${hh}:${mi}`;
    if (timestamp >= yesterday) return intl.formatMessage({id: 'ai_agent.yesterday', defaultMessage: '昨天'}) + ` ${hh}:${mi}`;
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mi}`;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

// ---- Component ----

const AIAgentScreen = ({rnnHomeComponentId: _rnnHomeComponentId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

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

    // Notebook
    const [snChannelId, setSnChannelId] = useState('');
    const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
    const [isNewNote, setIsNewNote] = useState(false);
    const [hasNotebookNotes, setHasNotebookNotes] = useState(false);
    const pendingNoteIdRef = useRef<string | null>(null);
    const [notes, setNotes] = useState<NoteEntry[]>([]);
    const [userId, setUserId] = useState('');

    // Drawer
    const [drawerOpen, setDrawerOpen] = useState(false);
    const drawerAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
    const overlayAnim = useRef(new Animated.Value(0)).current;

    // ---- Init ----
    useEffect(() => {
        const init = async () => {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const uid = await getCurrentUserId(database);
            setUserId(uid);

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

            // Get/create sn channel
            try {
                const sn = await getOrCreateSmartNotebookChannel(
                    serverUrl,
                    intl.formatMessage({id: 'smart_notebook.channel_display_name', defaultMessage: '智能笔记'}),
                );
                if (sn?.id) setSnChannelId(sn.id);
            } catch { /* ignore */ }

            setInitLoading(false);
        };
        init();
    }, [serverUrl, intl]);

    // ---- Notebook: load notes ----
    const loadNotes = useCallback(async () => {
        if (!snChannelId) return;
        try {
            const posts = await getChannelPosts(serverUrl, snChannelId, 200);
            const noteMap = new Map<string, NoteEntry>();
            for (const post of posts) {
                if (post.delete_at || isSystemPost(post)) continue;
                const noteId = (post.props?.notebook_note_id as string) || post.id;
                const msg = post.message || '';
                if (noteMap.has(noteId)) {
                    const entry = noteMap.get(noteId)!;
                    entry.postCount++;
                    if (post.create_at > entry.updatedAt) entry.updatedAt = post.create_at;
                } else {
                    noteMap.set(noteId, {
                        noteId,
                        preview: msg.substring(0, NOTE_PREVIEW_LENGTH) ||
                            intl.formatMessage({id: 'notebook.empty_note', defaultMessage: '(空笔记)'}),
                        postCount: 1,
                        updatedAt: post.create_at,
                    });
                }
            }
            const entries = Array.from(noteMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
            setNotes(entries);
            const hasNotes = entries.length > 0;
            setHasNotebookNotes(hasNotes);

            if (activeTab === 'notebook' && !selectedNoteId && !isNewNote && hasNotes) {
                setSelectedNoteId(entries[0].noteId);
            }
        } catch { /* ignore */ }
    }, [serverUrl, snChannelId, activeTab, selectedNoteId, isNewNote, intl]);

    useEffect(() => {
        if (snChannelId) loadNotes();
    }, [snChannelId]);

    useEffect(() => {
        if (activeTab === 'notebook' && snChannelId) loadNotes();
    }, [activeTab]);

    // ---- Notebook: select / new ----
    const callSelectNote = useCallback((noteId: string | null) => {
        if (!userId) return;
        selectNote(serverUrl, noteId || '', userId).catch(() => {});
    }, [serverUrl, userId]);

    const handleSelectNote = useCallback((noteId: string | null) => {
        setSelectedNoteId(noteId);
        setIsNewNote(false);
        pendingNoteIdRef.current = null;
        callSelectNote(noteId);
        setDrawerOpen(false);
    }, [callSelectNote]);

    const handleDeleteNote = useCallback((note: NoteEntry) => {
        Alert.alert(
            intl.formatMessage({id: 'notebook.delete_title', defaultMessage: '删除笔记'}),
            intl.formatMessage({id: 'notebook.delete_message', defaultMessage: '确定删除这条笔记？笔记下的所有消息都会被删除。'}),
            [
                {text: intl.formatMessage({id: 'todo.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'todo.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const posts = await getChannelPosts(serverUrl, snChannelId, 200);
                            for (const post of posts) {
                                const nid = (post.props?.notebook_note_id as string) || post.id;
                                if (nid === note.noteId) {
                                    await deletePost(serverUrl, post.id).catch(() => {});
                                }
                            }
                            if (selectedNoteId === note.noteId) {
                                setSelectedNoteId(null);
                            }
                            loadNotes();
                        } catch { /* ignore */ }
                    },
                },
            ],
        );
    }, [serverUrl, snChannelId, selectedNoteId, loadNotes, intl]);

    // Delete note: delete all posts for this note_id
    const handleDeleteNote = useCallback((note: NoteEntry) => {
        Alert.alert(
            intl.formatMessage({id: 'notebook.delete_title', defaultMessage: '删除笔记'}),
            intl.formatMessage({id: 'notebook.delete_message', defaultMessage: '确定删除这条笔记？笔记下的所有消息都会被删除。'}),
            [
                {text: intl.formatMessage({id: 'todo.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'todo.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const posts = await getChannelPosts(serverUrl, snChannelId, 200);
                            for (const post of posts) {
                                const nid = (post.props?.notebook_note_id as string) || post.id;
                                if (nid === note.noteId) {
                                    await deletePost(serverUrl, post.id).catch(() => {});
                                }
                            }
                            if (selectedNoteId === note.noteId) {
                                setSelectedNoteId(null);
                            }
                            loadNotes();
                        } catch { /* ignore */ }
                    },
                },
            ],
        );
    }, [serverUrl, snChannelId, selectedNoteId, loadNotes, intl]);

    const handleNewNote = useCallback(() => {
        const newId = `new_${Date.now()}`;
        setIsNewNote(true);
        setSelectedNoteId(null);
        pendingNoteIdRef.current = newId;
        callSelectNote(newId);
        setHasNotebookNotes(true);
        setDrawerOpen(false);
        loadNotes();
    }, [callSelectNote, loadNotes]);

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
    const openDrawer = useCallback(() => {
        setDrawerOpen(true);
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: 0, duration: 250, useNativeDriver: true}),
            Animated.timing(overlayAnim, {toValue: 1, duration: 250, useNativeDriver: true}),
        ]).start();
    }, [drawerAnim, overlayAnim]);

    const closeDrawer = useCallback(() => {
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: -DRAWER_WIDTH, duration: 200, useNativeDriver: true}),
            Animated.timing(overlayAnim, {toValue: 0, duration: 200, useNativeDriver: true}),
        ]).start(() => setDrawerOpen(false));
    }, [drawerAnim, overlayAnim]);

    // ---- Tabs ----
    const tabs = useMemo(() => {
        const t: {key: TabKey; labelId: string; defaultMessage: string}[] = [
            {key: 'assistant', labelId: 'ai_agent.tab_assistant', defaultMessage: '我的助手'},
            {key: 'notebook', labelId: 'ai_agent.tab_notebook', defaultMessage: '智能笔记'},
        ];
        if (userType === 'erp_client' && erpBots.length > 0) {
            t.push({key: 'erp', labelId: 'ai_agent.tab_erp', defaultMessage: 'ERP'});
        }
        return t;
    }, [userType, erpBots]);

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
    const renderNotebookEmpty = () => (
        <View style={style.welcomeContainer}>
            <View style={style.avatarWrap}>
                <CompassIcon name='book-open-outline' size={48} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
            </View>
            <Text style={style.welcomeTitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes', defaultMessage: '还没有笔记'})}
            </Text>
            <Text style={style.welcomeSubtitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes_hint', defaultMessage: '点击左上角新建你的第一条笔记'})}
            </Text>
        </View>
    );

    // ---- Render: drawer ----
    const renderDrawer = () => {
        // 助手 tab: 日程安排 + 待办事项
        if (activeTab !== 'notebook') {
            return (
                <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
                    <SafeAreaView style={style.drawerContent}>
                        <Text style={style.drawerTitle}>{intl.formatMessage({id: 'ai_agent.drawer_title', defaultMessage: 'AI助手'})}</Text>
                        <TouchableOpacity style={style.drawerItem} onPress={() => { closeDrawer(); goToScreen(Screens.WORKSPACE_SCHEDULES, intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'}), {}); }}>
                            <Text style={style.drawerItemText}>{'📅 ' + intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'})}</Text>
                        </TouchableOpacity>
                                            </SafeAreaView>
                </Animated.View>
            );
        }

        // 智能笔记 tab: 新建笔记 + 笔记列表 + 智能笔记入口
        return (
            <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
                <SafeAreaView style={style.drawerContent}>
                        <TouchableWithoutFeedback onPress={closeDrawer}>
                            <View style={{flex: 1, paddingHorizontal: 16, paddingTop: 16}}>
                                <Text style={style.drawerTitle}>{intl.formatMessage({id: 'ai_agent.notes', defaultMessage: '笔记'})}</Text>
                                <TouchableOpacity style={style.drawerNewNote} onPress={handleNewNote}>
                                    <CompassIcon name='plus' size={16} color={theme.buttonBg}/>
                                    <Text style={style.drawerNewNoteText}>
                                        {intl.formatMessage({id: 'notebook.new_note', defaultMessage: '新建笔记'})}
                                    </Text>
                                </TouchableOpacity>
                                <View style={style.drawerDivider}/>
                                <FlatList
                                    data={notes}
                                    keyExtractor={(item) => item.noteId}
                                    renderItem={({item}) => (
                                        <TouchableOpacity
                                            style={[style.drawerNoteItem, selectedNoteId === item.noteId && style.drawerNoteItemSelected]}
                                            onPress={() => handleSelectNote(item.noteId)}
                                            onLongPress={() => handleDeleteNote(item)}
                                        >
                                            <View style={{flex: 1}}>
                                                <Text style={style.drawerNoteDate}>{formatNoteDate(item.updatedAt, intl)}</Text>
                                                <Text style={style.drawerNotePreview} numberOfLines={1}>{item.preview}</Text>
                                            </View>
                                            <Text style={style.drawerNoteCount}>{item.postCount}</Text>
                                        </TouchableOpacity>
                                    )}
                                    ListEmptyComponent={
                                        <Text style={style.drawerEmptyText}>
                                            {intl.formatMessage({id: 'notebook.empty', defaultMessage: '暂无笔记'})}
                                        </Text>
                                    }
                                />
                            </View>
                        </TouchableWithoutFeedback>
                        </SafeAreaView>
            </Animated.View>
        );
    };

    // ---- Effective channel ----
    const currentNote = useMemo(() => {
        if (!selectedNoteId) return null;
        return notes.find((n) => n.noteId === selectedNoteId) || null;
    }, [selectedNoteId, notes]);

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
        <SafeAreaView edges={['bottom', 'left', 'right']} style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
            {drawerOpen && (
                <TouchableWithoutFeedback onPress={closeDrawer}>
                    <Animated.View style={[style.overlay, {opacity: overlayAnim}]}/>
                </TouchableWithoutFeedback>
            )}

            {renderDrawer()}

            {/* Top navigation */}
            <View style={style.topNav}>
                <TouchableOpacity style={style.navBtn} onPress={openDrawer}>
                    <CompassIcon name='menu' size={24} color={theme.centerChannelColor}/>
                </TouchableOpacity>

                {/* Tab bar */}
                <View style={style.tabBar}>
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

                {/* ERP bot selector */}
                {activeTab === 'erp' && erpBots.length > 1 && (
                    <TouchableOpacity
                        style={style.erpSelector}
                        onPress={() => setShowErpDropdown(!showErpDropdown)}
                    >
                        <Text style={style.erpSelectorText} numberOfLines={1}>
                            {erpBots[selectedErpBotIndex]?.nickname || erpBots[selectedErpBotIndex]?.username || 'ERP'}
                        </Text>
                        <CompassIcon name='chevron-down' size={16} color={theme.centerChannelColor}/>
                    </TouchableOpacity>
                )}
                {activeTab !== 'erp' && (
                    <View style={style.navBtn}/>
                )}
                {activeTab === 'notebook' && (
                    <TouchableOpacity
                        style={style.navBtn}
                        onPress={() => goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {})}
                    >
                        <CompassIcon name='dots-horizontal' size={24} color={theme.centerChannelColor}/>
                    </TouchableOpacity>
                )}
            </View>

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

                {activeTab === 'notebook' && (
                    snChannelId ? (
                        <ExtraKeyboardProvider>
                            <View style={style.channelContent}>
                                <View style={{flex: 1}}>
                                    <ChannelPostList
                                        channelId={snChannelId}
                                        nativeID={snChannelId}
                                        selectedNoteId={selectedNoteId}
                                        isNewNote={isNewNote && !selectedNoteId}
                                    />
                                </View>
                                {(selectedNoteId || isNewNote) ? (
                                    <PostDraft
                                        channelId={snChannelId}
                                        isChannelScreen={true}
                                        canShowPostPriority={false}
                                        location={Screens.CHANNEL}
                                    />
                                ) : null}
                            </View>
                        </ExtraKeyboardProvider>
                    ) : (!hasNotebookNotes ? renderNotebookEmpty() : null)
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
        top: 50,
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
    welcomeSubtitle: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginBottom: 24,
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

    // Note title bar
    noteTitleBar: {
        paddingHorizontal: 16, paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.02),
    },
    noteTitleText: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    noteTitleMeta: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 2,
    },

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
    drawerNewNote: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 10, paddingHorizontal: 12,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        borderRadius: 10, gap: 8, marginBottom: 8,
    },
    drawerNewNoteText: {...typography('Body', 100, 'SemiBold'), color: theme.buttonBg},
    drawerDivider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.1),
        marginVertical: 8,
    },
    drawerNoteItem: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 10, paddingHorizontal: 10,
        borderRadius: 8, marginBottom: 2,
    },
    drawerNoteItemSelected: {backgroundColor: changeOpacity(theme.buttonBg, 0.1)},
    drawerNoteDate: {...typography('Body', 50), color: changeOpacity(theme.centerChannelColor, 0.5)},
    drawerNotePreview: {...typography('Body', 100), color: theme.centerChannelColor, marginTop: 2},
    drawerNoteCount: {
        ...typography('Body', 50, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        marginLeft: 8,
    },
    drawerEmptyText: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingVertical: 8,
    },

    // Overlay
    overlay: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 15,
    },
}));

export default AIAgentScreen;