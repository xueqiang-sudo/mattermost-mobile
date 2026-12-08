// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 客户/供应商详情：档案 + 拨号 + 跟进记录 + 编辑/删除

import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    Linking,
    ScrollView,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    addCrmNote,
    deleteCrmContact,
    fetchCrmContacts,
    fetchCrmNotes,
    type CrmContact,
    type CrmContactType,
    type CrmNote,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmContactDetail: {contactId: string; type: CrmContactType};
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        padding: 16,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
    },
    name: {
        ...typography('Heading', 400, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    fieldRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
    },
    fieldLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        width: 72,
    },
    fieldValue: {
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    callBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginTop: 12,
        marginBottom: 24,
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    callBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    sectionTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    noteInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 10,
        marginBottom: 12,
    },
    noteInput: {
        flex: 1,
        paddingVertical: 10,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    noteSendBtn: {
        padding: 8,
    },
    noteItem: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 8,
        padding: 12,
        marginBottom: 8,
    },
    noteText: {
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
    },
    noteTime: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 4,
    },
    notesEmpty: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingVertical: 12,
    },
}));

/** 跟进记录时间：今天显示时分，更早显示月-日 */
function formatNoteTime(ts: number): string {
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (sameDay) {
        return hm;
    }
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hm}`;
}

const MyCrmContactDetailScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmContactDetail'>>();

    const {contactId, type} = route.params;

    const [contact, setContact] = useState<CrmContact | null>(null);
    const [notes, setNotes] = useState<CrmNote[]>([]);
    const [loading, setLoading] = useState(true);
    const [noteText, setNoteText] = useState('');
    const [savingNote, setSavingNote] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({title: contact?.name || ''});
    }, [navigation, contact?.name]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    // 个人数据量级小：拉全量后按 id 定位
                    const all = await fetchCrmContacts(serverUrl);
                    const found = all.find((c) => c.id === contactId) || null;
                    const noteList = found ? await fetchCrmNotes(serverUrl, contactId, found.type) : [];
                    if (mounted) {
                        setContact(found);
                        setNotes(noteList);
                    }
                } catch {
                    if (mounted) {
                        setContact(null);
                    }
                } finally {
                    if (mounted) {
                        setLoading(false);
                    }
                }
            };
            load();
            return () => {
                mounted = false;
            };
        }, [serverUrl, contactId]),
    );

    const handleEdit = useCallback(() => {
        if (!contact) {
            return;
        }
        navigation.navigate(Screens.MY_CRM_CONTACT_FORM, {mode: 'edit', type, contact});
    }, [contact, navigation, type]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleEdit}
                    testID='my_crm.edit_button'
                >
                    <CompassIcon
                        name='pencil-outline'
                        size={22}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, handleEdit, theme]);

    const handleDelete = useCallback(() => {
        if (!contact) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_crm.delete_title', defaultMessage: '删除{type}'}, {type: type === 'supplier' ? '供应商' : '客户'}),
            intl.formatMessage({id: 'my_crm.delete_message', defaultMessage: '确定删除「{name}」？跟进记录一并删除。'}, {name: contact.name}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_crm.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmContact(serverUrl, contact.type, contactId);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_crm.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [contact, contactId, intl, navigation, serverUrl, type]);

    const handleCall = useCallback(() => {
        if (contact?.phone) {
            Linking.openURL(`tel:${contact.phone}`).catch(() => {
                // 拨号失败（无电话功能设备等）忽略
            });
        }
    }, [contact?.phone]);

    const handleAddNote = useCallback(async () => {
        const text = noteText.trim();
        if (!text || savingNote || !contact) {
            return;
        }
        setSavingNote(true);
        const result = await addCrmNote(serverUrl, contactId, text, contact.type);
        if (result.ok && result.data) {
            setNotes((prev) => [result.data!, ...prev]);
            setNoteText('');
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_crm.note_failed', defaultMessage: '保存失败'}),
            );
        }
        setSavingNote(false);
    }, [contact, contactId, intl, noteText, savingNote, serverUrl]);

    if (loading) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={['bottom', 'left', 'right']}
            >
                <View style={styles.loadingContainer}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            </SafeAreaView>
        );
    }

    if (!contact) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={['bottom', 'left', 'right']}
            >
                <ScrollView
                    style={styles.container}
                    contentContainerStyle={styles.content}
                    showsVerticalScrollIndicator={false}
                >
                    <Text style={styles.notesEmpty}>
                        {intl.formatMessage({id: 'my_crm.not_found', defaultMessage: '记录不存在或已被删除'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.callBtn}
                        onPress={() => navigation.goBack()}
                    >
                        <Text style={styles.callBtnText}>
                            {intl.formatMessage({id: 'my_crm.back', defaultMessage: '返回'})}
                        </Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            style={styles.container}
            edges={['bottom', 'left', 'right']}
        >
            <ScrollView
                style={styles.container}
                contentContainerStyle={styles.content}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.nameRow}>
                    <Text style={styles.name}>{contact.name}</Text>
                    <TouchableOpacity
                        style={{padding: 8}}
                        onPress={handleDelete}
                        testID='my_crm.delete_button'
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={22}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>

                {Boolean(contact.contact_name) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.contact', defaultMessage: '联系人'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.contact_name}</Text>
                    </View>
                )}
                {Boolean(contact.phone) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.phone', defaultMessage: '电话'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.phone}</Text>
                    </View>
                )}
                {Boolean(contact.address) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.address', defaultMessage: '地址'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.address}</Text>
                    </View>
                )}
                {Boolean(contact.remark) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.remark', defaultMessage: '备注'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.remark}</Text>
                    </View>
                )}

                {Boolean(contact.phone) && (
                    <TouchableOpacity
                        style={styles.callBtn}
                        onPress={handleCall}
                        testID='my_crm.call_button'
                    >
                        <CompassIcon
                            name='phone-outline'
                            size={20}
                            color={theme.buttonBg}
                        />
                        <Text style={styles.callBtnText}>
                            {intl.formatMessage({id: 'my_crm.call', defaultMessage: '拨打电话'})}
                        </Text>
                    </TouchableOpacity>
                )}

                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: 'my_crm.notes', defaultMessage: '跟进记录'})}
                </Text>
                <View style={styles.noteInputRow}>
                    <TextInput
                        style={styles.noteInput}
                        value={noteText}
                        onChangeText={setNoteText}
                        placeholder={intl.formatMessage({id: 'my_crm.note_placeholder', defaultMessage: '记一条跟进（如：报了价格）'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        testID='my_crm.note_input'
                    />
                    <TouchableOpacity
                        style={styles.noteSendBtn}
                        onPress={handleAddNote}
                        disabled={!noteText.trim() || savingNote}
                        testID='my_crm.note_send'
                    >
                        <CompassIcon
                            name='send-outline'
                            size={22}
                            color={noteText.trim() ? theme.buttonBg : changeOpacity(theme.centerChannelColor, 0.3)}
                        />
                    </TouchableOpacity>
                </View>

                {notes.length === 0 ? (
                    <Text style={styles.notesEmpty}>
                        {intl.formatMessage({id: 'my_crm.notes_empty', defaultMessage: '暂无跟进记录'})}
                    </Text>
                ) : (
                    notes.map((note) => (
                        <View
                            key={note.id}
                            style={styles.noteItem}
                            testID={`my_crm.note.${note.id}`}
                        >
                            <Text style={styles.noteText}>{note.text}</Text>
                            <Text style={styles.noteTime}>{formatNoteTime(note.created_at)}</Text>
                        </View>
                    ))
                )}
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyCrmContactDetailScreen;
