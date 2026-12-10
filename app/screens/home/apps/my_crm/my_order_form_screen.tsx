// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 订单 新增/编辑表单：联系人选择 + 品名（可输入/下拉选历史订单品名）/数量/单价 + 备注（日期默认今天不显示；金额/状态由 ERP 侧管理）
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmOrder,
    deleteCrmOrder,
    fetchCrmContacts,
    fetchCrmOrders,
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
    };
};

const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 历史订单品名聚合（提到模块级避免 useEffect 内三层嵌套回调） */
const uniqueTitles = (orders: CrmOrder[]) => Array.from(new Set(orders.map((o) => o.title).filter(Boolean)));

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

    // 品名可输入 + 下拉选历史（产品表单类别下拉同款）
    titleWrap: {
        position: 'relative',
    },
    inputWithTrailing: {
        paddingRight: 36,
    },
    chevron: {
        position: 'absolute',
        right: 4,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
        paddingHorizontal: 8,
    },
    dropdown: {
        position: 'absolute',
        top: 46,
        left: 0,
        right: 0,
        backgroundColor: theme.centerChannelBg,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        maxHeight: 240,
        zIndex: 10,
        elevation: 4,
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

    const {mode, order, contactId: presetContactId, contactName: presetContactName} = route.params;
    const isEdit = mode === 'edit';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
    const [pickerVisible, setPickerVisible] = useState(false);
    const [pickerSearch, setPickerSearch] = useState('');

    const [title, setTitle] = useState(order?.title || '');
    const [quantity, setQuantity] = useState(order?.quantity ? String(order.quantity) : '');
    const [unitPrice, setUnitPrice] = useState(order?.unit_price ? String(order.unit_price) : '');
    const [uom, setUom] = useState('');

    // 状态两态：新建默认进行中；编辑按原单（completed 之外一律按进行中展示）
    const [status, setStatus] = useState<CrmOrderStatus>(order?.status === 'completed' ? 'completed' : 'in_progress');

    // 品名候选：历史订单里用过的品名（聚合去重）
    const [titleOptions, setTitleOptions] = useState<string[]>([]);
    const [titleListOpen, setTitleListOpen] = useState(false);

    // 下单日期不展示输入：新建默认今天，编辑保留原日期（ERP transaction_date）
    const orderDate = order?.order_date || todayStr();
    const [remark, setRemark] = useState(order?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    // 加载历史订单品名（下拉候选；加载失败不影响手输）
    useEffect(() => {
        let mounted = true;
        fetchCrmOrders(serverUrl).then((list) => {
            if (mounted) {
                setTitleOptions(uniqueTitles(list));
            }
        }).catch(() => {
            // ignore
        });
        return () => {
            mounted = false;
        };
    }, [serverUrl]);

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

    const isValid = Boolean(selectedContact) && title.trim().length > 0;

    // 输入过滤候选（空输入显示全部；排除与当前输入完全一致的项）
    const titleSuggestions = titleOptions.filter((t) => {
        if (t === title.trim()) {
            return false;
        }
        const kw = title.trim().toLowerCase();
        return !kw || t.toLowerCase().includes(kw);
    });

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting || !selectedContact) {
            return;
        }
        setSubmitting(true);
        const formData = {
            contact_id: selectedContact.id,
            title: title.trim(),
            quantity: parseFloat(quantity) || 0,
            unit_price: parseFloat(unitPrice) || 0,
            uom: uom.trim(),
            status,
            order_date: orderDate,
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
    }, [intl, isEdit, isValid, navigation, order, orderDate, quantity, remark, selectedContact, serverUrl, status, submitting, title, uom, unitPrice]);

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
                keyboardShouldPersistTaps='handled'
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

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.title', defaultMessage: '产品名称（对应产品管理，没有则自动新建）'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <View style={styles.titleWrap}>
                        <TextInput
                            style={[styles.input, styles.inputWithTrailing]}
                            value={title}
                            onChangeText={(t: string) => {
                                setTitle(t);
                                setTitleListOpen(true);
                            }}
                            onFocus={() => setTitleListOpen(true)}
                            onBlur={() => setTimeout(() => setTitleListOpen(false), 150)}
                            placeholder={intl.formatMessage({id: 'my_orders.title_placeholder', defaultMessage: '可输入或下拉选择历史品名'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={200}
                            testID='my_orders.form.title'
                        />
                        <TouchableOpacity
                            style={styles.chevron}
                            onPress={() => setTitleListOpen((open) => !open)}
                            testID='my_orders.form.title_toggle'
                        >
                            <CompassIcon
                                name='chevron-down'
                                size={20}
                                color={changeOpacity(theme.centerChannelColor, 0.4)}
                            />
                        </TouchableOpacity>
                        {titleListOpen && titleSuggestions.length > 0 && (
                            <View style={styles.dropdown}>
                                <ScrollView
                                    nestedScrollEnabled={true}
                                    showsVerticalScrollIndicator={false}
                                    keyboardShouldPersistTaps='always'
                                >
                                    {titleSuggestions.slice(0, 8).map((t) => (
                                        <TouchableOpacity
                                            key={t}
                                            style={styles.dropdownItem}
                                            onPress={() => {
                                                setTitle(t);
                                                setTitleListOpen(false);
                                            }}
                                            testID={`my_orders.form.title_option.${t}`}
                                        >
                                            <Text
                                                style={styles.dropdownItemText}
                                                numberOfLines={1}
                                            >
                                                {t}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            </View>
                        )}
                    </View>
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

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_orders.field.status', defaultMessage: '状态'})}
                    </Text>
                    <View style={styles.statusRow}>
                        {([
                            {key: 'in_progress', labelId: 'my_orders.status_in_progress', defaultLabel: '进行中'},
                            {key: 'completed', labelId: 'my_orders.status_completed', defaultLabel: '已完成'},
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
