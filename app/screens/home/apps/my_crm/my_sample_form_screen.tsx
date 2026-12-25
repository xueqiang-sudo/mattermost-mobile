// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 打样单 新增/编辑表单（对齐 webapp collab_samples_tab）：打样名称（唯一必填）+ 客户（自由文本，可选）
// + 状态两态（进行中/已完成）+ 数量/金额/预计交期（可选，日期选择器）+ 备注；保存在 header 右上角
import DateTimePicker, {type DateTimePickerEvent} from '@react-native-community/datetimepicker';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, Platform, ScrollView, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmSample,
    updateCrmSample,
    type CrmSample,
    type CrmSampleStatus,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmSampleForm: {mode: 'create' | 'edit'; sample?: CrmSample};
};

// 打样状态两态（对齐 webapp STATUS_OPTIONS：进行中/已完成；编辑 cancelled 单据归一为进行中）
const SAMPLE_STATUS_KEYS: Array<{key: CrmSampleStatus; labelId: string; defaultLabel: string}> = [
    {key: 'in_progress', labelId: 'my_samples.status_in_progress', defaultLabel: '进行中'},
    {key: 'completed', labelId: 'my_samples.status_completed', defaultLabel: '已完成'},
];

const pad2 = (n: number) => String(n).padStart(2, '0');

const toDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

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

    // 日期选择按钮（同订单表单）
    selectBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
    },
    selectText: {
        flex: 1,
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
    },
    selectPlaceholder: {
        flex: 1,
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
    },
    datePickerDone: {
        alignSelf: 'flex-end',
        paddingVertical: 6,
        paddingHorizontal: 12,
    },
    datePickerDoneText: {
        color: theme.buttonBg,
        ...typography('Body', 200, 'SemiBold'),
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
    headerSaveButton: {
        paddingHorizontal: 12,
        paddingVertical: 6,
    },
    headerSaveText: {
        color: theme.buttonBg,
        ...typography('Body', 200, 'SemiBold'),
    },
    headerSaveTextDisabled: {
        opacity: 0.5,
    },
}));

const MySampleFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmSampleForm'>>();

    const {mode, sample} = route.params;
    const isEdit = mode === 'edit';

    // 对齐 webapp collab_samples_tab：品名/客户均为自由文本，仅品名必填
    const [title, setTitle] = useState(sample?.title || '');
    const [contactName, setContactName] = useState(sample?.contact_name || '');

    // 状态两态；编辑 cancelled 单据归一为进行中（对齐 webapp startEdit）
    const [status, setStatus] = useState<CrmSampleStatus>(
        sample?.status === 'completed' ? sample.status : 'in_progress',
    );

    const [quantity, setQuantity] = useState(sample?.quantity ? String(sample.quantity) : '');
    const [amount, setAmount] = useState(sample?.amount ? String(sample.amount) : '');
    const [expectedDate, setExpectedDate] = useState(sample?.expected_date || '');
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [remark, setRemark] = useState(sample?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    const isValid = title.trim().length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            title: title.trim(),
            contact_name: contactName.trim(),
            status,
            quantity: Number(quantity) || 0,
            amount: Number(amount) || 0,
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
    }, [amount, contactName, expectedDate, intl, isEdit, isValid, navigation, quantity, remark, sample, title, serverUrl, status, submitting]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_samples.edit_title', defaultMessage: '编辑打样单'}) :
                intl.formatMessage({id: 'my_samples.create_title', defaultMessage: '新建打样'}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    style={styles.headerSaveButton}
                    testID='my_samples.form.submit'
                >
                    <Text
                        style={[styles.headerSaveText, (!isValid || submitting) && styles.headerSaveTextDisabled]}
                    >
                        {submitting ? '...' : intl.formatMessage({id: 'my_samples.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>
            ),
        });
    }, [navigation, intl, isEdit, handleSubmit, isValid, styles, submitting]);

    const handleDateChange = useCallback((_: DateTimePickerEvent, selected?: Date) => {
        if (selected) {
            setExpectedDate(toDateStr(selected));
        }
        if (Platform.OS === 'android') {
            setShowDatePicker(false);
        }
    }, []);

    return (
        <SafeAreaView
            style={styles.container}
            edges={['bottom', 'left', 'right']}
        >
            <ScrollView
                style={styles.container}
                contentContainerStyle={styles.content}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps='handled'
            >
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.title', defaultMessage: '打样名称'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({id: 'my_samples.title_placeholder', defaultMessage: '打样名称'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={200}
                        testID='my_samples.form.title'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.contact', defaultMessage: '客户'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={contactName}
                        onChangeText={setContactName}
                        placeholder={intl.formatMessage({id: 'my_samples.contact_placeholder', defaultMessage: '客户名称（可选）'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_samples.form.contact'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.status', defaultMessage: '状态'})}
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

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_samples.field.quantity', defaultMessage: '数量'})}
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
                            {intl.formatMessage({id: 'my_samples.field.amount', defaultMessage: '金额'})}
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
                        {intl.formatMessage({id: 'my_samples.field.expected_date', defaultMessage: '预计交期'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setShowDatePicker((v) => !v)}
                        testID='my_samples.form.expected_date'
                    >
                        <Text
                            style={expectedDate ? styles.selectText : styles.selectPlaceholder}
                            numberOfLines={1}
                        >
                            {expectedDate ||
                                intl.formatMessage({id: 'my_samples.select_date', defaultMessage: '选择交期（可选）'})}
                        </Text>
                        <CompassIcon
                            name='calendar-outline'
                            size={20}
                            color={changeOpacity(theme.centerChannelColor, 0.56)}
                        />
                    </TouchableOpacity>
                    {showDatePicker && (
                        <View>
                            <DateTimePicker
                                value={expectedDate ? new Date(expectedDate) : new Date()}
                                mode='date'
                                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                onChange={handleDateChange}
                                locale={intl.locale}
                            />
                            {Platform.OS === 'ios' && (
                                <TouchableOpacity
                                    style={styles.datePickerDone}
                                    onPress={() => setShowDatePicker(false)}
                                >
                                    <Text style={styles.datePickerDoneText}>
                                        {intl.formatMessage({id: 'common.done', defaultMessage: '完成'})}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}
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
            </ScrollView>
        </SafeAreaView>
    );
};

export default MySampleFormScreen;
