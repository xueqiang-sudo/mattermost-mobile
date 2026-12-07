// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useNavigation} from '@react-navigation/native';
import React, {useCallback} from 'react';
import {useIntl} from 'react-intl';
import {Alert, DeviceEventEmitter, ScrollView, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {Events, Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';

import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {deleteAnnouncement} from './announcement_api';
import type {Announcement} from './types';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {
    route: {params: {announcement: Announcement; canWrite?: boolean}};
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    actions: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 8,
    },
    actionButton: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 8,
        alignItems: 'center',
    },
    editButton: {
        backgroundColor: theme.buttonBg,
    },
    deleteButton: {
        backgroundColor: changeOpacity(theme.errorTextColor, 0.12),
    },
    editButtonText: {
        color: theme.buttonColor,
        ...typography('Body', 100, 'SemiBold'),
    },
    deleteButtonText: {
        color: theme.errorTextColor,
        ...typography('Body', 100, 'SemiBold'),
    },
    content: {
        flex: 1,
        padding: 16,
    },
    title: {
        ...typography('Heading', 300, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    meta: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 20,
    },
    divider: {
        height: 1,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        marginBottom: 20,
    },
    body: {
        ...typography('Body', 200, 'Regular'),
        color: theme.centerChannelColor,
        lineHeight: 24,
    },
}));

function formatDateTime(ts: number): string {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const AnnouncementDetailScreen = ({route}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const {announcement, canWrite} = route.params;

    const handleEdit = useCallback(() => {
        navigation.navigate(Screens.ANNOUNCEMENT_FORM, {mode: 'edit', announcement});
    }, [navigation, announcement]);

    const handleDelete = useCallback(() => {
        Alert.alert(
            intl.formatMessage({id: 'announcement.delete_confirm_title', defaultMessage: '删除公告'}),
            intl.formatMessage({id: 'announcement.delete_confirm_message', defaultMessage: '确定删除此公告吗？'}),
            [
                {text: intl.formatMessage({id: 'cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                            const teamId = await getCurrentTeamId(database);
                            if (!teamId) {return;}
                            await deleteAnnouncement(serverUrl, teamId, announcement.id);
                            DeviceEventEmitter.emit(Events.ANNOUNCEMENTS_CHANGED);
                            navigation.goBack();
                        } catch (e: any) {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                e?.message || String(e),
                            );
                        }
                    },
                },
            ],
        );
    }, [serverUrl, intl, announcement.id, navigation]);

    return (
        <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
                <Text style={styles.title}>{announcement.title}</Text>
                <Text style={styles.meta}>
                    {announcement.author_name} · {formatDateTime(announcement.create_at)}
                </Text>
                <View style={styles.divider}/>
                <Text style={styles.body}>{announcement.content}</Text>
                {canWrite && (
                    <View style={styles.actions}>
                        <TouchableOpacity style={[styles.actionButton, styles.editButton]} onPress={handleEdit}>
                            <Text style={styles.editButtonText}>
                                {intl.formatMessage({id: 'announcement.edit', defaultMessage: '编辑'})}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.actionButton, styles.deleteButton]} onPress={handleDelete}>
                            <Text style={styles.deleteButtonText}>
                                {intl.formatMessage({id: 'announcement.delete', defaultMessage: '删除'})}
                            </Text>
                        </TouchableOpacity>
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
};

export default AnnouncementDetailScreen;
