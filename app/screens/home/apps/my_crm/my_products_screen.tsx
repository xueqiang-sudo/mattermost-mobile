// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人产品列表（动态字段；AI 助手对话自动入库 + 手动维护）
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {goToScreen} from '@screens/navigation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {deleteCrmProduct, fetchCrmProducts, type CrmProduct} from './api';

import type {StackNavigationProp} from '@react-navigation/stack';

/** 删除后本地过滤（提到模块级避免 setProducts 内三层嵌套回调） */
const filterOutById = (products: CrmProduct[], id: string) => products.filter((p) => p.id !== id);

const formatPrice = (price: number) => {
    if (!price) {
        return '';
    }
    return price.toLocaleString('zh-CN', {maximumFractionDigits: 2});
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
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4,
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    botBadge: {
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
        marginRight: 6,
    },
    botBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    priceText: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    cardMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 6,
    },
    metaText: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginRight: 12,
    },
    metaValue: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.88),
    },
    metaSpacer: {
        flex: 1,
    },
    deleteBtn: {
        padding: 4,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 60,
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        marginTop: 12,
    },
}));

const MyProductsScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const [products, setProducts] = useState<CrmProduct[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'my_crm.products', defaultMessage: '产品管理'})});
    }, [navigation, intl]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const data = await fetchCrmProducts(serverUrl);
                    if (mounted) {
                        setProducts(data);
                    }
                } catch {
                    if (mounted) {
                        setProducts([]);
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
        }, [serverUrl]),
    );

    /** 右上角 + 号：进 AI 助手 DM，自动选中对应胶囊并预填提示词（对齐 webapp） */
    const openAssistantChat = useCallback(() => {
        goToScreen(Screens.WORKSPACE_BOT_CHAT, 'AI助手', {
            botUsername: 'huaxian_bot',
            title: 'AI助手',
            direct: true,
            presetChip: 'product',
        }, {topBar: {visible: false}});
    }, []);

    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <TouchableOpacity
                    style={{paddingHorizontal: 12, paddingVertical: 6}}
                    onPress={openAssistantChat}
                    testID='my_products.add_button'
                >
                    <CompassIcon
                        name='plus'
                        size={24}
                        color={theme.buttonBg}
                    />
                </TouchableOpacity>
            ),
        });
    }, [navigation, openAssistantChat, theme]);

    const emptyNode = products.length === 0 ? (
        <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: 'my_products.empty', defaultMessage: '暂无产品，点击右上角 + 添加'})}
            </Text>
        </View>
    ) : (
        <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: 'my_products.no_match', defaultMessage: '没有匹配的产品'})}
            </Text>
        </View>
    );

    const keyword = search.trim().toLowerCase();
    const filtered = keyword ?
        products.filter((p) => `${p.name}`.toLowerCase().includes(keyword)) :
        products;

    const handlePress = useCallback((product: CrmProduct) => {
        navigation.navigate(Screens.MY_CRM_PRODUCT_FORM, {mode: 'edit', product});
    }, [navigation]);

    const performDelete = useCallback(async (product: CrmProduct) => {
        const result = await deleteCrmProduct(serverUrl, product.id);
        if (result.ok) {
            setProducts((prev) => filterOutById(prev, product.id));
        } else {
            Alert.alert(
                intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                result.error || intl.formatMessage({id: 'my_products.delete_failed', defaultMessage: '删除失败'}),
            );
        }
    }, [intl, serverUrl]);

    const handleDelete = useCallback((product: CrmProduct) => {
        Alert.alert(
            intl.formatMessage({id: 'my_products.delete_title', defaultMessage: '删除产品'}),
            intl.formatMessage({id: 'my_products.delete_message', defaultMessage: '确定删除「{name}」？'}, {name: product.name}),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'my_products.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: () => performDelete(product),
                },
            ],
        );
    }, [intl, performDelete]);

    const renderItem = useCallback(({item}: {item: CrmProduct}) => (
        <TouchableOpacity
            style={styles.card}
            onPress={() => handlePress(item)}
            activeOpacity={0.7}
            testID={`my_products.product.${item.id}`}
        >
            <View style={styles.cardHeader}>
                <Text
                    style={styles.cardTitle}
                    numberOfLines={2}
                >
                    {item.name}
                </Text>
                {item.from_bot && (
                    <View style={styles.botBadge}>
                        <Text style={styles.botBadgeText}>{'AI'}</Text>
                    </View>
                )}
                <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => handleDelete(item)}
                    testID={`my_products.product_delete.${item.id}`}
                >
                    <CompassIcon
                        name='trash-can-outline'
                        size={18}
                        color={theme.errorTextColor}
                    />
                </TouchableOpacity>
            </View>
            <View style={styles.cardMeta}>
                {Boolean(item.price) && (
                    <Text style={styles.priceText}>{'¥'}{formatPrice(item.price)}{item.uom ? ` / ${item.uom}` : null}</Text>
                )}
                <View style={styles.metaSpacer}/>
                {Boolean(item.qty) && (
                    <Text style={styles.metaText}>
                        {`${intl.formatMessage({id: 'my_products.field.qty', defaultMessage: '数量'})}: `}
                        <Text style={styles.metaValue}>{item.qty}</Text>
                    </Text>
                )}
            </View>
        </TouchableOpacity>
    ), [styles, handlePress, handleDelete, intl, theme]);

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
                placeholder={intl.formatMessage({id: 'my_products.search_placeholder', defaultMessage: '搜索品名'})}
                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                testID='my_products.search'
            />

            {filtered.length === 0 ? emptyNode : (
                <FlatList
                    data={filtered}
                    renderItem={renderItem}
                    keyExtractor={(item: CrmProduct) => item.id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_products.list'
                />
            )}
        </SafeAreaView>
    );
};

export default MyProductsScreen;
