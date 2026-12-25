// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 角色权限管理（对齐 webapp workbench_role_admin 三栏一体工作台）：
// 手机竖屏放不下三栏，映射为「角色 | 权限 | 成员」三个子 Tab，共享选中角色——
// 一页走完 定义角色 → 配权限 → 分配给成员/部门 全流程。
// 权限/成员/部门变更全部即时保存（saveRolePermission / grant/revoke /
// setDepartmentRoles 都是即时 API，无整页保存按钮），乐观更新、失败回滚。

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    Keyboard,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import ContactAvatar from '@components/contact_avatar';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    fetchBusinessRoleDefs,
    createBusinessRoleDef,
    updateBusinessRoleDef,
    deleteBusinessRoleDef,
    getWorkbenchPermissions,
    saveRolePermission,
    getDashboardAccess,
    fetchTeamBusinessRoles,
    grantTeamBusinessRole,
    revokeTeamBusinessRole,
    fetchTeamDepartments,
    fetchDepartmentRolesFor,
    setDepartmentRolesFor,
    fetchDepartmentMembersFor,
    fetchAllTeamProfiles,
    type BusinessRoleDef,
    type WorkbenchPermissions,
    type DashboardAccess,
} from '../api';

import type {MMDepartment, TeamBusinessRole} from '@client/rest/team_department';

// ---- Permission Config Items（对齐 webapp CONFIG_ITEMS，不分组平铺） ----

type ConfigItem = {
    key: string;
    labelId: string;
    defaultLabel: string;
    isFlag?: boolean;
    parentFlag?: string;
    erpOnly?: boolean;
};

const CONFIG_ITEMS: ConfigItem[] = [
    {key: 'conversations', labelId: 'workbench.tab.conversations', defaultLabel: '工作简报'},
    {key: 'price_list', labelId: 'workbench.tab.price_list', defaultLabel: '价格表'},
    // 云盘/知识库/公司动态：读取+写入 flag（无基础入口 tab；写隐含读，服务端 dashboard_access 判定）
    {key: 'drive_read', labelId: 'workbench.permissions.drive_read', defaultLabel: '云盘读取', isFlag: true},
    {key: 'drive_write', labelId: 'workbench.permissions.drive_write', defaultLabel: '云盘写入', isFlag: true},
    {key: 'kb_read', labelId: 'workbench.permissions.kb_read', defaultLabel: '知识库读取', isFlag: true},
    {key: 'kb_write', labelId: 'workbench.permissions.kb_write', defaultLabel: '知识库写入', isFlag: true},
    {key: 'announcement_read', labelId: 'workbench.permissions.announcement_read', defaultLabel: '公司动态读取', isFlag: true},
    {key: 'announcement_write', labelId: 'workbench.permissions.announcement_write', defaultLabel: '公司动态发布', isFlag: true},
    {key: 'account_switch', labelId: 'workbench.permissions.account_switch', defaultLabel: '多账号切换'},
    {key: 'contact_edit', labelId: 'workbench.permissions.contact_edit', defaultLabel: '增删改外部联系人'},
    {key: 'contact_scope_department', labelId: 'workbench.permissions.contact_scope_department', defaultLabel: '查看同部门外部联系人', isFlag: true},
    {key: 'contact_scope_sub_department', labelId: 'workbench.permissions.contact_scope_sub_department', defaultLabel: '查看下级部门外部联系人', isFlag: true},
    {key: 'contact_scope_all', labelId: 'workbench.permissions.contact_scope_all', defaultLabel: '查看所有外部联系人', isFlag: true},
];

const displayName = (m: UserProfile) => m.nickname || `${m.first_name} ${m.last_name}`.trim() || m.username;

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: theme.sidebarBg,
    },
    headerTitle: {
        ...typography('Heading', 200, 'SemiBold'),
        color: theme.sidebarText,
        flex: 1,
    },
    tabBar: {
        flexDirection: 'row',
        backgroundColor: theme.centerChannelBg,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    tab: {
        flex: 1,
        paddingVertical: 12,
        alignItems: 'center',
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    tabActive: {
        borderBottomColor: theme.buttonBg,
    },
    tabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    tabTextActive: {
        color: theme.buttonBg,
    },
    content: {
        flex: 1,
    },

    // 提示条（成功/失败，对齐 webapp notice）
    noticeError: {
        ...typography('Body', 75),
        color: theme.errorTextColor,
        backgroundColor: changeOpacity(theme.errorTextColor, 0.08),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    noticeSuccess: {
        ...typography('Body', 75),
        color: '#2ea043',
        backgroundColor: changeOpacity('#2ea043', 0.08),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },

    // ---- 角色 Tab ----
    createBox: {
        flexDirection: 'row',
        padding: 12,
        gap: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.02),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    createInput: {
        flex: 1,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 4,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100),
    },
    createBtn: {
        backgroundColor: theme.buttonBg,
        borderRadius: 4,
        paddingHorizontal: 16,
        paddingVertical: 8,
        justifyContent: 'center',
    },
    createBtnText: {
        color: theme.buttonColor,
        ...typography('Body', 75, 'SemiBold'),
    },
    createBtnDisabled: {
        opacity: 0.5,
    },
    duplicateHint: {
        ...typography('Body', 50),
        color: theme.errorTextColor,
        paddingHorizontal: 12,
        paddingVertical: 4,
    },
    tableHeader: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    tableHeaderText: {
        ...typography('Body', 50, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    colName: {
        flex: 1,
    },
    colActions: {
        width: 80,
        alignItems: 'flex-end',
    },
    roleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    roleRowSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.06),
    },
    roleName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        flex: 1,
    },
    roleBadge: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        marginLeft: 8,
    },
    roleBadgeText: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    actionBtns: {
        flexDirection: 'row',
        gap: 8,
    },
    actionBtn: {
        padding: 4,
    },
    editInput: {
        flex: 1,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.buttonBg,
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        color: theme.centerChannelColor,
        ...typography('Body', 100),
    },
    emptyText: {
        ...typography('Body', 200),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        textAlign: 'center',
        paddingVertical: 48,
        paddingHorizontal: 24,
    },

    // ---- 权限 Tab ----
    selectorBox: {
        padding: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    selectorLabel: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        marginBottom: 4,
    },
    selectorBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 4,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    selectorBtnText: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        flex: 1,
    },
    dropdown: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 4,
        marginTop: 4,
        maxHeight: 200,
        backgroundColor: theme.centerChannelBg,
    },
    dropdownItem: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    dropdownItemText: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    dropdownItemSelected: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
    },
    adminNotice: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginHorizontal: 12,
        marginTop: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 4,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    adminNoticeText: {
        flex: 1,
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    permItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    permItemChild: {
        paddingLeft: 32,
    },
    permLabel: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        flex: 1,
    },
    permLabelDisabled: {
        color: changeOpacity(theme.centerChannelColor, 0.32),
    },
    savingHint: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },

    // ---- 成员 Tab ----
    assignTabBar: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingTop: 8,
        gap: 8,
    },
    assignTab: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    assignTabActive: {
        backgroundColor: theme.buttonBg,
    },
    assignTabText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    assignTabTextActive: {
        color: theme.buttonColor,
    },
    deptHint: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    deptRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    deptRowChecked: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.04),
    },
    checkbox: {
        width: 22,
        height: 22,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: changeOpacity(theme.centerChannelColor, 0.32),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    checkboxChecked: {
        backgroundColor: theme.buttonBg,
        borderColor: theme.buttonBg,
    },
    checkboxSpacer: {
        width: 22,
        marginRight: 10,
    },
    deptName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        flex: 1,
    },
    memberScope: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
    },
    memberScopeName: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
    },
    memberSearch: {
        marginHorizontal: 12,
        marginBottom: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 4,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100),
    },
    memberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    memberRowAssigned: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.04),
    },
    memberName: {
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    memberUsername: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    memberNameCol: {
        flex: 1,
        marginLeft: 10,
    },
    assignedBadge: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    assignedBadgeText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },
    assignBtn: {
        padding: 6,
    },
    errorText: {
        ...typography('Body', 75),
        color: theme.errorTextColor,
        padding: 12,
        backgroundColor: changeOpacity(theme.errorTextColor, 0.08),
    },
}));

// ---- Main Screen ----

const RoleManagementScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);

    const [teamId, setTeamId] = useState('');
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [dashboardAccess, setDashboardAccess] = useState<DashboardAccess | null>(null);

    // Tab
    const [activeTab, setActiveTab] = useState<'roles' | 'permissions' | 'members'>('roles');

    // ── 数据 ──
    const [roles, setRoles] = useState<BusinessRoleDef[]>([]);
    const [perms, setPerms] = useState<WorkbenchPermissions | null>(null);
    const [assignments, setAssignments] = useState<TeamBusinessRole[]>([]);
    const [members, setMembers] = useState<UserProfile[]>([]);
    const [departments, setDepartments] = useState<MMDepartment[]>([]);
    const [deptRoleMap, setDeptRoleMap] = useState<Map<number, Set<string>>>(new Map());
    const [deptMembersMap, setDeptMembersMap] = useState<Map<number, UserProfile[]>>(new Map());

    // ── 选中与编辑状态 ──
    const [selectedRoleKey, setSelectedRoleKey] = useState<string | null>(null);
    const [editingTabs, setEditingTabs] = useState<Set<string>>(new Set());
    const [editingFlags, setEditingFlags] = useState<Record<string, boolean>>({});
    const [permSaving, setPermSaving] = useState(false);
    const [notice, setNotice] = useState<{type: 'success' | 'error'; text: string} | null>(null);
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 新建/改名
    const [newRoleName, setNewRoleName] = useState('');
    const [savingCreate, setSavingCreate] = useState(false);
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [savingEdit, setSavingEdit] = useState(false);

    // 成员分配（部门 tab 在前，点部门 → 成员 tab 显示该部门成员）
    const [assignTab, setAssignTab] = useState<'departments' | 'members'>('departments');
    const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null); // null = 全部成员
    const [memberSearch, setMemberSearch] = useState('');
    const [assignBusy, setAssignBusy] = useState(false);

    // 角色下拉（权限/成员 Tab 顶部快速切换）
    const [dropdownOpen, setDropdownOpen] = useState(false);

    const showNotice = useCallback((type: 'success' | 'error', text: string) => {
        if (noticeTimer.current) {
            clearTimeout(noticeTimer.current);
        }
        setNotice({type, text});
        if (type === 'success') {
            noticeTimer.current = setTimeout(() => setNotice(null), 2500);
        }
    }, []);

    // ── 初始加载：角色定义 + 权限矩阵 + 成员分配 + 全员 + 部门及部门默认角色/成员 ──
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            setLoading(true);
            setLoadError(null);
            try {
                const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                const tid = await getCurrentTeamId(database);
                if (cancelled) {
                    return;
                }
                setTeamId(tid);

                const [defs, permsData, roleAssignments, memberList, deptList, access] = await Promise.all([
                    fetchBusinessRoleDefs(serverUrl, tid),
                    getWorkbenchPermissions(serverUrl, tid),
                    fetchTeamBusinessRoles(serverUrl, tid).catch(() => [] as TeamBusinessRole[]),
                    fetchAllTeamProfiles(serverUrl, tid).catch(() => [] as UserProfile[]),
                    fetchTeamDepartments(serverUrl, tid).catch(() => [] as MMDepartment[]),
                    getDashboardAccess(serverUrl, tid).catch(() => null),
                ]);

                // 每个部门的默认角色 + 部门成员（部门数有限，逐个拉取；失败按空处理）
                const deptInfo = await Promise.all(
                    deptList.map(async (d) => {
                        let deptRoles: Awaited<ReturnType<typeof fetchDepartmentRolesFor>> = [];
                        let deptEmployees: UserProfile[] = [];
                        try {
                            [deptRoles, deptEmployees] = await Promise.all([
                                fetchDepartmentRolesFor(serverUrl, tid, d.id),
                                fetchDepartmentMembersFor(serverUrl, tid, d.id),
                            ]);
                        } catch {
                            // 单部门失败不阻塞整体加载
                        }
                        return {deptId: d.id, roles: deptRoles, employees: deptEmployees};
                    }),
                );
                if (cancelled) {
                    return;
                }
                const roleMap = new Map<number, Set<string>>();
                const membersMap = new Map<number, UserProfile[]>();
                for (const {deptId, roles: rs, employees} of deptInfo) {
                    roleMap.set(deptId, new Set(rs.map((r) => r.role_key)));
                    membersMap.set(deptId, employees);
                }

                setRoles(defs);
                setPerms(permsData);
                setAssignments(roleAssignments);
                setMembers(memberList);
                setDepartments(deptList);
                setDeptRoleMap(roleMap);
                setDeptMembersMap(membersMap);
                setDashboardAccess(access);

                // 默认选中第一个角色（系统角色在前）
                setSelectedRoleKey(defs.length > 0 ? defs[0].role_key : null);
            } catch (e) {
                if (!cancelled) {
                    setLoadError(e instanceof Error ? e.message : String(e));
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };
        load();
        return () => {
            cancelled = true;
            if (noticeTimer.current) {
                clearTimeout(noticeTimer.current);
            }
        };
    }, [serverUrl]);

    // ── 派生数据 ──
    const sortedRoles = useMemo(() => {
        return [...roles].sort((a, b) => {
            const aSystem = (a.role_key === 'admin' || a.source === 'system') ? 0 : 1;
            const bSystem = (b.role_key === 'admin' || b.source === 'system') ? 0 : 1;
            return aSystem - bSystem;
        });
    }, [roles]);

    const isSystemRole = useCallback((role: BusinessRoleDef) => role.role_key === 'admin' || role.source === 'system', []);

    const selectedRole = useMemo(() => {
        return roles.find((r) => r.role_key === selectedRoleKey) || null;
    }, [roles, selectedRoleKey]);

    const isAdminRole = Boolean(selectedRole && isSystemRole(selectedRole));

    // 每个角色已分配的成员
    const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
    const roleMembersMap = useMemo(() => {
        const map = new Map<string, number>();
        for (const a of assignments) {
            if (!memberMap.has(a.user_id)) {
                continue;
            }
            map.set(a.role_key, (map.get(a.role_key) || 0) + 1);
        }
        return map;
    }, [assignments, memberMap]);

    const assignedMembers = useMemo(() => {
        if (!selectedRoleKey) {
            return [] as UserProfile[];
        }
        return assignments.
            filter((a) => a.role_key === selectedRoleKey && memberMap.has(a.user_id)).
            map((a) => memberMap.get(a.user_id)!);
    }, [assignments, memberMap, selectedRoleKey]);
    const assignedIds = useMemo(() => new Set(assignedMembers.map((m) => m.id)), [assignedMembers]);

    // 成员 tab 展示范围：选中部门 = 该部门成员；null = 全部成员
    const scopeMembers = useMemo(() => {
        if (selectedDeptId != null) {
            return deptMembersMap.get(selectedDeptId) || [];
        }
        return members;
    }, [selectedDeptId, deptMembersMap, members]);

    const displayedMembers = useMemo(() => {
        const term = memberSearch.trim().toLowerCase();
        if (!term) {
            return scopeMembers;
        }
        return scopeMembers.filter((m) => (
            (m.username && m.username.toLowerCase().includes(term)) ||
            (m.nickname && m.nickname.toLowerCase().includes(term)) ||
            (m.first_name && m.first_name.toLowerCase().includes(term)) ||
            (m.last_name && m.last_name.toLowerCase().includes(term))
        ));
    }, [memberSearch, scopeMembers]);

    const selectedDept = useMemo(
        () => departments.find((d) => d.id === selectedDeptId) || null,
        [departments, selectedDeptId],
    );

    // 可见权限项（ERP 团队项 + 工作简报团队开关；与 webapp 同口径）
    const filteredConfigItems = useMemo(() => {
        if (!dashboardAccess) {
            return CONFIG_ITEMS;
        }
        const isErpTeam = Boolean(dashboardAccess.erp_address) && !dashboardAccess.is_collab;
        const teamConversationsEnabled = Boolean(dashboardAccess.conversations_enabled);
        return CONFIG_ITEMS.filter((item) => {
            if (item.erpOnly && !isErpTeam) {
                return false;
            }
            if (item.key === 'conversations' && !teamConversationsEnabled) {
                return false;
            }
            return true;
        });
    }, [dashboardAccess]);

    // 选中角色变化 → 载入该角色的权限到编辑态
    useEffect(() => {
        if (!selectedRole || !perms) {
            return;
        }
        const rolePerm = perms.role_tab_permissions?.[selectedRole.role_key];
        if (rolePerm) {
            setEditingTabs(new Set(rolePerm.tabs));
            setEditingFlags(rolePerm.flags ? {...rolePerm.flags} : {});
        } else if (isAdminRole) {
            // 管理员无保存配置时默认全开（只读展示）
            const allTabs = new Set<string>();
            const allFlags: Record<string, boolean> = {};
            for (const item of CONFIG_ITEMS) {
                if (item.isFlag) {
                    allFlags[item.key] = true;
                } else {
                    allTabs.add(item.key);
                }
            }
            setEditingTabs(allTabs);
            setEditingFlags(allFlags);
        } else {
            setEditingTabs(new Set());
            setEditingFlags({});
        }
    }, [selectedRole, perms, isAdminRole]);

    // ── 权限切换：即时保存（乐观更新，失败回滚） ──
    const handleTogglePerm = useCallback(async (item: ConfigItem) => {
        if (!selectedRole || isAdminRole || permSaving) {
            return;
        }
        const nextTabs = new Set(editingTabs);
        const nextFlags = {...editingFlags};
        if (item.isFlag) {
            nextFlags[item.key] = !nextFlags[item.key];
        } else if (nextTabs.has(item.key)) {
            nextTabs.delete(item.key);
        } else {
            nextTabs.add(item.key);
        }
        setEditingTabs(nextTabs);
        setEditingFlags(nextFlags);
        setPermSaving(true);
        try {
            const flags = Object.keys(nextFlags).length > 0 ? nextFlags : undefined;
            const saved = await saveRolePermission(serverUrl, teamId, selectedRole.role_key, Array.from(nextTabs), flags);
            setPerms(saved);
        } catch (e) {
            // 失败回滚到已保存状态
            const rolePerm = perms?.role_tab_permissions?.[selectedRole.role_key];
            setEditingTabs(new Set(rolePerm?.tabs || []));
            setEditingFlags(rolePerm?.flags ? {...rolePerm.flags} : {});
            showNotice('error', e instanceof Error ? e.message : String(e));
        } finally {
            setPermSaving(false);
        }
    }, [selectedRole, isAdminRole, permSaving, editingTabs, editingFlags, serverUrl, teamId, perms, showNotice]);

    // ── 角色新建/改名/删除 ──
    const handleCreateRole = useCallback(async () => {
        Keyboard.dismiss();
        const name = newRoleName.trim();
        if (!name || !teamId) {
            return;
        }
        if (roles.some((r) => r.role_name.toLowerCase() === name.toLowerCase())) {
            showNotice('error', intl.formatMessage({id: 'role_management.duplicate_name', defaultMessage: '角色名称已存在'}));
            return;
        }
        setSavingCreate(true);
        try {
            const def = await createBusinessRoleDef(serverUrl, teamId, name);
            setRoles((prev) => [...prev, def]);
            setNewRoleName('');
            setSelectedRoleKey(def.role_key);
        } catch (e) {
            showNotice('error', e instanceof Error ? e.message : String(e));
        } finally {
            setSavingCreate(false);
        }
    }, [serverUrl, teamId, newRoleName, roles, intl, showNotice]);

    const startEdit = useCallback((role: BusinessRoleDef) => {
        setEditingKey(role.role_key);
        setEditName(role.role_name);
    }, []);

    const cancelEdit = useCallback(() => {
        setEditingKey(null);
        setEditName('');
    }, []);

    const handleSaveEdit = useCallback(async () => {
        if (!editingKey || !teamId) {
            return;
        }
        const name = editName.trim();
        if (!name) {
            return;
        }
        if (roles.some((r) => r.role_key !== editingKey && r.role_name.toLowerCase() === name.toLowerCase())) {
            showNotice('error', intl.formatMessage({id: 'role_management.duplicate_name', defaultMessage: '角色名称已存在'}));
            return;
        }
        setSavingEdit(true);
        try {
            const def = await updateBusinessRoleDef(serverUrl, teamId, editingKey, name);
            const next = roles.map((r) => (r.role_key === editingKey ? def : r));
            setRoles(next);
            setEditingKey(null);
            setEditName('');
        } catch (e) {
            showNotice('error', e instanceof Error ? e.message : String(e));
        } finally {
            setSavingEdit(false);
        }
    }, [serverUrl, teamId, editingKey, editName, roles, intl, showNotice]);

    // 删除确认 → 执行（对齐 webapp handleDelete/performDelete 拆分，避免三层嵌套回调）
    const performDeleteRole = useCallback(async (role: BusinessRoleDef) => {
        try {
            await deleteBusinessRoleDef(serverUrl, teamId, role.role_key);
            const nextRoles = roles.filter((r) => r.role_key !== role.role_key);
            const nextAssignments = assignments.filter((a) => a.role_key !== role.role_key);
            setRoles(nextRoles);
            setAssignments(nextAssignments);
            if (selectedRoleKey === role.role_key) {
                setSelectedRoleKey(sortedRoles.find((r) => r.role_key !== role.role_key)?.role_key || null);
            }
        } catch (e) {
            showNotice('error', e instanceof Error ? e.message : String(e));
        }
    }, [serverUrl, teamId, roles, assignments, selectedRoleKey, sortedRoles, showNotice]);

    const handleDeleteRole = useCallback((role: BusinessRoleDef) => {
        const msg = intl.formatMessage(
            {
                id: 'role_management.delete_confirm',
                defaultMessage: '确定删除角色「{name}」吗？删除后，已分配该角色的用户将失去对应权限。',
            },
            {name: role.role_name},
        );
        Alert.alert('', msg, [
            {text: intl.formatMessage({id: 'role_management.cancel', defaultMessage: '取消'}), style: 'cancel'},
            {
                text: intl.formatMessage({id: 'role_management.delete', defaultMessage: '删除'}),
                style: 'destructive',
                onPress: () => performDeleteRole(role),
            },
        ]);
    }, [intl, performDeleteRole]);

    // ── 成员分配/移除（即时生效） ──
    const handleAssign = useCallback(async (userId: string) => {
        if (!selectedRoleKey || assignBusy) {
            return;
        }
        setAssignBusy(true);
        const ok = await grantTeamBusinessRole(serverUrl, teamId, userId, selectedRoleKey);
        if (ok) {
            setAssignments((prev) => [...prev, {
                id: -Date.now(),
                team_id: teamId,
                user_id: userId,
                role_key: selectedRoleKey,
                role_name: selectedRole?.role_name || '',
                create_at: Date.now(),
            }]);
            setMemberSearch('');
        } else {
            showNotice('error', intl.formatMessage({id: 'role_management.assign_failed', defaultMessage: '分配失败，请重试'}));
        }
        setAssignBusy(false);
    }, [selectedRoleKey, assignBusy, serverUrl, teamId, selectedRole, intl, showNotice]);

    const handleUnassign = useCallback(async (userId: string) => {
        if (!selectedRoleKey || assignBusy) {
            return;
        }
        setAssignBusy(true);
        const ok = await revokeTeamBusinessRole(serverUrl, teamId, userId, selectedRoleKey);
        if (ok) {
            const next = assignments.filter((a) => !(a.user_id === userId && a.role_key === selectedRoleKey));
            setAssignments(next);
        } else {
            showNotice('error', intl.formatMessage({id: 'role_management.assign_failed', defaultMessage: '分配失败，请重试'}));
        }
        setAssignBusy(false);
    }, [selectedRoleKey, assignBusy, serverUrl, teamId, assignments, intl, showNotice]);

    // ── 部门勾选：写部门默认角色（勾选后该部门新成员自动获得此角色） ──
    const handleToggleDept = useCallback(async (deptId: number) => {
        if (!selectedRoleKey) {
            return;
        }
        const current = deptRoleMap.get(deptId) || new Set<string>();
        const next = new Set(current);
        if (next.has(selectedRoleKey)) {
            next.delete(selectedRoleKey);
        } else {
            next.add(selectedRoleKey);
        }
        setDeptRoleMap((prev) => new Map(prev).set(deptId, next));
        const ok = await setDepartmentRolesFor(serverUrl, teamId, deptId, Array.from(next));
        if (!ok) {
            // 失败回滚该部门
            setDeptRoleMap((prev) => new Map(prev).set(deptId, current));
            showNotice('error', intl.formatMessage({id: 'role_management.dept_save_failed', defaultMessage: '部门角色保存失败，请重试'}));
        }
    }, [selectedRoleKey, deptRoleMap, serverUrl, teamId, intl, showNotice]);

    // 权限/成员 Tab 顶部：快速切换角色下拉
    const renderRoleSelector = () => (
        <View style={style.selectorBox}>
            <Text style={style.selectorLabel}>
                {intl.formatMessage({id: 'role_management.select_role', defaultMessage: '选择角色'})}
            </Text>
            <TouchableOpacity style={style.selectorBtn} onPress={() => setDropdownOpen(!dropdownOpen)}>
                <Text style={style.selectorBtnText}>
                    {selectedRole?.role_name || intl.formatMessage({id: 'role_management.select_role', defaultMessage: '选择角色'})}
                </Text>
                <CompassIcon name={dropdownOpen ? 'menu-up' : 'menu-down'} size={20} color={theme.centerChannelColor}/>
            </TouchableOpacity>
            {dropdownOpen && (
                <ScrollView style={style.dropdown}>
                    {sortedRoles.map((role) => (
                        <TouchableOpacity
                            key={role.id}
                            style={[style.dropdownItem, selectedRoleKey === role.role_key && style.dropdownItemSelected]}
                            onPress={() => {
                                setSelectedRoleKey(role.role_key);
                                setDropdownOpen(false);
                            }}
                        >
                            <Text style={style.dropdownItemText}>{role.role_name}</Text>
                        </TouchableOpacity>
                    ))}
                </ScrollView>
            )}
        </View>
    );

    // ---- Render ----

    if (loading) {
        return (
            <SafeAreaView edges={[]} style={style.container}>
                <View style={{flex: 1, alignItems: 'center', justifyContent: 'center'}}>
                    <ActivityIndicator size='large' color={theme.centerChannelColor}/>
                </View>
            </SafeAreaView>
        );
    }

    if (loadError) {
        return (
            <SafeAreaView edges={[]} style={style.container}>
                <Text style={style.errorText}>{loadError}</Text>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={[]} style={style.container}>
            {/* Tab bar：角色 | 权限 | 成员（对应 webapp 三栏） */}
            <View style={style.tabBar}>
                <TouchableOpacity
                    style={[style.tab, activeTab === 'roles' && style.tabActive]}
                    onPress={() => setActiveTab('roles')}
                >
                    <Text style={[style.tabText, activeTab === 'roles' && style.tabTextActive]}>
                        {intl.formatMessage({id: 'role_management.tab_roles', defaultMessage: '角色管理'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[style.tab, activeTab === 'permissions' && style.tabActive]}
                    onPress={() => setActiveTab('permissions')}
                >
                    <Text style={[style.tabText, activeTab === 'permissions' && style.tabTextActive]}>
                        {intl.formatMessage({id: 'role_management.tab_permissions', defaultMessage: '权限管理'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[style.tab, activeTab === 'members' && style.tabActive]}
                    onPress={() => setActiveTab('members')}
                >
                    <Text style={[style.tabText, activeTab === 'members' && style.tabTextActive]}>
                        {intl.formatMessage({id: 'role_management.tab_members', defaultMessage: '成员'})}
                    </Text>
                </TouchableOpacity>
            </View>

            <View style={style.content}>
                {notice && (
                    <Text style={notice.type === 'error' ? style.noticeError : style.noticeSuccess}>
                        {notice.text}
                    </Text>
                )}

                {/* ── 角色 Tab（对应 webapp 左栏：CRUD + 选中 + 成员数徽章） ── */}
                {activeTab === 'roles' && (
                    <ScrollView keyboardShouldPersistTaps='handled'>
                        <View style={style.createBox}>
                            <TextInput
                                style={style.createInput}
                                value={newRoleName}
                                onChangeText={setNewRoleName}
                                placeholder={intl.formatMessage({id: 'role_management.create_placeholder', defaultMessage: '输入角色名称...'})}
                                returnKeyType='done'
                                onSubmitEditing={handleCreateRole}
                            />
                            <TouchableOpacity
                                style={[style.createBtn, (savingCreate || !newRoleName.trim() || roles.some((r) => r.role_name.toLowerCase() === newRoleName.trim().toLowerCase())) && style.createBtnDisabled]}
                                onPress={handleCreateRole}
                                disabled={savingCreate || !newRoleName.trim() || roles.some((r) => r.role_name.toLowerCase() === newRoleName.trim().toLowerCase())}
                            >
                                <Text style={style.createBtnText}>
                                    {savingCreate ? '...' : intl.formatMessage({id: 'role_management.create', defaultMessage: '新建角色'})}
                                </Text>
                            </TouchableOpacity>
                        </View>
                        {newRoleName.trim() && roles.some((r) => r.role_name.toLowerCase() === newRoleName.trim().toLowerCase()) && (
                            <Text style={style.duplicateHint}>
                                {intl.formatMessage({id: 'role_management.duplicate_name', defaultMessage: '角色名称已存在'})}
                            </Text>
                        )}

                        <View style={style.tableHeader}>
                            <Text style={[style.tableHeaderText, style.colName]}>
                                {intl.formatMessage({id: 'role_management.col_name', defaultMessage: '角色名称'})}
                            </Text>
                            <Text style={[style.tableHeaderText, style.colActions]}>
                                {intl.formatMessage({id: 'role_management.col_actions', defaultMessage: '操作'})}
                            </Text>
                        </View>

                        {sortedRoles.map((role) => {
                            const isEditing = editingKey === role.role_key;
                            const systemRole = isSystemRole(role);
                            const selected = role.role_key === selectedRoleKey;
                            const count = roleMembersMap.get(role.role_key) || 0;
                            return (
                                <View
                                    key={role.id}
                                    style={[style.roleRow, selected && !isEditing && style.roleRowSelected]}
                                >
                                    {isEditing ? (
                                        <TextInput
                                            style={style.editInput}
                                            value={editName}
                                            onChangeText={setEditName}
                                            autoFocus={true}
                                            returnKeyType='done'
                                            onSubmitEditing={handleSaveEdit}
                                        />
                                    ) : (
                                        <TouchableOpacity
                                            style={{flex: 1, flexDirection: 'row', alignItems: 'center'}}
                                            onPress={() => setSelectedRoleKey(role.role_key)}
                                        >
                                            <Text style={style.roleName}>{role.role_name}</Text>
                                            {systemRole && (
                                                <View style={style.roleBadge}>
                                                    <Text style={style.roleBadgeText}>
                                                        {intl.formatMessage({id: 'role_management.system_badge', defaultMessage: '系统'})}
                                                    </Text>
                                                </View>
                                            )}
                                            {!systemRole && count > 0 && (
                                                <View style={style.roleBadge}>
                                                    <Text style={style.roleBadgeText}>
                                                        {intl.formatMessage({id: 'role_management.member_badge', defaultMessage: '{count} 人'}, {count})}
                                                    </Text>
                                                </View>
                                            )}
                                        </TouchableOpacity>
                                    )}
                                    <View style={style.actionBtns}>
                                        {isEditing ? (
                                            <>
                                                <TouchableOpacity style={style.actionBtn} onPress={handleSaveEdit} disabled={savingEdit || !editName.trim()}>
                                                    <CompassIcon name='check' size={20} color={theme.buttonBg}/>
                                                </TouchableOpacity>
                                                <TouchableOpacity style={style.actionBtn} onPress={cancelEdit} disabled={savingEdit}>
                                                    <CompassIcon name='close' size={20} color={theme.centerChannelColor}/>
                                                </TouchableOpacity>
                                            </>
                                        ) : !systemRole && (
                                            <>
                                                <TouchableOpacity style={style.actionBtn} onPress={() => startEdit(role)}>
                                                    <CompassIcon name='pencil-outline' size={18} color={theme.centerChannelColor}/>
                                                </TouchableOpacity>
                                                <TouchableOpacity style={style.actionBtn} onPress={() => handleDeleteRole(role)}>
                                                    <CompassIcon name='trash-can-outline' size={18} color={theme.errorTextColor}/>
                                                </TouchableOpacity>
                                            </>
                                        )}
                                    </View>
                                </View>
                            );
                        })}

                        {roles.length === 0 && (
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'role_management.empty', defaultMessage: '暂无角色，点击「新建角色」创建第一个角色。'})}
                            </Text>
                        )}
                    </ScrollView>
                )}

                {/* ── 权限 Tab（对应 webapp 中栏：跟随选中角色，toggle 即时保存） ── */}
                {activeTab === 'permissions' && (
                    <View style={{flex: 1}}>
                        {renderRoleSelector()}
                        {selectedRole && (
                            <ScrollView style={{flex: 1}}>
                                {isAdminRole && (
                                    <View style={style.adminNotice}>
                                        <CompassIcon
                                            name='information-outline'
                                            size={16}
                                            color={changeOpacity(theme.centerChannelColor, 0.48)}
                                        />
                                        <Text style={style.adminNoticeText}>
                                            {intl.formatMessage({id: 'role_management.admin_notice', defaultMessage: '管理员默认拥有所有权限，无需配置。'})}
                                        </Text>
                                    </View>
                                )}
                                {filteredConfigItems.map((item) => {
                                    const enabled = item.isFlag ? editingFlags[item.key] === true : editingTabs.has(item.key);
                                    const parent = item.parentFlag ? filteredConfigItems.find((c) => c.key === item.parentFlag) : undefined;
                                    const parentDisabled = Boolean(item.parentFlag && parent) &&
                                        !(parent!.isFlag ? editingFlags[parent!.key] === true : editingTabs.has(parent!.key));
                                    const disabled = parentDisabled || isAdminRole;
                                    const isChild = Boolean(item.parentFlag);
                                    return (
                                        <View key={item.key} style={[style.permItem, isChild && style.permItemChild]}>
                                            <Text style={[style.permLabel, disabled && style.permLabelDisabled]}>
                                                {intl.formatMessage({id: item.labelId, defaultMessage: item.defaultLabel})}
                                            </Text>
                                            <Switch
                                                value={enabled}
                                                onValueChange={() => handleTogglePerm(item)}
                                                disabled={disabled}
                                            />
                                        </View>
                                    );
                                })}
                                {permSaving && (
                                    <Text style={[style.savingHint, {textAlign: 'center', paddingVertical: 8}]}>
                                        {intl.formatMessage({id: 'role_management.saving', defaultMessage: '保存中...'})}
                                    </Text>
                                )}
                            </ScrollView>
                        )}
                        {!selectedRole && (
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'role_management.select_role_first', defaultMessage: '先选择一个角色'})}
                            </Text>
                        )}
                    </View>
                )}

                {/* ── 成员 Tab（对应 webapp 右栏：部门默认角色 + 成员分配） ── */}
                {activeTab === 'members' && (
                    <View style={{flex: 1}}>
                        {renderRoleSelector()}
                        {!selectedRole && (
                            <Text style={style.emptyText}>
                                {intl.formatMessage({id: 'role_management.select_role_first', defaultMessage: '先选择一个角色'})}
                            </Text>
                        )}
                        {selectedRole && selectedRole.role_key === 'admin' && (
                            <View style={style.adminNotice}>
                                <CompassIcon
                                    name='information-outline'
                                    size={16}
                                    color={changeOpacity(theme.centerChannelColor, 0.48)}
                                />
                                <Text style={style.adminNoticeText}>
                                    {intl.formatMessage({id: 'role_management.admin_assign_notice', defaultMessage: '管理员由团队管理员身份决定，无需分配'})}
                                </Text>
                            </View>
                        )}
                        {selectedRole && selectedRole.role_key !== 'admin' && (
                            <>
                                <View style={style.assignTabBar}>
                                    <TouchableOpacity
                                        style={[style.assignTab, assignTab === 'departments' && style.assignTabActive]}
                                        onPress={() => setAssignTab('departments')}
                                    >
                                        <Text style={[style.assignTabText, assignTab === 'departments' && style.assignTabTextActive]}>
                                            {intl.formatMessage({id: 'role_management.tab_departments', defaultMessage: '部门'})}
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[style.assignTab, assignTab === 'members' && style.assignTabActive]}
                                        onPress={() => setAssignTab('members')}
                                    >
                                        <Text style={[style.assignTabText, assignTab === 'members' && style.assignTabTextActive]}>
                                            {intl.formatMessage({id: 'role_management.tab_members', defaultMessage: '成员'})}
                                            {assignedMembers.length > 0 ? ` (${assignedMembers.length})` : ''}
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {assignTab === 'departments' ? (
                                    /* 部门：勾选=设为部门默认角色；点行=查看该部门成员 */
                                    <ScrollView keyboardShouldPersistTaps='handled'>
                                        <Text style={style.deptHint}>
                                            {intl.formatMessage({id: 'role_management.dept_hint', defaultMessage: '勾选部门后，新加入该部门的成员自动获得此角色'})}
                                        </Text>
                                        <TouchableOpacity
                                            style={style.deptRow}
                                            onPress={() => {
                                                setSelectedDeptId(null);
                                                setAssignTab('members');
                                                setMemberSearch('');
                                            }}
                                        >
                                            <View style={style.checkboxSpacer}/>
                                            <Text style={style.deptName}>
                                                {intl.formatMessage({id: 'role_management.all_members', defaultMessage: '全部成员'})}
                                            </Text>
                                            <View style={style.roleBadge}>
                                                <Text style={style.roleBadgeText}>
                                                    {intl.formatMessage({id: 'role_management.member_badge', defaultMessage: '{count} 人'}, {count: members.length})}
                                                </Text>
                                            </View>
                                            <CompassIcon
                                                name='chevron-right'
                                                size={18}
                                                color={changeOpacity(theme.centerChannelColor, 0.32)}
                                            />
                                        </TouchableOpacity>
                                        {departments.map((dept) => {
                                            const checked = deptRoleMap.get(dept.id)?.has(selectedRole.role_key) || false;
                                            const otherCount = (deptRoleMap.get(dept.id)?.size || 0) - (checked ? 1 : 0);
                                            const deptCount = (deptMembersMap.get(dept.id) || []).length;
                                            return (
                                                <TouchableOpacity
                                                    key={dept.id}
                                                    style={[style.deptRow, checked && style.deptRowChecked]}
                                                    onPress={() => {
                                                        setSelectedDeptId(dept.id);
                                                        setAssignTab('members');
                                                        setMemberSearch('');
                                                    }}
                                                >
                                                    <TouchableOpacity
                                                        style={[style.checkbox, checked && style.checkboxChecked]}
                                                        onPress={() => handleToggleDept(dept.id)}
                                                    >
                                                        {checked && (
                                                            <CompassIcon
                                                                name='check'
                                                                size={16}
                                                                color={theme.buttonColor}
                                                            />
                                                        )}
                                                    </TouchableOpacity>
                                                    <Text style={style.deptName}>{dept.name}</Text>
                                                    <View style={style.roleBadge}>
                                                        <Text style={style.roleBadgeText}>
                                                            {intl.formatMessage({id: 'role_management.member_badge', defaultMessage: '{count} 人'}, {count: deptCount})}
                                                        </Text>
                                                    </View>
                                                    {otherCount > 0 && (
                                                        <View style={style.roleBadge}>
                                                            <Text style={style.roleBadgeText}>
                                                                {intl.formatMessage({id: 'role_management.other_roles', defaultMessage: '另有 {count} 个角色'}, {count: otherCount})}
                                                            </Text>
                                                        </View>
                                                    )}
                                                    <CompassIcon
                                                        name='chevron-right'
                                                        size={18}
                                                        color={changeOpacity(theme.centerChannelColor, 0.32)}
                                                    />
                                                </TouchableOpacity>
                                            );
                                        })}
                                        {departments.length === 0 && (
                                            <Text style={style.emptyText}>
                                                {intl.formatMessage({id: 'role_management.no_departments', defaultMessage: '暂无部门'})}
                                            </Text>
                                        )}
                                    </ScrollView>
                                ) : (
                                    /* 成员：显示选中部门（或全部）成员，行内联分配/移除 */
                                    <View style={{flex: 1}}>
                                        <View style={style.memberScope}>
                                            <TouchableOpacity
                                                onPress={() => setAssignTab('departments')}
                                            >
                                                <CompassIcon
                                                    name='arrow-left'
                                                    size={20}
                                                    color={theme.centerChannelColor}
                                                />
                                            </TouchableOpacity>
                                            <Text style={style.memberScopeName}>
                                                {selectedDept ? selectedDept.name : intl.formatMessage({id: 'role_management.all_members', defaultMessage: '全部成员'})}
                                            </Text>
                                            <View style={style.roleBadge}>
                                                <Text style={style.roleBadgeText}>
                                                    {intl.formatMessage({id: 'role_management.member_badge', defaultMessage: '{count} 人'}, {count: scopeMembers.length})}
                                                </Text>
                                            </View>
                                        </View>
                                        <TextInput
                                            style={style.memberSearch}
                                            value={memberSearch}
                                            onChangeText={setMemberSearch}
                                            placeholder={intl.formatMessage({id: 'role_management.search_member', defaultMessage: '搜索成员...'})}
                                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                                        />
                                        <ScrollView style={{flex: 1}} keyboardShouldPersistTaps='handled'>
                                            {displayedMembers.map((m) => {
                                                const assigned = assignedIds.has(m.id);
                                                return (
                                                    <View
                                                        key={m.id}
                                                        style={[style.memberRow, assigned && style.memberRowAssigned]}
                                                    >
                                                        <ContactAvatar employee={m} size={32}/>
                                                        <View style={style.memberNameCol}>
                                                            <Text style={style.memberName} numberOfLines={1}>
                                                                {displayName(m)}
                                                            </Text>
                                                            <Text style={style.memberUsername} numberOfLines={1}>
                                                                {'@'}{m.username}
                                                            </Text>
                                                        </View>
                                                        {assigned ? (
                                                            <>
                                                                <View style={style.assignedBadge}>
                                                                    <Text style={style.assignedBadgeText}>
                                                                        {intl.formatMessage({id: 'role_management.assigned', defaultMessage: '已分配'})}
                                                                    </Text>
                                                                </View>
                                                                <TouchableOpacity
                                                                    style={style.assignBtn}
                                                                    onPress={() => handleUnassign(m.id)}
                                                                    disabled={assignBusy}
                                                                >
                                                                    <CompassIcon
                                                                        name='close'
                                                                        size={18}
                                                                        color={theme.errorTextColor}
                                                                    />
                                                                </TouchableOpacity>
                                                            </>
                                                        ) : (
                                                            <TouchableOpacity
                                                                style={style.assignBtn}
                                                                onPress={() => handleAssign(m.id)}
                                                                disabled={assignBusy}
                                                            >
                                                                <CompassIcon
                                                                    name='plus'
                                                                    size={20}
                                                                    color={theme.buttonBg}
                                                                />
                                                            </TouchableOpacity>
                                                        )}
                                                    </View>
                                                );
                                            })}
                                            {displayedMembers.length === 0 && (
                                                <Text style={style.emptyText}>
                                                    {intl.formatMessage({id: 'role_management.no_results', defaultMessage: '没有匹配的成员'})}
                                                </Text>
                                            )}
                                        </ScrollView>
                                    </View>
                                )}
                            </>
                        )}
                    </View>
                )}
            </View>
        </SafeAreaView>
    );
};

export default RoleManagementScreen;
