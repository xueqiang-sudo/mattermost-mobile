// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {FlatList, StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import NetworkManager from '@managers/network_manager';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import type {Post} from '../../home/apps/smart_notebook/smart_notebook_api';

type NoteEntry = {
    noteId: string;
    preview: string;
    postCount: number;
    updatedAt: number;
};

type Props = {
    channelId: string;
    selectedNoteId: string | null;
    isNewNote: boolean;
    pendingNoteId: string | null;
    onSelectNote: (noteId: string | null) => void;
    onNewNote: () => void;
    onDeleteNote: (noteId: string) => void;
    onNotesChange?: (hasNotes: boolean) => void;
};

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

    if (timestamp >= today) {
        return `${hh}:${mi}`;
    }
    if (timestamp >= yesterday) {
        return `${intl.formatMessage({id: 'notebook.yesterday', defaultMessage: '昨天'})} ${hh}:${mi}`;
    }
    if (d.getFullYear() === now.getFullYear()) {
        return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mi}`;
    }
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hh}:${mi}`;
}

// ---- Component ----

const NotebookHeader = ({channelId, selectedNoteId, isNewNote, pendingNoteId, onSelectNote, onNewNote, onDeleteNote, onNotesChange}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [posts, setPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(true);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    // Fetch channel posts
    const loadPosts = useCallback(async () => {
        if (!channelId) return;
        setLoading(true);
        try {
            const client = NetworkManager.getClient(serverUrl);
            const result = await client.getPosts(channelId, 0, 200);
            const allPosts: Post[] = [];
            if (result?.posts) {
                for (const id of result.order || []) {
                    const p = result.posts[id];
                    if (p && !p.delete_at && !isSystemPost(p as Post)) {
                        allPosts.push(p as Post);
                    }
                }
            }
            setPosts(allPosts);
        } catch {
            // silently handle
        } finally {
            setLoading(false);
        }
    }, [serverUrl, channelId]);

    useEffect(() => {
        loadPosts();
    }, [loadPosts]);

    // Build note entries from posts
    const notes = useMemo(() => {
        const noteMap = new Map<string, NoteEntry>();
        for (const post of posts) {
            const noteId = (post.props?.notebook_note_id as string) || post.id;
            const msg = post.message || '';

            if (noteMap.has(noteId)) {
                const entry = noteMap.get(noteId)!;
                entry.postCount++;
                if (post.create_at > entry.updatedAt) {
                    entry.updatedAt = post.create_at;
                }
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
        return Array.from(noteMap.values())
            .filter((e) => !(isNewNote && pendingNoteId && pendingNoteId === e.noteId))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }, [posts, intl, isNewNote, pendingNoteId]);

    // Report hasNotes to parent
    useEffect(() => {
        onNotesChange?.(notes.length > 0);
    }, [notes.length, onNotesChange]);

    const handleDelete = useCallback(async (note: NoteEntry) => {
        setDeletingId(note.noteId);
        try {
            const client = NetworkManager.getClient(serverUrl);
            // Delete all posts for this note
            const notePosts = posts.filter((p) => {
                const nid = (p.props?.notebook_note_id as string) || p.id;
                return nid === note.noteId;
            });
            for (const p of notePosts) {
                try { await client.deletePost(p.id); } catch { /* ignore */ }
            }
            onDeleteNote(note.noteId);
            setPosts((prev) => prev.filter((p) => {
                const nid = (p.props?.notebook_note_id as string) || p.id;
                return nid !== note.noteId;
            }));
        } catch {
            // silently handle
        } finally {
            setDeletingId(null);
        }
    }, [serverUrl, posts, onDeleteNote]);

    const renderNote = useCallback(({item}: {item: NoteEntry}) => {
        const isSelected = selectedNoteId === item.noteId;
        const isDeleting = deletingId === item.noteId;

        return (
            <TouchableOpacity
                style={[style.noteItem, isSelected && style.noteItemSelected]}
                onPress={() => onSelectNote(isSelected ? null : item.noteId)}
                onLongPress={() => handleDelete(item)}
                activeOpacity={0.7}
            >
                <View style={style.noteItemLeft}>
                    <Text style={[style.noteDate, isSelected && style.noteDateSelected]}>
                        {formatNoteDate(item.updatedAt, intl)}
                    </Text>
                    <Text
                        style={[style.notePreview, isSelected && style.notePreviewSelected]}
                        numberOfLines={1}
                    >
                        {item.preview}
                    </Text>
                </View>
                <Text style={[style.noteCount, isSelected && style.noteCountSelected]}>
                    {isDeleting ? '...' : item.postCount}
                </Text>
            </TouchableOpacity>
        );
    }, [style, selectedNoteId, deletingId, onSelectNote, handleDelete, intl, theme]);

    const keyExtractor = useCallback((item: NoteEntry) => item.noteId, []);

    const hasVisibleNotes = isNewNote || notes.length > 0;

    return (
        <View style={style.container}>
            {/* New note button */}
            <TouchableOpacity
                style={style.newNoteBtn}
                onPress={onNewNote}
                activeOpacity={0.7}
            >
                <Text style={style.newNoteBtnText}>
                    {intl.formatMessage({id: 'notebook.new_note', defaultMessage: '+ 新建笔记'})}
                </Text>
            </TouchableOpacity>

            {/* Note list */}
            {loading ? (
                <Text style={style.loadingText}>
                    {intl.formatMessage({id: 'notebook.loading', defaultMessage: '加载中...'})}
                </Text>
            ) : !hasVisibleNotes ? (
                <View style={style.emptyContainer}>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'notebook.empty', defaultMessage: '暂无笔记，点击上方新建'})}
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={notes}
                    keyExtractor={keyExtractor}
                    renderItem={renderNote}
                    horizontal={true}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={style.noteListContent}
                    ListHeaderComponent={isNewNote ? (
                        <View style={style.newNotePill}>
                            <Text style={style.newNotePillText}>
                                {intl.formatMessage({id: 'notebook.empty_note', defaultMessage: '(空笔记)'})}
                            </Text>
                        </View>
                    ) : null}
                />
            )}
        </View>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
        paddingVertical: 6,
    },
    newNoteBtn: {
        alignSelf: 'flex-start',
        marginLeft: 12,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        borderRadius: 14,
        marginBottom: 4,
    },
    newNoteBtnText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
    },
    newNotePill: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginRight: 8,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        minWidth: 100,
        alignItems: 'center',
        justifyContent: 'center',
    },
    newNotePillText: {
        ...typography('Body', 75, 'Regular'),
        color: theme.buttonBg,
    },
    noteListContent: {
        paddingHorizontal: 12,
    },
    noteItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginRight: 8,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        minWidth: 120,
        maxWidth: 200,
    },
    noteItemSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.15),
        borderWidth: 1,
        borderColor: theme.buttonBg,
    },
    noteItemLeft: {
        flex: 1,
    },
    noteDate: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
    },
    noteDateSelected: {
        color: theme.buttonBg,
    },
    notePreview: {
        ...typography('Body', 75, 'Regular'),
        color: theme.centerChannelColor,
        marginTop: 1,
    },
    notePreviewSelected: {
        color: theme.buttonBg,
    },
    noteCount: {
        ...typography('Body', 50, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        marginLeft: 6,
        minWidth: 18,
        textAlign: 'center',
    },
    noteCountSelected: {
        color: theme.buttonBg,
    },
    emptyContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    emptyText: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.5),
    },
    loadingText: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
}));

export default NotebookHeader;