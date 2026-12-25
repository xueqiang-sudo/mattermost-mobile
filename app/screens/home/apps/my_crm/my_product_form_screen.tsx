// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 产品 新增/编辑表单 — 对齐 webapp collab_products_tab：品名（必填）/数量/
// 单位/价格/备注五个字段；产品已去类别（2026-12-24 决策，item_group 不传由
// 插件代理走默认组兜底），数量走 mm_qty；保存按钮在 header 右上角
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
    createCrmProduct,
    updateCrmProduct,
    type CrmProduct,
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
    const [qty, setQty] = useState(product?.qty ? String(product.qty) : '');
    const [uom, setUom] = useState(product?.uom || '');
    const [price, setPrice] = useState(product?.price ? String(product.price) : '');
    const [remark, setRemark] = useState(product?.remark || '');

    const [submitting, setSubmitting] = useState(false);

    const isValid = name.trim().length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            name: name.trim(),
            // 对齐 webapp collab_products_tab：Number() 允许小数数量
            qty: Number(qty) || 0,
            uom: uom.trim(),
            price: Number(price) || 0,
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
    }, [intl, isEdit, isValid, name, navigation, price, product, qty, remark, serverUrl, submitting, uom]);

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
                            {intl.formatMessage({id: 'my_products.field.qty', defaultMessage: '数量'})}
                        </Text>
                        <TextInput
                            style={styles.input}
                            value={qty}
                            onChangeText={setQty}
                            keyboardType='decimal-pad'
                            placeholder='0'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            testID='my_products.form.qty'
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
                        {intl.formatMessage({id: 'my_products.field.price', defaultMessage: '价格'})}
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
            </ScrollView>

        </SafeAreaView>
    );
};

export default MyProductFormScreen;
