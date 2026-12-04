// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

// 智能笔记聊天界面 — 从 AI助手平移到应用 Tab
// 功能: ChannelPostList + PostDraft + 抽屉笔记列表 + 笔记过滤

import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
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

import {useNavigation} from '@react-navigation/native';

import {fetchPosts} from '@actions/remote/post';
import CompassIcon from '@components/compass_icon';
import PostDraft from '@components/post_draft';
import {ExtraKeyboardProvider} from '@context/extra_keyboard';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ChannelPostList from '../../../channel/channel_post_list';
import {
    deletePost,
    getChannelPosts,
    getOrCreateSmartNotebookChannel,
    selectNote,
    type Post,
} from './smart_notebook_api';

// ---- Types ----

type NoteEntry = {
    noteId: string;
    preview: string;
    postCount: number;
    updatedAt: number;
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

type Props = {

    /** RNN 推送（无底部导航栏）场景：返回键用 popTopScreen 弹出 RNN 页；
        应用 Tab 内（AppsStack）不传，用 navigation.goBack */
    popOnBack?: boolean;
};

const SmartNotebookChatScreen = ({popOnBack}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);

    // Notebook state
    const [snChannelId, setSnChannelId] = useState('');
    const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
    const [isNewNote, setIsNewNote] = useState(false);
    const [hasNotebookNotes, setHasNotebookNotes] = useState(false);
    const pendingNoteIdRef = useRef<string | null>(null);
    const [notes, setNotes] = useState<NoteEntry[]>([]);
    const [userId, setUserId] = useState('');
    const [initLoading, setInitLoading] = useState(true);

    // Drawer
    const [drawerOpen, setDrawerOpen] = useState(false);
    const drawerAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
    const overlayAnim = useRef(new Animated.Value(0)).current;
    const drawerAnimatingRef = useRef(false);

    // ---- Init ----
    useEffect(() => {
        const init = async () => {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const uid = await getCurrentUserId(database);
            setUserId(uid);

            const teamId = await getCurrentTeamId(database);
            if (!teamId) { setInitLoading(false); return; }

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

    // ---- Load notes ----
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

            if (!selectedNoteId && !isNewNote && hasNotes) {
                setSelectedNoteId(entries[0].noteId);
            }
        } catch { /* ignore */ }
    }, [serverUrl, snChannelId, selectedNoteId, isNewNote, intl]);

    useEffect(() => {
        if (snChannelId) {
            loadNotes();
            fetchPosts(serverUrl, snChannelId).catch(() => {});
        }
    }, [snChannelId]);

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
        closeDrawer();
    }, [callSelectNote, closeDrawer]);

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
        closeDrawer();
        loadNotes();
    }, [callSelectNote, loadNotes, closeDrawer]);

    // ---- Drawer animation ----
    // 注意：必须用 JS driver（useNativeDriver: false）。native driver 下每次
    // drawerOpen 状态切换触发的重渲染会把原生 transform 重置回 translateX=0
    // （抽屉视觉上弹回/卡住），而 JS 侧动画值仍是关闭位置，造成脱同步。
    const openDrawer = useCallback(() => {
        debugLog('DRAWER', 'openDrawer called, animating=' + drawerAnimatingRef.current + ' drawerOpen=' + drawerOpen);
        if (drawerAnimatingRef.current) return;
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        setDrawerOpen(true);
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: 0, duration: 250, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 1, duration: 250, useNativeDriver: false}),
        ]).start(() => {
            debugLog('DRAWER', 'open animation done');
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim, drawerOpen]);

    const closeDrawer = useCallback(() => {
        debugLog('DRAWER', 'closeDrawer called, animating=' + drawerAnimatingRef.current + ' drawerOpen=' + drawerOpen);
        if (drawerAnimatingRef.current) return;
        drawerAnimatingRef.current = true;
        drawerAnim.stopAnimation();
        overlayAnim.stopAnimation();
        Animated.parallel([
            Animated.timing(drawerAnim, {toValue: -DRAWER_WIDTH, duration: 200, useNativeDriver: false}),
            Animated.timing(overlayAnim, {toValue: 0, duration: 200, useNativeDriver: false}),
        ]).start(() => {
            debugLog('DRAWER', 'close animation done, setting drawerOpen=false');
            setDrawerOpen(false);
            drawerAnimatingRef.current = false;
        });
    }, [drawerAnim, overlayAnim, drawerOpen]);

    // ---- 发送时带上 notebook_note_id ----
    // 服务端插件会根据 selectNote 给落库帖子加 notebook_note_id；客户端在 pending post
    // 上提前注入同样的值，让乐观渲染的消息立即通过 ChannelPostList 的笔记过滤（实时显示）。
    const notePostProps = useMemo(() => {
        const noteId = selectedNoteId || (isNewNote ? pendingNoteIdRef.current : null);
        return noteId ? {notebook_note_id: noteId} : undefined;
    }, [selectedNoteId, isNewNote]);

    // ---- Header config ----
    useLayoutEffect(() => {
        navigation.setOptions({
            headerLeft: () => (
                <View style={{flexDirection: 'row', alignItems: 'center'}}>
                    <TouchableOpacity style={{paddingRight: 12}} onPress={() => (popOnBack ? popTopScreen() : navigation.goBack())}>
                        <CompassIcon name='arrow-left' size={24} color={theme.centerChannelColor}/>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => {
                        debugLog('DRAWER', 'header menu button press, drawerOpen=' + drawerOpen);
                        drawerOpen ? closeDrawer() : openDrawer();
                    }}>
                        <CompassIcon name='menu' size={24} color={theme.centerChannelColor}/>
                    </TouchableOpacity>
                </View>
            ),
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingRight: 8}}
                    onPress={() => goToScreen(Screens.APPS_SMART_NOTEBOOK, intl.formatMessage({id: 'ai_agent.smart_notebook', defaultMessage: '主题列表'}), {})}
                >
                    <CompassIcon name='dots-horizontal' size={24} color={theme.centerChannelColor}/>
                </TouchableOpacity>
            ),
        });
    }, [navigation, theme, intl, openDrawer, closeDrawer, drawerOpen, popOnBack]);

    // ---- Render: drawer ----
    const renderDrawer = () => (
        <Animated.View style={[style.drawer, {transform: [{translateX: drawerAnim}]}]}>
            <SafeAreaView edges={['bottom']} style={style.drawerContent}>
                <TouchableWithoutFeedback onPress={() => {
                    debugLog('DRAWER', 'drawer blank area press');
                    closeDrawer();
                }}>
                    <View style={{flex: 1, paddingHorizontal: 16, paddingTop: 16}}>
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

    // ---- Render: notebook empty ----
    const renderNotebookEmpty = () => (
        <View style={style.welcomeContainer}>
            <View style={style.avatarWrap}>
                <CompassIcon name='notebook-outline' size={48} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
            </View>
            <Text style={style.welcomeTitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes', defaultMessage: '还没有笔记'})}
            </Text>
            <Text style={style.welcomeSubtitle}>
                {intl.formatMessage({id: 'ai_agent.no_notes_hint', defaultMessage: '点击左上角新建你的第一条笔记'})}
            </Text>
        </View>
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
                    debugLog('DRAWER', 'overlay (chat area) press');
                    closeDrawer();
                }}>
                    <Animated.View style={[style.overlay, {opacity: overlayAnim}]}/>
                </TouchableWithoutFeedback>
            )}

            {renderDrawer()}

            {/* Content */}
            <View style={style.contentArea}>
                {snChannelId ? (
                    <ExtraKeyboardProvider>
                        <View style={style.channelContent}>
                            <View style={{flex: 1}}>
                                <ChannelPostList
                                    channelId={snChannelId}
                                    nativeID={snChannelId}
                                    selectedNoteId={selectedNoteId}
                                    isNewNote={isNewNote && !selectedNoteId}
                                    hideWelcomePosts={true}
                                />
                            </View>
                            {(selectedNoteId || isNewNote) ? (
                                <PostDraft
                                    channelId={snChannelId}
                                    isChannelScreen={true}
                                    canShowPostPriority={false}
                                    location={Screens.CHANNEL}
                                    postProps={notePostProps}
                                />
                            ) : null}
                        </View>
                    </ExtraKeyboardProvider>
                ) : (!hasNotebookNotes ? renderNotebookEmpty() : null)}
            </View>
        </SafeAreaView>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {flex: 1},
    loadingContainer: {flex: 1, alignItems: 'center', justifyContent: 'center'},

    // Content
    contentArea: {flex: 1},
    channelContent: {flex: 1},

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
    welcomeSubtitle: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginBottom: 24,
    },

    // Drawer
    drawer: {
        position: 'absolute', top: 0, left: 0, bottom: 0,
        width: DRAWER_WIDTH, backgroundColor: theme.centerChannelBg,
        zIndex: 20, elevation: 20,
        shadowColor: '#000', shadowOffset: {width: 2, height: 0},
        shadowOpacity: 0.3, shadowRadius: 10,
    },
    drawerContent: {flex: 1, paddingHorizontal: 16, paddingTop: 0},
    drawerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor, marginBottom: 16,
    },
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

export default SmartNotebookChatScreen;