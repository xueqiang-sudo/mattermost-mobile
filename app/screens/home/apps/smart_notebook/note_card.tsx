// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记本笔记卡片（对齐 webapp note_card：当日视图与搜索结果模式共用）：
// 头像/作者/时刻 + 正文（可选关键词高亮）+ 附件 chips（点击文件预览）。

import React, {useCallback, useMemo} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {buildFileUrl} from '@actions/remote/file';
import CompassIcon from '@components/compass_icon';
import ContactAvatar from '@components/contact_avatar';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {showMediaViewer} from '@utils/gallery';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import type {Post} from './smart_notebook_api';

type Props = {
    post: Post;
    profile?: UserProfile | null;

    /** 搜索结果模式：关键词高亮 */
    highlight?: string;
};

const NoteCard = ({post, profile, highlight}: Props) => {
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const files = useMemo(() => (post.metadata?.files || []) as FileInfo[], [post.metadata?.files]);

    const displayName = profile?.nickname || profile?.username || '';

    const time = useMemo(() => {
        const d = new Date(post.create_at);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }, [post.create_at]);

    const openFile = useCallback((file: FileInfo) => {
        try {
            const uri = file.localPath || file.uri || (file.id ? buildFileUrl(serverUrl, file.id) : '');
            if (uri) {
                showMediaViewer({...file, uri} as FileInfo, serverUrl);
            }
        } catch {
            // 预览失败忽略
        }
    }, [serverUrl]);

    return (
        <View style={style.card}>
            <View style={style.avatarRow}>
                <ContactAvatar
                    employee={profile || undefined}
                    size={28}
                />
                <Text
                    style={style.author}
                    numberOfLines={1}
                >
                    {displayName}
                </Text>
                <Text style={style.time}>
                    {time}
                </Text>
            </View>
            {Boolean(post.message) && (
                <Text style={style.message}>
                    {renderHighlighted(post.message, highlight, style.highlight)}
                </Text>
            )}
            {files.length > 0 && (
                <View style={style.fileRow}>
                    {files.map((file, idx) => (
                        <TouchableOpacity
                            key={file.id || idx}
                            style={style.fileChip}
                            onPress={() => openFile(file)}
                        >
                            <CompassIcon
                                name={fileIconName(file)}
                                size={16}
                                color={changeOpacity(theme.centerChannelColor, 0.64)}
                            />
                            <Text
                                style={style.fileName}
                                numberOfLines={1}
                            >
                                {file.name}
                            </Text>
                            {Boolean(file.size) && (
                                <Text style={style.fileSize}>
                                    {formatFileSize(Number(file.size))}
                                </Text>
                            )}
                        </TouchableOpacity>
                    ))}
                </View>
            )}
        </View>
    );
};

/** 关键词高亮渲染（大小写不敏感子串切分，对齐 webapp renderHighlighted） */
function renderHighlighted(message: string, term: string | undefined, highlightStyle: any): React.ReactNode[] {
    if (!term) {
        return [message];
    }
    const lowerMsg = message.toLowerCase();
    const lowerTerm = term.toLowerCase();
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    let key = 0;
    while (cursor < message.length) {
        const idx = lowerMsg.indexOf(lowerTerm, cursor);
        if (idx < 0) {
            parts.push(<Text key={key++}>{message.slice(cursor)}</Text>);
            break;
        }
        if (idx > cursor) {
            parts.push(<Text key={key++}>{message.slice(cursor, idx)}</Text>);
        }
        parts.push(
            <Text
                key={key++}
                style={highlightStyle}
            >
                {message.slice(idx, idx + term.length)}
            </Text>,
        );
        cursor = idx + term.length;
    }
    return parts;
}

/** 文件图标（按扩展名粗分，对齐 webapp fileIconClass） */
function fileIconName(file: FileInfo): string {
    const name = (file.name || '').toLowerCase();
    const ext = name.slice(name.lastIndexOf('.') + 1);
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) {
        return 'file-image-outline';
    }
    if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) {
        return 'file-video-outline';
    }
    if (['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(ext)) {
        return 'file-audio-outline';
    }
    return 'file-text-outline';
}

export function formatFileSize(size: number): string {
    if (size >= 1048576) {
        return `${(size / 1048576).toFixed(1)}M`;
    }
    if (size >= 1024) {
        return `${(size / 1024).toFixed(0)}K`;
    }
    return `${size}B`;
}

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    card: {
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.1),
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.02),
        padding: 12,
        marginBottom: 8,
    },
    avatarRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
    },
    author: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    time: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    message: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    highlight: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.2),
        color: theme.buttonBg,
        fontWeight: '600',
    },
    fileRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 8,
    },
    fileChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 6,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        paddingHorizontal: 8,
        paddingVertical: 5,
    },
    fileName: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        maxWidth: 160,
    },
    fileSize: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
}));

export default NoteCard;
