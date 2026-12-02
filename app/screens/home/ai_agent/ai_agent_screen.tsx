// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// AI Agent Screen — 豆包风格 AI 助手主页面
// [普通会话] botgm_ 频道对话 | [笔记会话] sn_ 频道笔记本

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

import {openDirectChannelWithBot} from '@screens/channel/ai_actions/ai_api';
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
    getChannelPosts,
    getOrCreateSmartNotebookChannel,
    selectNote,
    type Post,
} from '../apps/smart_notebook/smart_notebook_api';

// ---- Types ----

type NoteEntry = {
    noteId: string;
    preview: string;
    postCount: number;
    updatedAt: number;
};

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

    // Segment: 0 = 普通会话, 1 = 笔记会话
    const [segment, setSegment] = useState<0 | 1>(0);

    // Bot channel
    const [botChannelId, setBotChannelId] = useState<string>('');
    const [botLoading, setBotLoading] = useState(true);

    // Notebook channel & state
    const [snChannelId, setSnChannelId] = useState<string>('');
    const [notebookLoading, setNotebookLoading] = useState(true);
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

    // Container height for PostDraft
    const [containerHeight, setContainerHeight] = useState(0);

    // ---- Init: user, bot channel, sn channel ----
    useEffect(() => {
        const init = async () => {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const uid = await getCurrentUserId(database);
            setUserId(uid);

            // Get bot channel
            try {
                const teamId = await getCurrentTeamId(database);
                const client = NetworkManager.getClient(serverUrl);
                const users = await client.getProfilesInTeam(teamId, 0, 200);
                const bots = (users || []).filter((u: any) => u.is_bot && !u.delete_at);
                if (bots.length > 0) {
                    const result = await openDirectChannelWithBot(serverUrl, bots[0].id, teamId);
                    if (result.data?.id) {
                        setBotChannelId(result.data.id);
                    }
                }
            } catch { /* ignore */ }
            setBotLoading(false);

            // Get/create sn channel
            try {
                const sn = await getOrCreateSmartNotebookChannel(
                    serverUrl,
                    intl.formatMessage({id: 'smart_notebook.channel_display_name', defaultMessage: '智能笔记'}),
                );
                if (sn?.id) setSnChannelId(sn.id);
            } catch { /* ignore */ }
            setNotebookLoading(false);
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

            // Auto-select first note in notebook mode
            if (segment === 1 && !selectedNoteId && !isNewNote && hasNotes) {
                setSelectedNoteId(entries[0].noteId);
            }
        } catch { /* ignore */ }
    }, [serverUrl, snChannelId, segment, selectedNoteId, isNewNote, intl]);

    useEffect(() => {
        if (snChannelId) loadNotes();
    }, [snChannelId]);

    // Reload notes when switching to notebook segment
    useEffect(() => {
        if (segment === 1 && snChannelId) loadNotes();
    }, [segment]);

    // ---- Notebook: select / new / delete note ----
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

    const handleNewNote = useCallback(() => {
        const newId = `new_${Date.now()}`;
        setIsNewNote(true);
        setSelectedNoteId(null);
        pendingNoteIdRef.current = newId;
        callSelectNote(newId);
        setHasNotebookNotes(true);
        setDrawerOpen(false);
        loadNotes(); // trigger note polling
    }, [callSelectNote, loadNotes]);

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

    // ---- Render: suggestions (普通会话 welcome state) ----
    const suggestionKeys = ['ai_agent.suggestion_1', 'ai_agent.suggestion_2', 'ai_agent.suggestion_3'];
    const suggestionIcons = ['📝', '📊', '📅'];

    const renderWelcome = () => (
        <View style={style.welcomeContainer}>
            <View style={style.avatarWrap}>
                <CompassIcon name='robot-happy' size={48} color={theme.buttonBg}/>
            </View>
            <Text style={style.welcomeTitle}>
                {intl.formatMessage({id: 'ai_agent.welcome', defaultMessage: '你好，我是 AI 助手'})}
            </Text>
            <Text style={style.welcomeSubtitle}>
                {intl.formatMessage({id: 'ai_agent.welcome_sub', defaultMessage: '有什么可以帮助你的吗？'})}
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

    // ---- Render: notebook empty ----
    const renderNotebookEmpty = () => (
        <View style={style.welcomeContainer}>
            <View style={style.avatarWrap}>
                <CompassIcon name='book-open-variant' size={48} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
            </View>
            <Text style={style.welcomeTitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes', defaultMessage: '还没有笔记'})}
            </Text>
            <Text style={style.welcomeSubtitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes_hint', defaultMessage: '点击左上角新建你的第一条笔记'})}
            </Text>
        </View>
    );

    // ---- Render: notebook selected ----
    const currentNote = useMemo(() => {
        if (!selectedNoteId) return null;
        return notes.find((n) => n.noteId === selectedNoteId) || null;
    }, [selectedNoteId, notes]);

    // ---- Render: sidebar drawer ----
    const renderDrawer = () => {
        if (segment === 0) {
            // 普通会话 drawer: 日程 / 待办
            return (
                <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
                    <SafeAreaView style={style.drawerContent}>
                        <Text style={style.drawerTitle}>{intl.formatMessage({id: 'ai_agent.drawer_title', defaultMessage: 'AI助手'})}</Text>
                        <TouchableOpacity style={style.drawerItem} onPress={() => { closeDrawer(); goToScreen(Screens.WORKSPACE_SCHEDULES, intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'}), {}); }}>
                            <Text style={style.drawerItemText}>{'📅 ' + intl.formatMessage({id: 'ai_agent.schedules', defaultMessage: '日程安排'})}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={style.drawerItem} onPress={() => { closeDrawer(); goToScreen(Screens.WORKSPACE_TODOS, intl.formatMessage({id: 'ai_agent.todos', defaultMessage: '待办事项'}), {}); }}>
                            <Text style={style.drawerItemText}>{'✅ ' + intl.formatMessage({id: 'ai_agent.todos', defaultMessage: '待办事项'})}</Text>
                        </TouchableOpacity>
                    </SafeAreaView>
                </Animated.View>
            );
        }

        // 笔记会话 drawer: 新建笔记 + 笔记列表 + 智能笔记入口
        return (
            <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
                <SafeAreaView style={style.drawerContent}>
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
                    <View style={style.drawerDivider}/>
                    <TouchableOpacity style={style.drawerItem} onPress={() => { closeDrawer(); goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {}); }}>
                        <Text style={style.drawerItemText}>{'📊 ' + intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'})}</Text>
                    </TouchableOpacity>
                </SafeAreaView>
            </Animated.View>
        );
    };

    // ---- Effective channel ID for current segment ----
    const effectiveChannelId = segment === 0 ? botChannelId : snChannelId;
    const showContent = segment === 0 ? !botLoading && botChannelId : !notebookLoading && snChannelId;
    const loading = segment === 0 ? botLoading : notebookLoading;

    if (loading) {
        return (
            <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]}>
                <View style={style.loadingContainer}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            style={[style.container, {backgroundColor: theme.centerChannelBg}]}
        >
            {/* Drawer overlay */}
            {drawerOpen && (
                <TouchableWithoutFeedback onPress={closeDrawer}>
                    <Animated.View style={[style.overlay, {opacity: overlayAnim}]}/>
                </TouchableWithoutFeedback>
            )}

            {/* Drawer */}
            {renderDrawer()}

            {/* Top navigation */}
            <View style={style.topNav}>
                <TouchableOpacity style={style.navBtn} onPress={openDrawer}>
                    <CompassIcon name='menu' size={24} color={theme.centerChannelColor}/>
                </TouchableOpacity>

                {/* Segment control */}
                <View style={style.segmentControl}>
                    <TouchableOpacity
                        style={[style.segmentBtn, segment === 0 && style.segmentBtnActive]}
                        onPress={() => setSegment(0)}
                    >
                        <Text style={[style.segmentText, segment === 0 && style.segmentTextActive]}>
                            {intl.formatMessage({id: 'ai_agent.normal_chat', defaultMessage: '普通会话'})}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[style.segmentBtn, segment === 1 && style.segmentBtnActive]}
                        onPress={() => setSegment(1)}
                    >
                        <Text style={[style.segmentText, segment === 1 && style.segmentTextActive]}>
                            {intl.formatMessage({id: 'ai_agent.note_chat', defaultMessage: '笔记会话'})}
                        </Text>
                    </TouchableOpacity>
                </View>

                <TouchableOpacity style={style.navBtn}>
                    <CompassIcon name='dots-horizontal' size={24} color={theme.centerChannelColor}/>
                </TouchableOpacity>
            </View>

            {/* Content area */}
            <View style={style.contentArea}>
                {segment === 0 ? (
                    botChannelId ? (
                        <View style={style.channelContent}>
                            <View style={{flex: 1}}>
                                <ChannelPostList
                                    channelId={botChannelId}
                                    nativeID={botChannelId}
                                />
                            </View>
                            <ExtraKeyboardProvider>
                                <PostDraft
                                    channelId={botChannelId}
                                    containerHeight={containerHeight}
                                    isChannelScreen={true}
                                    canShowPostPriority={false}
                                    location={Screens.CHANNEL}
                                />
                            </ExtraKeyboardProvider>
                        </View>
                    ) : renderWelcome()
                ) : (
                    // 笔记会话
                    snChannelId ? (
                        <View style={style.channelContent}>
                            {/* Note title bar */}
                            {selectedNoteId && currentNote && (
                                <View style={style.noteTitleBar}>
                                    <Text style={style.noteTitleText} numberOfLines={1}>{currentNote.preview || '笔记'}</Text>
                                    <Text style={style.noteTitleMeta}>
                                        {intl.formatMessage({id: 'ai_agent.note_meta', defaultMessage: '{count}条消息'}, {count: currentNote.postCount}) + ' · ' + formatNoteDate(currentNote.updatedAt, intl)}
                                    </Text>
                                </View>
                            )}
                            <View style={{flex: 1}}>
                                <ChannelPostList
                                    channelId={snChannelId}
                                    nativeID={snChannelId}
                                    selectedNoteId={selectedNoteId}
                                    isNewNote={isNewNote && !selectedNoteId}
                                />
                            </View>
                            {(selectedNoteId || isNewNote) ? (
                                <ExtraKeyboardProvider>
                                    <PostDraft
                                        channelId={snChannelId}
                                        containerHeight={containerHeight}
                                        isChannelScreen={true}
                                        canShowPostPriority={false}
                                        location={Screens.CHANNEL}
                                    />
                                </ExtraKeyboardProvider>
                            ) : null}
                        </View>
                    ) : (
                        !hasNotebookNotes ? renderNotebookEmpty() : null
                    )
                )}
            </View>
        </SafeAreaView>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        flex: 1,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },

    // Top nav
    topNav: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 4,
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    navBtn: {
        padding: 8,
    },
    segmentControl: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 20,
        padding: 2,
    },
    segmentBtn: {
        paddingHorizontal: 16,
        paddingVertical: 6,
        borderRadius: 18,
    },
    segmentBtnActive: {
        backgroundColor: theme.buttonBg,
    },
    segmentText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
    segmentTextActive: {
        color: theme.buttonColor,
    },

    // Welcome area
    welcomeContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    avatarWrap: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    welcomeTitle: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    welcomeSubtitle: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginBottom: 24,
    },
    suggestionCard: {
        width: '100%',
        paddingVertical: 14,
        paddingHorizontal: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        marginBottom: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    suggestionText: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },

    // Channel content
    contentArea: {
        flex: 1,
    },
    channelContent: {
        flex: 1,
    },

    // Note title bar
    noteTitleBar: {
        paddingHorizontal: 16,
        paddingVertical: 10,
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
    drawerContent: {
        flex: 1,
        paddingHorizontal: 16,
        paddingTop: 16,
    },
    drawerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 16,
    },
    drawerItem: {
        paddingVertical: 12,
    },
    drawerItemText: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    drawerNewNote: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        borderRadius: 10,
        gap: 8,
        marginBottom: 8,
    },
    drawerNewNoteText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    drawerDivider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.1),
        marginVertical: 8,
    },
    drawerNoteItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 8,
        marginBottom: 2,
    },
    drawerNoteItemSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    drawerNoteDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
    },
    drawerNotePreview: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        marginTop: 2,
    },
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
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)',
        zIndex: 15,
    },
}));

export default AIAgentScreen;