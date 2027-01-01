// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记「档案」目录（对齐 webapp entity_profile 2026-12-31 定稿，mobile
// 单栏适配：webapp 双栏左栏独立成 tab 内容，点名字推档案页屏）。
// 按类型分组（公司/联系人/主题/其他），每组独立分页 50 条 + 组内「加载更多」
// ——任意规模不全量拉；找名字走列表页搜索（服务端 CONTAINS），目录只负责
// 浏览。过滤框纯客户端筛选已加载条目。全部为空时一键「重建档案」。
// 界面语言不出现「实体」：公司/联系人/主题/档案。

import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {goToScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    getGraphEntities,
    rebuildNotebookGraph,
    type GraphEntity,
} from './smart_notebook_api';

type Props = {
    userId: string;
    channelId: string | null;
};

// 类型元数据：分组顺序、图标、类型标签 key（对齐 webapp）
const TYPE_ORDER = ['Company', 'Contact', 'Subject', 'Entity'];
const TYPE_ICON: Record<string, string> = {
    Company: '🏢',
    Contact: '👤',
    Subject: '🔖',
    Entity: '•',
};

const TYPE_LABEL_KEY: Record<string, {id: string; defaultMessage: string}> = {
    Company: {id: 'smart_notebook.type.company', defaultMessage: '公司'},
    Contact: {id: 'smart_notebook.type.contact', defaultMessage: '联系人'},
    Subject: {id: 'smart_notebook.type.subject', defaultMessage: '主题'},
    Entity: {id: 'smart_notebook.type.other', defaultMessage: '其他'},
};

const PAGE_SIZE = 50;

// uuid 去重（旧插件不透传 offset 时会返回相同页，对齐 webapp 防护）
const dedupeByUuid = (list: GraphEntity[]) => list.filter((e, i, arr) => arr.findIndex((x) => x.uuid === e.uuid) === i);

// 每组独立分页状态（组内「加载更多」）
type GroupState = {
    list: GraphEntity[];
    total: number;
    offset: number;
    loading: boolean;
};
const EMPTY_GROUP: GroupState = {list: [], total: 0, offset: 0, loading: false};

const NotebookArchive = ({userId, channelId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [groupStates, setGroupStates] = useState<Record<string, GroupState>>({});
    const [initialized, setInitialized] = useState(false);

    // 「其他」= 未重建存量/兜底类型，默认收起
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({Entity: true});

    // 过滤框：纯客户端筛选已加载条目（不发请求、不清列表，对齐 webapp）
    const [filter, setFilter] = useState('');

    // ── 重建（空态一键迁移存量：清组 + 按原帖全量重灌，后台异步） ──
    const [rebuilding, setRebuilding] = useState(false);
    const [rebuildStarted, setRebuildStarted] = useState(false);
    const handleRebuild = useCallback(async () => {
        if (!userId || rebuilding) {
            return;
        }
        setRebuilding(true);
        try {
            await rebuildNotebookGraph(serverUrl, userId);
            setRebuildStarted(true);
        } catch {
            // 失败静默——用户可重试
        } finally {
            setRebuilding(false);
        }
    }, [serverUrl, userId, rebuilding]);

    // ── 单组加载（type 分页）；失败保留已有列表。
    // 防护（对齐 webapp loadGroup）：旧插件不透传 type 时返回全量列表——按
    // 请求类型客户端再过滤一遍；不透传 offset 时返回相同页——uuid 去重防重复追加 ──
    const loadGroup = useCallback(async (gtype: string, pageOffset: number) => {
        if (!userId) {
            return;
        }
        setGroupStates((prev) => ({
            ...prev,
            [gtype]: {...(prev[gtype] || EMPTY_GROUP), loading: true},
        }));
        try {
            const result = await getGraphEntities(serverUrl, userId, PAGE_SIZE, pageOffset, '', gtype);
            const page = (result?.entities || []) as GraphEntity[];
            const typed = page.filter((e) => {
                const t = e.type || 'Entity';
                return gtype === 'Entity' ? t === 'Entity' : t === gtype;
            });
            const total = Number(result?.total || 0);
            setGroupStates((prev) => {
                const cur = prev[gtype] || EMPTY_GROUP;
                const merged = pageOffset === 0 ? typed : [...cur.list, ...typed];
                return {...prev, [gtype]: {list: dedupeByUuid(merged), total, offset: pageOffset + page.length, loading: false}};
            });
        } catch {
            setGroupStates((prev) => ({
                ...prev,
                [gtype]: {...(prev[gtype] || EMPTY_GROUP), loading: false},
            }));
        }
    }, [serverUrl, userId]);

    // 挂载：四个类型各拉第一页（并行，单条 Cypher 零 LLM）
    useEffect(() => {
        Promise.all(TYPE_ORDER.map((t) => loadGroup(t, 0))).finally(() => setInitialized(true));
    }, [loadGroup]);

    const typeLabel = useCallback((t: string) => {
        const key = TYPE_LABEL_KEY[t] || TYPE_LABEL_KEY.Entity;
        return intl.formatMessage(key);
    }, [intl]);

    const toggleGroup = useCallback((type: string) => {
        setCollapsedGroups((prev) => ({...prev, [type]: !prev[type]}));
    }, []);

    // ── 点名字 → 档案页（推屏，返回键回列表） ──
    const openProfile = useCallback((entity: GraphEntity) => {
        goToScreen(Screens.NOTEBOOK_PROFILE, entity.name, {
            entityUuid: entity.uuid,
            entityName: entity.name,
            userId,
            channelId,
        });
    }, [userId, channelId]);

    const directoryEmpty = initialized && TYPE_ORDER.every((t) => (groupStates[t]?.total || 0) === 0);
    const q = filter.trim().toLowerCase();

    // 渲染数据：有内容的分组（组内按过滤词客户端筛选）
    const groups = TYPE_ORDER.
        filter((t) => (groupStates[t]?.total || 0) > 0).
        map((t) => {
            const g = groupStates[t] || EMPTY_GROUP;
            const list = q ? g.list.filter((e) => e.name.toLowerCase().includes(q)) : g.list;
            return {type: t, group: g, list};
        });

    const renderItem = ({item}: {item: {type: string; group: GroupState; list: GraphEntity[]}}) => {
        const {type, group, list} = item;
        return (
            <View>
                <TouchableOpacity
                    style={style.groupHeader}
                    onPress={() => toggleGroup(type)}
                    testID={`notebook_archive.group.${type}`}
                >
                    <CompassIcon
                        name={collapsedGroups[type] ? 'chevron-right' : 'chevron-down'}
                        size={18}
                        color={changeOpacity(theme.centerChannelColor, 0.56)}
                    />
                    <Text style={style.groupIcon}>{TYPE_ICON[type] || '•'}</Text>
                    <Text style={style.groupTitle}>{typeLabel(type)}</Text>
                    <Text style={style.groupCount}>{group.total}</Text>
                </TouchableOpacity>
                {!collapsedGroups[type] && (
                    <View>
                        {list.map((entity) => (
                            <TouchableOpacity
                                key={entity.uuid}
                                style={style.archiveItem}
                                onPress={() => openProfile(entity)}
                                activeOpacity={0.7}
                                testID={`notebook_archive.item.${entity.uuid}`}
                            >
                                <Text
                                    style={style.archiveItemName}
                                    numberOfLines={1}
                                >
                                    {entity.name}
                                </Text>
                            </TouchableOpacity>
                        ))}
                        {/* 组内加载更多：total > 已加载条数时显示（对齐 webapp） */}
                        {group.total > group.list.length && (
                            <TouchableOpacity
                                style={style.loadMoreBtn}
                                onPress={() => loadGroup(type, group.offset)}
                                disabled={group.loading}
                                activeOpacity={0.7}
                                testID={`notebook_archive.load_more.${type}`}
                            >
                                {group.loading ? (
                                    <ActivityIndicator
                                        size='small'
                                        color={theme.buttonBg}
                                    />
                                ) : (
                                    <Text style={style.loadMoreText}>
                                        {intl.formatMessage({id: 'smart_notebook.load_more', defaultMessage: '加载更多'})}
                                    </Text>
                                )}
                            </TouchableOpacity>
                        )}
                    </View>
                )}
            </View>
        );
    };

    return (
        <View style={style.container}>
            {/* 过滤框（纯客户端筛选已加载条目） */}
            <View style={style.filterWrap}>
                <CompassIcon
                    name='magnify'
                    size={18}
                    color={changeOpacity(theme.centerChannelColor, 0.4)}
                />
                <TextInput
                    style={style.filterInput}
                    value={filter}
                    onChangeText={setFilter}
                    placeholder={intl.formatMessage({id: 'smart_notebook.archive.filter_placeholder', defaultMessage: '过滤...'})}
                    placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                    returnKeyType='search'
                    testID='notebook_archive.filter'
                />
                {Boolean(filter) && (
                    <TouchableOpacity onPress={() => setFilter('')}>
                        <CompassIcon
                            name='close-circle'
                            size={18}
                            color={changeOpacity(theme.centerChannelColor, 0.5)}
                        />
                    </TouchableOpacity>
                )}
            </View>

            {!initialized && (
                <View style={style.centerBox}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                </View>
            )}

            {/* 空态：一键重建档案（后台执行） */}
            {directoryEmpty && (
                <View style={style.centerBox}>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.archive.empty', defaultMessage: '暂无档案'})}
                    </Text>
                    <TouchableOpacity
                        style={style.rebuildBtn}
                        onPress={handleRebuild}
                        disabled={rebuilding}
                        activeOpacity={0.7}
                        testID='notebook_archive.rebuild'
                    >
                        <Text style={style.rebuildBtnText}>
                            {rebuilding ?
                                intl.formatMessage({id: 'smart_notebook.loading', defaultMessage: '加载中...'}) :
                                intl.formatMessage({id: 'smart_notebook.archive.rebuild', defaultMessage: '重建档案'})}
                        </Text>
                    </TouchableOpacity>
                    {rebuildStarted && (
                        <Text style={style.rebuildNote}>
                            {intl.formatMessage({id: 'smart_notebook.archive.rebuilding', defaultMessage: '后台重建中，几分钟后刷新查看'})}
                        </Text>
                    )}
                </View>
            )}

            {initialized && groups.length > 0 && (
                <FlatList
                    data={groups}
                    keyExtractor={(item: {type: string; group: GroupState; list: GraphEntity[]}) => item.type}
                    renderItem={renderItem}
                    contentContainerStyle={style.listContent}
                    keyboardShouldPersistTaps='handled'
                    showsVerticalScrollIndicator={false}
                    testID='notebook_archive.list'
                />
            )}
        </View>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
    },
    centerBox: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        minHeight: 200,
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },

    // ── 过滤框 ──
    filterWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 38,
        marginHorizontal: 16,
        marginVertical: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        borderRadius: 8,
        paddingHorizontal: 12,
        gap: 8,
    },
    filterInput: {
        flex: 1,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        padding: 0,
    },

    // ── 分组 ──
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 10,
    },
    groupIcon: {
        fontSize: 16,
    },
    groupTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        flex: 1,
    },
    groupCount: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },

    // ── 档案条目 ──
    archiveItem: {
        paddingVertical: 10,
        paddingLeft: 24,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    archiveItemName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },

    // ── 组内加载更多（webapp 同款兜底） ──
    loadMoreBtn: {
        marginVertical: 8,
        paddingVertical: 8,
        alignItems: 'center',
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
    },
    loadMoreText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
    },

    // ── 重建档案 ──
    rebuildBtn: {
        marginTop: 16,
        paddingHorizontal: 20,
        paddingVertical: 10,
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
    },
    rebuildBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    rebuildNote: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginTop: 12,
        textAlign: 'center',
    },
}));

export default NotebookArchive;
