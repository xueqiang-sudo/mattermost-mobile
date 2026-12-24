// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * Mattermost /api/v4 团队部门与员工联系人（客户/供应商）API。
 * 与独立通讯录 contact.ts（X-API-KEY）并存；本模块走主 Client Bearer 认证。
 * GET 列表类接口按团队版本 / 用户联系人版本做内存与可选磁盘缓存（对齐 contact.ts 思路）。
 */

import {buildQueryString} from '@utils/helpers';

import {PER_PAGE_DEFAULT} from './constants';
import {
    clearContactDiskCacheCompany,
    readContactDiskCache,
    writeContactDiskCache,
} from './contact_disk_cache';

import type ClientBase from './base';

/** 关闭后所有请求直连，不读/写缓存（调试用） */
export const MM_TEAM_DEPARTMENT_ENABLE_CACHE = true;

/** 为 true 时在内存缓存未命中时读写 contact_disk_cache（第二段 key 使用 mm_team: / mm_user_contacts: 前缀，避免与通讯录 companyId 冲突） */
export const MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE = true;

const MM_TEAM_DEPARTMENT_VERSION_CACHE_TTL_MS = 5000;

export const FULL_PER_PAGE = -1; // 全量
export const MAX_PER_PAGE = 10000; // 最大每页数量

function teamDiskScopeKey(teamId: string): string {
    return `mm_team:${teamId}`;
}

function userContactsDiskScopeKey(userId: string): string {
    return `mm_user_contacts:${userId}`;
}

export type MMStatusOK = {
    status: 'OK';
};

export type MMDepartment = {
    id: number;
    team_id: string;
    name: string;
    description: string;
    parent_id: number | null;
    create_at: number;
    update_at: number;
    delete_at: number;
    /** 部门直属成员数（客户端本地统计，仅列表展示用） */
    member_count?: number;
};

export type MMDepartmentAncestor = {
    id: number;
    team_id: string;
    name: string;
    parent_id: number | null;
};

export type MMGetDepartmentsResponse = {
    departments: MMDepartment[];
    total_count: number;
};

export type MMTeamVersion = {
    team_id: string;
    version: string;
    updated_at: number;
};

export type MMUpdateTeamVersionResponse = {
    team_id: string;
    version: string;
    updated_at?: number;
};

export type MMDepartmentStats = {
    team_id: string;
    total_departments: number;
    root_departments: number;
    total_members: number;
    average_members_per_department: number;
};

export type MMDepartmentMembersWithCount = {
    members: UserProfile[];
    total_count: number;
};

/** 联系人类型枚举：对标服务端 internal/external */
export const MMEmployeeContactTypes = {
    Internal: 'internal',
    External: 'external',
} as const;
export type MMEmployeeContactType = typeof MMEmployeeContactTypes[keyof typeof MMEmployeeContactTypes];

export type MMEmployeeContact = {
    id: string;
    employee_id: string;
    contact_id: string;
    contact?: UserProfile | SimpleUserProfile;
    contact_type: MMEmployeeContactType;
    company: string;
    description: string;
    remark: string;
    source?: 'manual' | 'erp';
    create_at: number;
    update_at: number;
};

export type MMEmployeeContactDetail = MMEmployeeContact & {contact: UserProfile};
export type MMEmployeeContactSimple = MMEmployeeContact & {contact: SimpleUserProfile};

export type MMContactVersionInfo = {
    user_id: string;
    version: string;
    last_updated?: number;
};

export type MMUpdateContactVersionResponse = {
    user_id: string;
    version: string;
    updated_at?: number;
};

export type MMCreateDepartmentRequest = {
    name: string;
    description?: string;
    parent_id?: number | null;
    is_unique_name?: boolean;
};

export type MMUpdateDepartmentRequest = {
    name?: string;
    description?: string;
    parent_id?: number | null;
};

export type MMAddDepartmentMemberRequest = {
    user_id: string;
};

export type MMBatchDepartmentMembersRequest = {
    user_ids: string[];
};

export type MMMoveDepartmentMemberRequest = {
    user_id: string;
    target_department_id: number;
};

export type MMBatchMoveDepartmentMembersRequest = {
    source_department_id: number;
    target_department_id: number;
    user_ids: string[];
};

export type MMUpsertEmployeeContactRequest = {
    contact_id: string;
    contact_type: MMEmployeeContactType;
    company?: string;
    description?: string;
    remark?: string;
};

export type MMDeleteEmployeeContactRequest = {
    contact_id: string;
    contact_type: MMEmployeeContactType;
};

export type MMUpdateTeamVersionRequest = {
    version: string;
};

export type MMUpdateContactVersionRequest = {
    version: string;
};

// ---- Business Role Types ----

export type TeamBusinessRole = {
    id: number;
    team_id: string;
    user_id: string;
    role_key: string;
    role_name: string;
    create_at: number;
};

export type BusinessRoleDef = {
    id: number;
    role_key: string;
    role_name: string;
    source: string;
    create_at: number;
    update_at: number;
};

export type DepartmentRole = {
    id: number;
    department_id: number;
    role_key: string;
    role_name: string;
    create_at: number;
};

export interface ClientTeamDepartmentMix {
    getTeamVersion: (teamId: string) => Promise<MMTeamVersion>;
    updateTeamVersion: (teamId: string) => Promise<{message: string; team_id: string; updatef_at: number}>;
    getDepartments: (teamId: string, opts?: {parentId?: number; page?: number; perPage?: number}) => Promise<MMGetDepartmentsResponse>;
    createDepartment: (teamId: string, body: MMCreateDepartmentRequest) => Promise<MMDepartment>;
    getDepartment: (teamId: string, departmentId: number) => Promise<MMDepartment>;
    updateDepartment: (teamId: string, departmentId: number, body: MMUpdateDepartmentRequest) => Promise<MMDepartment>;
    deleteDepartment: (teamId: string, departmentId: number) => Promise<MMStatusOK>;
    getDepartmentTree: (teamId: string, opts?: {parentId?: number; page?: number; perPage?: number}) => Promise<MMDepartment[]>;
    getDepartmentChildren: (teamId: string, departmentId: number) => Promise<MMDepartment[]>;
    getDepartmentAncestors: (teamId: string, departmentId: number) => Promise<MMDepartmentAncestor[]>;
    getDepartmentMembers: (teamId: string, departmentId: number, opts?: {page?: number; perPage?: number}) => Promise<MMDepartmentMembersWithCount>;
    getDepartmentWithoutMembers: (teamId: string, opts?: {page?: number; perPage?: number}) => Promise<MMDepartmentMembersWithCount>;
    addDepartmentMember: (teamId: string, departmentId: number, body: MMAddDepartmentMemberRequest) => Promise<MMStatusOK>;
    removeDepartmentMember: (teamId: string, departmentId: number, userId: string) => Promise<MMStatusOK>;
    batchAddDepartmentMembers: (teamId: string, departmentId: number, body: MMBatchDepartmentMembersRequest) => Promise<MMStatusOK>;
    batchRemoveDepartmentMembers: (teamId: string, departmentId: number, body: MMBatchDepartmentMembersRequest) => Promise<MMStatusOK>;
    moveDepartmentMember: (teamId: string, departmentId: number, body: MMMoveDepartmentMemberRequest) => Promise<MMStatusOK>;
    batchMoveDepartmentMembers: (teamId: string, body: MMBatchMoveDepartmentMembersRequest) => Promise<MMStatusOK>;
    getUserDepartments: (userId: string, teamId: string) => Promise<MMDepartment[]>;
    getDepartmentStats: (teamId: string, departmentId?: number) => Promise<MMDepartmentStats>;
    getEmployeeContacts: (userId: string, opts?: {contactType?: MMEmployeeContactType; granularity?: 1 | 2; page?: number; perPage?: number; scope?: string; teamId?: string}) => Promise<MMEmployeeContact[] | MMEmployeeContactSimple[] | MMEmployeeContactDetail[]>;
    addEmployeeContact: (userId: string, body: MMUpsertEmployeeContactRequest) => Promise<MMStatusOK>;
    updateEmployeeContact: (userId: string, body: MMUpsertEmployeeContactRequest) => Promise<MMStatusOK>;
    deleteEmployeeContact: (userId: string, body: MMDeleteEmployeeContactRequest) => Promise<MMStatusOK>;
    getUserContactVersion: (userId: string) => Promise<MMContactVersionInfo>;
    updateUserContactVersion: (userId: string, body: MMUpdateContactVersionRequest) => Promise<MMUpdateContactVersionResponse>;

    // Business Role APIs
    fetchBusinessRoles: (teamId: string) => Promise<TeamBusinessRole[]>;
    fetchBusinessRoleDefs: (teamId: string) => Promise<BusinessRoleDef[]>;
    grantBusinessRole: (teamId: string, userId: string, roleKey: string) => Promise<MMStatusOK>;
    revokeBusinessRole: (teamId: string, userId: string, roleKey: string) => Promise<MMStatusOK>;

    // Department Role APIs
    fetchDepartmentRoles: (teamId: string, departmentId: number) => Promise<DepartmentRole[]>;
    setDepartmentRoles: (teamId: string, departmentId: number, roleKeys: string[]) => Promise<MMStatusOK>;
}

const ClientTeamDepartment = <TBase extends Constructor<ClientBase>>(superclass: TBase) => class ClientTeamDepartmentMixin extends superclass {
    #versionByTeam = new Map<string, {version: string; at: number}>();
    #versionInflightTeam = new Map<string, Promise<string>>();
    #responseByTeam = new Map<string, Map<string, {version: string; data: unknown; at: number}>>();

    #versionByUserContacts = new Map<string, {version: string; at: number}>();
    #versionInflightUserContacts = new Map<string, Promise<string>>();
    #responseByUserContacts = new Map<string, Map<string, {version: string; data: unknown; at: number}>>();

    #departmentsBase(teamId: string) {
        return `${this.getTeamRoute(teamId)}/departments`;
    }

    #doMyFetch = async (url: string, options: ClientOptions, returnDataOnly = true) => {
        return this.doFetch(url, options, returnDataOnly).then((res) => (typeof res === 'string' && res === 'null' ? null : res));
    };

    async #resolveTeamStructureVersion(teamId: string): Promise<string> {
        const now = Date.now();
        const cached = this.#versionByTeam.get(teamId);
        if (cached && now - cached.at <= MM_TEAM_DEPARTMENT_VERSION_CACHE_TTL_MS) {
            return cached.version;
        }

        const inflight = this.#versionInflightTeam.get(teamId);
        if (inflight) {
            return inflight;
        }

        const p = (async () => {
            const data = (await this.#doMyFetch(`${this.getTeamRoute(teamId)}/version`, {method: 'get'})) as MMTeamVersion;
            const v = data.version;
            this.#versionByTeam.set(teamId, {version: v, at: Date.now()});
            return v;
        })();

        this.#versionInflightTeam.set(teamId, p);
        try {
            return await p;
        } finally {
            this.#versionInflightTeam.delete(teamId);
        }
    }

    async #invalidateTeamStructureCache(teamId: string) {
        this.#versionByTeam.delete(teamId);
        this.#responseByTeam.delete(teamId);
        this.#versionInflightTeam.delete(teamId);
        const baseUrl = this.getBaseRoute();
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            await clearContactDiskCacheCompany(baseUrl, teamDiskScopeKey(teamId));
        }
    }

    async #doRequestTeamStructureGet<T>(teamId: string, path: string): Promise<T> {
        if (!MM_TEAM_DEPARTMENT_ENABLE_CACHE) {
            return (await this.#doMyFetch(path, {method: 'get'})) as T;
        }

        let version: string;
        try {
            version = await this.#resolveTeamStructureVersion(teamId);
        } catch {
            return (await this.#doMyFetch(path, {method: 'get'})) as T;
        }

        let map = this.#responseByTeam.get(teamId);
        if (!map) {
            map = new Map();
            this.#responseByTeam.set(teamId, map);
        }
        const hit = map.get(path);
        if (hit && hit.version === version) {
            return hit.data as T;
        }

        const baseUrl = this.getBaseRoute();
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            const diskData = await readContactDiskCache(baseUrl, teamDiskScopeKey(teamId), path, version);
            if (diskData !== null) {
                map.set(path, {version, data: diskData, at: Date.now()});
                return diskData as T;
            }
        }

        const data = (await this.#doMyFetch(path, {method: 'get'})) as T;
        map.set(path, {version, data, at: Date.now()});
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            await writeContactDiskCache(baseUrl, teamDiskScopeKey(teamId), path, version, data);
        }
        return data;
    }

    async #resolveUserContactsVersion(userId: string): Promise<string> {
        const now = Date.now();
        const cached = this.#versionByUserContacts.get(userId);
        if (cached && now - cached.at <= MM_TEAM_DEPARTMENT_VERSION_CACHE_TTL_MS) {
            return cached.version;
        }

        const inflight = this.#versionInflightUserContacts.get(userId);
        if (inflight) {
            return inflight;
        }

        const p = (async () => {
            const data = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts/version`, {method: 'get'})) as MMContactVersionInfo;
            const v = data.version;
            this.#versionByUserContacts.set(userId, {version: v, at: Date.now()});
            return v;
        })();

        this.#versionInflightUserContacts.set(userId, p);
        try {
            return await p;
        } finally {
            this.#versionInflightUserContacts.delete(userId);
        }
    }

    async #invalidateUserContactsCache(userId: string) {
        this.#versionByUserContacts.delete(userId);
        this.#responseByUserContacts.delete(userId);
        this.#versionInflightUserContacts.delete(userId);
        const baseUrl = this.getBaseRoute();
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            await clearContactDiskCacheCompany(baseUrl, userContactsDiskScopeKey(userId));
        }
    }

    async #doRequestUserContactsGet<T>(userId: string, path: string): Promise<T> {
        if (!MM_TEAM_DEPARTMENT_ENABLE_CACHE) {
            return (await this.#doMyFetch(path, {method: 'get'})) as T;
        }

        let version: string;
        try {
            version = await this.#resolveUserContactsVersion(userId);
        } catch {
            return (await this.#doMyFetch(path, {method: 'get'})) as T;
        }

        let map = this.#responseByUserContacts.get(userId);
        if (!map) {
            map = new Map();
            this.#responseByUserContacts.set(userId, map);
        }
        const hit = map.get(path);
        if (hit && hit.version === version) {
            return hit.data as T;
        }

        const baseUrl = this.getBaseRoute();
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            const diskData = await readContactDiskCache(baseUrl, userContactsDiskScopeKey(userId), path, version);
            if (diskData !== null) {
                map.set(path, {version, data: diskData, at: Date.now()});
                return diskData as T;
            }
        }

        const data = (await this.#doMyFetch(path, {method: 'get'})) as T;
        map.set(path, {version, data, at: Date.now()});
        if (MM_TEAM_DEPARTMENT_ENABLE_DISK_CACHE && baseUrl) {
            await writeContactDiskCache(baseUrl, userContactsDiskScopeKey(userId), path, version, data);
        }
        return data;
    }

    /** 返回团队结构当前版本（不参与「按版本缓存业务 GET」的封装，便于外部轮询）；会写入短期 version 缓存供后续 GET 命中 */
    getTeamVersion = async (teamId: string) => {
        const data = (await this.#doMyFetch(`${this.getTeamRoute(teamId)}/version`, {method: 'get'})) as MMTeamVersion;
        this.#versionByTeam.set(teamId, {version: data.version, at: Date.now()});
        return data;
    };

    updateTeamVersion = async (teamId: string) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.getTeamRoute(teamId)}/version`, {method: 'put'})) as {message: string; team_id: string; updatef_at: number};
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    getDepartments = (teamId: string, opts?: {parentId?: number; page?: number; perPage?: number}) => {
        const {parentId, page = 0, perPage = PER_PAGE_DEFAULT} = opts || {};
        const q: Record<string, number> = {page, per_page: perPage};
        if (typeof parentId === 'number') {
            q.parent_id = parentId;
        }
        const path = `${this.#departmentsBase(teamId)}${buildQueryString(q)}`;
        return this.#doRequestTeamStructureGet<MMGetDepartmentsResponse>(teamId, path).then((res) => {
            if (!res.departments) {
                res.departments = [];
            }
            return res;
        });
    };

    createDepartment = async (teamId: string, body: MMCreateDepartmentRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(this.#departmentsBase(teamId), {method: 'post', body})) as MMDepartment;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    getDepartment = (teamId: string, departmentId: number) => {
        const path = `${this.#departmentsBase(teamId)}/${departmentId}`;
        return this.#doRequestTeamStructureGet<MMDepartment>(teamId, path);
    };

    updateDepartment = async (teamId: string, departmentId: number, body: MMUpdateDepartmentRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}`, {method: 'put', body})) as MMDepartment;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    deleteDepartment = async (teamId: string, departmentId: number) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}`, {method: 'delete'})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    getDepartmentTree = (teamId: string, opts?: {parentId?: number; page?: number; perPage?: number}) => {
        const {parentId, page = 0, perPage = PER_PAGE_DEFAULT} = opts || {};
        const q: Record<string, number> = {page, per_page: perPage};
        if (typeof parentId === 'number') {
            q.parent_id = parentId;
        }
        const path = `${this.#departmentsBase(teamId)}/tree${buildQueryString(q)}`;
        return this.#doRequestTeamStructureGet<MMDepartment[]>(teamId, path).then((res) => res || []);
    };

    getDepartmentChildren = (teamId: string, departmentId: number) => {
        const path = `${this.#departmentsBase(teamId)}/${departmentId}/children`;
        return this.#doRequestTeamStructureGet<MMDepartment[]>(teamId, path).then((res) => res || []);
    };

    getDepartmentAncestors = (teamId: string, departmentId: number) => {
        const path = `${this.#departmentsBase(teamId)}/${departmentId}/ancestors`;
        return this.#doRequestTeamStructureGet<MMDepartmentAncestor[]>(teamId, path).then((res) => res || []);
    };

    getDepartmentMembers = (teamId: string, departmentId: number, opts?: {page?: number; perPage?: number}) => {
        const {page = 0, perPage = PER_PAGE_DEFAULT} = opts || {};
        const q: Record<string, number> = {page, per_page: perPage};
        const path = `${this.#departmentsBase(teamId)}/${departmentId}/members${buildQueryString(q)}`;
        return this.#doRequestTeamStructureGet<MMDepartmentMembersWithCount>(teamId, path).then((res) => {
            if (!res.members) {
                res.members = [];
            }
            return res;
        });
    };

    getDepartmentWithoutMembers = (teamId: string, opts?: {page?: number; perPage?: number}) => {
        const {page = 0, perPage = PER_PAGE_DEFAULT} = opts || {};
        const q: Record<string, number> = {page, per_page: perPage};
        const path = `${this.#departmentsBase(teamId)}/without-members${buildQueryString(q)}`;
        return this.#doRequestTeamStructureGet<MMDepartmentMembersWithCount>(teamId, path).then((res) => {
            if (!res.members) {
                res.members = [];
            }
            return res;
        });
    };

    addDepartmentMember = async (teamId: string, departmentId: number, body: MMAddDepartmentMemberRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}/members`, {method: 'post', body})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    removeDepartmentMember = async (teamId: string, departmentId: number, userId: string) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}/members/${encodeURIComponent(userId)}`, {method: 'delete'})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    batchAddDepartmentMembers = async (teamId: string, departmentId: number, body: MMBatchDepartmentMembersRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}/members/batch`, {method: 'post', body})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    batchRemoveDepartmentMembers = async (teamId: string, departmentId: number, body: MMBatchDepartmentMembersRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}/members/batch`, {method: 'delete', body})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    moveDepartmentMember = async (teamId: string, departmentId: number, body: MMMoveDepartmentMemberRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/${departmentId}/members/move`, {method: 'post', body})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    batchMoveDepartmentMembers = async (teamId: string, body: MMBatchMoveDepartmentMembersRequest) => {
        await this.#invalidateTeamStructureCache(teamId);
        try {
            const res = (await this.#doMyFetch(`${this.#departmentsBase(teamId)}/members/move-batch`, {method: 'post', body})) as MMStatusOK;
            await this.#invalidateTeamStructureCache(teamId);
            return res;
        } catch (e) {
            await this.#invalidateTeamStructureCache(teamId);
            throw e;
        }
    };

    getUserDepartments = (userId: string, teamId: string) => {
        const path = `${this.getUserRoute(userId)}/departments${buildQueryString({team_id: teamId})}`;
        return this.#doRequestTeamStructureGet<MMDepartment[]>(teamId, path).then((res) => res || []);
    };

    getDepartmentStats = (teamId: string, departmentId?: number) => {
        const path = `${this.#departmentsBase(teamId)}/stats${typeof departmentId === 'number' ? `?department_id=${departmentId}` : ''}`;
        return this.#doRequestTeamStructureGet<MMDepartmentStats>(teamId, path);
    };

    getEmployeeContacts = (userId: string, opts?: {contactType?: MMEmployeeContactType; granularity?: 1 | 2; page?: number; perPage?: number; scope?: string; teamId?: string}) => {
        const page = opts?.page ?? 0;
        const perPage = opts?.perPage ?? PER_PAGE_DEFAULT;
        const q: Record<string, string | number> = {page, per_page: perPage};
        if (opts?.contactType) {
            q.contact_type = opts.contactType;
        }
        if (opts?.granularity) {
            // granularity	integer	控制返回的 contact 粒度。 不传 – 不返回详细信息（仅返回 id, contact_id, contact_type）  1 – 完整 contact 用户信息   2 – 简洁 contact 用户信息（仅核心字段）
            q.granularity = opts.granularity;
        }

        // scope（team/department/sub_department）团队范围查询，需 team_id（对齐 webapp AddressBook）
        if (opts?.scope && opts.scope !== 'own') {
            q.scope = opts.scope;
            if (opts.teamId) {
                q.team_id = opts.teamId;
            }
        }
        const path = `${this.getUserRoute(userId)}/contacts${buildQueryString(q)}`;
        return this.#doRequestUserContactsGet<MMEmployeeContact[] | MMEmployeeContactSimple[] | MMEmployeeContactDetail[]>(userId, path).then((res) => res || []);
    };

    addEmployeeContact = async (userId: string, body: MMUpsertEmployeeContactRequest) => {
        await this.#invalidateUserContactsCache(userId);
        try {
            const res = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts`, {method: 'post', body})) as MMStatusOK;
            await this.#invalidateUserContactsCache(userId);
            return res;
        } catch (e) {
            await this.#invalidateUserContactsCache(userId);
            throw e;
        }
    };

    updateEmployeeContact = async (userId: string, body: MMUpsertEmployeeContactRequest) => {
        await this.#invalidateUserContactsCache(userId);
        try {
            const res = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts`, {method: 'put', body})) as MMStatusOK;
            await this.#invalidateUserContactsCache(userId);
            return res;
        } catch (e) {
            await this.#invalidateUserContactsCache(userId);
            throw e;
        }
    };

    deleteEmployeeContact = async (userId: string, body: MMDeleteEmployeeContactRequest) => {
        await this.#invalidateUserContactsCache(userId);
        try {
            const res = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts`, {method: 'delete', body})) as MMStatusOK;
            await this.#invalidateUserContactsCache(userId);
            return res;
        } catch (e) {
            await this.#invalidateUserContactsCache(userId);
            throw e;
        }
    };

    getUserContactVersion = async (userId: string) => {
        const data = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts/version`, {method: 'get'})) as MMContactVersionInfo;
        this.#versionByUserContacts.set(userId, {version: data.version, at: Date.now()});
        return data;
    };

    updateUserContactVersion = async (userId: string, body: MMUpdateContactVersionRequest) => {
        await this.#invalidateUserContactsCache(userId);
        try {
            const res = (await this.#doMyFetch(`${this.getUserRoute(userId)}/contacts/version`, {method: 'put', body})) as MMUpdateContactVersionResponse;
            await this.#invalidateUserContactsCache(userId);
            return res;
        } catch (e) {
            await this.#invalidateUserContactsCache(userId);
            throw e;
        }
    };

    // ---- Business Role APIs ----

    fetchBusinessRoles = async (teamId: string): Promise<TeamBusinessRole[]> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/business-roles`, {method: 'get'}) as Promise<TeamBusinessRole[]>;
    };

    fetchBusinessRoleDefs = async (teamId: string): Promise<BusinessRoleDef[]> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/business-role-defs`, {method: 'get'}) as Promise<BusinessRoleDef[]>;
    };

    grantBusinessRole = async (teamId: string, userId: string, roleKey: string): Promise<MMStatusOK> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/business-roles`, {
            method: 'post',
            body: {user_id: userId, role_key: roleKey},
        }) as Promise<MMStatusOK>;
    };

    revokeBusinessRole = async (teamId: string, userId: string, roleKey: string): Promise<MMStatusOK> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/business-roles`, {
            method: 'delete',
            body: {user_id: userId, role_key: roleKey},
        }) as Promise<MMStatusOK>;
    };

    // ---- Department Role APIs ----

    fetchDepartmentRoles = async (teamId: string, departmentId: number): Promise<DepartmentRole[]> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/departments/${departmentId}/roles`, {method: 'get'}) as Promise<DepartmentRole[]>;
    };

    setDepartmentRoles = async (teamId: string, departmentId: number, roleKeys: string[]): Promise<MMStatusOK> => {
        return this.#doMyFetch(`${this.getTeamRoute(teamId)}/departments/${departmentId}/roles`, {
            method: 'put',
            body: {role_keys: roleKeys},
        }) as Promise<MMStatusOK>;
    };
};

export default ClientTeamDepartment;
