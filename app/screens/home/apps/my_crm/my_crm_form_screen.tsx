// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 客户/供应商 新增/编辑表单

import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {Alert, ScrollView, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {createCrmContact, updateCrmContact, type CrmContact, type CrmContactType} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmContactForm: {mode: 'create' | 'edit'; type: CrmContactType; contact?: CrmContact};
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
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
    },
    label: {
        width: 60,
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginRight: 8,
    },
    required: {
        color: theme.errorTextColor,
    },
    input: {
        flex: 1,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: theme.centerChannelColor,
        ...typography('Body', 200, 'Regular'),
    },
    textArea: {
        minHeight: 100,
        textAlignVertical: 'top',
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

const MyCrmContactFormScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmContactForm'>>();

    const {mode, type, contact} = route.params;
    const isEdit = mode === 'edit';

    const [name, setName] = useState(contact?.name || '');
    const [contactName, setContactName] = useState(contact?.contact_name || '');
    const [phone, setPhone] = useState(contact?.phone || '');
    const [address, setAddress] = useState(contact?.address || '');
    const [remark, setRemark] = useState(contact?.remark || '');
    const [submitting, setSubmitting] = useState(false);

    const typeLabel = type === 'supplier' ?
        intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: '供应商'}) :
        intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: '客户'});

    const isValid = name.trim().length > 0 && contactName.trim().length > 0 && phone.trim().length > 0;

    const handleSubmit = useCallback(async () => {
        if (!isValid || submitting) {
            return;
        }
        setSubmitting(true);
        const formData = {
            type,
            name: name.trim(),
            contact_name: contactName.trim(),
            phone: phone.trim(),
            address: address.trim(),
            remark: remark.trim(),
        };
        const result = isEdit && contact ?
            await updateCrmContact(serverUrl, contact.id, formData) :
            await createCrmContact(serverUrl, formData);
        setSubmitting(false);
        if (result.ok) {
            navigation.goBack();
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'error', defaultMessage: '错误'}),
            result.error || intl.formatMessage({id: 'my_crm.save_failed', defaultMessage: '保存失败'}),
        );
    }, [address, contact, contactName, intl, isEdit, isValid, name, navigation, phone, remark, serverUrl, submitting, type]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: isEdit ?
                intl.formatMessage({id: 'my_crm.edit_title', defaultMessage: '编辑{type}'}, {type: typeLabel}) :
                intl.formatMessage({id: 'my_crm.create_title', defaultMessage: '添加{type}'}, {type: typeLabel}),
            headerRight: () => (
                <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={!isValid || submitting}
                    style={styles.headerSaveButton}
                    testID='my_crm.form.submit'
                >
                    <Text
                        style={[styles.headerSaveText, (!isValid || submitting) && styles.headerSaveTextDisabled]}
                    >
                        {submitting ? '...' : intl.formatMessage({id: 'my_crm.save', defaultMessage: '保存'})}
                    </Text>
                </TouchableOpacity>
            ),
        });
    }, [navigation, intl, isEdit, typeLabel, handleSubmit, isValid, styles, submitting]);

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
                        {intl.formatMessage({id: 'my_crm.field.name', defaultMessage: '名称'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={name}
                        onChangeText={setName}
                        placeholder={type === 'supplier' ?
                            intl.formatMessage({id: 'my_crm.name_placeholder_supplier', defaultMessage: '供应商名称，如：宁波某某纺织'}) :
                            intl.formatMessage({id: 'my_crm.name_placeholder_customer', defaultMessage: '客户名称，如：苏州某某贸易'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_crm.form.name'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_crm.field.contact', defaultMessage: '联系人'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={contactName}
                        onChangeText={setContactName}
                        placeholder={intl.formatMessage({id: 'my_crm.contact_placeholder', defaultMessage: '姓名'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={50}
                        testID='my_crm.form.contact_name'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_crm.field.phone', defaultMessage: '电话'})}
                        <Text style={styles.required}>{' *'}</Text>
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={phone}
                        onChangeText={setPhone}
                        placeholder={intl.formatMessage({id: 'my_crm.phone_placeholder', defaultMessage: '手机号 / 座机'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        keyboardType='phone-pad'
                        maxLength={30}
                        testID='my_crm.form.phone'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_crm.field.address', defaultMessage: '地址'})}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={address}
                        onChangeText={setAddress}
                        placeholder={intl.formatMessage({id: 'my_crm.address_placeholder', defaultMessage: '公司地址'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        maxLength={100}
                        testID='my_crm.form.address'
                    />
                </View>

                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {intl.formatMessage({id: 'my_crm.field.remark', defaultMessage: '备注'})}
                    </Text>
                    <TextInput
                        style={[styles.input, styles.textArea]}
                        value={remark}
                        onChangeText={setRemark}
                        placeholder={intl.formatMessage({id: 'my_crm.remark_placeholder', defaultMessage: '结算方式、合作情况等'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        multiline={true}
                        textAlignVertical='top'
                        maxLength={500}
                        testID='my_crm.form.remark'
                    />
                </View>

            </ScrollView>
        </SafeAreaView>
    );
};

export default MyCrmContactFormScreen;
