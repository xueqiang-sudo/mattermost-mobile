// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 打样单 新增/编辑表单：客户选择 + 品名/数量/样品费/交样日期 + 阶段 + 备注
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmSample,
    fetchCrmContacts,
    updateCrmSample,
    type CrmContact,
    type CrmSample,
    type CrmSampleStatus,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmSampleForm: {mode: 'create' | 'edit'; sample?: CrmSample; contactId?: string; contactName?: string};
};

const SAMPLE_STATUS_KEYS: Array<{key: CrmSampleStatus; labelId: string; defaultLabel: string}> = [
    {key: 'pending', labelId: 'my_samples.status_pending', defaultLabel: 'Pending'},
    {key: 'quoted', labelId: 'my_samples.status_quoted', defaultLabel: 'Quoted'},
    {key: 'sampling', labelId: 'my_samples.status_sampling', defaultLabel: 'Sampling'},
    {key: 'shipped', labelId: 'my_samples.status_shipped', defaultLabel: 'Shipped'},
    {key: 'confirmed', labelId: 'my_samples.status_confirmed', defaultLabel: 'Confirmed'},
    {key: 'rework', labelId: 'my_samples.status_rework', defaultLabel: 'Rework'},
    {key: 'cancelled', labelId: 'my_samples.status_cancelled', defaultLabel: 'Cancelled'},
];

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    content: {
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
    row: {
        flexDirection: 'row',
        gap: 12,
    },
    rowItem: {
        flex: 1,
    },
    statusRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    statusChip: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    statusChipActive: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
    },
    statusChipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    statusChipTextActive: {
        color: theme.buttonBg,
    },
    submitButton: {
        backgroundColor: theme.buttonBg,
        borderRadius: 10,
        paddingVertical: 14,
        alignItems: 'center',
        marginTop: 8,
    },
    submitButtonDisabled: {
        opacity: 0.5,
    },
    submitButtonText: {
        color: theme.buttonColor,
        ...typography('Body', 200, 'SemiBold'),
    },
    pickerOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        paddingHorizontal: 24,
    },
    pickerCard: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        padding: 16,
        maxHeight: '70%',
    },
    pickerTitle: {
        ...typography('Heading', 300, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    pickerSearch: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        marginBottom: 10,
        ...typography('Body', 100, 'Regular'),
    },
    pickerItem: {
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    pickerItemName: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    pickerItemSub: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 2,
    },
}));

const MySampleFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmSampleForm'>>();

    const {mode, sample, contactId: presetContactId, contactName: presetContactName} = route.params;
    const isEdit = mode === 'edit';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
    const [pickerVisible, setPickerVisible] = useState(false);
    const [pickerSearch, setPickerSearch] = useState('');

    const [title, setTitle] = useState(sample?.title || '');
    const [status, setStatus] = useState<CrmSampleStatus>(sample?.status || 'pending');
    const [quantity, setQuantity] = useState(sample?.quantity ? String(sample.quantity) : '');
    const [amount, setAmount] = useState(sample?.amount ? String(sample.amount) : '');
    const [expectedDate, setExpectedDate] = useState(sample?.expected_date || '');
    const [remark, setRemark] = useState(sample?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_samples.edit_title', defaultMessage: '编辑打样单'}) :
                intl.formatMessage({id: 'my_samples.create_title', defaultMessage: '新建打样'}),
        });
    }, [navigation, intl, isEdit]);

    // 加载客户列表（打样挂在客户上）
    useLayoutEffect(() => {
        const load = async () => {
            try {
                const all = await fetchCrmContacts(serverUrl);
                const customers = all.filter((c) => c.type === 'customer');
                setContacts(customers);
                if (sample) {
                    // contact_id 优先；bot 入库的打样只有客户名（mm_customer），按名回选
                    setSelectedContact(customers.find((c) => c.id === sample.contact_id) ||
                        (sample.contact_name ? customers.find((c) => c.name === sample.contact_name) : undefined) || null);
                } else if (presetContactId) {
                    setSelectedContact(customers.find((c) => c.id === presetContactId) || null);
                }
            } catch {
                setContacts([]);
            }
        };
        load();
    }, [serverUrl, sample, presetContactId]);

    const isValid = Boolean(selectedContact) && title.trim().length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting || !selectedContact) {
            return;
        }
        setSubmitting(true);
        const formData = {
            contact_id: selectedContact.id,
            contact_name: selectedContact.name,
            title: title.trim(),
            status,
            quantity: parseFloat(quantity) || 0,
            amount: parseFloat(amount) || 0,
            expected_date: expectedDate.trim(),
            remark: remark.trim(),
        };
        const result = isEdit && sample ?
            await updateCrmSample(serverUrl, sample.id, formData) :
            await createCrmSample(serverUrl, formData);
        setSubmitting(false);
        if (result.ok) {
            navigation.goBack();
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'error', defaultMessage: '错误'}),
            result.error || intl.formatMessage({id: 'my_samples.save_failed', defaultMessage: '保存失败'}),
        );
    }, [amount, expectedDate, intl, isEdit, isValid, navigation, quantity, remark, sample, selectedContact, serverUrl, status, submitting, title]);

    const keyword = pickerSearch.trim().toLowerCase();
    const pickerList = useMemo(() => {
        if (!keyword) {
            return contacts;
        }
        return contacts.filter((c) => {
            const hay = `${c.name} ${c.contact_name || ''}`.toLowerCase();
            return hay.includes(keyword);
        });
    }, [contacts, keyword]);

    const renderPickerItem = useCallback((item: CrmContact) => (
        <TouchableOpacity
            style={styles.pickerItem}
            onPress={() => {
                setSelectedContact(item);
                setPickerVisible(false);
                setPickerSearch('');
            }}
        >
            <Text
                style={styles.pickerItemName}
                numberOfLines={1}
            >
                {item.name}
            </Text>
            <Text
                style={styles.pickerItemSub}
                numberOfLines={1}
            >
                {item.contact_name || ''}
            </Text>
        </TouchableOpacity>
    ), [styles]);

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
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.contact', defaultMessage: '客户'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.input}
                        onPress={() => setPickerVisible(true)}
                        testID='my_samples.form.contact'
                    >
                        <Text
                            style={[styles.input, {borderWidth: 0, paddingVertical: 0}]}
                            numberOfLines={1}
                        >
                            {selectedContact ?
                                selectedContact.name :
                                (presetContactName || intl.formatMessage({id: 'my_samples.pick_contact', defaultMessage: '选择客户…'}))}
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.title', defaultMessage: '品名/规格'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({id: 'my_samples.title_placeholder', defaultMessage: '如：POY 75D/36F 低弹'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={200}
                        testID='my_samples.form.title'
                    />
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_samples.field.quantity', defaultMessage: '样品数量'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={quantity}
                            onChangeText={setQuantity}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_samples.form.quantity'
                        />
                    </View>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_samples.field.amount', defaultMessage: '样品费'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={amount}
                            onChangeText={setAmount}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_samples.form.amount'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.expected_date', defaultMessage: '交样日期（YYYY-MM-DD，可选）'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={expectedDate}
                        onChangeText={setExpectedDate}
                        placeholder='2026-12-20'
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={10}
                        testID='my_samples.form.expected_date'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.status', defaultMessage: '阶段'})}
                    </Text>
                    <View style={styles.statusRow}>
                        {SAMPLE_STATUS_KEYS.map((s) => (
                            <TouchableOpacity
                                key={s.key}
                                style={[styles.statusChip, status === s.key && styles.statusChipActive]}
                                onPress={() => setStatus(s.key)}
                                testID={`my_samples.form.status.${s.key}`}
                            >
                                <Text style={[styles.statusChipText, status === s.key && styles.statusChipTextActive]}>{intl.formatMessage({id: s.labelId, defaultMessage: s.defaultLabel})}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.remark', defaultMessage: '备注'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={remark}
                        onChangeText={setRemark}
                        placeholder={intl.formatMessage({id: 'my_samples.remark_placeholder', defaultMessage: '客户要求、工艺说明等'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={500}
                        multiline={true}
                        testID='my_samples.form.remark'
                    />
                </View>

                <TouchableOpacity
                    style={[styles.submitButton, (!isValid || submitting) && styles.submitButtonDisabled]}
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    testID='my_samples.form.submit'
                >
                    <Text style={styles.submitButtonText}>
                        {submitting ? '...' : intl.formatMessage({id: 'my_samples.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>
            </ScrollView>

            {/* 客户选择弹层 */}
            <Modal
                visible={pickerVisible}
                transparent={true}
                animationType='fade'
                onRequestClose={() => setPickerVisible(false)}
            >
                <View style={styles.pickerOverlay}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>
                            {intl.formatMessage({id: 'my_samples.pick_contact_title', defaultMessage: '选择客户'})}
                        </Text>
                        <TextInput
                            style={styles.pickerSearch}
                            value={pickerSearch}
                            onChangeText={setPickerSearch}
                            placeholder={intl.formatMessage({id: 'my_samples.pick_search', defaultMessage: '搜索名称/联系人'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_samples.picker.search'
                        />
                        <ScrollView showsVerticalScrollIndicator={false}>
                            {pickerList.length === 0 ? (
                                <Text
                                    style={[styles.pickerItemSub, {paddingVertical: 16, textAlign: 'center'}]}
                                >
                                    {contacts.length === 0 ?
                                        intl.formatMessage({id: 'my_samples.pick_empty', defaultMessage: '还没有客户，先去首页「客户管理」添加'}) :
                                        intl.formatMessage({id: 'my_samples.pick_no_match', defaultMessage: '没有匹配的客户'})}
                                </Text>
                            ) : (
                                pickerList.map(renderPickerItem)
                            )}
                        </ScrollView>
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

export default MySampleFormScreen;
