// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Smart Note Detail Screen
// 对齐 webapp：简单的 Markdown 编辑器，使用标准 Posts API

import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useNavigation} from '@react-navigation/native';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    getPost,
    createPost,
    editPost,
    type Post,
} from './smart_notebook_api';

type Props = {
    postId: string;
    channelId: string;
    postTitle: string;
};

// ---- Helpers ----

function formatPostDate(timestamp: number, intl: {formatMessage: (desc: {id: string; defaultMessage: string}) => string}): string {
    const d = new Date(timestamp);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterday = today - 86400000;
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');

    if (timestamp >= today) {
        return `${intl.formatMessage({id: 'smart_notebook.date.today', defaultMessage: '今天'})} ${hh}:${mi}`;
    }
    if (timestamp >= yesterday) {
        return `${intl.formatMessage({id: 'smart_notebook.date.yesterday', defaultMessage: '昨天'})} ${hh}:${mi}`;
    }
    const mm = d.getMonth() + 1;
    const dd = d.getDate();
    if (d.getFullYear() === now.getFullYear()) {
        return `${mm}/${dd} ${hh}:${mi}`;
    }
    return `${d.getFullYear()}/${mm}/${dd} ${hh}:${mi}`;
}

// ---- Component ----

const SmartNoteDetailScreen = ({postId, channelId, postTitle}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);
    const isNew = postId === 'new';

    // State
    const [content, setContent] = useState('');
    const [loading, setLoading] = useState(!isNew);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [post, setPost] = useState<Post | null>(null);

    // ---- Load post ----
    useEffect(() => {
        if (isNew) return;

        const loadPost = async () => {
            setLoading(true);
            try {
                const p = await getPost(serverUrl, postId);
                if (p) {
                    setPost(p);
                    setContent(p.message);
                }
            } catch (err) {
                // silently handle error
            } finally {
                setLoading(false);
            }
        };
        loadPost();
    }, [serverUrl, postId, isNew]);

    // ---- Save ----
    const handleSave = useCallback(async () => {
        if (!content.trim()) {
            Alert.alert(
                intl.formatMessage({id: 'smart_notebook.empty_title', defaultMessage: '内容不能为空'}),
            );
            return;
        }

        setSaving(true);
        try {
            if (isNew) {
                const newPost = await createPost(serverUrl, channelId, content.trim());
                if (newPost) {
                    setDirty(false);
                    navigation.goBack();
                } else {
                    Alert.alert(
                        intl.formatMessage({id: 'smart_notebook.save_failed', defaultMessage: '保存失败'}),
                    );
                }
            } else {
                const updated = await editPost(serverUrl, postId, content.trim());
                if (updated) {
                    setDirty(false);
                    navigation.goBack();
                } else {
                    Alert.alert(
                        intl.formatMessage({id: 'smart_notebook.save_failed', defaultMessage: '保存失败'}),
                    );
                }
            }
        } catch (err) {
            Alert.alert(
                intl.formatMessage({id: 'smart_notebook.save_failed', defaultMessage: '保存失败'}),
            );
        } finally {
            setSaving(false);
        }
    }, [serverUrl, channelId, postId, content, isNew, intl, navigation]);

    // ---- Header save button ----
    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <Text
                    style={[style.saveBtn, saving && style.saveBtnDisabled]}
                    onPress={saving ? undefined : handleSave}
                    suppressHighlighting={true}
                >
                    {intl.formatMessage({id: 'smart_notebook.save', defaultMessage: '保存'})}
                </Text>
            ),
        });
    }, [navigation, style.saveBtn, style.saveBtnDisabled, saving, handleSave, intl]);

    // ---- Content change ----
    const onContentChange = useCallback((text: string) => {
        setContent(text);
        setDirty(true);
    }, []);

    // ---- Render ----
    if (loading) {
        return (
            <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]} edges={[]}>
                <View style={style.loadingContainer}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]} edges={[]}>
            {/* Post time */}
            {!isNew && post && (
                <View style={style.timeContainer}>
                    <Text style={style.timeText}>
                        {formatPostDate(post.create_at, intl)}
                    </Text>
                </View>
            )}

            {/* Editor */}
            <KeyboardAvoidingView
                style={style.editorContainer}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
            >
                <ScrollView
                    style={style.scrollView}
                    contentContainerStyle={style.scrollContent}
                    keyboardShouldPersistTaps='handled'
                >
                    <TextInput
                        style={style.textInput}
                        value={content}
                        onChangeText={onContentChange}
                        placeholder={intl.formatMessage({
                            id: 'smart_notebook.editor_placeholder',
                            defaultMessage: '开始写笔记...（支持 Markdown 格式）',
                        })}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        multiline={true}
                        textAlignVertical='top'
                        autoCapitalize='sentences'
                        autoCorrect={true}
                    />
                </ScrollView>
            </KeyboardAvoidingView>

            {/* Markdown hint */}
            <View style={style.hintContainer}>
                <Text style={style.hintText}>
                    {intl.formatMessage({
                        id: 'smart_notebook.markdown_hint',
                        defaultMessage: '支持 Markdown：**粗体** *斜体* # 标题 - 列表 ```代码```',
                    })}
                </Text>
            </View>
        </SafeAreaView>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        flex: 1,
    },
    saveBtn: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
        paddingHorizontal: 8,
    },
    saveBtnDisabled: {
        opacity: 0.4,
    },
    timeContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    timeText: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
    editorContainer: {
        flex: 1,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        padding: 16,
    },
    textInput: {
        flex: 1,
        minHeight: 300,
        ...typography('Body', 200),
        color: theme.centerChannelColor,
        lineHeight: 24,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    hintContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.1),
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.02),
    },
    hintText: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
    },
}));

export default SmartNoteDetailScreen;