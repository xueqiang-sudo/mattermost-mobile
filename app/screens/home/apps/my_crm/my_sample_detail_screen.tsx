// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 打样单详情：档案 + 状态推进 + 转订单 + 跟进记录 + 编辑/删除
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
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
    deleteCrmSample,
    fetchCrmSamples,
    updateCrmSample,
    type CrmSample,
    type CrmSampleNote,
    type CrmSampleStatus,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmSampleDetail: {sampleId: string};
};

/** 状态推进链（需重打回到打样中，客户确认后转订单） */
const STATUS_FLOW: Record<CrmSampleStatus, {next?: CrmSampleStatus; labelId: string; defaultLabel: string; color: string}> = {
    pending: {next: 'quoted', labelId: 'my_samples.status_pending', defaultLabel: 'Pending', color: '#F59E0B'},
    quoted: {next: 'sampling', labelId: 'my_samples.status_quoted', defaultLabel: 'Quoted', color: '#03A9F4'},
    sampling: {next: 'shipped', labelId: 'my_samples.status_sampling', defaultLabel: 'Sampling', color: '#2196F3'},
    shipped: {next: 'confirmed', labelId: 'my_samples.status_shipped', defaultLabel: 'Shipped', color: '#9C27B0'},
    confirmed: {labelId: 'my_samples.status_confirmed', defaultLabel: 'Confirmed', color: '#4CAF50'},
    rework: {next: 'sampling', labelId: 'my_samples.status_rework', defaultLabel: 'Rework', color: '#F44336'},
    cancelled: {labelId: 'my_samples.status_cancelled', defaultLabel: 'Cancelled', color: '#9E9E9E'},
};

const NEXT_LABEL: Partial<Record<CrmSampleStatus, {id: string; defaultMessage: string}>> = {
    pending: {id: 'my_samples.advance_quoted', defaultMessage: 'Complete Quote → Sampling'},
    quoted: {id: 'my_samples.advance_sampling', defaultMessage: 'Start Sampling'},
    sampling: {id: 'my_samples.advance_shipped', defaultMessage: 'Sampling Done → Ship'},
    shipped: {id: 'my_samples.advance_confirmed', defaultMessage: 'Customer Confirmed'},
    rework: {id: 'my_samples.advance_rework', defaultMessage: 'Restart Sampling'},
};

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
        marginBottom: 4,
    },
    name: {
        ...typography('Heading', 400, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    statusBadge: {
        borderRadius: 4,
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    statusText: {
        ...typography('Body', 75, 'SemiBold'),
        color: '#FFFFFF',
    },
    contactLink: {
        ...typography('Body', 100, 'Regular'),
        color: theme.buttonBg,
        marginBottom: 16,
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
    advanceBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginTop: 12,
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    advanceBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    toOrderBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginTop: 12,
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity('#4CAF50', 0.12),
    },
    toOrderBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: '#4CAF50',
    },
    sectionTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginTop: 20,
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

const MySampleDetailScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmSampleDetail'>>();

    const {sampleId} = route.params;

    const [sample, setSample] = useState<CrmSample | null>(null);
    const [notes, setNotes] = useState<CrmSampleNote[]>([]);
    const [loading, setLoading] = useState(true);
    const [noteText, setNoteText] = useState('');
    const [advancing, setAdvancing] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({title: sample?.title || ''});
    }, [navigation, sample?.title]);

    const load = useCallback(async () => {
        try {
            const all = await fetchCrmSamples(serverUrl);
            const found = all.find((s) => s.id === sampleId) || null;
            const noteList: CrmSampleNote[] = [];
            setSample(found);
            setNotes(noteList);
        } catch {
            setSample(null);
        } finally {
            setLoading(false);
        }
    }, [sampleId, serverUrl]);

    useFocusEffect(
        useCallback(() => {
            setLoading(true);
            load();
        }, [load]),
    );

    const handleEdit = useCallback(() => {
        if (!sample) {
            return;
        }
        navigation.navigate(Screens.MY_CRM_SAMPLE_FORM, {mode: 'edit', sample});
    }, [navigation, sample]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleEdit}
                    testID='my_samples.edit_button'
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
        if (!sample) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_samples.delete_title', defaultMessage: '删除打样单'}),
            intl.formatMessage({id: 'my_samples.delete_message', defaultMessage: '确定删除「{title}」？跟进记录一并删除。'}, {title: sample.title}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_samples.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmSample(serverUrl, sampleId);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_samples.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [intl, navigation, sample, sampleId, serverUrl]);

    /** 一键推进到下一阶段（服务端全量校验：联系人/标题等原样回传） */
    const handleAdvance = useCallback(async () => {
        if (!sample || advancing) {
            return;
        }
        const next = STATUS_FLOW[sample.status]?.next;
        if (!next) {
            return;
        }
        setAdvancing(true);
        const result = await updateCrmSample(serverUrl, sample.id, {
            contact_id: sample.contact_id,
            title: sample.title,
            status: next,
            quantity: sample.quantity,
            amount: sample.amount,
            expected_date: sample.expected_date,
            remark: sample.remark,
        });
        setAdvancing(false);
        if (result.ok && result.data) {
            setSample(result.data);
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_samples.advance_failed', defaultMessage: '状态更新失败'}),
            );
        }
    }, [advancing, intl, sample, serverUrl]);

    /** 客户确认后转订单：带入客户 + 品名 */
    const handleToOrder = useCallback(() => {
        if (!sample) {
            return;
        }
        navigation.navigate(Screens.MY_CRM_ORDER_FORM, {
            mode: 'create',
            contactId: sample.contact_id,
            contactName: sample.contact_name,
            presetTitle: sample.title,
            presetRemark: sample.remark,
        });
    }, [navigation, sample]);

    const handleAddNote = useCallback(async () => {
        Alert.alert(intl.formatMessage({id: 'my_crm.notes_coming', defaultMessage: '跟进记录即将上线'}));
    }, [intl]);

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

    if (!sample) {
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
                        {intl.formatMessage({id: 'my_samples.not_found', defaultMessage: '打样单不存在或已被删除'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.advanceBtn}
                        onPress={() => navigation.goBack()}
                    >
                        <Text style={styles.advanceBtnText}>
                            {intl.formatMessage({id: 'my_samples.back', defaultMessage: '返回'})}
                        </Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

    const flow = STATUS_FLOW[sample.status] || STATUS_FLOW.pending;
    const nextLabel = NEXT_LABEL[sample.status];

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
                    <Text style={styles.name}>{sample.title}</Text>
                    <View style={[styles.statusBadge, {backgroundColor: flow.color}]}>
                        <Text style={styles.statusText}>{intl.formatMessage({id: flow.labelId, defaultMessage: flow.defaultLabel})}</Text>
                    </View>
                    <TouchableOpacity
                        style={{padding: 8, marginLeft: 4}}
                        onPress={handleDelete}
                        testID='my_samples.delete_button'
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={22}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>

                <TouchableOpacity
                    onPress={() => navigation.navigate(Screens.MY_CRM_CONTACT_DETAIL, {
                        contactId: sample.contact_id,
                        type: 'customer' as never,
                    })}
                    style={styles.contactLink}
                >
                    <Text
                        style={styles.contactLink}
                        numberOfLines={1}
                    >
                        {`${intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: 'Customer'})} · ${sample.contact_name}`}
                    </Text>
                </TouchableOpacity>

                {Boolean(sample.quantity) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_samples.field.quantity', defaultMessage: '样品数量'})}
                        </Text>
                        <Text style={styles.fieldValue}>{sample.quantity}</Text>
                    </View>
                )}
                {Boolean(sample.amount) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_samples.field.amount', defaultMessage: '样品费'})}
                        </Text>
                        <Text style={styles.fieldValue}>{'¥'}{sample.amount.toLocaleString('zh-CN', {maximumFractionDigits: 2})}</Text>
                    </View>
                )}
                {Boolean(sample.expected_date) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_samples.field.expected_date', defaultMessage: '交样日期'})}
                        </Text>
                        <Text style={styles.fieldValue}>{sample.expected_date}</Text>
                    </View>
                )}
                {Boolean(sample.remark) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_samples.field.remark', defaultMessage: '备注'})}
                        </Text>
                        <Text style={styles.fieldValue}>{sample.remark}</Text>
                    </View>
                )}

                {nextLabel && (
                    <TouchableOpacity
                        style={styles.advanceBtn}
                        onPress={handleAdvance}
                        disabled={advancing}
                        testID='my_samples.advance_button'
                    >
                        <CompassIcon
                            name='arrow-right-circle-outline'
                            size={20}
                            color={theme.buttonBg}
                        />
                        <Text style={styles.advanceBtnText}>{intl.formatMessage(nextLabel)}</Text>
                    </TouchableOpacity>
                )}

                {sample.status === 'confirmed' && (
                    <TouchableOpacity
                        style={styles.toOrderBtn}
                        onPress={handleToOrder}
                        testID='my_samples.to_order_button'
                    >
                        <CompassIcon
                            name='file-text-outline'
                            size={20}
                            color='#4CAF50'
                        />
                        <Text style={styles.toOrderBtnText}>
                            {intl.formatMessage({id: 'my_samples.to_order', defaultMessage: '转为正式订单'})}
                        </Text>
                    </TouchableOpacity>
                )}

                <Text style={styles.sectionTitle}>
                    {intl.formatMessage({id: 'my_samples.notes', defaultMessage: '打样跟进'})}
                </Text>
                <View style={styles.noteInputRow}>
                    <TextInput
                        style={styles.noteInput}
                        value={noteText}
                        onChangeText={setNoteText}
                        placeholder={intl.formatMessage({id: 'my_samples.note_placeholder', defaultMessage: '记一条（报价了 / 寄样了 / 客户反馈…）'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        testID='my_samples.note_input'
                    />
                    <TouchableOpacity
                        style={styles.noteSendBtn}
                        onPress={handleAddNote}
                        disabled={!noteText.trim()}
                        testID='my_samples.note_send'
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
                        {intl.formatMessage({id: 'my_samples.notes_empty', defaultMessage: '暂无跟进记录'})}
                    </Text>
                ) : (
                    notes.map((note) => (
                        <View
                            key={note.id}
                            style={styles.noteItem}
                            testID={`my_samples.note.${note.id}`}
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

export default MySampleDetailScreen;
