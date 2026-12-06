// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, DeviceEventEmitter, Keyboard, ScrollView, Switch, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {Events} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';

import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {createAnnouncement, updateAnnouncement} from './announcement_api';
import type {Announcement, AnnouncementFormData} from './types';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {
    route: {params: {mode: 'create' | 'edit'; announcement?: Announcement}};
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    submitButton: {
        backgroundColor: theme.buttonBg,
        borderRadius: 10,
        paddingVertical: 14,
        alignItems: 'center',
        marginTop: 8,
    },
    submitButtonText: {
        color: theme.buttonColor,
        ...typography('Body', 200, 'SemiBold'),
    },
    submitButtonDisabled: {
        opacity: 0.5,
    },
    content: {
        flex: 1,
        padding: 16,
    },
    fieldGroup: {
        marginBottom: 20,
    },
    label: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    required: {
        color: theme.errorTextColor,
    },
    input: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: theme.centerChannelColor,
        ...typography('Body', 200, 'Regular'),
    },
    textArea: {
        minHeight: 150,
        textAlignVertical: 'top',
    },
    priorityOptions: {
        flexDirection: 'row',
        gap: 12,
    },
    priorityOption: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 8,
        borderWidth: 2,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
    },
    priorityOptionSelected: {
        borderColor: theme.buttonBg,
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
    },
    priorityDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        marginRight: 6,
    },
    priorityLabel: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 12,
    },
    toggleLabel: {
        ...typography('Body', 200, 'Regular'),
        color: theme.centerChannelColor,
    },
}));

const PRIORITY_COLORS: Record<string, string> = {
    normal: '#6B7280',
    important: '#F59E0B',
    urgent: '#EF4444',
};

const AnnouncementFormScreen = ({route}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const {mode, announcement} = route.params;

    const isEdit = mode === 'edit';

    // 标题按模式动态设置（编辑公告 / 发布公告）
    useLayoutEffect(() => {
        navigation.setOptions({
            title: intl.formatMessage({
                id: isEdit ? 'announcement.edit' : 'announcement.publish',
                defaultMessage: isEdit ? '编辑公告' : '发布公告',
            }),
        });
    }, [navigation, intl, isEdit]);

    const [title, setTitle] = useState(announcement?.title || '');
    const [content, setContent] = useState(announcement?.content || '');
    const [priority, setPriority] = useState<'normal' | 'important' | 'urgent'>(announcement?.priority || 'normal');
    const [isPinned, setIsPinned] = useState(announcement?.is_pinned || false);
    const [submitting, setSubmitting] = useState(false);

    const isValid = title.trim() && content.trim();

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {return;}
        Keyboard.dismiss();
        setSubmitting(true);
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            if (!teamId) {
                Alert.alert(
                    intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                    intl.formatMessage({id: 'announcement.error.no_team', defaultMessage: '无法获取团队信息'}),
                );
                return;
            }
            const formData: AnnouncementFormData = {
                title: title.trim(),
                content: content.trim(),
                priority,
                is_pinned: isPinned,
            };
            if (isEdit && announcement) {
                await updateAnnouncement(serverUrl, teamId, announcement.id, formData);
            } else {
                await createAnnouncement(serverUrl, teamId, formData);
            }
            // 通知首页与公告列表刷新
            DeviceEventEmitter.emit(Events.ANNOUNCEMENTS_CHANGED);
            navigation.goBack();
        } catch (e: any) {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                e?.message || String(e),
            );
        } finally {
            setSubmitting(false);
        }
    }, [serverUrl, title, content, priority, isPinned, isValid, submitting, isEdit, announcement, intl, navigation]);

    const renderPriorityOption = (value: 'normal' | 'important' | 'urgent', label: string) => {
        const isSelected = priority === value;
        const color = PRIORITY_COLORS[value];
        return (
            <TouchableOpacity
                key={value}
                style={[styles.priorityOption, isSelected && styles.priorityOptionSelected]}
                onPress={() => setPriority(value)}
            >
                <View style={[styles.priorityDot, {backgroundColor: color}]}/>
                <Text style={styles.priorityLabel}>{label}</Text>
            </TouchableOpacity>
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
            <ScrollView style={styles.content} keyboardShouldPersistTaps='handled' showsVerticalScrollIndicator={false}>
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'announcement.form.title', defaultMessage: '标题'})}
                        <Text style={styles.required}> *</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({id: 'announcement.form.title_placeholder', defaultMessage: '请输入公告标题'})}
                        maxLength={100}
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'announcement.form.priority', defaultMessage: '优先级'})}
                    </Text>
                    <View style={styles.priorityOptions}>
                        {renderPriorityOption('normal', intl.formatMessage({id: 'announcement.priority.normal', defaultMessage: '普通'}))}
                        {renderPriorityOption('important', intl.formatMessage({id: 'announcement.priority.important', defaultMessage: '重要'}))}
                        {renderPriorityOption('urgent', intl.formatMessage({id: 'announcement.priority.urgent', defaultMessage: '紧急'}))}
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'announcement.form.content', defaultMessage: '正文'})}
                        <Text style={styles.required}> *</Text>
                    </Text>
                    <TextInput
                        style={[styles.input, styles.textArea]}
                        value={content}
                        onChangeText={setContent}
                        placeholder={intl.formatMessage({id: 'announcement.form.content_placeholder', defaultMessage: '请输入公告内容'})}
                        multiline={true}
                        textAlignVertical='top'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <View style={styles.toggleRow}>
                        <Text style={styles.toggleLabel}>
                            {intl.formatMessage({id: 'announcement.form.pin', defaultMessage: '置顶此公告'})}
                        </Text>
                        <Switch
                            value={isPinned}
                            onValueChange={setIsPinned}
                            trackColor={{false: changeOpacity(theme.centerChannelColor, 0.16), true: theme.buttonBg}}
                        />
                    </View>
                </View>

                <TouchableOpacity
                    style={[styles.submitButton, (!isValid || submitting) && styles.submitButtonDisabled]}
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                >
                    <Text style={styles.submitButtonText}>
                        {submitting ? '...' : intl.formatMessage({id: 'announcement.submit', defaultMessage: '发布'})}
                    </Text>
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    );
};

export default AnnouncementFormScreen;
