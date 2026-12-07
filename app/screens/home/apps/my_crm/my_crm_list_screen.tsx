// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人客户/供应商列表（type 参数区分客户管理/供应商管理，同一实现）

import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {ActivityIndicator, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {fetchCrmContacts, type CrmContact, type CrmContactType} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

type Params = {
    MyCrmContacts: {type: CrmContactType};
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
    searchInput: {
        marginHorizontal: 16,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },
    card: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 16,
        marginBottom: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 6,
    },
    cardIcon: {
        marginRight: 8,
    },
    cardName: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    cardContact: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    cardRemark: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 4,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        marginTop: 12,
    },
}));

const typeLabel = (intl: IntlShape, type: CrmContactType) => {
    if (type === 'supplier') {
        return intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: '供应商'});
    }
    return intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: '客户'});
};

const MyCrmListScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();
    const route = useRoute<RouteProp<Params, 'MyCrmContacts'>>();

    const type: CrmContactType = route.params?.type === 'supplier' ? 'supplier' : 'customer';

    const [contacts, setContacts] = useState<CrmContact[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        navigation.setOptions({title: typeLabel(intl, type)});
    }, [navigation, intl, type]);

    // 每次进入页面都刷新（编辑/新增返回后立即反映）
    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const data = await fetchCrmContacts(serverUrl, type);
                    if (mounted) {
                        setContacts(data);
                    }
                } catch {
                    if (mounted) {
                        setContacts([]);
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
        }, [serverUrl, type]),
    );

    const handleAdd = useCallback(() => {
        navigation.navigate(Screens.MY_CRM_CONTACT_FORM, {mode: 'create', type});
    }, [navigation, type]);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={handleAdd}
                    testID='my_crm.add_button'
                >
                    <CompassIcon
                        name='plus'
                        size={24}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, handleAdd, theme]);

    const keyword = search.trim().toLowerCase();
    const filtered = keyword ? contacts.filter((c) => {
        const hay = `${c.name} ${c.contact_name || ''} ${c.phone || ''} ${c.remark || ''}`.toLowerCase();
        return hay.includes(keyword);
    }) : contacts;

    const handlePress = useCallback((contact: CrmContact) => {
        navigation.navigate(Screens.MY_CRM_CONTACT_DETAIL, {contactId: contact.id, type});
    }, [navigation, type]);

    const renderItem = useCallback(({item}: {item: CrmContact}) => (
        <TouchableOpacity
            style={styles.card}
            onPress={() => handlePress(item)}
            activeOpacity={0.7}
            testID={`my_crm.contact.${item.id}`}
        >
            <View style={styles.cardHeader}>
                <CompassIcon
                    style={styles.cardIcon}
                    name={type === 'supplier' ? 'truck-outline' : 'account-tie-outline'}
                    size={22}
                    color={theme.buttonBg}
                />
                <Text
                    style={styles.cardName}
                    numberOfLines={1}
                >
                    {item.name}
                </Text>
            </View>
            {(item.contact_name || item.phone) && (
                <Text
                    style={styles.cardContact}
                    numberOfLines={1}
                >
                    {[item.contact_name, item.phone].filter(Boolean).join(' · ')}
                </Text>
            )}
            {item.remark ? (
                <Text
                    style={styles.cardRemark}
                    numberOfLines={1}
                >
                    {item.remark}
                </Text>
            ) : null}
        </TouchableOpacity>
    ), [styles, handlePress, theme, type]);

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

    return (
        <SafeAreaView
            style={styles.container}
            edges={['bottom', 'left', 'right']}
        >
            <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder={intl.formatMessage({id: 'my_crm.search_placeholder', defaultMessage: '搜索名称 / 联系人 / 电话'})}
                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                testID='my_crm.search'
            />
            {filtered.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <CompassIcon
                        name={type === 'supplier' ? 'truck-outline' : 'account-tie-outline'}
                        size={48}
                        color={changeOpacity(theme.centerChannelColor, 0.24)}
                    />
                    <Text style={styles.emptyText}>
                        {contacts.length === 0 ?
                            intl.formatMessage({
                                id: 'my_crm.empty',
                                defaultMessage: '暂无{type}，点右上角 + 添加',
                            }, {type: typeLabel(intl, type)}) :
                            intl.formatMessage({id: 'my_crm.no_match', defaultMessage: '没有匹配的结果'})}
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={filtered}
                    renderItem={renderItem}
                    keyExtractor={(item: CrmContact) => item.id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_crm.list'
                />
            )}
        </SafeAreaView>
    );
};

export default MyCrmListScreen;
