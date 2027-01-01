// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 智能笔记「档案页」（对齐 webapp entity_profile 2026-12-31 定稿，mobile 单栏
// 适配：webapp 双栏右栏独立成屏，由列表页档案目录 / 搜索档案命中推入）。
// 头部 icon+名称+类型标签 → 摘要（仅时间线 >3 条时显示，防重复口径）→
// 相关分组区块 → 时间线（点日期跳当日视图、点邻居箭头换档案——屏内
// 替换不推屏，对齐 webapp「点名字换档案、无页面跳转」）→ 查看关联图谱。
// 界面语言不出现「实体」：公司/联系人/主题/档案/时间线。

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, DeviceEventEmitter, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {Navigation} from 'react-native-navigation';
import {SafeAreaView} from 'react-native-safe-area-context';

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import {goToScreen, popTopScreen} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {NOTEBOOK_DAY_REQUESTED_EVENT, setPendingNotebookDate} from './notebook_jump';
import {
    getEntityProfile,
    type EntityProfile,
} from './smart_notebook_api';

type Props = {
    entityUuid?: string;
    entityName?: string;
    userId?: string;
    channelId?: string;
};

// 类型元数据：分组图标、区块标题 key、类型标签 key（对齐 webapp）
const TYPE_ORDER = ['Company', 'Contact', 'Subject', 'Entity'];
const TYPE_ICON: Record<string, string> = {
    Company: '🏢',
    Contact: '👤',
    Subject: '🔖',
    Entity: '•',
};

const SECTION_TITLE_KEY: Record<string, {id: string; defaultMessage: string}> = {
    Contact: {id: 'smart_notebook.archive.related_people', defaultMessage: '相关的人'},
    Company: {id: 'smart_notebook.archive.related_companies', defaultMessage: '相关公司'},
    Subject: {id: 'smart_notebook.archive.related_subjects', defaultMessage: '相关主题'},
    Entity: {id: 'smart_notebook.archive.related_others', defaultMessage: '其他关联'},
};

const TYPE_LABEL_KEY: Record<string, {id: string; defaultMessage: string}> = {
    Company: {id: 'smart_notebook.type.company', defaultMessage: '公司'},
    Contact: {id: 'smart_notebook.type.contact', defaultMessage: '联系人'},
    Subject: {id: 'smart_notebook.type.subject', defaultMessage: '主题'},
    Entity: {id: 'smart_notebook.type.other', defaultMessage: '其他'},
};

const NotebookProfileScreen = ({entityUuid, userId: propUserId, channelId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    // 系统返回手势：本屏由 goToScreen（RNN）推入，原生返回未被消费会落穿
    // 导致 App 最小化——补 JS 拦截，对齐 RNN header 返回键（popTopScreen）
    useAndroidHardwareBackHandler(Screens.NOTEBOOK_PROFILE, () => {
        popTopScreen();
    });

    const [userId, setUserId] = useState(propUserId || '');
    const [selectedUuid, setSelectedUuid] = useState(entityUuid || '');
    const [profile, setProfile] = useState<EntityProfile | null>(null);
    const [profileLoading, setProfileLoading] = useState(true);
    const [profileError, setProfileError] = useState<string | null>(null);

    // ── 补 userId（目录/搜索推屏时带入；兜底从本地库解析） ──
    useEffect(() => {
        if (propUserId) {
            return undefined;
        }
        let cancelled = false;
        const init = async () => {
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const uid = await getCurrentUserId(database);
                if (!cancelled) {
                    setUserId(uid);
                }
            } catch {
                // userId 缺失走档案加载失败态
            }
        };
        init();
        return () => {
            cancelled = true;
        };
    }, [serverUrl, propUserId]);

    // ── 档案加载（点邻居换档案=重置 selectedUuid 重拉，屏内替换不推屏） ──
    useEffect(() => {
        if (!selectedUuid || !userId) {
            setProfile(null);
            setProfileLoading(false);
            return undefined;
        }
        let cancelled = false;
        setProfileLoading(true);
        setProfileError(null);
        getEntityProfile(serverUrl, userId, selectedUuid).then((result) => {
            if (!cancelled) {
                setProfile(result);
            }
        }).catch((e: unknown) => {
            if (!cancelled) {
                setProfile(null);
                setProfileError(e instanceof Error ? e.message : String(e));
            }
        }).finally(() => {
            if (!cancelled) {
                setProfileLoading(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [serverUrl, userId, selectedUuid]);

    const typeLabel = useCallback((t: string) => {
        const key = TYPE_LABEL_KEY[t] || TYPE_LABEL_KEY.Entity;
        return intl.formatMessage(key);
    }, [intl]);

    // ── 点邻居/分组条目换档案（同步更新 topBar 标题，对齐 webapp 点名字换档案） ──
    const selectEntity = useCallback((uuid: string, name?: string) => {
        if (uuid === selectedUuid) {
            return;
        }
        setSelectedUuid(uuid);
        if (name) {
            Navigation.mergeOptions(Screens.NOTEBOOK_PROFILE, {
                topBar: {title: {text: name}},
            });
        }
    }, [selectedUuid]);

    // ── 时间线点日期 → sn_ 频道当日视图（同列表页 openDay） ──
    const openDay = useCallback(async (date: string) => {
        if (!channelId) {
            return;
        }
        let teamId = '';
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            teamId = await getCurrentTeamId(database);
        } catch {
            // ignore
        }
        setPendingNotebookDate(date);

        // fresh mount 走 initial state 消费；RNN 复用屏（不重挂载）走事件
        DeviceEventEmitter.emit(NOTEBOOK_DAY_REQUESTED_EVENT, date);
        switchToChannelById(serverUrl, channelId, teamId || undefined);
    }, [serverUrl, channelId]);

    // ── 查看关联图谱（已有 SMART_NOTEBOOK_GRAPH 屏） ──
    const openGraph = useCallback(() => {
        if (!profile || !selectedUuid) {
            return;
        }
        goToScreen(Screens.SMART_NOTEBOOK_GRAPH, profile.entity.name, {
            entityUuid: selectedUuid,
            entityName: profile.entity.name,
            entitySummary: profile.entity.summary || '',
            userId,
        });
    }, [profile, selectedUuid, userId]);

    // ── 区块排序：按自身类型调整（公司档案「相关的人」置顶等，对齐 webapp） ──
    const orderedSections = useMemo(() => {
        if (!profile) {
            return [];
        }
        const selfType = profile.entity?.type;
        let order = TYPE_ORDER;
        if (selfType === 'Contact') {
            order = ['Company', 'Subject', 'Contact', 'Entity'];
        } else if (selfType === 'Subject') {
            order = ['Contact', 'Company', 'Subject', 'Entity'];
        }
        return [...(profile.sections || [])].sort((a, b) => {
            const ia = order.indexOf(a.type);
            const ib = order.indexOf(b.type);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        });
    }, [profile]);

    // 防重复口径（对齐 webapp）：fact 全文只在时间线出现一次——摘要仅在
    // 记录较多时显示（单条事实时与时间线完全重复）；时间线不重复展示对端名
    const showSummary = Boolean(profile?.entity?.summary) && (profile?.timeline?.length || 0) > 3;

    const renderProfile = () => {
        if (profileLoading) {
            return (
                <View style={style.centerBox}>
                    <ActivityIndicator
                        size='large'
                        color={theme.buttonBg}
                    />
                    <Text style={style.loadingText}>
                        {intl.formatMessage({id: 'smart_notebook.loading', defaultMessage: '加载中...'})}
                    </Text>
                </View>
            );
        }

        if (profileError || !profile) {
            return (
                <View style={style.centerBox}>
                    <Text style={style.emptyText}>
                        {intl.formatMessage({id: 'smart_notebook.archive.profile_error', defaultMessage: '档案加载失败，稍后重试'})}
                    </Text>
                </View>
            );
        }

        const entity = profile.entity;

        return (
            <>
                {/* 头部：icon + 名称 + 类型标签 */}
                <View style={style.profileHeader}>
                    <Text style={style.profileIcon}>{TYPE_ICON[entity.type] || '•'}</Text>
                    <Text style={style.profileName}>{entity.name}</Text>
                    <View style={style.profileTypeTag}>
                        <Text style={style.profileTypeText}>{typeLabel(entity.type)}</Text>
                    </View>
                </View>
                {showSummary && (
                    <Text style={style.profileSummary}>{entity.summary}</Text>
                )}

                {/* 相关分组区块（只列名字当导航） */}
                {orderedSections.map((section) => {
                    const titleKey = SECTION_TITLE_KEY[section.type] || SECTION_TITLE_KEY.Entity;
                    return (
                        <View
                            key={section.type}
                            style={style.section}
                        >
                            <Text style={style.sectionTitle}>
                                {intl.formatMessage(titleKey)}
                            </Text>
                            {section.items.map((item) => (
                                <TouchableOpacity
                                    key={item.uuid}
                                    style={style.sectionItem}
                                    onPress={() => selectEntity(item.uuid, item.name)}
                                    activeOpacity={0.7}
                                    testID={`notebook_profile.section_item.${item.uuid}`}
                                >
                                    <Text
                                        style={style.sectionItemName}
                                        numberOfLines={1}
                                    >
                                        {TYPE_ICON[section.type] || '•'} {item.name}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    );
                })}

                {/* 时间线：点日期跳当日、点箭头打开邻居档案 */}
                <View style={style.section}>
                    <Text style={style.sectionTitle}>
                        {intl.formatMessage({id: 'smart_notebook.archive.timeline', defaultMessage: '时间线'})}
                    </Text>
                    {profile.timeline?.length === 0 && (
                        <Text style={style.emptyText}>
                            {intl.formatMessage({id: 'smart_notebook.archive.no_relations', defaultMessage: '暂无相关记录'})}
                        </Text>
                    )}
                    {profile.timeline?.map((entry, idx) => (
                        <View
                            key={`${entry.neighbor.uuid}-${idx}`}
                            style={style.timelineEntry}
                        >
                            {Boolean(entry.date) && (
                                <TouchableOpacity
                                    style={style.timelineDate}
                                    onPress={() => openDay(entry.date as string)}
                                    testID={`notebook_profile.timeline_date.${idx}`}
                                >
                                    <Text style={style.timelineDateText}>{entry.date}</Text>
                                </TouchableOpacity>
                            )}
                            <View style={style.timelineBody}>
                                <Text style={style.timelineFact}>
                                    {Boolean(entry.relation_type) && (
                                        <Text style={style.timelineRel}>{`[${entry.relation_type}]`}</Text>
                                    )}
                                    {entry.fact}
                                </Text>
                                {entry.neighbor.uuid !== entity.uuid && (
                                    <TouchableOpacity
                                        style={style.timelineNav}
                                        onPress={() => selectEntity(entry.neighbor.uuid, entry.neighbor.name)}
                                        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                                        testID={`notebook_profile.timeline_nav.${idx}`}
                                    >
                                        <CompassIcon
                                            name='arrow-right'
                                            size={16}
                                            color={theme.buttonBg}
                                        />
                                    </TouchableOpacity>
                                )}
                            </View>
                        </View>
                    ))}
                </View>

                {/* 查看关联图谱 */}
                <TouchableOpacity
                    style={style.graphBtn}
                    onPress={openGraph}
                    activeOpacity={0.7}
                    testID='notebook_profile.view_graph'
                >
                    <Text style={style.graphBtnText}>
                        {intl.formatMessage({id: 'smart_notebook.archive.view_graph', defaultMessage: '查看关联图谱'})}
                    </Text>
                </TouchableOpacity>
            </>
        );
    };

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={style.container}
        >
            <ScrollView
                contentContainerStyle={style.scrollContent}
                keyboardShouldPersistTaps='handled'
            >
                {renderProfile()}
            </ScrollView>
        </SafeAreaView>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 32,
    },
    centerBox: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        minHeight: 200,
    },
    loadingText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 12,
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
    },

    // ── 头部 ──
    profileHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
    },
    profileIcon: {
        fontSize: 22,
    },
    profileName: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flexShrink: 1,
    },
    profileTypeTag: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    profileTypeText: {
        ...typography('Body', 50),
        color: theme.buttonBg,
    },
    profileSummary: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginTop: 10,
    },

    // ── 分组区块 ──
    section: {
        marginTop: 18,
    },
    sectionTitle: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 8,
    },
    sectionItem: {
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    sectionItemName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },

    // ── 时间线 ──
    timelineEntry: {
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    timelineDate: {
        alignSelf: 'flex-start',
        marginBottom: 4,
    },
    timelineDateText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    timelineBody: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    timelineFact: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.8),
        flex: 1,
    },
    timelineRel: {
        ...typography('Body', 75),
        color: theme.buttonBg,
    },
    timelineNav: {
        paddingVertical: 2,
    },

    // ── 查看关联图谱 ──
    graphBtn: {
        marginTop: 24,
        paddingVertical: 12,
        alignItems: 'center',
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
    },
    graphBtnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
}));

export default NotebookProfileScreen;
