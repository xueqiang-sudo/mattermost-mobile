// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人文档管理（非 ERP 首页「文档管理」入口）：
// 数据 = 云盘私有空间（scope=private，服务端强制仅本人可见）下的固定目录结构
// 「我的文档 / 合同|质检报告|图片|发票|其他」。本页负责建目录 + 类型入口，
// 文件的上传/删除/预览复用云盘页（CloudDriveScreen personalMode）。
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useCallback, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {createDriveFolder, listDriveFiles, type DriveFile} from '../workbench_api';

import type {StackNavigationProp} from '@react-navigation/stack';

/** 文档类型定义（目录名 = 显示名） */
const DOC_TYPES = [
    {key: 'contract', name: '合同', icon: 'file-document-outline'},
    {key: 'quality', name: '质检报告', icon: 'check-circle-outline'},
    {key: 'image', name: '图片', icon: 'image-outline'},
    {key: 'invoice', name: '发票', icon: 'text-box-outline'},
    {key: 'other', name: '其他', icon: 'folder-outline'},
] as const;

const MY_DOCS_ROOT_NAME = '我的文档';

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
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
    },
    typeCard: {
        width: '47%',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        padding: 20,
        alignItems: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    typeIconWrap: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 10,
    },
    typeLabel: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    typeCount: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 4,
    },
    hint: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        textAlign: 'center',
        marginTop: 24,
    },
}));

const MyDocsScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyles(theme);
    const navigation = useNavigation<StackNavigationProp<any>>();

    const [loading, setLoading] = useState(true);
    const [folderIds, setFolderIds] = useState<Record<string, string>>({});
    const [counts, setCounts] = useState<Record<string, number>>({});

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'my_docs.title', defaultMessage: '文档管理'})});
    }, [navigation, intl]);

    /** 建目录/取目录：私有空间「我的文档」根 + 5 个类型子目录（已存在则复用） */
    const ensureFolders = useCallback(async (teamId: string): Promise<Record<string, string>> => {
        // 根目录
        const rootList = await listDriveFiles(serverUrl, teamId, {parent_id: '', scope: 'private', per_page: 200});
        let root = (rootList.files || []).find((f) => f.type === 'folder' && f.name === MY_DOCS_ROOT_NAME);
        if (!root) {
            try {
                root = await createDriveFolder(serverUrl, teamId, '', MY_DOCS_ROOT_NAME, 'private');
            } catch {
                // 重名冲突等：重新拉一次找回来
                const again = await listDriveFiles(serverUrl, teamId, {parent_id: '', scope: 'private', per_page: 200});
                root = (again.files || []).find((f) => f.type === 'folder' && f.name === MY_DOCS_ROOT_NAME);
            }
        }
        if (!root) {
            throw new Error('failed to create docs root');
        }

        // 类型子目录
        const subList = await listDriveFiles(serverUrl, teamId, {parent_id: root.id, scope: 'private', per_page: 200});
        const existing = new Map<string, DriveFile>();
        for (const f of subList.files || []) {
            if (f.type === 'folder') {
                existing.set(f.name, f);
            }
        }
        const ids: Record<string, string> = {};
        for (const t of DOC_TYPES) {
            const found = existing.get(t.name);
            if (found) {
                ids[t.key] = found.id;
            } else {
                try {
                    // 顺序创建避免并发重名冲突
                    // eslint-disable-next-line no-await-in-loop
                    const created = await createDriveFolder(serverUrl, teamId, root.id, t.name, 'private');
                    ids[t.key] = created.id;
                } catch {
                    // 冲突（并发创建）：忽略，下次进入补齐
                }
            }
        }
        return ids;
    }, [serverUrl]);

    /** 单个类型目录的文件数（目录直接子项中的文件） */
    const countTypeFiles = useCallback(async (teamId: string, folderId: string): Promise<number> => {
        try {
            const result = await listDriveFiles(serverUrl, teamId, {parent_id: folderId, scope: 'private', per_page: 200});
            return (result.files || []).filter((f) => f.type === 'file').length;
        } catch {
            return 0;
        }
    }, [serverUrl]);

    /** 各类型文件数 */
    const loadCounts = useCallback(async (teamId: string, ids: Record<string, string>) => {
        const tasks = DOC_TYPES.map((t) => {
            const folderId = ids[t.key];
            return folderId ? countTypeFiles(teamId, folderId) : Promise.resolve(0);
        });
        const numbers = await Promise.all(tasks);
        const next: Record<string, number> = {};
        DOC_TYPES.forEach((t, i) => {
            next[t.key] = numbers[i] ?? 0;
        });
        setCounts(next);
    }, [countTypeFiles]);

    useFocusEffect(
        useCallback(() => {
            let mounted = true;
            const load = async () => {
                try {
                    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                    const teamId = await getCurrentTeamId(database);
                    if (!teamId) {
                        throw new Error('no team');
                    }
                    const ids = await ensureFolders(teamId);
                    if (!mounted) {
                        return;
                    }
                    setFolderIds(ids);
                    await loadCounts(teamId, ids);
                } catch {
                    if (mounted) {
                        setFolderIds({});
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
        }, [ensureFolders, loadCounts, serverUrl]),
    );

    const openType = useCallback((typeKey: string, typeName: string) => {
        const folderId = folderIds[typeKey];
        if (!folderId) {
            return;
        }
        navigation.navigate(Screens.MY_DOCS_FOLDER, {
            initialParentId: folderId,
            initialBreadcrumbName: typeName,
            personalMode: true,
            title: intl.formatMessage({id: 'my_docs.folder_title', defaultMessage: '文档管理 · {type}'}, {type: typeName}),
        });
    }, [folderIds, intl, navigation]);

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
            <ScrollView
                style={styles.container}
                contentContainerStyle={styles.content}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.grid}>
                    {DOC_TYPES.map((t) => (
                        <TouchableOpacity
                            key={t.key}
                            style={styles.typeCard}
                            onPress={() => openType(t.key, t.name)}
                            activeOpacity={0.7}
                            testID={`my_docs.type.${t.key}`}
                        >
                            <View style={styles.typeIconWrap}>
                                <CompassIcon
                                    name={t.icon}
                                    size={26}
                                    color={theme.buttonBg}
                                />
                            </View>
                            <Text style={styles.typeLabel}>{t.name}</Text>
                            <Text style={styles.typeCount}>
                                {counts[t.key] ?? 0} {intl.formatMessage({id: 'my_docs.files', defaultMessage: '个文件'})}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
                <Text style={styles.hint}>
                    {intl.formatMessage({
                        id: 'my_docs.hint',
                        defaultMessage: '文档保存在你的个人私有空间，仅自己可见；进入类型后可上传、预览、删除文件。',
                    })}
                </Text>
            </ScrollView>
        </SafeAreaView>
    );
};

export default MyDocsScreen;
