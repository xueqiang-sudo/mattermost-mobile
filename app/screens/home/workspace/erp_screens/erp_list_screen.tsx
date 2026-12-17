// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    RefreshControl,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import type {StackNavigationProp} from '@react-navigation/stack';

type FieldConfig = {
    key: string;
    label?: string;
    format?: (value: any, item: any) => string;
};

type TabConfig = {
    key: string;
    label: string;
    filters: any[][];
};

type ErpListScreenProps = {
    navigation: StackNavigationProp<any>;
    title: string;
    fetchFn: (serverUrl: string, filtersOrOffset?: any, offset?: number) => Promise<any[]>;
    fields: FieldConfig[];
    tabs?: TabConfig[];
    searchPlaceholder?: string;
    onItemPress?: (item: any, navigation: any) => void;
    canCreate?: boolean;
    onCreate?: (navigation: any) => void;
    canDelete?: boolean;
    onDelete?: (item: any, refresh: () => void) => void;
    /** 状态徽标读取的字段（默认 status；开机单用 startup_phase） */
    statusKey?: string;
    /** 状态→主题键颜色映射（与内置 STATUS_COLORS 合并） */
    statusColors?: Record<string, {bg: number; key: string}>;
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    tabs: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingTop: 8,
        gap: 8,
    },
    tab: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    tabActive: {
        backgroundColor: theme.buttonBg,
    },
    tabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    tabTextActive: {
        color: theme.buttonColor,
    },
    searchContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    searchInput: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
    card: {
        marginHorizontal: 16,
        marginBottom: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderRadius: 10,
        padding: 14,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    cardTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 4,
    },
    cardRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 2,
    },
    cardLabel: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    cardValue: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
    },
    statusText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    progressBar: {
        height: 4,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        borderRadius: 2,
        marginTop: 8,
        overflow: 'hidden',
    },
    progressFill: {
        height: 4,
        borderRadius: 2,
        backgroundColor: theme.buttonBg,
    },
    loading: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: theme.sidebarBg,
    },
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.sidebarText,
        flex: 1,
    },
    addButton: {
        padding: 8,
    },
}));

const STATUS_COLORS: Record<string, {bg: number; key: string}> = {
    Completed: {bg: 0.12, key: 'onlineIndicator'},
    Closed: {bg: 0.12, key: 'onlineIndicator'},
    Paid: {bg: 0.12, key: 'onlineIndicator'},
    Delivered: {bg: 0.12, key: 'onlineIndicator'},
    Cancelled: {bg: 0.08, key: 'centerChannelColor'},
    Draft: {bg: 0.08, key: 'centerChannelColor'},
    'In Process': {bg: 0.12, key: 'buttonBg'},
    'Not Started': {bg: 0.08, key: 'centerChannelColor'},
    Overdue: {bg: 0.12, key: 'errorTextColor'},
    Open: {bg: 0.12, key: 'buttonBg'},
    'Work In Progress': {bg: 0.12, key: 'buttonBg'},
    'On Hold': {bg: 0.12, key: 'errorTextColor'},
    // 开机单生产阶段（中文）
    '待上机': {bg: 0.08, key: 'centerChannelColor'},
    '上机中': {bg: 0.12, key: 'buttonBg'},
    '生产中': {bg: 0.12, key: 'onlineIndicator'},
    '已完成': {bg: 0.12, key: 'onlineIndicator'},
};

function getStatusColor(status: string, theme: Theme, extraColors?: Record<string, {bg: number; key: string}>): string {
    const config = (extraColors && extraColors[status]) || STATUS_COLORS[status];
    if (!config) {return theme.buttonBg;}
    return (theme as any)[config.key] || theme.buttonBg;
}

const ErpListScreen = ({
    navigation,
    title,
    fetchFn,
    fields,
    tabs,
    searchPlaceholder,
    onItemPress,
    canCreate,
    onCreate,
    canDelete,
    onDelete,
    statusKey,
    statusColors,
}: ErpListScreenProps) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);

    const [data, setData] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const [search, setSearch] = useState('');

    const [erpAccessDenied, setErpAccessDenied] = useState(false);

    useLayoutEffect(() => {
        navigation.setOptions({
            title,
            headerRight: canCreate && onCreate ? () => (
                <TouchableOpacity style={styles.addButton} onPress={() => onCreate(navigation)} activeOpacity={0.8}>
                    <CompassIcon name='plus' size={24} color={theme.sidebarText}/>
                </TouchableOpacity>
            ) : undefined,
        });
    }, [navigation, title, canCreate, onCreate, theme, styles.addButton]);

    const loadData = useCallback(async (tabIndex = activeTab, reset = true) => {
        setErpAccessDenied(false);
        try {
            const filters = tabs?.[tabIndex]?.filters || [];
            const result = await fetchFn(serverUrl, filters.length > 0 ? filters : 0, 0);
            setData(Array.isArray(result) ? result : []);
        } catch (e: any) {
            if (e?.message === 'ERP_ACCESS_DENIED') {
                setErpAccessDenied(true);
            } else {
                Alert.alert(
                    intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                    e?.message || String(e),
                );
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [serverUrl, fetchFn, activeTab, tabs]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const handleTabChange = useCallback((index: number) => {
        setActiveTab(index);
        setLoading(true);
        loadData(index);
    }, [loadData]);

    const handleRefresh = useCallback(() => {
        setRefreshing(true);
        loadData();
    }, [loadData]);

    const filteredData = search
        ? data.filter((item) => {
            const searchStr = fields.map((f) => String(item[f.key] || '')).join(' ').toLowerCase();
            return searchStr.includes(search.toLowerCase());
        })
        : data;

    const renderItem = useCallback(({item}: {item: any}) => {
        // 状态徽标：默认读 item.status；statusKey 指定时读该字段（如开机单 startup_phase）
        const effectiveStatusKey = statusKey || 'status';
        const statusField = fields.find((f) => f.key === effectiveStatusKey);
        const status = item[effectiveStatusKey];
        const statusColor = status ? getStatusColor(String(status), theme, statusColors) : undefined;

        return (
            <TouchableOpacity
                style={styles.card}
                activeOpacity={0.7}
                onPress={() => onItemPress?.(item, navigation)}
                onLongPress={canDelete && onDelete ? () => {
                    Alert.alert(
                        intl.formatMessage({id: 'erp.delete_confirm_title', defaultMessage: 'Delete'}),
                        intl.formatMessage({id: 'erp.delete_confirm', defaultMessage: 'Are you sure?'}, {name: item.name || ''}),
                        [
                            {text: intl.formatMessage({id: 'cancel', defaultMessage: 'Cancel'}), style: 'cancel'},
                            {text: intl.formatMessage({id: 'delete', defaultMessage: 'Delete'}), style: 'destructive', onPress: () => onDelete(item, handleRefresh)},
                        ],
                    );
                } : undefined}
            >
                <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                        {fields[0]?.format ? fields[0].format(item[fields[0].key], item) : item[fields[0].key]}
                    </Text>
                    {status && (
                        <View style={[styles.statusBadge, {backgroundColor: changeOpacity(statusColor, 0.12)}]}>
                            <Text style={[styles.statusText, {color: statusColor}]}>
                                {statusField?.format ? statusField.format(status, item) : status}
                            </Text>
                        </View>
                    )}
                </View>
                {fields.slice(1).map((field) => (
                    <View key={field.key} style={styles.cardRow}>
                        <Text style={styles.cardLabel}>{field.label || field.key}</Text>
                        <Text style={styles.cardValue}>
                            {field.format ? field.format(item[field.key], item) : String(item[field.key] || '-')}
                        </Text>
                    </View>
                ))}
                {item.qty != null && item.produced_qty != null && (
                    <View style={styles.progressBar}>
                        <View style={[styles.progressFill, {width: `${Math.min(100, Math.round((item.produced_qty / item.qty) * 100))}%`}]} />
                    </View>
                )}
                {item.percent_complete != null && (
                    <View style={styles.progressBar}>
                        <View style={[styles.progressFill, {width: `${Math.min(100, item.percent_complete)}%`}]} />
                    </View>
                )}
            </TouchableOpacity>
        );
    }, [fields, styles, theme, onItemPress, canDelete, onDelete, handleRefresh, intl, statusKey, statusColors]);

    if (loading) {
        return (
            <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
                <View style={styles.loading}>
                    <ActivityIndicator size='large' color={theme.buttonBg}/>
                </View>
            </SafeAreaView>
        );
    }

    if (erpAccessDenied) {
        return (
            <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
                <View style={styles.empty}>
                    <CompassIcon name='alert-circle-outline' size={48} color={changeOpacity(theme.centerChannelColor, 0.32)}/>
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'erp.access_denied', defaultMessage: 'No ERP access. Please contact your administrator to link your phone number with ERP credentials.'})}
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
            {tabs && tabs.length > 1 && (
                <View style={styles.tabs}>
                    {tabs.map((tab, i) => (
                        <TouchableOpacity
                            key={tab.key}
                            style={[styles.tab, i === activeTab && styles.tabActive]}
                            onPress={() => handleTabChange(i)}
                        >
                            <Text style={[styles.tabText, i === activeTab && styles.tabTextActive]}>{tab.label}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            )}
            {searchPlaceholder && (
                <View style={styles.searchContainer}>
                    <TextInput
                        style={styles.searchInput}
                        placeholder={searchPlaceholder}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.32)}
                        value={search}
                        onChangeText={setSearch}
                    />
                </View>
            )}
            <FlatList
                data={filteredData}
                renderItem={renderItem}
                keyExtractor={(item) => item.name || item.id || String(Math.random())}
                contentContainerStyle={{paddingBottom: 20}}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh}/>}
            />
        </SafeAreaView>
    );
};

export default ErpListScreen;
