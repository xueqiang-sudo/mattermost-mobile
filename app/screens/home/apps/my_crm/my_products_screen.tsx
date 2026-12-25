// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人产品列表（动态字段；AI 助手对话自动入库 + 手动维护）
// 2026-12-25 品名可重复（对齐 webapp）：全部/按品名分组两视图 + 统计条 +
// 编号徽章（编号是唯一定位句柄，AI 聊天里改/删用编号）
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useMemo, useState} from 'react';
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

/** 列表条目：分组模式下混排 组头 + 产品卡 */
type ListEntry =
    | {type: 'header'; key: string; name: string; count: number; qty: number; collapsed: boolean}
    | {type: 'item'; key: string; product: CrmProduct};

type ViewMode = 'all' | 'group';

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
        marginBottom: 8,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    toolbarRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginBottom: 8,
    },
    viewToggle: {
        flexDirection: 'row',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 8,
        overflow: 'hidden',
    },
    viewBtn: {
        paddingHorizontal: 12,
        paddingVertical: 5,
        backgroundColor: 'transparent',
    },
    viewBtnActive: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
    },
    viewBtnText: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    viewBtnTextActive: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
    },
    statsText: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginHorizontal: 16,
        marginBottom: 8,
    },
    errorBanner: {
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: changeOpacity(theme.errorTextColor, 0.4),
        backgroundColor: changeOpacity(theme.errorTextColor, 0.08),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    errorBannerText: {
        ...typography('Body', 75, 'Regular'),
        color: theme.errorTextColor,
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
    codeChip: {
        borderRadius: 4,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        paddingHorizontal: 6,
        paddingVertical: 1,
        marginRight: 8,
    },
    codeText: {
        ...typography('Body', 50, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    priceBadge: {
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        backgroundColor: changeOpacity(theme.buttonBg, 0.14),
        marginLeft: 8,
    },
    priceBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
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
    deleteBtn: {
        padding: 4,
    },
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
        paddingHorizontal: 12,
        paddingVertical: 9,
        marginBottom: 10,
    },
    groupTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    groupCount: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginLeft: 8,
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
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [viewMode, setViewMode] = useState<ViewMode>('all');
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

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
                        setError(null);
                    }
                } catch (err) {
                    // 对齐 webapp collab_products_tab：加载失败显示错误条，不静默成空列表
                    if (mounted) {
                        setError(err instanceof Error ? err.message : String(err));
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

    const emptyNode = (
        <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: 'my_products.empty', defaultMessage: '暂无数据'})}
            </Text>
        </View>
    );

    const keyword = search.trim().toLowerCase();
    const filtered = keyword ?
        products.filter((p) => `${p.name}`.toLowerCase().includes(keyword)) :
        products;

    // 统计 + 按品名分组（品名可重复：同名多条各带编号）
    const stats = useMemo(() => ({
        count: filtered.length,
        qty: filtered.reduce((sum, p) => sum + (p.qty || 0), 0),
    }), [filtered]);

    /** 分组模式 FlatList 数据：组头 + 展开的组内产品卡（混排条目） */
    const groupEntries = useMemo(() => {
        const map = new Map<string, CrmProduct[]>();
        for (const p of filtered) {
            const arr = map.get(p.name) || [];
            arr.push(p);
            map.set(p.name, arr);
        }
        const entries: ListEntry[] = [];
        for (const [name, items] of map) {
            const collapsed = Boolean(collapsedGroups[name]);
            entries.push({
                type: 'header',
                key: `g:${name}`,
                name,
                count: items.length,
                qty: items.reduce((sum, p) => sum + (p.qty || 0), 0),
                collapsed,
            });
            if (!collapsed) {
                for (const p of items) {
                    entries.push({type: 'item', key: p.id, product: p});
                }
            }
        }
        return entries;
    }, [filtered, collapsedGroups]);

    const toggleGroup = useCallback((name: string) => {
        setCollapsedGroups((prev) => ({...prev, [name]: !prev[name]}));
    }, []);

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

    // 对齐 webapp collab_products_tab 卡片：头部=编号+品名+价格徽章+删除，meta=数量/单位
    const renderProductCard = useCallback((item: CrmProduct) => (
        <TouchableOpacity
            style={styles.card}
            onPress={() => handlePress(item)}
            activeOpacity={0.7}
            testID={`my_products.product.${item.id}`}
        >
            <View style={styles.cardHeader}>
                <View style={styles.codeChip}>
                    <Text style={styles.codeText}>{item.id}</Text>
                </View>
                <Text
                    style={styles.cardTitle}
                    numberOfLines={2}
                >
                    {item.name}
                </Text>
                {item.price > 0 && (
                    <View style={styles.priceBadge}>
                        <Text style={styles.priceBadgeText}>{`¥${formatPrice(item.price)}`}</Text>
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
                {Boolean(item.qty) && (
                    <Text style={styles.metaText}>
                        {`${intl.formatMessage({id: 'my_products.field.qty', defaultMessage: '数量'})}: `}
                        <Text style={styles.metaValue}>{item.qty}</Text>
                    </Text>
                )}
                {item.uom ? (
                    <Text style={styles.metaText}>
                        {`${intl.formatMessage({id: 'my_products.field.uom', defaultMessage: '单位'})}: `}
                        <Text style={styles.metaValue}>{item.uom}</Text>
                    </Text>
                ) : null}
            </View>
        </TouchableOpacity>
    ), [styles, handlePress, handleDelete, intl, theme]);

    const renderItem = useCallback(({item}: {item: ListEntry}) => {
        if (item.type === 'header') {
            return (
                <TouchableOpacity
                    style={styles.groupHeader}
                    onPress={() => toggleGroup(item.name)}
                    activeOpacity={0.7}
                    testID={`my_products.group.${item.name}`}
                >
                    <CompassIcon
                        name={item.collapsed ? 'chevron-right' : 'chevron-down'}
                        size={18}
                        color={changeOpacity(theme.centerChannelColor, 0.56)}
                    />
                    <Text
                        style={styles.groupTitle}
                        numberOfLines={1}
                    >
                        {item.name}
                    </Text>
                    <Text style={styles.groupCount}>
                        {intl.formatMessage(
                            {id: 'my_products.group_count', defaultMessage: '{count} 条 · 合计 {qty}'},
                            {count: item.count, qty: item.qty},
                        )}
                    </Text>
                </TouchableOpacity>
            );
        }
        return renderProductCard(item.product);
    }, [styles, toggleGroup, renderProductCard, intl, theme]);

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

            <View style={styles.toolbarRow}>
                <View style={styles.viewToggle}>
                    <TouchableOpacity
                        style={[styles.viewBtn, viewMode === 'all' && styles.viewBtnActive]}
                        onPress={() => setViewMode('all')}
                        testID='my_products.view_all'
                    >
                        <Text style={[styles.viewBtnText, viewMode === 'all' && styles.viewBtnTextActive]}>
                            {intl.formatMessage({id: 'my_products.filter_all', defaultMessage: '全部'})}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.viewBtn, viewMode === 'group' && styles.viewBtnActive]}
                        onPress={() => setViewMode('group')}
                        testID='my_products.view_group'
                    >
                        <Text style={[styles.viewBtnText, viewMode === 'group' && styles.viewBtnTextActive]}>
                            {intl.formatMessage({id: 'my_products.view_by_name', defaultMessage: '按品名分组'})}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            {error ? (
                <View style={styles.errorBanner}>
                    <Text style={styles.errorBannerText}>{error}</Text>
                </View>
            ) : null}

            {filtered.length === 0 ? emptyNode : (
                <React.Fragment>
                    <Text style={styles.statsText}>
                        {intl.formatMessage(
                            {id: 'my_products.stats_summary', defaultMessage: '共 {count} 条 · 总数量 {qty}'},
                            {count: stats.count, qty: stats.qty},
                        )}
                    </Text>
                    <FlatList
                    data={viewMode === 'group' ? groupEntries : filtered.map((p) => ({type: 'item' as const, key: p.id, product: p}))}
                    renderItem={renderItem}
                    keyExtractor={(item: ListEntry) => item.key}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    testID='my_products.list'
                />
                </React.Fragment>
            )}
        </SafeAreaView>
    );
};

export default MyProductsScreen;
