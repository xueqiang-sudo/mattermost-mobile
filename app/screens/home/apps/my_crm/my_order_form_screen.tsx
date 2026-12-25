// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 订单 新增/编辑表单（对齐 webapp collab_orders_tab）：客户下拉 + 品名自由文本 +
// 数量/单价/单位 + 状态四选项（新建/编辑都可改）+ 下单日期（必填）/出货日期（可选）+ 备注
import DateTimePicker, {type DateTimePickerEvent} from '@react-native-community/datetime-picker';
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
    createCrmOrder,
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
    };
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

    // 下拉选择（客户/产品名称共用：selectBtn + 内嵌展开列表，
    // 同新建打样：打开时列表插在页面流里，把后面的字段往下推）
    dropdown: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        marginTop: 4,
        maxHeight: 200,
    },
    dropdownItem: {
        paddingVertical: 10,
        paddingHorizontal: 12,
    },
    dropdownItemText: {
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
    },
    row: {
        flexDirection: 'row',
        gap: 12,
    },
    rowItem: {
        flex: 1,
    },

    // 状态两态胶囊（进行中/完成）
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

    // 出货日期选择器（iOS 转轮的「完成」按钮）
    datePickerDone: {
        alignSelf: 'flex-end',
        paddingVertical: 6,
        paddingHorizontal: 12,
    },
    datePickerDoneText: {
        color: theme.buttonBg,
        ...typography('Body', 200, 'SemiBold'),
    },

    // 客户下拉选择按钮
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
}));

const MyOrderFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmOrderForm'>>();

    const {mode, order} = route.params;
    const isEdit = mode === 'edit';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
    const [contactDropdownOpen, setContactDropdownOpen] = useState(false);

    // 品名：自由文本（对齐 webapp，不强制从产品管理选）
    const [title, setTitle] = useState(order?.title || '');

    const [quantity, setQuantity] = useState(order?.quantity ? String(order.quantity) : '');
    const [unitPrice, setUnitPrice] = useState(order?.unit_price ? String(order.unit_price) : '');
    const [uom, setUom] = useState(order?.uom || '');

    // 状态四选项（对齐 webapp：新建/编辑都可改）
    const [status, setStatus] = useState<CrmOrderStatus>(
        order?.status === 'completed' || order?.status === 'cancelled' || order?.status === 'pending' ? order.status : 'in_progress',
    );

    // 下单日期（必填，可编辑）：新建默认今天，编辑回显原单
    const [orderDate, setOrderDate] = useState(order?.order_date || todayStr());
    const [showOrderDatePicker, setShowOrderDatePicker] = useState(false);

    // 出货日期（可选，对齐 webapp；缺省兜底=下单日期）
    const [deliveryDate, setDeliveryDate] = useState(order?.delivery_date || '');
    const [showDatePicker, setShowDatePicker] = useState(false);

    const [remark, setRemark] = useState(order?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    // 加载客户列表（选择器数据源，只拉客户——订单必须挂在已存在的客户上）；编辑时定位
    useLayoutEffect(() => {
        const load = async () => {
            try {
                const all = await fetchCrmContacts(serverUrl, 'customer');
                setContacts(all);
                if (order) {
                    setSelectedContact(all.find((c) => c.id === order.contact_id) || null);
                }
            } catch {
                setContacts([]);
            }
        };
        load();
    }, [serverUrl, order]);

    const isValid = Boolean(selectedContact) && title.trim().length > 0 && orderDate.trim().length === 10;

    const handleOrderDateChange = useCallback((_: DateTimePickerEvent, selected?: Date) => {
        if (selected) {
            setOrderDate(toDateStr(selected));
        }
        if (Platform.OS === 'android') {
            setShowOrderDatePicker(false);
        }
    }, []);

    const handleDateChange = useCallback((_: DateTimePickerEvent, selected?: Date) => {
        if (selected) {
            setDeliveryDate(toDateStr(selected));
        }
        if (Platform.OS === 'android') {
            setShowDatePicker(false);
        }
    }, []);

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting || !selectedContact) {
            return;
        }
        setSubmitting(true);
        const formData = {
            contact_id: selectedContact.id,
            title: title.trim(),
            quantity: Number(quantity) || 0,
            unit_price: Number(unitPrice) || 0,
            uom: uom.trim(),
            status,
            order_date: orderDate,
            delivery_date: deliveryDate.trim() || orderDate,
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
    }, [deliveryDate, intl, isEdit, isValid, navigation, order, orderDate, quantity, remark, selectedContact, title, serverUrl, status, submitting, uom, unitPrice]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_orders.edit_title', defaultMessage: '编辑订单'}) :
                intl.formatMessage({id: 'my_orders.create_title', defaultMessage: '新建订单'}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    style={styles.headerSaveButton}
                    testID='my_orders.form.submit'
                >
                    <Text
                        style={[styles.headerSaveText, (!isValid || submitting) && styles.headerSaveTextDisabled]}
                    >
                        {submitting ? '...' : intl.formatMessage({id: 'my_orders.save', defaultMessage: '保存'})}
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
                        {intl.formatMessage({id: 'my_orders.field.contact', defaultMessage: '客户'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setContactDropdownOpen((open) => !open)}
                        testID='my_orders.form.contact'
                    >
                        <Text
                            style={selectedContact ? styles.selectText : styles.selectPlaceholder}
                            numberOfLines={1}
                        >
                            {selectedContact ?
                                selectedContact.name :
                                intl.formatMessage({id: 'my_orders.pick_contact', defaultMessage: '选择客户...'})}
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
                                    {intl.formatMessage({id: 'my_orders.pick_empty', defaultMessage: '还没有客户，先去首页「客户管理」添加'})}
                                </Text>
                            ) : contacts.map((item) => (
                                <TouchableOpacity
                                    key={item.id}
                                    style={[styles.dropdownItem, selectedContact?.id === item.id && styles.dropdownItemSelected]}
                                    onPress={() => {
                                        setSelectedContact(item);
                                        setContactDropdownOpen(false);
                                    }}
                                    testID={`my_orders.form.contact_option.${item.id}`}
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
                        {intl.formatMessage({id: 'my_orders.field.title', defaultMessage: '产品名称'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={title}
                        onChangeText={setTitle}
                        placeholder={intl.formatMessage({id: 'my_orders.title_placeholder', defaultMessage: '订单品名'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={200}
                        testID='my_orders.form.title'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.order_date', defaultMessage: '下单日期'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setShowOrderDatePicker((v) => !v)}
                        testID='my_orders.form.order_date'
                    >
                        <Text
                            style={styles.selectText}
                            numberOfLines={1}
                        >
                            {orderDate}
                        </Text>
                        <CompassIcon
                            name='calendar-outline'
                            size={20}
                            color={changeOpacity(theme.centerChannelColor, 0.56)}
                        />
                    </TouchableOpacity>
                    {showOrderDatePicker && (
                        <View>
                            <DateTimePicker
                                value={orderDate ? new Date(orderDate) : new Date()}
                                mode='date'
                                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                onChange={handleOrderDateChange}
                                locale={intl.locale}
                            />
                            {Platform.OS === 'ios' && (
                                <TouchableOpacity
                                    style={styles.datePickerDone}
                                    onPress={() => setShowOrderDatePicker(false)}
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
                        {intl.formatMessage({id: 'my_orders.field.delivery_date', defaultMessage: '出货日期'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => setShowDatePicker((v) => !v)}
                        testID='my_orders.form.delivery_date'
                    >
                        <Text
                            style={styles.selectText}
                            numberOfLines={1}
                        >
                            {deliveryDate}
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
                                value={deliveryDate ? new Date(deliveryDate) : new Date()}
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
                        {intl.formatMessage({id: 'my_orders.field.uom', defaultMessage: '单位'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={uom}
                        onChangeText={setUom}
                        placeholder={intl.formatMessage({id: 'my_orders.uom_placeholder', defaultMessage: '吨 / kg / 米 / 码…（不填默认 Nos）'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={20}
                        testID='my_orders.form.uom'
                    />
                </View>

                {/* 状态四选项（对齐 webapp：新建/编辑都可改） */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.status', defaultMessage: '状态'})}
                    </Text>
                    <View style={styles.statusRow}>
                        {([
                            {key: 'pending', labelId: 'my_orders.status_pending', defaultLabel: '待处理'},
                            {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: '进行中'},
                            {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: '已完成'},
                            {key: 'cancelled', labelId: 'my_orders.status_cancelled', defaultLabel: '已取消'},
                        ] as const).map((s) => (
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
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyOrderFormScreen;
