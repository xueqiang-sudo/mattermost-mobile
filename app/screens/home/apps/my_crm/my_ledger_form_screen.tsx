// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 流水账 新增/编辑表单：日期 / 收支切换 / 金额 / 分类（快捷+自定义）/ 对方 / 备注
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, ScrollView, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmLedgerEntry,
    deleteCrmLedgerEntry,
    updateCrmLedgerEntry,
    type CrmLedgerDirection,
    type CrmLedgerEntry,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyLedgerForm: {mode: 'create' | 'edit'; entry?: CrmLedgerEntry};
};

/** 常用分类快捷 chips */
const QUICK_CATEGORY_IDS = [
    {id: 'my_ledger.cat_payment', defaultMessage: 'Payment'},
    {id: 'my_ledger.cat_shipping', defaultMessage: 'Shipping'},
    {id: 'my_ledger.cat_sampling', defaultMessage: 'Sampling Fee'},
    {id: 'my_ledger.cat_sample', defaultMessage: 'Sample Fee'},
    {id: 'my_ledger.cat_salary', defaultMessage: 'Salary'},
    {id: 'my_ledger.cat_misc', defaultMessage: 'Misc'},
];

const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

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
    categoryRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 8,
    },
    categoryChip: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    categoryChipActive: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
    },
    categoryChipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    categoryChipTextActive: {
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
    deleteButton: {
        borderRadius: 10,
        paddingVertical: 14,
        alignItems: 'center',
        marginTop: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.errorTextColor, 0.4),
    },
    deleteButtonText: {
        color: theme.errorTextColor,
        ...typography('Body', 200, 'SemiBold'),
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

    const [entryDate, setEntryDate] = useState(entry?.entry_date || todayStr());
    const [direction, setDirection] = useState<CrmLedgerDirection>(entry?.direction || 'expense');
    const [amount, setAmount] = useState(entry?.amount ? String(entry.amount) : '');
    const [category, setCategory] = useState(entry?.category || '');
    const [counterparty, setCounterparty] = useState(entry?.counterparty || '');
    const [remark, setRemark] = useState(entry?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_ledger.edit_title', defaultMessage: '编辑流水'}) :
                intl.formatMessage({id: 'my_ledger.create_title', defaultMessage: '记一笔'}),
        });
    }, [navigation, intl, isEdit]);

    const isValid = parseFloat(amount) > 0 && entryDate.trim().length === 10;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            entry_date: entryDate.trim(),
            direction,
            amount: parseFloat(amount) || 0,
            category: category.trim(),
            counterparty: counterparty.trim(),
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

    const handleDelete = useCallback(() => {
        if (!entry) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_ledger.delete_title', defaultMessage: '删除流水'}),
            intl.formatMessage({id: 'my_ledger.delete_message', defaultMessage: '确定删除这笔{direction} ¥{amount}？'}, {direction: entry.direction === 'income' ? '收入' : '支出', amount: entry.amount}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_ledger.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmLedgerEntry(serverUrl, entry.id);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_ledger.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [entry, intl, navigation, serverUrl]);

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
                        {intl.formatMessage({id: 'my_ledger.field.direction', defaultMessage: '收支'})}
                        <Text style={styles.required}>{' *'}</Text>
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
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={entryDate}
                            onChangeText={setEntryDate}
                            placeholder='YYYY-MM-DD'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={10}
                            testID='my_ledger.form.date'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_ledger.field.category', defaultMessage: '分类'})}
                    </Text>
                    <View style={styles.categoryRow}>
                        {QUICK_CATEGORY_IDS.map((cat) => (
                            <TouchableOpacity
                                key={cat.defaultMessage}
                                style={[styles.categoryChip, category === cat.defaultMessage && styles.categoryChipActive]}
                                onPress={() => setCategory(category === cat.defaultMessage ? '' : cat.defaultMessage)}
                                testID={`my_ledger.form.category.${cat.defaultMessage}`}
                            >
                                <Text style={[styles.categoryChipText, category === cat.defaultMessage && styles.categoryChipTextActive]}>{intl.formatMessage(cat)}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                    <TextInput
                        style={styles.input}
                        value={category}
                        onChangeText={setCategory}
                        placeholder={intl.formatMessage({id: 'my_ledger.category_placeholder', defaultMessage: '自定义分类…'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={50}
                        testID='my_ledger.form.category_input'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_ledger.field.counterparty', defaultMessage: '对方'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={counterparty}
                        onChangeText={setCounterparty}
                        placeholder={intl.formatMessage({id: 'my_ledger.counterparty_placeholder', defaultMessage: '如：顺丰 / 张三'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_ledger.form.counterparty'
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

                <TouchableOpacity
                    style={[styles.submitButton, (!isValid || submitting) && styles.submitButtonDisabled]}
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    testID='my_ledger.form.submit'
                >
                    <Text style={styles.submitButtonText}>
                        {submitting ? '...' : intl.formatMessage({id: 'my_ledger.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>

                {isEdit && (
                    <TouchableOpacity
                        style={styles.deleteButton}
                        onPress={handleDelete}
                        testID='my_ledger.form.delete'
                    >
                        <Text style={styles.deleteButtonText}>
                            {intl.formatMessage({id: 'my_ledger.delete', defaultMessage: '删除流水'})}
                        </Text>
                    </TouchableOpacity>
                )}
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyLedgerFormScreen;
