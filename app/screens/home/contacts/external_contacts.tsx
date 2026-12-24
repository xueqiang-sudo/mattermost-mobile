// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * 外部联系人列表（对标 webapp AddressBook contactType='external'）：
 * - 数据 = 我的(own) + 团队(scope=team，排除自己) 合并去重，按公司分组展示；
 *   company 为空的联系人归「个人用户」组置底
 * - ERP 来源联系人独立分组置底（只读），组头带 doctype 徽章（客户/供应商/销售伙伴）
 * - ERP 关联的公司组头显示「订单」「项目」按钮 → 供应商 ERP 单据查看屏
 * - 编辑/删除仅对自己的联系人（employee_id === me）且 contact_edit 有权限时显示
 */

import {useDatabase} from '@nozbe/watermelondb/react';
import {useIsFocused} from '@react-navigation/native';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Freeze} from 'react-freeze';
import {useIntl} from 'react-intl';
import {
    Alert,
    DeviceEventEmitter,
    FlatList,
    type GestureResponderEvent,
    RefreshControl,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import {Navigation} from 'react-native-navigation';
import Animated, {useAnimatedStyle, withTiming} from 'react-native-reanimated';
import {type Edge, SafeAreaView} from 'react-native-safe-area-context';

import {syncEmployeeContacts} from '@actions/remote/contact_sync';
import {
    fetchEmployeeContacts,
    removeEmployeeContact,
} from '@actions/remote/employee_contact_new';
import {MMEmployeeContactTypes, type MMEmployeeContactSimple} from '@client/rest/team_department';
import CompassIcon from '@components/compass_icon';
import ContactAvatar from '@components/contact_avatar';
import Loading from '@components/loading';
import {Events, Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {usePreventDoubleTap} from '@hooks/utils';
import NetworkManager from '@managers/network_manager';
import {queryLocalEmployeeContacts, employeeContactToUI} from '@queries/servers/contact_queries';
import {getDashboardAccess, fetchErpContacts, type ErpContact} from '@screens/home/apps/api';
import {setCachedEmployee} from '@screens/home/contacts/employee_profile/employee_cache';
import {goToScreen, showModalWithBackButton} from '@screens/navigation';
import {getContactDisplayName as getContactDisplayNameUtil} from '@utils/contact_section';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';
import {getLastPictureUpdate} from '@utils/user';

import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const edges: Edge[] = ['top', 'bottom', 'left', 'right'];

/** 富化后的联系人行：附带所属公司 ERP 团队信息（组头订单/项目按钮用） */
type ContactRow = MMEmployeeContactSimple & {
    companyErpConnected?: boolean;
    companyTeamId?: string;
};

/** SectionList 分组（公司组 / 个人用户组 / ERP 组） */
type Section = {
    key: string;
    title: string;
    count: number;
    type: 'company' | 'individual' | 'erp';
    companyErpConnected?: boolean;
    companyTeamId?: string;
    erpDoctype?: string;
    data: Array<ContactRow | ErpContact>;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    flex: {
        flex: 1,
    },
    listContent: {
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 32,
    },
    groupCard: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
        marginBottom: 12,
    },
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        borderBottomWidth: 1,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    groupHeaderIcon: {
        marginRight: 8,
    },
    groupHeaderTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        flexShrink: 1,
    },
    groupHeaderCount: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginLeft: 8,
    },
    groupHeaderActions: {
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: 'auto',
    },
    groupActionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: changeOpacity(theme.buttonBg, 0.1),
        marginLeft: 8,
    },
    groupActionText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonBg,
        marginLeft: 2,
    },
    erpBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        marginLeft: 8,
    },
    erpBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    listItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
    },
    listItemAvatarWrap: {
        marginRight: 12,
    },
    listItemContent: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    listItemName: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    listItemSub: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginTop: 2,
    },
    listItemActions: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    actionButton: {
        padding: 4,
        marginLeft: 4,
    },
    divider: {
        height: 1,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        marginLeft: 68,
    },
    erpSourceBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    erpSourceText: {
        ...typography('Body', 50, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    emptyMessage: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        paddingVertical: 32,
        paddingHorizontal: 20,
        textAlign: 'center',
    },
    loadingContainer: {
        paddingVertical: 24,
        alignItems: 'center',
    },
}));

function getContactDisplayName(detail: MMEmployeeContactSimple): string {
    return getContactDisplayNameUtil(detail.remark, detail.contact);
}

/** 分组图标：公司组 / ERP 来源组 / 个人用户组（仅用 compass-icons 字体内
 * 已有图标——字体外的名字在真机上渲染成问号） */
const sectionIconName = (type: Section['type']) => {
    switch (type) {
        case 'company': return 'account-multiple-outline';
        case 'erp': return 'archive-outline';
        default: return 'account-outline';
    }
};

/** 富化缓存条目：contact_id → 公司名 + ERP 团队关联 */
type CompanyEnrich = {company: string; erpConnected: boolean; teamId: string};

/** 单个联系人富化：公司名兜底（对方首个团队名）+ ERP 团队关联（对齐 webapp enrichWithCompany） */
const enrichContact = async (
    client: {getTeamsForUser: (userId: string) => Promise<Array<{id: string; display_name?: string; erp_address?: string; is_collab?: boolean}>>},
    cache: Map<string, CompanyEnrich>,
    c: MMEmployeeContactSimple,
): Promise<ContactRow> => {
    let company = c.company || '';
    let companyErpConnected = false;
    let companyTeamId = '';
    const cacheKey = c.contact_id;
    const cached = cacheKey ? cache.get(cacheKey) : undefined;
    if (cached) {
        return {...c, company: company || cached.company, companyErpConnected: cached.erpConnected, companyTeamId: cached.teamId};
    }
    if (cacheKey) {
        try {
            const teams = await client.getTeamsForUser(cacheKey);
            if (Array.isArray(teams) && teams.length > 0) {
                if (!company) {
                    company = teams[0].display_name || '';
                }

                // ERP 团队口径：erp_address 非空且非 collab（collab 团队 erp_address 存 collab 凭证）
                const erpTeam = teams.find((t) => Boolean(t.erp_address) && !t.is_collab);
                if (erpTeam) {
                    companyErpConnected = true;
                    companyTeamId = erpTeam.id;
                }
            }
        } catch {
            // ignore
        }
        cache.set(cacheKey, {company, erpConnected: companyErpConnected, teamId: companyTeamId});
    }
    return {...c, company, companyErpConnected, companyTeamId};
};

/** ERP 联系人行（只读） */
const ErpContactRow = ({item, isLast, styles}: {item: ErpContact; isLast: boolean; styles: ReturnType<typeof getStyleSheet>}) => (
    <>
        <View style={styles.listItem}>
            <View style={[styles.listItemContent, {marginLeft: 0}]}>
                <Text
                    style={styles.listItemName}
                    numberOfLines={1}
                >
                    {item.contact_name || '-'}
                </Text>
                <Text
                    style={styles.listItemSub}
                    numberOfLines={1}
                >
                    {`${item.contact_phone || '-'}${item.contact_email ? ` · ${item.contact_email}` : ''}`}
                </Text>
            </View>
            <View style={styles.listItemActions}>
                <View style={styles.erpSourceBadge}>
                    <Text style={styles.erpSourceText}>{'ERP'}</Text>
                </View>
            </View>
        </View>
        {isLast ? null : <View style={styles.divider}/>}
    </>
);

type RowProps = {
    item: ContactRow;
    isLast: boolean;
    theme: Theme;
    styles: ReturnType<typeof getStyleSheet>;
    canManage: boolean;
    onDeleteId: (contactId: string) => void;
    onViewDetails: (contact: MMEmployeeContactSimple) => void;
    onEdit: (contact: MMEmployeeContactSimple) => void;
};

const ExternalContactRow = React.memo(({
    item,
    isLast,
    theme,
    styles,
    canManage,
    onDeleteId,
    onViewDetails,
    onEdit,
}: RowProps) => {
    if (!item.contact) {
        return null;
    }
    const contactId = item.contact.id;
    const displayName = getContactDisplayName(item);
    const phone = item.contact.username || '';
    const position = item.contact.position || '';
    const subParts = [phone, position].filter(Boolean);
    const sub = subParts.length > 0 ? subParts.join(' · ') : (item.description?.trim() || '');

    return (
        <>
            <TouchableOpacity
                style={styles.listItem}
                onPress={() => onViewDetails(item)}
                activeOpacity={0.7}
                testID={`external_contacts.row.${contactId}`}
            >
                <View style={styles.listItemAvatarWrap}>
                    <ContactAvatar
                        employee={getLastPictureUpdate(item.contact) > 0 ? item.contact : undefined}
                        size={40}
                    />
                </View>
                <View style={styles.listItemContent}>
                    <Text
                        style={styles.listItemName}
                        numberOfLines={1}
                    >
                        {displayName}
                    </Text>
                    {sub ? (
                        <Text
                            style={styles.listItemSub}
                            numberOfLines={2}
                        >
                            {sub}
                        </Text>
                    ) : null}
                </View>
                <View style={styles.listItemActions}>
                    <TouchableOpacity
                        style={styles.actionButton}
                        onPress={(e: GestureResponderEvent) => {
                            e.stopPropagation();
                            onViewDetails(item);
                        }}
                        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                        testID={`external_contacts.row.${contactId}.details`}
                    >
                        <CompassIcon
                            name='information-outline'
                            size={20}
                            color={changeOpacity(theme.centerChannelColor, 0.56)}
                        />
                    </TouchableOpacity>
                    {canManage && (
                        <TouchableOpacity
                            style={styles.actionButton}
                            onPress={(e: GestureResponderEvent) => {
                                e.stopPropagation();
                                onEdit(item);
                            }}
                            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                            testID={`external_contacts.row.${contactId}.edit`}
                        >
                            <CompassIcon
                                name='pencil-outline'
                                size={20}
                                color={changeOpacity(theme.centerChannelColor, 0.56)}
                            />
                        </TouchableOpacity>
                    )}
                    {canManage && (
                        <TouchableOpacity
                            style={styles.actionButton}
                            onPress={(e: GestureResponderEvent) => {
                                e.stopPropagation();
                                onDeleteId(contactId);
                            }}
                            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                            testID={`external_contacts.row.${contactId}.delete`}
                        >
                            <CompassIcon
                                name='trash-can-outline'
                                size={20}
                                color={theme.errorTextColor}
                            />
                        </TouchableOpacity>
                    )}
                </View>
            </TouchableOpacity>
            {isLast ? null : <View style={styles.divider}/>}
        </>
    );
});
ExternalContactRow.displayName = 'ExternalContactRow';

type Props = {
    currentUser?: UserModel;
    currentTeam?: TeamModel;
};

const ExternalContactsScreen = ({currentUser, currentTeam}: Props) => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const isFocused = useIsFocused();
    const database = useDatabase();
    const styles = getStyleSheet(theme);

    const [sections, setSections] = useState<Section[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [contactEdit, setContactEdit] = useState(false);
    const [erpConnected, setErpConnected] = useState(false);

    /** 联系人 → 所属 ERP 团队富化缓存（contact_id → {company, teamId}），避免刷新重复请求 */
    const companyCacheRef = useRef<Map<string, {company: string; erpConnected: boolean; teamId: string}>>(new Map());

    const ownerId = currentUser?.id;
    const kind = MMEmployeeContactTypes.External;

    const emptyMessage = intl.formatMessage({id: 'contacts.external.empty', defaultMessage: 'No external contacts yet'});

    // ---- Fetch permission ----
    const teamId = currentTeam?.id;
    useEffect(() => {
        if (!serverUrl || !teamId) {
            return;
        }
        getDashboardAccess(serverUrl, teamId).then((access) => {
            setContactEdit(access.contact_edit === true);
            setErpConnected(access.erp_connected === true);
        }).catch(() => {
            setContactEdit(false);
            setErpConnected(false);
        });
    }, [serverUrl, teamId]);

    const readLocalContacts = useCallback(async () => {
        if (!ownerId) {
            return [];
        }
        const localContacts = await queryLocalEmployeeContacts(database, ownerId, kind);
        return localContacts.map(employeeContactToUI) as MMEmployeeContactSimple[];
    }, [database, kind, ownerId]);

    /** 拉团队范围外部联系人（scope=team，排除自己） */
    const fetchTeamContacts = useCallback(async (): Promise<MMEmployeeContactSimple[]> => {
        if (!ownerId || !serverUrl || !teamId) {
            return [];
        }
        const result = await fetchEmployeeContacts(serverUrl, ownerId, kind, {
            granularity: 2,
            scope: 'team',
            teamId,
            perPage: 200,
        });
        if (result.error || !result.data) {
            return [];
        }
        const list = (result.data as MMEmployeeContactSimple[]).filter((c) => c && c.contact && c.employee_id !== ownerId);
        return list;
    }, [kind, ownerId, serverUrl, teamId]);

    /** 联系人 → 所属公司/ERP 团队富化（对齐 webapp enrichWithCompany，含缓存） */
    const enrichWithCompany = useCallback(async (contacts: MMEmployeeContactSimple[]): Promise<ContactRow[]> => {
        if (!serverUrl || contacts.length === 0) {
            return contacts;
        }
        const client = NetworkManager.getClient(serverUrl);
        const cache = companyCacheRef.current;
        return Promise.all(contacts.map((c) => enrichContact(client, cache, c)));
    }, [serverUrl]);

    /** 构建分组 sections：公司组 + 个人用户组置底 + ERP 来源组置底 */
    const buildSections = useCallback((merged: ContactRow[], erpContacts: ErpContact[]): Section[] => {
        const nextSections: Section[] = [];

        // ---- 手动联系人按公司分组（company 为空的归「个人用户」组置底） ----
        const companyGroups = new Map<string, ContactRow[]>();
        const individuals: ContactRow[] = [];
        for (const c of merged) {
            const companyName = (c.company || '').trim();
            if (companyName) {
                if (!companyGroups.has(companyName)) {
                    companyGroups.set(companyName, []);
                }
                companyGroups.get(companyName)!.push(c);
            } else {
                individuals.push(c);
            }
        }
        for (const [companyName, groupContacts] of companyGroups) {
            nextSections.push({
                key: `company-${companyName}`,
                title: companyName,
                count: groupContacts.length,
                type: 'company',
                companyErpConnected: groupContacts.some((c) => c.companyErpConnected),
                companyTeamId: groupContacts.find((c) => c.companyTeamId)?.companyTeamId,
                data: groupContacts,
            });
        }
        if (individuals.length > 0) {
            nextSections.push({
                key: 'individuals',
                title: intl.formatMessage({id: 'contacts.external.individual_users', defaultMessage: '个人用户'}),
                count: individuals.length,
                type: 'individual',
                data: individuals,
            });
        }

        // ---- ERP 来源联系人：按公司分组（带 doctype 徽章），无公司归「个人联系人」 ----
        if (erpContacts.length > 0) {
            const erpCompanyGroups = new Map<string, ErpContact[]>();
            const erpIndividuals: ErpContact[] = [];
            for (const c of erpContacts) {
                const companyName = (c.company || '').trim();
                if (companyName) {
                    if (!erpCompanyGroups.has(companyName)) {
                        erpCompanyGroups.set(companyName, []);
                    }
                    erpCompanyGroups.get(companyName)!.push(c);
                } else {
                    erpIndividuals.push(c);
                }
            }
            for (const [companyName, groupContacts] of erpCompanyGroups) {
                nextSections.push({
                    key: `erp-company-${companyName}`,
                    title: companyName,
                    count: groupContacts.length,
                    type: 'erp',
                    erpDoctype: groupContacts[0]?.erp_doctype,
                    data: groupContacts,
                });
            }
            if (erpIndividuals.length > 0) {
                nextSections.push({
                    key: 'erp-individuals',
                    title: intl.formatMessage({id: 'contacts.external.erp_individual', defaultMessage: 'ERP 个人联系人'}),
                    count: erpIndividuals.length,
                    type: 'erp',
                    data: erpIndividuals,
                });
            }
        }

        // ERP 组置底（公司组 → 个人用户 → ERP）
        const erpSections = nextSections.filter((s) => s.type === 'erp');
        const nonErpSections = nextSections.filter((s) => s.type !== 'erp');
        return [...nonErpSections, ...erpSections];
    }, [intl]);

    const loadData = useCallback(async (opts?: {silent?: boolean}) => {
        if (!ownerId || !serverUrl) {
            setSections([]);
            setLoading(false);
            return;
        }
        const silent = Boolean(opts?.silent);
        if (!silent) {
            setLoading(true);
        }
        try {
            // 1) 我的联系人：先同步（版本检查 → 按需拉取）再读本地 DB
            await syncEmployeeContacts(serverUrl, ownerId, kind, database);
            const localItems = await readLocalContacts();

            // 2) 团队范围联系人 + ERP 联系人（并行）
            const [teamRaw, erpOwn, erpTeam] = await Promise.all([
                fetchTeamContacts(),
                teamId ? fetchErpContacts(serverUrl, teamId, 'own') : Promise.resolve([] as ErpContact[]),
                teamId ? fetchErpContacts(serverUrl, teamId, 'team') : Promise.resolve([] as ErpContact[]),
            ]);

            // 3) 合并去重（我的优先）
            const seen = new Set<string>();
            const merged: MMEmployeeContactSimple[] = [];
            for (const c of [...localItems, ...teamRaw]) {
                if (c?.contact && c.contact_id && !seen.has(c.contact_id)) {
                    seen.add(c.contact_id);
                    merged.push(c);
                }
            }

            // 4) ERP 联系人合并去重（by name）
            const erpSeen = new Set<string>();
            const erpMerged: ErpContact[] = [];
            for (const c of [...erpOwn, ...erpTeam]) {
                const key = c.contact_name || c.company || c.id;
                if (key && !erpSeen.has(key)) {
                    erpSeen.add(key);
                    erpMerged.push(c);
                }
            }

            // 5) 富化（公司名兜底 + ERP 团队关联）→ 分组
            const enriched = await enrichWithCompany(merged.filter((c) => c && c.contact));
            setSections(buildSections(enriched, erpMerged));
        } catch {
            // 降级：尝试直连服务器（仅我的联系人）
            try {
                const result = await fetchEmployeeContacts(serverUrl, ownerId, kind, {granularity: 2});
                if (!result.error && result.data) {
                    const own = (result.data as MMEmployeeContactSimple[]).filter((item) => item && item.contact);
                    setSections(buildSections(own, []));
                } else {
                    setSections([]);
                }
            } catch {
                setSections([]);
            }
        } finally {
            if (!silent) {
                setLoading(false);
            }
        }
    }, [buildSections, database, enrichWithCompany, fetchTeamContacts, kind, ownerId, readLocalContacts, serverUrl, teamId]);

    const onRefresh = useCallback(async () => {
        if (!ownerId || !serverUrl) {
            return;
        }
        setRefreshing(true);
        try {
            companyCacheRef.current.clear();
            await loadData({silent: true});
        } finally {
            setRefreshing(false);
        }
    }, [loadData, ownerId, serverUrl]);

    useEffect(() => {
        if (isFocused) {
            loadData();
        }
    }, [isFocused, loadData]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(
            Events.EXTERNAL_CONTACTS_CHANGED,
            () => {
                if (!ownerId) {
                    return;
                }
                loadData({silent: true});
            },
        );
        return () => sub.remove();
    }, [loadData, ownerId]);

    // ---- Delete ----
    const handleDeleteId = usePreventDoubleTap(
        useCallback(
            (contactId: string) => {
                const row = sections.flatMap((s) => s.data as ContactRow[]).find((i) => i.contact && i.contact.id === contactId);
                const name = row ? getContactDisplayName(row) : contactId;
                const onConfirmDelete = async () => {
                    if (!ownerId) {
                        return;
                    }
                    const result = await removeEmployeeContact(serverUrl, ownerId, contactId, kind);
                    if (!result.error) {
                        loadData({silent: true});
                    }
                };
                Alert.alert(
                    intl.formatMessage({id: 'contacts.external.delete_title', defaultMessage: 'Delete External Contact'}),
                    intl.formatMessage(
                        {id: 'contacts.external.delete_confirm', defaultMessage: 'Are you sure you want to delete {name}?'},
                        {name},
                    ),
                    [
                        {text: intl.formatMessage({id: 'common.cancel', defaultMessage: 'Cancel'}), style: 'cancel'},
                        {
                            text: intl.formatMessage({id: 'common.delete', defaultMessage: 'Delete'}),
                            style: 'destructive',
                            onPress: onConfirmDelete,
                        },
                    ],
                );
            },
            [intl, kind, loadData, ownerId, sections, serverUrl],
        ),
    );

    // ---- View details via ContactsEmployeeProfile ----
    const handleViewDetails = usePreventDoubleTap(
        useCallback(
            (contact: MMEmployeeContactSimple) => {
                try {
                    if (!contact.contact) {
                        Alert.alert('Error', 'Contact data is missing');
                        return;
                    }

                    // Ensure employee object has required fields
                    const safeEmployee = {
                        id: contact.contact.id || '',
                        username: contact.contact.username || '',
                        nickname: contact.contact.nickname || '',
                        first_name: contact.contact.first_name || '',
                        last_name: contact.contact.last_name || '',
                        email: contact.contact.email || '',
                        position: contact.contact.position || '',
                        ...contact.contact,
                    };
                    const title = getContactDisplayName(contact);
                    const closeBtnId = `close-${Screens.CONTACTS_EMPLOYEE_PROFILE}`;
                    setCachedEmployee(closeBtnId, safeEmployee as UserProfile);
                    showModalWithBackButton(
                        Screens.CONTACTS_EMPLOYEE_PROFILE,
                        title,
                        closeBtnId,
                        {
                            componentId: Screens.CONTACTS_EMPLOYEE_PROFILE,
                            employee: safeEmployee,
                            remark: contact.remark || '',
                            description: contact.description || '',
                            relationType: MMEmployeeContactTypes.External,
                            relationSource: contact.source || '',
                            currentUserId: ownerId || '',
                            companyId: '',
                            contactCompany: contact.company || '',
                            closeButtonId: closeBtnId,
                        },
                    );
                } catch (error) {
                    console.error('Failed to open contact details:', error);
                    Alert.alert(
                        'Error',
                        `Failed to open contact details: ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
            },
            [ownerId],
        ),
    );

    // ---- Edit via ContactsEmployeeProfile (same screen, inline editing via CustomInputModal) ----
    const handleEdit = usePreventDoubleTap(
        useCallback(
            (contact: MMEmployeeContactSimple) => {
                try {
                    if (!contact.contact) {
                        Alert.alert('Error', 'Contact data is missing');
                        return;
                    }

                    // Ensure employee object has required fields
                    const safeEmployee = {
                        id: contact.contact.id || '',
                        username: contact.contact.username || '',
                        nickname: contact.contact.nickname || '',
                        first_name: contact.contact.first_name || '',
                        last_name: contact.contact.last_name || '',
                        email: contact.contact.email || '',
                        position: contact.contact.position || '',
                        ...contact.contact,
                    };
                    const title = getContactDisplayName(contact);
                    const closeBtnId = `close-${Screens.CONTACTS_EMPLOYEE_PROFILE}`;
                    setCachedEmployee(closeBtnId, safeEmployee as UserProfile);
                    showModalWithBackButton(
                        Screens.CONTACTS_EMPLOYEE_PROFILE,
                        title,
                        closeBtnId,
                        {
                            componentId: Screens.CONTACTS_EMPLOYEE_PROFILE,
                            employee: safeEmployee,
                            remark: contact.remark || '',
                            description: contact.description || '',
                            relationType: MMEmployeeContactTypes.External,
                            relationSource: contact.source || '',
                            currentUserId: ownerId || '',
                            companyId: '',
                            contactCompany: contact.company || '',
                            closeButtonId: closeBtnId,
                        },
                    );
                } catch (error) {
                    console.error('Failed to open contact edit:', error);
                    Alert.alert(
                        'Error',
                        `Failed to open contact edit: ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
            },
            [ownerId],
        ),
    );

    // ---- Navigate to add screen ----
    const handleAdd = usePreventDoubleTap(
        useCallback(() => {
            if (!ownerId || !teamId) {
                return;
            }
            const closeBtnId = `close-${Screens.CONTACTS_EXTERNAL_ADD}`;
            showModalWithBackButton(
                Screens.CONTACTS_EXTERNAL_ADD,
                intl.formatMessage({id: 'contacts.external.add', defaultMessage: 'Add External Contact'}),
                closeBtnId,
                {
                    ownerId,
                    companyId: teamId,
                    closeButtonId: closeBtnId,
                },
            );
        }, [ownerId, teamId, intl]),
    );

    // ---- 组头「订单」「项目」→ 供应商 ERP 单据屏 ----
    const handleOpenErpView = usePreventDoubleTap(
        useCallback((companyName: string, companyTeamId: string, initialTab: 'orders' | 'projects') => {
            goToScreen(
                Screens.CONTACTS_SUPPLIER_ERP,
                companyName,
                {
                    teamId: companyTeamId,
                    teamName: companyName,
                    initialTab,
                },
            );
        }, []),
    );

    // RNN topBar 右上角 "+" 按钮（按钮图标由 contacts.tsx 的 goToScreen 传入，
    // 这里监听点击）；内容区不再渲染自带 header（headerShown: false）
    useEffect(() => {
        const listener = Navigation.events().registerNavigationButtonPressedListener(({buttonId}: {buttonId: string}) => {
            if (buttonId === 'external-contacts-add') {
                handleAdd();
            }
        });
        return () => listener.remove();
    }, [handleAdd]);

    const animated = useAnimatedStyle(() => ({
        opacity: withTiming(1, {duration: 150}),
        transform: [{translateX: withTiming(0, {duration: 150})}],
    }), []);

    /** 渲染一个分组卡片：组头（公司名/计数/ERP徽章/订单项目按钮）+ 行列表 */
    const renderSection = useCallback(({item: section}: {item: Section}) => {
        const doctypeLabel = (doctype?: string) => {
            switch (doctype) {
                case 'Customer': return intl.formatMessage({id: 'contacts.external.erp_customer', defaultMessage: '客户'});
                case 'Supplier': return intl.formatMessage({id: 'contacts.external.erp_supplier', defaultMessage: '供应商'});
                case 'Sales Partner': return intl.formatMessage({id: 'contacts.external.erp_partner', defaultMessage: '销售伙伴'});
                default: return '';
            }
        };
        return (
            <View style={styles.groupCard}>
                <View style={styles.groupHeader}>
                    <CompassIcon
                        name={sectionIconName(section.type)}
                        size={20}
                        color={changeOpacity(theme.centerChannelColor, 0.56)}
                        style={styles.groupHeaderIcon}
                    />
                    <Text
                        style={styles.groupHeaderTitle}
                        numberOfLines={1}
                    >
                        {section.title}
                    </Text>
                    {section.type === 'erp' && section.erpDoctype ? (
                        <View style={styles.erpBadge}>
                            <Text style={styles.erpBadgeText}>{doctypeLabel(section.erpDoctype)}</Text>
                        </View>
                    ) : null}
                    <Text style={styles.groupHeaderCount}>
                        {intl.formatMessage({id: 'contacts.external.contact_count', defaultMessage: '{count} 位联系人'}, {count: section.count})}
                    </Text>
                    {section.type === 'company' && erpConnected && section.companyErpConnected && section.companyTeamId ? (
                        <View style={styles.groupHeaderActions}>
                            <TouchableOpacity
                                style={styles.groupActionBtn}
                                onPress={() => handleOpenErpView(section.title, section.companyTeamId!, 'orders')}
                                hitSlop={{top: 8, bottom: 8, left: 4, right: 4}}
                                testID={`external_contacts.group.${section.key}.orders`}
                            >
                                <CompassIcon
                                    name='file-text-outline'
                                    size={14}
                                    color={theme.buttonBg}
                                />
                                <Text style={styles.groupActionText}>
                                    {intl.formatMessage({id: 'contacts.external.orders', defaultMessage: '订单'})}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.groupActionBtn}
                                onPress={() => handleOpenErpView(section.title, section.companyTeamId!, 'projects')}
                                hitSlop={{top: 8, bottom: 8, left: 4, right: 4}}
                                testID={`external_contacts.group.${section.key}.projects`}
                            >
                                <CompassIcon
                                    name='folder-outline'
                                    size={14}
                                    color={theme.buttonBg}
                                />
                                <Text style={styles.groupActionText}>
                                    {intl.formatMessage({id: 'contacts.external.projects', defaultMessage: '项目'})}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    ) : null}
                </View>
                {section.data.map((row, index) => {
                    const isLast = index === section.data.length - 1;
                    if (section.type === 'erp') {
                        return (
                            <ErpContactRow
                                key={`erp-${(row as ErpContact).id || index}`}
                                item={row as ErpContact}
                                isLast={isLast}
                                theme={theme}
                                styles={styles}
                            />
                        );
                    }
                    const contactRow = row as ContactRow;
                    if (!contactRow.contact) {
                        return null;
                    }

                    // 编辑/删除仅对自己的联系人（团队联系人只读，对齐 webapp 合并视图的权限语义）
                    const canManage = contactEdit && contactRow.employee_id === ownerId && contactRow.source !== 'erp';
                    return (
                        <ExternalContactRow
                            key={contactRow.contact.id}
                            item={contactRow}
                            isLast={isLast}
                            theme={theme}
                            styles={styles}
                            canManage={canManage}
                            onDeleteId={handleDeleteId}
                            onViewDetails={handleViewDetails}
                            onEdit={handleEdit}
                        />
                    );
                })}
            </View>
        );
    }, [contactEdit, erpConnected, handleDeleteId, handleEdit, handleOpenErpView, handleViewDetails, intl, ownerId, styles, theme]);

    const sectionKeyExtractor = useCallback((item: Section) => item.key, []);

    const totalContacts = sections.reduce((sum, s) => sum + s.data.length, 0);

    return (
        <Freeze freeze={!isFocused}>
            <SafeAreaView
                edges={edges}
                style={[styles.flex, {backgroundColor: theme.centerChannelBg}]}
            >
                <Animated.View style={[styles.flex, animated]}>
                    {loading && totalContacts === 0 ? (
                        <View style={styles.loadingContainer}>
                            <Loading
                                color={theme.centerChannelColor}
                                size='small'
                            />
                        </View>
                    ) : (
                        <FlatList
                            style={[styles.flex, {backgroundColor: theme.centerChannelBg}]}
                            contentContainerStyle={[
                                styles.listContent,
                                {paddingBottom: 24},
                                totalContacts === 0 ? {flexGrow: 1} : undefined,
                            ]}
                            data={sections}
                            keyExtractor={sectionKeyExtractor}
                            renderItem={renderSection}
                            refreshControl={
                                <RefreshControl
                                    refreshing={refreshing}
                                    onRefresh={onRefresh}
                                    tintColor={theme.centerChannelColor}
                                />
                            }
                            ListEmptyComponent={
                                loading ? null : (
                                    <Text style={styles.emptyMessage}>{emptyMessage}</Text>
                                )
                            }
                            testID='external_contacts.flatlist'
                        />
                    )}
                </Animated.View>
            </SafeAreaView>
        </Freeze>
    );
};

export default ExternalContactsScreen;
