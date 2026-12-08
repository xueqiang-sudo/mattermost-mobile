// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 订单 新增/编辑表单：联系人选择 + 品名/数量/单价（金额自动算）+ 状态 + 日期 + 备注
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
    createCrmOrder,
    deleteCrmOrder,
    fetchCrmContacts,
    updateCrmOrder,
    type CrmContact,
    type CrmOrder,
    type CrmOrderStatus,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmOrderForm: {
        mode: 'create' | 'edit';
        order?: CrmOrder;
        contactId?: string;
        contactName?: string;

        /** 打样转订单时带入的品名/备注 */
        presetTitle?: string;
        presetRemark?: string;
    };
};

const ORDER_STATUS_KEYS: Array<{key: CrmOrderStatus; labelId: string; defaultLabel: string; color: string}> = [
    {key: 'pending', labelId: 'my_orders.status_pending', defaultLabel: 'Pending', color: '#F59E0B'},
    {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: 'In Progress', color: '#2196F3'},
    {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: 'Completed', color: '#4CAF50'},
    {key: 'cancelled', labelId: 'my_orders.status_cancelled', defaultLabel: 'Cancelled', color: '#9E9E9E'},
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
    statusRow: {
        flexDirection: 'row',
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
    deleteButton: {
        borderRadius: 10,
        paddingVertical: 14,
        alignItems: 'center',
        marginTop: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.errorTextColor, 0.4),
    },
    submitButtonDisabled: {
        opacity: 0.5,
    },
    submitButtonText: {
        color: theme.buttonColor,
        ...typography('Body', 200, 'SemiBold'),
    },
    deleteButtonText: {
        color: theme.errorTextColor,
        ...typography('Body', 200, 'SemiBold'),
    },

    // 联系人选择弹层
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

const MyOrderFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmOrderForm'>>();

    const {mode, order, contactId: presetContactId, contactName: presetContactName, presetTitle, presetRemark} = route.params;
    const isEdit = mode === 'edit';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
    const [pickerVisible, setPickerVisible] = useState(false);
    const [pickerSearch, setPickerSearch] = useState('');

    const [orderNo, setOrderNo] = useState(order?.order_no || '');
    const [title, setTitle] = useState(order?.title || presetTitle || '');
    const [quantity, setQuantity] = useState(order?.quantity ? String(order.quantity) : '');
    const [unitPrice, setUnitPrice] = useState(order?.unit_price ? String(order.unit_price) : '');
    const [amount, setAmount] = useState(order?.amount ? String(order.amount) : '');
    const [amountEdited, setAmountEdited] = useState(Boolean(order?.amount));
    const [status, setStatus] = useState<CrmOrderStatus>(order?.status || 'pending');
    const [orderDate, setOrderDate] = useState(order?.order_date || todayStr());
    const [remark, setRemark] = useState(order?.remark || presetRemark || '');
    const [submitting, setSubmitting] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_orders.edit_title', defaultMessage: '编辑订单'}) :
                intl.formatMessage({id: 'my_orders.create_title', defaultMessage: '新建订单'}),
        });
    }, [navigation, intl, isEdit]);

    // 加载联系人列表（选择器数据源）；编辑/带入联系人时定位
    useLayoutEffect(() => {
        const load = async () => {
            try {
                const all = await fetchCrmContacts(serverUrl);
                setContacts(all);
                if (order) {
                    setSelectedContact(all.find((c) => c.id === order.contact_id) || null);
                } else if (presetContactId) {
                    setSelectedContact(all.find((c) => c.id === presetContactId) || null);
                }
            } catch {
                setContacts([]);
            }
        };
        load();
    }, [serverUrl, order, presetContactId]);

    // 数量×单价 → 金额自动计算（用户手改过金额则不覆盖）
    const computedAmount = useMemo(() => {
        if (amountEdited) {
            return amount;
        }
        const q = parseFloat(quantity);
        const p = parseFloat(unitPrice);
        if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) {
            return '';
        }
        return String(Math.round(q * p * 100) / 100);
    }, [amount, amountEdited, quantity, unitPrice]);

    const isValid = Boolean(selectedContact) && title.trim().length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting || !selectedContact) {
            return;
        }
        setSubmitting(true);
        const formData = {
            contact_id: selectedContact.id,
            order_no: orderNo.trim(),
            title: title.trim(),
            quantity: parseFloat(quantity) || 0,
            unit_price: parseFloat(unitPrice) || 0,
            amount: parseFloat(computedAmount) || 0,
            status,
            order_date: orderDate.trim() || todayStr(),
            remark: remark.trim(),
        };
        const result = isEdit && order ?
            await updateCrmOrder(serverUrl, order.id, formData) :
            await createCrmOrder(serverUrl, formData);
        setSubmitting(false);
        if (result.ok) {
            navigation.goBack();
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'error', defaultMessage: '错误'}),
            result.error || intl.formatMessage({id: 'my_orders.save_failed', defaultMessage: '保存失败'}),
        );
    }, [computedAmount, intl, isEdit, isValid, navigation, order, orderDate, orderNo, quantity, remark, selectedContact, serverUrl, status, submitting, title, unitPrice]);

    const handleDelete = useCallback(() => {
        if (!order) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_orders.delete_title', defaultMessage: '删除订单'}),
            intl.formatMessage({id: 'my_orders.delete_message', defaultMessage: '确定删除「{title}」？'}, {title: order.title}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_orders.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmOrder(serverUrl, order.id);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_orders.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [intl, navigation, order, serverUrl]);

    const keyword = pickerSearch.trim().toLowerCase();
    const pickerList = keyword ? contacts.filter((c) => {
        const hay = `${c.name} ${c.contact_name || ''}`.toLowerCase();
        return hay.includes(keyword);
    }) : contacts;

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
                {`${item.type === 'supplier' ? intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: 'Supplier'}) : intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: 'Customer'})}${item.contact_name ? ` · ${item.contact_name}` : ''}`}
            </Text>
        </TouchableOpacity>
    ), [intl, styles]);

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
                        {intl.formatMessage({id: 'my_orders.field.contact', defaultMessage: '关联联系人'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.input}
                        onPress={() => setPickerVisible(true)}
                        testID='my_orders.form.contact'
                    >
                        <Text
                            style={[styles.input, {borderWidth: 0, paddingVertical: 0}]}
                            numberOfLines={1}
                        >
                            {selectedContact ?
                                `${selectedContact.type === 'supplier' ? intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: 'Supplier'}) : intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: 'Customer'})} · ${selectedContact.name}` :
                                (presetContactName || intl.formatMessage({id: 'my_orders.pick_contact', defaultMessage: '选择客户/供应商…'}))}
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_orders.field.order_no', defaultMessage: '订单号'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={orderNo}
                            onChangeText={setOrderNo}
                            placeholder={intl.formatMessage({id: 'my_orders.order_no_placeholder', defaultMessage: '可选'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={50}
                            testID='my_orders.form.order_no'
                        />
                    </View>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_orders.field.date', defaultMessage: '日期'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={orderDate}
                            onChangeText={setOrderDate}
                            placeholder='YYYY-MM-DD'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={10}
                            testID='my_orders.form.date'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.title', defaultMessage: '品名/内容'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({id: 'my_orders.title_placeholder', defaultMessage: '如：POY 75D/36F 一批'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={200}
                        testID='my_orders.form.title'
                    />
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_orders.field.quantity', defaultMessage: '数量'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={quantity}
                            onChangeText={setQuantity}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_orders.form.quantity'
                        />
                    </View>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_orders.field.unit_price', defaultMessage: '单价'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={unitPrice}
                            onChangeText={setUnitPrice}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_orders.form.unit_price'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.amount', defaultMessage: '金额（数量×单价自动算，可改）'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={computedAmount}
                        onChangeText={(v: string) => {
                            setAmountEdited(true);
                            setAmount(v);
                        }}
                        keyboardType='decimal-pad'
                        placeholder='0'
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        testID='my_orders.form.amount'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.status', defaultMessage: '状态'})}
                    </Text>
                    <View style={styles.statusRow}>
                        {ORDER_STATUS_KEYS.map((s) => (
                            <TouchableOpacity
                                key={s.key}
                                style={[styles.statusChip, status === s.key && styles.statusChipActive]}
                                onPress={() => setStatus(s.key)}
                                testID={`my_orders.form.status.${s.key}`}
                            >
                                <Text style={[styles.statusChipText, status === s.key && styles.statusChipTextActive]}>{intl.formatMessage({id: s.labelId, defaultMessage: s.defaultLabel})}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.remark', defaultMessage: '备注'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={remark}
                        onChangeText={setRemark}
                        placeholder={intl.formatMessage({id: 'my_orders.remark_placeholder', defaultMessage: '交期、付款方式等'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={500}
                        multiline={true}
                        testID='my_orders.form.remark'
                    />
                </View>

                <TouchableOpacity
                    style={[styles.submitButton, (!isValid || submitting) && styles.submitButtonDisabled]}
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    testID='my_orders.form.submit'
                >
                    <Text style={styles.submitButtonText}>
                        {submitting ? '...' : intl.formatMessage({id: 'my_orders.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>

                {isEdit && (
                    <TouchableOpacity
                        style={styles.deleteButton}
                        onPress={handleDelete}
                        testID='my_orders.form.delete'
                    >
                        <Text style={styles.deleteButtonText}>
                            {intl.formatMessage({id: 'my_orders.delete', defaultMessage: '删除订单'})}
                        </Text>
                    </TouchableOpacity>
                )}
            </ScrollView>

            {/* 联系人选择弹层 */}
            <Modal
                visible={pickerVisible}
                transparent={true}
                animationType='fade'
                onRequestClose={() => setPickerVisible(false)}
            >
                <View style={styles.pickerOverlay}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>
                            {intl.formatMessage({id: 'my_orders.pick_contact_title', defaultMessage: '选择客户/供应商'})}
                        </Text>
                        <TextInput
                            style={styles.pickerSearch}
                            value={pickerSearch}
                            onChangeText={setPickerSearch}
                            placeholder={intl.formatMessage({id: 'my_orders.pick_search', defaultMessage: '搜索名称/联系人'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_orders.picker.search'
                        />
                        <ScrollView showsVerticalScrollIndicator={false}>
                            {pickerList.length === 0 ? (
                                <Text
                                    style={[styles.pickerItemSub, {paddingVertical: 16, textAlign: 'center'}]}
                                >
                                    {contacts.length === 0 ?
                                        intl.formatMessage({id: 'my_orders.pick_empty', defaultMessage: '还没有客户/供应商，先去首页添加'}) :
                                        intl.formatMessage({id: 'my_orders.pick_no_match', defaultMessage: '没有匹配的联系人'})}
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

export default MyOrderFormScreen;
