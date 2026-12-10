// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 产品 新增/编辑表单：类别可下拉选历史输入过/可手输 + 动态属性行；保存按钮在 header 右上角
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, ScrollView, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    createCrmProduct,
    fetchCrmProducts,
    updateCrmProduct,
    type CrmProduct,
    type CrmProductAttribute,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmProductForm: {mode: 'create' | 'edit'; product?: CrmProduct};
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
    categoryWrap: {
        position: 'relative',
    },

    // 下拉打开时提升整个容器层级：RN 的 zIndex 只在同级间生效，
    // 不提升父容器的话后面的字段（产品名称等）会盖住绝对定位的下拉菜单
    categoryWrapOpen: {
        zIndex: 10,
        elevation: 10,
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
        top: 44,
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

/** 历史类别聚合（提到模块级避免 useEffect 内三层嵌套回调） */
const uniqueCategories = (products: CrmProduct[]) => Array.from(new Set(products.map((p) => p.category).filter(Boolean) as string[]));

const MyProductFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmProductForm'>>();

    const {mode, product} = route.params;
    const isEdit = mode === 'edit';

    const [category, setCategory] = useState(product?.category || '');
    const [name, setName] = useState(product?.name || '');
    const [price, setPrice] = useState(product?.price ? String(product.price) : '');
    const [uom, setUom] = useState(product?.uom || '');
    const [remark, setRemark] = useState(product?.remark || '');
    const [attributes, setAttributes] = useState<Array<{label: string; value: string}>>(
        (product?.attributes || []).map((a) => ({label: a.label, value: a.value})),
    );

    // 类别候选：历史输入过的类别（从产品列表聚合）
    const [categories, setCategories] = useState<string[]>([]);
    const [catListOpen, setCatListOpen] = useState(false);

    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        let mounted = true;
        fetchCrmProducts(serverUrl).then((list) => {
            if (mounted) {
                setCategories(uniqueCategories(list));
            }
        }).catch(() => {
            // 候选加载失败不影响手输
        });
        return () => {
            mounted = false;
        };
    }, [serverUrl]);

    // 输入过滤候选（空输入显示全部；排除与当前输入完全一致的项）
    const catSuggestions = categories.filter((c) => {
        if (c === category.trim()) {
            return false;
        }
        const kw = category.trim().toLowerCase();
        return !kw || c.toLowerCase().includes(kw);
    });

    const selectCategory = useCallback((cat: string) => {
        setCategory(cat);
        setCatListOpen(false);
    }, []);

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
            uom: uom.trim(),
            price: parseFloat(price) || 0,
            attributes: attributes.
                map((a) => ({label: a.label.trim(), value: a.value.trim()} as CrmProductAttribute)).
                filter((a) => a.label && a.value),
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
    }, [attributes, category, intl, isEdit, isValid, name, navigation, price, product, remark, serverUrl, submitting, uom]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_products.edit_title', defaultMessage: '编辑产品'}) :
                intl.formatMessage({id: 'my_products.create_title', defaultMessage: '添加产品'}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    style={styles.headerSaveButton}
                    testID='my_products.form.submit'
                >
                    <Text
                        style={[styles.headerSaveText, (!isValid || submitting) && styles.headerSaveTextDisabled]}
                    >
                        {submitting ? '...' : intl.formatMessage({id: 'my_products.save', defaultMessage: '保存'})}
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
                        {intl.formatMessage({id: 'my_products.field.category', defaultMessage: '产品类别'})}
                    </Text>
                    <View style={[styles.categoryWrap, catListOpen && styles.categoryWrapOpen]}>
                        <TextInput
                            style={[styles.input, styles.inputWithTrailing]}
                            value={category}
                            onChangeText={(t: string) => {
                                setCategory(t);
                                setCatListOpen(true);
                            }}
                            onFocus={() => setCatListOpen(true)}
                            onBlur={() => setTimeout(() => setCatListOpen(false), 150)}
                            placeholder={intl.formatMessage({id: 'my_products.category_placeholder', defaultMessage: '可输入或下拉选择历史类别'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={50}
                            testID='my_products.form.category'
                        />
                        <TouchableOpacity
                            style={styles.chevron}
                            onPress={() => setCatListOpen((open) => !open)}
                            testID='my_products.form.category_toggle'
                        >
                            <CompassIcon
                                name='chevron-down'
                                size={20}
                                color={changeOpacity(theme.centerChannelColor, 0.4)}
                            />
                        </TouchableOpacity>
                        {catListOpen && catSuggestions.length > 0 && (
                            <View style={styles.dropdown}>
                                <ScrollView
                                    nestedScrollEnabled={true}
                                    showsVerticalScrollIndicator={false}
                                    keyboardShouldPersistTaps='always'
                                >
                                    {catSuggestions.slice(0, 8).map((cat) => (
                                        <TouchableOpacity
                                            key={cat}
                                            style={styles.dropdownItem}
                                            onPress={() => selectCategory(cat)}
                                            testID={`my_products.form.category_option.${cat}`}
                                        >
                                            <Text
                                                style={styles.dropdownItemText}
                                                numberOfLines={1}
                                            >
                                                {cat}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            </View>
                        )}
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.name', defaultMessage: '产品名称'})}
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
                    <View style={[styles.fieldGroup, styles.rowItem]}>
                        <Text style={styles.label}>
                            {intl.formatMessage({id: 'my_products.field.uom', defaultMessage: '单位'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={uom}
                            onChangeText={setUom}
                            placeholder={intl.formatMessage({id: 'my_products.uom_placeholder', defaultMessage: '吨 / kg / 米 / 码 / 万米…'})}
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            maxLength={20}
                            testID='my_products.form.uom'
                        />
                    </View>
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_products.field.attributes', defaultMessage: '产品属性（规格/颜色/等级等，自定义）'})}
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
                        {intl.formatMessage({id: 'my_products.field.remark', defaultMessage: '产品备注'})}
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
            </ScrollView>

        </SafeAreaView>
    );
};

export default MyProductFormScreen;
