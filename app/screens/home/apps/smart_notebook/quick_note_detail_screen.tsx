// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Quick Note Detail Screen
// 随手记编辑页：标题 + 内容，使用标准 Posts API + props.quick_note 标记

import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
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
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createQuickNote,
    editQuickNote,
} from './smart_notebook_api';

type Props = {
    postId: string;
    channelId: string;
    title?: string;
    content?: string;
};

const QuickNoteDetailScreen = ({postId, channelId, title: initialTitle, content: initialContent}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();
    const style = getStyleSheet(theme);

    const isNew = postId === 'new';

    // State
    const [title, setTitle] = useState(initialTitle || '');
    const [content, setContent] = useState(initialContent || '');
    const [saving, setSaving] = useState(false);

    // ---- Save ----
    const handleSave = useCallback(async () => {
        if (!title.trim()) {
            Alert.alert(
                intl.formatMessage({id: 'quick_note.empty_title', defaultMessage: '标题不能为空'}),
            );
            return;
        }

        setSaving(true);
        try {
            let success: boolean;
            if (isNew) {
                const post = await createQuickNote(serverUrl, channelId, title.trim(), content.trim());
                success = post !== null;
            } else {
                const post = await editQuickNote(serverUrl, postId, title.trim(), content.trim());
                success = post !== null;
            }

            if (success) {
                navigation.goBack();
            } else {
                Alert.alert(
                    intl.formatMessage({id: 'quick_note.save_failed', defaultMessage: '保存失败'}),
                );
            }
        } catch (err) {
            Alert.alert(
                intl.formatMessage({id: 'quick_note.save_failed', defaultMessage: '保存失败'}),
            );
        } finally {
            setSaving(false);
        }
    }, [serverUrl, channelId, postId, title, content, isNew, intl, navigation]);

    // ---- Header save button ----
    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <Text
                    style={[style.saveBtn, saving && style.saveBtnDisabled]}
                    onPress={saving ? undefined : handleSave}
                    suppressHighlighting={true}
                >
                    {intl.formatMessage({id: 'quick_note.save', defaultMessage: '保存'})}
                </Text>
            ),
        });
    }, [navigation, style.saveBtn, style.saveBtnDisabled, saving, handleSave, intl]);

    return (
        <SafeAreaView style={[style.container, {backgroundColor: theme.centerChannelBg}]} edges={[]}>
            {/* Form */}
            <KeyboardAvoidingView
                style={style.formContainer}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
            >
                <View style={style.formContent}>
                    {/* Title field */}
                    <Text style={style.label}>
                        {intl.formatMessage({id: 'quick_note.title_label', defaultMessage: '标题'})}
                    </Text>
                    <TextInput
                        style={style.titleInput}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({
                            id: 'quick_note.title_placeholder',
                            defaultMessage: '输入标题...',
                        })}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        autoFocus={isNew}
                        autoCapitalize='sentences'
                        autoCorrect={true}
                    />

                    {/* Content field */}
                    <Text style={style.label}>
                        {intl.formatMessage({id: 'quick_note.content_label', defaultMessage: '内容'})}
                    </Text>
                    <TextInput
                        style={style.contentInput}
                        value={content}
                        onChangeText={setContent}
                        placeholder={intl.formatMessage({
                            id: 'quick_note.content_placeholder',
                            defaultMessage: '输入内容...',
                        })}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        multiline={true}
                        textAlignVertical='top'
                        autoCapitalize='sentences'
                        autoCorrect={true}
                    />
                </View>
            </KeyboardAvoidingView>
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
    formContainer: {
        flex: 1,
    },
    formContent: {
        flex: 1,
        padding: 16,
    },
    label: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.6),
        marginBottom: 6,
    },
    titleInput: {
        height: 44,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        ...typography('Body', 200),
        color: theme.centerChannelColor,
        marginBottom: 20,
    },
    contentInput: {
        flex: 1,
        minHeight: 200,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        padding: 12,
        ...typography('Body', 200),
        color: theme.centerChannelColor,
        lineHeight: 24,
    },
}));

export default QuickNoteDetailScreen;