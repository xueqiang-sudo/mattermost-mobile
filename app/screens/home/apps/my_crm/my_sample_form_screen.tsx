// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 打样单 新增/编辑表单：客户下拉 + 产品名称下拉（选项来自产品管理，同客户下拉交互）+ 数量（默认 1）/样品费 + 交样日期（必填，日期选择器）+ 状态（仅编辑：进行中/已完成，两态对齐 ERP Project.status）+ 备注；数量/样品费/交样日期必填；保存在 header 右上角
import DateTimePicker, {type DateTimePickerEvent} from '@react-native-community/datetimepicker';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmSample,
    fetchCrmContacts,
    fetchCrmProducts,
    updateCrmSample,
    type CrmContact,
    type CrmProduct,
    type CrmSample,
    type CrmSampleStatus,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmSampleForm: {mode: 'create' | 'edit'; sample?: CrmSample; contactId?: string; contactName?: string};
};

// 打样状态两态（进行中/已完成），对齐 ERPNext Project.status（Open/Completed）。
// 新建不选状态（默认进行中），仅编辑时可设置。
const SAMPLE_STATUS_KEYS: Array<{key: CrmSampleStatus; labelId: string; defaultLabel: string}> = [
    {key: 'in_progress', labelId: 'my_samples.status_in_progress', defaultLabel: 'In Process'},
    {key: 'completed', labelId: 'my_samples.status_completed', defaultLabel: 'Completed'},
    {key: 'cancelled', labelId: 'my_samples.status_cancelled_short', defaultLabel: '取消'},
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

    // 下拉选择（工作简报「选择部门」同款）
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
    dropdown: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        marginTop: 4,
        maxHeight: 200,
        backgroundColor: theme.centerChannelBg,
    },
    dropdownItem: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    dropdownItemText: {
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
    },
    dropdownItemSub: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 1,
    },
    dropdownItemSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
    },
    dropdownEmpty: {
        paddingVertical: 16,
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        textAlign: 'center',
    },

    // 日期行
    dateRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    dateRowItem: {
        flex: 1,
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

    const {mode, sample, contactId: presetContactId} = route.params;
    const isEdit = mode === 'edit';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
    const [contactDropdownOpen, setContactDropdownOpen] = useState(false);

    const [products, setProducts] = useState<CrmProduct[]>([]);
    const [selectedProduct, setSelectedProduct] = useState<CrmProduct | null>(null);
    const [productDropdownOpen, setProductDropdownOpen] = useState(false);

    const [status, setStatus] = useState<CrmSampleStatus>(
        sample?.status === 'completed' || sample?.status === 'cancelled' ? sample.status : 'in_progress',
    );

    // 样品数量默认 1（旧数据缺失/为 0 也回填 1）
    const [quantity, setQuantity] = useState(String(sample?.quantity || 1));
    const [amount, setAmount] = useState(sample?.amount ? String(sample.amount) : '');
    const [expectedDate, setExpectedDate] = useState(sample?.expected_date || '');
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [remark, setRemark] = useState(sample?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    // 加载客户列表（打样挂在客户上）+ 产品列表（产品名称下拉）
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

        const loadProducts = async () => {
            try {
                const all = await fetchCrmProducts(serverUrl);
                setProducts(all);
                if (sample?.title) {
                    // 品名/规格改产品名称下拉后，编辑旧数据按名称回选
                    setSelectedProduct(all.find((p) => p.name === sample.title) || null);
                }
            } catch {
                setProducts([]);
            }
        };
        loadProducts();
    }, [serverUrl, sample, presetContactId]);

    // 样品数量 / 样品费 / 交样日期必填
    const isValid = Boolean(selectedContact) && Boolean(selectedProduct) &&
        quantity.trim().length > 0 && amount.trim().length > 0 && expectedDate.length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting || !selectedContact || !selectedProduct) {
            return;
        }
        setSubmitting(true);
        const formData = {
            contact_id: selectedContact.id,
            contact_name: selectedContact.name,
            title: selectedProduct.name,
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
    }, [amount, expectedDate, intl, isEdit, isValid, navigation, quantity, remark, sample, selectedContact, selectedProduct, serverUrl, status, submitting]);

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
                        {intl.formatMessage({id: 'my_samples.field.contact', defaultMessage: '客户'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setContactDropdownOpen((open) => !open)}
                        testID='my_samples.form.contact'
                    >
                        <Text
                            style={selectedContact ? styles.selectText : styles.selectPlaceholder}
                            numberOfLines={1}
                        >
                            {selectedContact ?
                                selectedContact.name :
                                intl.formatMessage({id: 'my_samples.pick_contact', defaultMessage: '选择客户…'})}
                        </Text>
                        <CompassIcon
                            name={contactDropdownOpen ? 'menu-up' : 'menu-down'}
                            size={20}
                            color={changeOpacity(theme.centerChannelColor, 0.48)}
                        />
                    </TouchableOpacity>
                    {contactDropdownOpen && (
                        <ScrollView
                            style={styles.dropdown}
                            nestedScrollEnabled={true}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps='always'
                        >
                            {contacts.length === 0 ? (
                                <Text style={styles.dropdownEmpty}>
                                    {intl.formatMessage({id: 'my_samples.pick_empty', defaultMessage: '还没有客户，先去首页「客户管理」添加'})}
                                </Text>
                            ) : contacts.map((item) => (
                                <TouchableOpacity
                                    key={item.id}
                                    style={[styles.dropdownItem, selectedContact?.id === item.id && styles.dropdownItemSelected]}
                                    onPress={() => {
                                        setSelectedContact(item);
                                        setContactDropdownOpen(false);
                                    }}
                                    testID={`my_samples.form.contact_option.${item.id}`}
                                >
                                    <Text
                                        style={styles.dropdownItemText}
                                        numberOfLines={1}
                                    >
                                        {item.name}
                                    </Text>
                                    {Boolean(item.contact_name) && (
                                        <Text
                                            style={styles.dropdownItemSub}
                                            numberOfLines={1}
                                        >
                                            {item.contact_name}
                                        </Text>
                                    )}
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    )}
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_samples.field.title', defaultMessage: '产品名称'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setProductDropdownOpen((open) => !open)}
                        testID='my_samples.form.title'
                    >
                        <Text
                            style={selectedProduct ? styles.selectText : styles.selectPlaceholder}
                            numberOfLines={1}
                        >
                            {selectedProduct ?
                                selectedProduct.name :
                                intl.formatMessage({id: 'my_samples.pick_product', defaultMessage: '选择产品…'})}
                        </Text>
                        <CompassIcon
                            name={productDropdownOpen ? 'menu-up' : 'menu-down'}
                            size={20}
                            color={changeOpacity(theme.centerChannelColor, 0.48)}
                        />
                    </TouchableOpacity>
                    {productDropdownOpen && (
                        <ScrollView
                            style={styles.dropdown}
                            nestedScrollEnabled={true}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps='always'
                        >
                            {products.length === 0 ? (
                                <Text style={styles.dropdownEmpty}>
                                    {intl.formatMessage({id: 'my_samples.pick_product_empty', defaultMessage: '还没有产品，先去首页「产品管理」添加'})}
                                </Text>
                            ) : products.map((item) => (
                                <TouchableOpacity
                                    key={item.id}
                                    style={[styles.dropdownItem, selectedProduct?.id === item.id && styles.dropdownItemSelected]}
                                    onPress={() => {
                                        setSelectedProduct(item);
                                        setProductDropdownOpen(false);
                                    }}
                                    testID={`my_samples.form.title_option.${item.id}`}
                                >
                                    <Text
                                        style={styles.dropdownItemText}
                                        numberOfLines={1}
                                    >
                                        {item.name}
                                    </Text>
                                    {Boolean(item.category) && (
                                        <Text
                                            style={styles.dropdownItemSub}
                                            numberOfLines={1}
                                        >
                                            {item.category}
                                        </Text>
                                    )}
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    )}
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_samples.field.quantity', defaultMessage: '样品数量'})}
                            <Text style={styles.required}>{' *'}</Text>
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
                            <Text style={styles.required}>{' *'}</Text>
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
                        {intl.formatMessage({id: 'my_samples.field.expected_date', defaultMessage: '交样日期'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <View style={styles.dateRow}>
                        <TouchableOpacity
                            style={[styles.selectBtn, styles.dateRowItem]}
                            onPress={() => setShowDatePicker((v) => !v)}
                            testID='my_samples.form.expected_date'
                        >
                            <Text
                                style={expectedDate ? styles.selectText : styles.selectPlaceholder}
                                numberOfLines={1}
                            >
                                {expectedDate ||
                                    intl.formatMessage({id: 'my_samples.select_date', defaultMessage: '选择交样日期'})}
                            </Text>
                            <CompassIcon
                                name='calendar-outline'
                                size={20}
                                color={changeOpacity(theme.centerChannelColor, 0.56)}
                            />
                        </TouchableOpacity>
                    </View>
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

                {isEdit && (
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
                )}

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
