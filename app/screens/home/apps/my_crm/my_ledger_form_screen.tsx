// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 流水账 新增/编辑表单（对齐 webapp collab_ledger_tab）：收支 / 金额（必填）/ 日期（必填，日期选择器）
// / 往来方（自由文本，可选）/ 用途（自由文本，可选）/ 备注；删除在列表卡片上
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
    createCrmLedgerEntry,
    updateCrmLedgerEntry,
    type CrmLedgerDirection,
    type CrmLedgerEntry,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyLedgerForm: {mode: 'create' | 'edit'; entry?: CrmLedgerEntry};
};

const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const toDateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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
    directionRow: {
        flexDirection: 'row',
        gap: 12,
    },
    directionBtn: {
        flex: 1,
        paddingVertical: 14,
        borderRadius: 10,
        alignItems: 'center',
        borderWidth: 2,
        borderColor: changeOpacity(theme.centerChannelColor, 0.12),
    },
    directionBtnActiveExpense: {
        borderColor: '#F44336',
        backgroundColor: 'rgba(244,67,54,0.08)',
    },
    directionBtnActiveIncome: {
        borderColor: '#4CAF50',
        backgroundColor: 'rgba(76,175,80,0.08)',
    },
    directionText: {
        ...typography('Body', 200, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    directionTextExpense: {
        color: '#F44336',
    },
    directionTextIncome: {
        color: '#4CAF50',
    },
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
    datePickerDone: {
        alignSelf: 'flex-end',
        paddingVertical: 6,
        paddingHorizontal: 12,
    },
    datePickerDoneText: {
        color: theme.buttonBg,
        ...typography('Body', 200, 'SemiBold'),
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

const MyLedgerFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyLedgerForm'>>();

    const {mode, entry} = route.params;
    const isEdit = mode === 'edit';

    const [direction, setDirection] = useState<CrmLedgerDirection>(entry?.direction || 'expense');
    const [amount, setAmount] = useState(entry?.amount ? String(entry.amount) : '');
    const [entryDate, setEntryDate] = useState(entry?.entry_date || todayStr());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [counterparty, setCounterparty] = useState(entry?.counterparty || '');
    const [category, setCategory] = useState(entry?.category || '');
    const [remark, setRemark] = useState(entry?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    // 对齐 webapp：金额非空 + 日期非空即可保存（日期由选择器保证）
    const isValid = amount.trim().length > 0 && entryDate.length === 10;

    const handleDateChange = useCallback((_: DateTimePickerEvent, selected?: Date) => {
        if (selected) {
            setEntryDate(toDateStr(selected));
        }
        if (Platform.OS === 'android') {
            setShowDatePicker(false);
        }
    }, []);

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            entry_date: entryDate.trim(),
            direction,
            amount: Number(amount) || 0,
            counterparty: counterparty.trim(),
            category: category.trim(),
            remark: remark.trim(),
        };
        const result = isEdit && entry ?
            await updateCrmLedgerEntry(serverUrl, entry.id, formData) :
            await createCrmLedgerEntry(serverUrl, formData);
        setSubmitting(false);
        if (result.ok) {
            navigation.goBack();
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'error', defaultMessage: '错误'}),
            result.error || intl.formatMessage({id: 'my_ledger.save_failed', defaultMessage: '保存失败'}),
        );
    }, [amount, category, counterparty, direction, entry, entryDate, intl, isEdit, isValid, navigation, remark, serverUrl, submitting]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_ledger.edit_title', defaultMessage: '编辑'}) :
                intl.formatMessage({id: 'my_ledger.create_title', defaultMessage: '记一笔'}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    style={styles.headerSaveButton}
                    testID='my_ledger.form.submit'
                >
                    <Text
                        style={[styles.headerSaveText, (!isValid || submitting) && styles.headerSaveTextDisabled]}
                    >
                        {submitting ? '...' : intl.formatMessage({id: 'my_ledger.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>
            ),
        });
    }, [navigation, intl, isEdit, handleSubmit, isValid, styles, submitting]);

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
                        {intl.formatMessage({id: 'my_ledger.field.direction', defaultMessage: '收支方向'})}
                    </Text>
                    <View style={styles.directionRow}>
                        <TouchableOpacity
                            style={[styles.directionBtn, direction === 'income' && styles.directionBtnActiveIncome]}
                            onPress={() => setDirection('income')}
                            testID='my_ledger.form.income'
                        >
                            <Text style={[styles.directionText, direction === 'income' && styles.directionTextIncome]}>
                                {intl.formatMessage({id: 'my_ledger.income', defaultMessage: '收入'})}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.directionBtn, direction === 'expense' && styles.directionBtnActiveExpense]}
                            onPress={() => setDirection('expense')}
                            testID='my_ledger.form.expense'
                        >
                            <Text style={[styles.directionText, direction === 'expense' && styles.directionTextExpense]}>
                                {intl.formatMessage({id: 'my_ledger.expense', defaultMessage: '支出'})}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_ledger.field.amount', defaultMessage: '金额'})}
                            <Text style={styles.required}>{' *'}</Text>
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={amount}
                            onChangeText={setAmount}
                            keyboardType='decimal-pad'
                            placeholder='0.00'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_ledger.form.amount'
                        />
                    </View>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_ledger.field.date', defaultMessage: '日期'})}
                            <Text style={styles.required}>{' *'}</Text>
                        </Text>
                        <TouchableOpacity
                            style={styles.selectBtn}
                            onPress={() => setShowDatePicker((v) => !v)}
                            testID='my_ledger.form.date'
                        >
                            <Text
                                style={styles.selectText}
                                numberOfLines={1}
                            >
                                {entryDate}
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
                                    value={entryDate ? new Date(entryDate) : new Date()}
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
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_ledger.field.party', defaultMessage: '往来方'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={counterparty}
                        onChangeText={setCounterparty}
                        placeholder={intl.formatMessage({id: 'my_ledger.counterparty_placeholder', defaultMessage: '对方单位或人，可选（任意值）'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_ledger.form.counterparty'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_ledger.field.category', defaultMessage: '用途'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={category}
                        onChangeText={setCategory}
                        placeholder={intl.formatMessage({id: 'my_ledger.category_placeholder', defaultMessage: '如：备用金 / 货款 / 工资'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_ledger.form.category'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_ledger.field.remark', defaultMessage: '备注'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={remark}
                        onChangeText={setRemark}
                        placeholder={intl.formatMessage({id: 'my_ledger.remark_placeholder', defaultMessage: '备注…'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={500}
                        multiline={true}
                        testID='my_ledger.form.remark'
                    />
                </View>
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyLedgerFormScreen;
