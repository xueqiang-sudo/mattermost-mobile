// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 客户/供应商详情：档案 + 编辑/删除

import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    deleteCrmContact,
    fetchCrmContacts,
    type CrmContact,
    type CrmContactType,
} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmContactDetail: {contactId: string; type: CrmContactType};
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        padding: 16,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
    },
    name: {
        ...typography('Heading', 400, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    fieldRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
    },
    fieldLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        width: 72,
    },
    fieldValue: {
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    backBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginTop: 12,
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
    },
    backBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    notesEmpty: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingVertical: 12,
    },
}));

const MyCrmContactDetailScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmContactDetail'>>();

    const {contactId, type} = route.params;

    const [contact, setContact] = useState<CrmContact | null>(null);
    const [loading, setLoading] = useState(true);

    useLayoutEffect(() => {
        navigation.setOptions({title: contact?.name || ''});
    }, [navigation, contact?.name]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    // 个人数据量级小：拉全量后按 id 定位；打样卡片带入的是客户名
                    // （服务端未回传 contact_id），按名称兜底查找
                    const all = await fetchCrmContacts(serverUrl);
                    const found = all.find((c) => c.id === contactId) ||
                        all.find((c) => c.name === contactId) || null;
                    if (mounted) {
                        setContact(found);
                    }
                } catch {
                    if (mounted) {
                        setContact(null);
                    }
                } finally {
                    if (mounted) {
                        setLoading(false);
                    }
                }
            };
            load();
            return () => {
                mounted = false;
            };
        }, [serverUrl, contactId]),
    );

    const handleEdit = useCallback(() => {
        if (!contact) {
            return;
        }
        navigation.navigate(Screens.MY_CRM_CONTACT_FORM, {mode: 'edit', type, contact});
    }, [contact, navigation, type]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleEdit}
                    testID='my_crm.edit_button'
                >
                    <CompassIcon
                        name='pencil-outline'
                        size={22}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, handleEdit, theme]);

    const handleDelete = useCallback(() => {
        if (!contact) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'my_crm.delete_title', defaultMessage: '删除{type}'}, {type: type === 'supplier' ? '供应商' : '客户'}),
            intl.formatMessage({id: 'my_crm.delete_message', defaultMessage: '确定删除「{name}」？跟进记录一并删除。'}, {name: contact.name}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_crm.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        const result = await deleteCrmContact(serverUrl, contact.type, contactId);
                        if (result.ok) {
                            navigation.goBack();
                        } else {
                            Alert.alert(
                                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                                result.error || intl.formatMessage({id: 'my_crm.delete_failed', defaultMessage: '删除失败'}),
                            );
                        }
                    },
                },
            ],
        );
    }, [contact, contactId, intl, navigation, serverUrl, type]);

    if (loading) {
        return (
            <SafeAreaView
                style={styles.container}
                edges={['bottom', 'left', 'right']}
            >
                <View style={styles.loadingContainer}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            </SafeAreaView>
        );
    }

    if (!contact) {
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
                    <Text style={styles.notesEmpty}>
                        {intl.formatMessage({id: 'my_crm.not_found', defaultMessage: '记录不存在或已被删除'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.backBtn}
                        onPress={() => navigation.goBack()}
                    >
                        <Text style={styles.backBtnText}>
                            {intl.formatMessage({id: 'my_crm.back', defaultMessage: '返回'})}
                        </Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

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
                <View style={styles.nameRow}>
                    <Text style={styles.name}>{contact.name}</Text>
                    <TouchableOpacity
                        style={{padding: 8}}
                        onPress={handleDelete}
                        testID='my_crm.delete_button'
                    >
                        <CompassIcon
                            name='trash-can-outline'
                            size={22}
                            color={theme.errorTextColor}
                        />
                    </TouchableOpacity>
                </View>

                {Boolean(contact.contact_name) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.contact', defaultMessage: '联系人'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.contact_name}</Text>
                    </View>
                )}
                {Boolean(contact.phone) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.phone', defaultMessage: '电话'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.phone}</Text>
                    </View>
                )}
                {Boolean(contact.address) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.address', defaultMessage: '地址'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.address}</Text>
                    </View>
                )}
                {Boolean(contact.remark) && (
                    <View style={styles.fieldRow}>
                        <Text style={styles.fieldLabel}>
                            {intl.formatMessage({id: 'my_crm.field.remark', defaultMessage: '备注'})}
                        </Text>
                        <Text style={styles.fieldValue}>{contact.remark}</Text>
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyCrmContactDetailScreen;
