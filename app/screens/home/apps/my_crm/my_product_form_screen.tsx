// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 产品 新增/编辑表单：动态属性行（行业字段自定）+ 价格历史 + 来源关联
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmProduct,
    deleteCrmProduct,
    fetchCrmContacts,
    updateCrmProduct,
    type CrmContact,
    type CrmProduct,
    type CrmProductAttribute,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmProductForm: {mode: 'create' | 'edit'; product?: CrmProduct};
};

const formatNoteTime = (ts: number): string => {
    const d = new Date(ts);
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
    attrRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    attrLabelInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    attrValueInput: {
        flex: 1.6,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    attrRemoveBtn: {
        padding: 6,
    },
    addAttrBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingVertical: 6,
        alignSelf: 'flex-start',
    },
    addAttrText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    rawText: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 4,
    },
    historyItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 4,
    },
    historyPrice: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    historyTime: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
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

const MyProductFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmProductForm'>>();

    const {mode, product} = route.params;
    const isEdit = mode === 'edit';

    const [name, setName] = useState(product?.name || '');
    const [category, setCategory] = useState(product?.category || '');
    const [price, setPrice] = useState(product?.price ? String(product.price) : '');
    const [remark, setRemark] = useState(product?.remark || '');
    const [attributes, setAttributes] = useState<Array<{label: string; value: string}>>(
        (product?.attributes || []).map((a) => ({label: a.label, value: a.value})),
    );

    // 来源联系人
    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [selectedSource, setSelectedSource] = useState<CrmContact | null>(null);
    const [pickerVisible, setPickerVisible] = useState(false);
    const [pickerSearch, setPickerSearch] = useState('');

    const [submitting, setSubmitting] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_products.edit_title', defaultMessage: '编辑产品'}) :
                intl.formatMessage({id: 'my_products.create_title', defaultMessage: '添加产品'}),
        });
    }, [navigation, intl, isEdit]);

    // 加载联系人（来源关联：客户或供应商均可）
    useLayoutEffect(() => {
        const load = async () => {
            try {
                const all = await fetchCrmContacts(serverUrl);
                setContacts(all);
                if (product?.source_contact_id) {
                    setSelectedSource(all.find((c) => c.id === product.source_contact_id) || null);
                }
            } catch {
                setContacts([]);
            }
        };
        load();
    }, [serverUrl, product?.source_contact_id]);

    const isValid = name.trim().length > 0;

    const setAttrField = (index: number, field: 'label' | 'value', text: string) => {
        setAttributes((prev) => {
            const next = [...prev];
            if (next[index]) {
                next[index] = {...next[index], [field]: text};
            }
            return next;
        });
    };

    const removeAttrAt = (index: number) => {
        setAttributes((prev) => prev.filter((_, i) => i !== index));
    };

    const addAttr = useCallback(() => {
        setAttributes((prev) => [...prev, {label: '', value: ''}]);
    }, []);

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            name: name.trim(),
            category: category.trim(),
            price: parseFloat(price) || 0,
            attributes: attributes.
                map((a) => ({label: a.label.trim(), value: a.value.trim()} as CrmProductAttribute)).
                filter((a) => a.label && a.value),
            source_contact_id: selectedSource?.id || '',
            remark: remark.trim(),
        };
        const result = isEdit && product ?
            await updateCrmProduct(serverUrl, product.id, formData) :
            await createCrmProduct(serverUrl, formData);
        setSubmitting(false);
        if (result.ok) {
            navigation.goBack();
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'error', defaultMessage: '错误'}),
            result.error || intl.formatMessage({id: 'my_products.save_failed', defaultMessage: '保存失败'}),
        );
    }, [attributes, category, intl, isEdit, isValid, name, navigation, price, product, remark, selectedSource, serverUrl, submitting]);

    const handleDelete = useCallback(() => {
        if (!product) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_products.delete_title', defaultMessage: '删除产品'}),
            intl.formatMessage({id: 'my_products.delete_message', defaultMessage: '确定删除「{name}」？'}, {name: product.name}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_products.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmProduct(serverUrl, product.id);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_products.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [intl, navigation, product, serverUrl]);

    const keyword = pickerSearch.trim().toLowerCase();
    const pickerList = keyword ? contacts.filter((c) => {
        const hay = `${c.name} ${c.contact_name || ''}`.toLowerCase();
        return hay.includes(keyword);
    }) : contacts;

    const renderPickerItem = useCallback((item: CrmContact) => (
        <TouchableOpacity
            style={styles.pickerItem}
            onPress={() => {
                setSelectedSource(item);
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
                {`${item.type === 'supplier' ? '供应商' : '客户'}${item.contact_name ? ` · ${item.contact_name}` : ''}`}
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
                keyboardShouldPersistTaps='handled'
            >
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.name', defaultMessage: '品名'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={name}
                        onChangeText={setName}
                        placeholder={intl.formatMessage({id: 'my_products.name_placeholder', defaultMessage: '如：DTY 75D/36F 低弹'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={200}
                        testID='my_products.form.name'
                    />
                </View>

                <View style={styles.row}>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_products.field.category', defaultMessage: '类别'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={category}
                            onChangeText={setCategory}
                            placeholder={intl.formatMessage({id: 'my_products.category_placeholder', defaultMessage: 'DTY / 型号 / 牌号…'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={50}
                            testID='my_products.form.category'
                        />
                    </View>
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_products.field.price', defaultMessage: '参考价'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={price}
                            onChangeText={setPrice}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_products.form.price'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.source', defaultMessage: '来源（客户/供应商）'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.input}
                        onPress={() => setPickerVisible(true)}
                        testID='my_products.form.source'
                    >
                        <Text
                            style={[styles.input, {borderWidth: 0, paddingVertical: 0}]}
                            numberOfLines={1}
                        >
                            {selectedSource ?
                                `${selectedSource.type === 'supplier' ? '供应商' : '客户'} · ${selectedSource.name}` :
                                intl.formatMessage({id: 'my_products.pick_source', defaultMessage: '选择来源…（可选）'})}
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.attributes', defaultMessage: '属性（规格/颜色/等级等，自定义）'})}
                    </Text>
                    {attributes.map((attr, idx) => (
                        <View
                            key={`attr-${idx}`}
                            style={styles.attrRow}
                        >
                            <TextInput
                                style={styles.attrLabelInput}
                                value={attr.label}
                                onChangeText={(t: string) => setAttrField(idx, 'label', t)}
                                placeholder={intl.formatMessage({id: 'my_products.attr_label', defaultMessage: '属性名'})}
                                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                                maxLength={50}
                                testID={`my_products.form.attr_label.${idx}`}
                            />
                            <TextInput
                                style={styles.attrValueInput}
                                value={attr.value}
                                onChangeText={(t: string) => setAttrField(idx, 'value', t)}
                                placeholder={intl.formatMessage({id: 'my_products.attr_value', defaultMessage: '值'})}
                                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                                maxLength={200}
                                testID={`my_products.form.attr_value.${idx}`}
                            />
                            <TouchableOpacity
                                style={styles.attrRemoveBtn}
                                onPress={() => removeAttrAt(idx)}
                                testID={`my_products.form.attr_remove.${idx}`}
                            >
                                <CompassIcon
                                    name='close'
                                    size={18}
                                    color={changeOpacity(theme.centerChannelColor, 0.4)}
                                />
                            </TouchableOpacity>
                        </View>
                    ))}
                    <TouchableOpacity
                        style={styles.addAttrBtn}
                        onPress={addAttr}
                        testID='my_products.form.attr_add'
                    >
                        <CompassIcon
                            name='plus'
                            size={18}
                            color={theme.buttonBg}
                        />
                        <Text style={styles.addAttrText}>
                            {intl.formatMessage({id: 'my_products.add_attr', defaultMessage: '添加属性'})}
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.remark', defaultMessage: '备注'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={remark}
                        onChangeText={setRemark}
                        placeholder={intl.formatMessage({id: 'my_products.remark_placeholder', defaultMessage: '其他说明'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={500}
                        multiline={true}
                        testID='my_products.form.remark'
                    />
                </View>

                {Boolean(product?.price_history?.length) && (
                    <View style={styles.fieldGroup}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_products.price_history', defaultMessage: '价格历史（旧→新）'})}
                        </Text>
                        {product!.price_history!.map((h, idx) => (
                            <View
                                key={`history-${idx}`}
                                style={styles.historyItem}
                            >
                                <Text style={styles.historyPrice}>{'¥'}{h.price.toLocaleString('zh-CN', {maximumFractionDigits: 2})}</Text>
                                <Text style={styles.historyTime}>{formatNoteTime(h.at)}</Text>
                            </View>
                        ))}
                    </View>
                )}

                {Boolean(product?.raw_text) && (
                    <View style={styles.fieldGroup}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_products.raw', defaultMessage: '整理原文（AI 入库来源）'})}
                        </Text>
                        <Text style={styles.rawText}>{product!.raw_text}</Text>
                    </View>
                )}

                <TouchableOpacity
                    style={[styles.submitButton, (!isValid || submitting) && styles.submitButtonDisabled]}
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    testID='my_products.form.submit'
                >
                    <Text style={styles.submitButtonText}>
                        {submitting ? '...' : intl.formatMessage({id: 'my_products.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>

                {isEdit && (
                    <TouchableOpacity
                        style={styles.deleteButton}
                        onPress={handleDelete}
                        testID='my_products.form.delete'
                    >
                        <Text style={styles.deleteButtonText}>
                            {intl.formatMessage({id: 'my_products.delete', defaultMessage: '删除产品'})}
                        </Text>
                    </TouchableOpacity>
                )}
            </ScrollView>

            {/* 来源联系人选择弹层 */}
            <Modal
                visible={pickerVisible}
                transparent={true}
                animationType='fade'
                onRequestClose={() => setPickerVisible(false)}
            >
                <View style={styles.pickerOverlay}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>
                            {intl.formatMessage({id: 'my_products.pick_source_title', defaultMessage: '选择来源（客户/供应商）'})}
                        </Text>
                        <TextInput
                            style={styles.pickerSearch}
                            value={pickerSearch}
                            onChangeText={setPickerSearch}
                            placeholder={intl.formatMessage({id: 'my_products.pick_search', defaultMessage: '搜索名称/联系人'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_products.picker.search'
                        />
                        <ScrollView showsVerticalScrollIndicator={false}>
                            {pickerList.length === 0 ? (
                                <Text
                                    style={[styles.pickerItemSub, {paddingVertical: 16, textAlign: 'center'}]}
                                >
                                    {contacts.length === 0 ?
                                        intl.formatMessage({id: 'my_products.pick_empty', defaultMessage: '还没有客户/供应商，先去首页添加'}) :
                                        intl.formatMessage({id: 'my_products.pick_no_match', defaultMessage: '没有匹配的联系人'})}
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

export default MyProductFormScreen;
