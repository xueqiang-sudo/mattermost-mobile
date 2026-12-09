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
import {goToScreen} from '@screens/navigation';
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
        marginTop: 16,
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
    cardName: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 4,
    },
    cardField: {
        ...typography('Body', 100, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        marginTop: 2,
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
    },
}));

const typeLabel = (intl: IntlShape, type: CrmContactType) => {
    if (type === 'supplier') {
        return intl.formatMessage({id: 'my_crm.type.supplier', defaultMessage: '供应商'});
    }
    return intl.formatMessage({id: 'my_crm.type.customer', defaultMessage: '客户'});
};

const screenTitle = (intl: IntlShape, type: CrmContactType) => {
    if (type === 'supplier') {
        return intl.formatMessage({id: 'my_crm.title.supplier', defaultMessage: '供应商管理'});
    }
    return intl.formatMessage({id: 'my_crm.title.customer', defaultMessage: '客户管理'});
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

    /** 右上角机器人：打开 AI 助手（huaxian_bot）并预选「客户/供应商」技能（与其他列表页同款） */
    const openBotChat = useCallback(() => {
        goToScreen(
            Screens.WORKSPACE_BOT_CHAT,
            'AI助手',
            {botUsername: 'huaxian_bot', title: 'AI助手', showCollabMenu: true, initialSkill: type},
            {topBar: {visible: false}},
        );
    }, [type]);

    useLayoutEffect(() => {
        navigation.setOptions({
            title: screenTitle(intl, type),
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openBotChat}
                    testID='my_crm_contacts.bot_button'
                >
                    <CompassIcon
                        name='robot-happy'
                        size={24}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, intl, type, openBotChat, theme]);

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
        const hay = `${c.name} ${c.contact_name || ''} ${c.phone || ''} ${c.address || ''} ${c.remark || ''}`.toLowerCase();
        return hay.includes(keyword);
    }) : contacts;

    const handlePress = useCallback((contact: CrmContact) => {
        navigation.navigate(Screens.MY_CRM_CONTACT_FORM, {mode: 'edit', type, contact});
    }, [navigation, type]);

    const nameLabel = type === 'supplier' ?
        intl.formatMessage({id: 'my_crm.field.supplier_name', defaultMessage: '供应商名称'}) :
        intl.formatMessage({id: 'my_crm.field.customer_name', defaultMessage: '客户名称'});

    const renderItem = useCallback(({item}: {item: CrmContact}) => (
        <TouchableOpacity
            style={styles.card}
            onPress={() => handlePress(item)}
            activeOpacity={0.7}
            testID={`my_crm.contact.${item.id}`}
        >
            <Text
                style={styles.cardName}
                numberOfLines={1}
            >
                {nameLabel}：{item.name}
            </Text>
            {item.contact_name ? (
                <Text style={styles.cardField} numberOfLines={1}>
                    {intl.formatMessage({id: 'my_crm.field.contact', defaultMessage: '联系人'})}：{item.contact_name}
                </Text>
            ) : null}
            {item.phone ? (
                <Text style={styles.cardField} numberOfLines={1}>
                    {intl.formatMessage({id: 'my_crm.field.phone', defaultMessage: '电话'})}：{item.phone}
                </Text>
            ) : null}
            {item.address ? (
                <Text style={styles.cardField} numberOfLines={1}>
                    {intl.formatMessage({id: 'my_crm.field.address', defaultMessage: '地址'})}：{item.address}
                </Text>
            ) : null}
            {item.remark ? (
                <Text style={styles.cardField} numberOfLines={1}>
                    {intl.formatMessage({id: 'my_crm.field.remark', defaultMessage: '备注'})}：{item.remark}
                </Text>
            ) : null}
        </TouchableOpacity>
    ), [styles, handlePress, intl, nameLabel]);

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
