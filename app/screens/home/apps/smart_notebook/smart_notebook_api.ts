// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Smart Notebook API layer for mobile
// 对齐 webapp（2026-12-25 重构）：频道消息即笔记——CRUD 走标准 Posts API（composer 发帖），
// 日期列表/当日帖子/搜索走 server /api/v4/notebook/* 端点，知识图谱查询走 fact-extractor 插件。
// 旧 note_id 注入/笔记专用 CRUD/随手记 API 已随 webapp 下线。

import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';

const PLUGIN_BASE = '/plugins/com.mattermost.fact-extractor';
const API_BASE = '/api/v4';

// ── Types ──

export type Post = {
    id: string;
    channel_id: string;
    user_id: string;
    message: string;
    create_at: number;
    update_at: number;
    delete_at: number;
    file_ids?: string[];
    props?: Record<string, any>;
    type?: string;

    /** server /notebook/* 端点附带 file metadata（附件渲染用） */
    metadata?: {files?: Array<Record<string, any>>};
};

/** 按天聚合摘要（server /api/v4/notebook/dates，用户本地时区分桶，倒序） */
export type NotebookDaySummary = {
    date: string; // YYYY-MM-DD
    count: number;
    preview: string;
    has_files: boolean;
    last_at: number; // 当天最后一条 create_at（ms）
};

/** 欢迎帖/系统帖过滤（对齐 webapp post_list 过滤口径） */
export function isSystemPost(post: Post): boolean {
    return Boolean(post.props?.welcome_post) || Boolean(post.type?.startsWith('system_'));
}

export type Channel = {
    id: string;
    team_id: string;
    name: string;
    display_name: string;
    type: string;
    create_at?: number;
    update_at?: number;
    delete_at?: number;
    header?: string;
    purpose?: string;
    creator_id?: string;
    last_post_at?: number;
    total_msg_count?: number;
    extra_update_at?: number;
    [key: string]: any;
};

export type GraphEntity = {
    name: string;
    summary: string;
    uuid: string;
    attributes: Record<string, any>;
    type?: string; // Company | Contact | Subject | Entity（graphiti labels 派生）
};

export type GraphRelation = {
    source: string;
    target: string;
    relation_type: string;
    summary: string;
    uuid: string;
};

// ── 实体档案（「档案」tab；对齐 webapp 2026-12-31 定稿） ──

export type EntityProfileSectionItem = {
    uuid: string;
    name: string;
    latest_fact: string;
};

export type EntityProfileSection = {
    type: string; // Contact | Company | Subject | Entity
    items: EntityProfileSectionItem[];
};

export type EntityProfileTimelineEntry = {
    relation_type: string;
    fact: string;
    date: string | null; // YYYY-MM-DD（北京时间口径，与日摘要一致）
    neighbor: {
        uuid: string;
        name: string;
        type: string;
    };
};

export type EntityProfile = {
    entity: {
        uuid: string;
        name: string;
        summary: string;
        type: string;
    };
    tags: string[];
    sections: EntityProfileSection[];
    timeline: EntityProfileTimelineEntry[];
};

// ── API helpers ──

async function doFetch(serverUrl: string, path: string, options: {method: string; body?: any}): Promise<any> {
    const client = NetworkManager.getClient(serverUrl);
    return client.doFetch(path, {
        method: options.method,
        ...(options.body ? {body: options.body} : {}),
    });
}

async function pluginFetch(serverUrl: string, path: string, options: {method: string; body?: any}): Promise<any> {
    return doFetch(serverUrl, PLUGIN_BASE + path, options);
}

// ── Channel API ──

/**
 * 获取或创建智能笔记本频道 sn_{userId}
 * 对齐 webapp：笔记存储在私有频道帖子中
 *
 * 流程：
 * 1. 在当前 team 查找频道
 * 2. 如果当前 team 没有，跨所有 team 搜索
 * 3. 如果都不存在，创建频道 + 欢迎帖
 * 4. 调用 ensure_team API 绑定当前 team
 */
export async function getOrCreateSmartNotebookChannel(
    serverUrl: string,
    displayName: string,
    welcomeMessage?: string,
): Promise<Channel | null> {
    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
    const userId = await getCurrentUserId(database);
    const teamId = await getCurrentTeamId(database);

    if (!userId || !teamId) {
        return null;
    }

    const channelName = 'sn_' + userId;
    let channel: Channel | null = null;

    // 1. 在当前 team 查找频道
    try {
        channel = await doFetch(serverUrl, `${API_BASE}/teams/${teamId}/channels/name/${channelName}`, {
            method: 'get',
        });
    } catch {
        // 频道不在当前 team
    }

    // 2. 如果当前 team 没有，跨所有 team 搜索
    if (!channel?.id) {
        try {
            const userChannels = await doFetch(serverUrl, `${API_BASE}/users/${userId}/channels`, {
                method: 'get',
            });
            if (Array.isArray(userChannels)) {
                channel = userChannels.find((c: Channel) => c.name === channelName) || null;
            }
        } catch {
            // 搜索失败，继续创建
        }
    }

    // 3. 如果都不存在，创建频道 + 欢迎帖
    if (!channel?.id) {
        try {
            channel = await doFetch(serverUrl, `${API_BASE}/channels`, {
                method: 'post',
                body: {
                    team_id: teamId,
                    name: channelName,
                    display_name: displayName,
                    type: 'P',
                    header: '',
                    purpose: displayName,
                },
            });

            // 发送欢迎帖子（对齐 webapp）
            if (channel?.id && welcomeMessage) {
                try {
                    await doFetch(serverUrl, `${API_BASE}/posts`, {
                        method: 'post',
                        body: {
                            channel_id: channel.id,
                            message: welcomeMessage,
                            props: {from_webhook: true, welcome_post: true},
                        },
                    });
                } catch {
                    // 欢迎帖子失败不影响频道创建
                }
            }
        } catch (err) {
            // silently handle error
            return null;
        }
    }

    // 4. 调用 ensure_team API 绑定当前 team
    if (channel?.id) {
        try {
            await doFetch(serverUrl, `${API_BASE}/channels/${channel.id}/ensure_team`, {
                method: 'post',
            });

            // 刷新本地频道和分类数据（对齐 webapp：fetchChannelsAndMembers + fetchMyCategories）
            if (channel.team_id !== teamId) {
                const {fetchMyChannelsForTeam} = require('@actions/remote/channel');
                await fetchMyChannelsForTeam(serverUrl, teamId);
            }
        } catch {
            // ensure_team 失败不影响使用
        }
    }

    return channel;
}

// ── Notebook 日期/当日/搜索 API（server /api/v4/notebook/*，对齐 webapp） ──

/**
 * 每日合并摘要（graphiti DaySummary，经 fact-extractor 插件代理；对齐 webapp）。
 * 返回 {date: summary} 映射；缺失（同步延迟/重建中/LLM 失败）由调用方回退首条预览。
 */
export async function fetchNotebookDaySummaries(serverUrl: string): Promise<Record<string, string>> {
    try {
        const data = await pluginFetch(serverUrl, '/api/smart-notebook/day-summaries', {method: 'get'});
        const map: Record<string, string> = {};
        for (const d of data?.days || []) {
            if (d?.date && d?.summary) {
                map[d.date] = String(d.summary);
            }
        }
        return map;
    } catch {
        // 摘要缺失回退首条预览（summaryText 兜底）
        return {};
    }
}

/**
 * 按天聚合 sn_ 频道笔记（只有笔记的日期，倒序；今天无笔记不返回，客户端常驻置顶）
 */
export async function fetchNotebookDates(
    serverUrl: string,
    channelId: string,
): Promise<NotebookDaySummary[]> {
    try {
        const tz = new Date().getTimezoneOffset();
        const data = await doFetch(serverUrl, `${API_BASE}/notebook/dates?channel_id=${encodeURIComponent(channelId)}&tz=${tz}`, {
            method: 'get',
        });
        return Array.isArray(data) ? data : [];
    } catch {
        return [];
    }
}

/**
 * 当日帖子区间查询（[from, to) 毫秒时间戳，调用方按本地日界计算；
 * 返回时间正序，含 file metadata；过滤欢迎帖/系统帖）
 */
/**
 * 当日帖子区间查询（原始 PostList 响应 {order, posts}）：日视图改为标准
 * GM 渲染后，需把该日帖子持久化进本地库（operator.handlePosts），标准
 * PostList 从本地库按日期区间渲染（消息/文件/图片全走标准组件）
 */
export async function fetchNotebookPostsRaw(
    serverUrl: string,
    channelId: string,
    from: number,
    to: number,
    day = '',
): Promise<{order: string[]; posts: Record<string, any>} | null> {
    try {
        // day=本地日期字符串（与 props.notebook_day 标记同口径）——服务端按标记
        // 归日匹配补录帖；不传则服务端 UTC 推导，正时区差一天
        const data = await doFetch(serverUrl, `${API_BASE}/notebook/posts?channel_id=${encodeURIComponent(channelId)}&from=${from}&to=${to}&day=${encodeURIComponent(day)}`, {
            method: 'get',
        });
        return {order: (data?.order || []) as string[], posts: data?.posts || {}};
    } catch {
        return null;
    }
}

export async function fetchNotebookPosts(
    serverUrl: string,
    channelId: string,
    from: number,
    to: number,
): Promise<Post[]> {
    try {
        const data = await doFetch(serverUrl, `${API_BASE}/notebook/posts?channel_id=${encodeURIComponent(channelId)}&from=${from}&to=${to}`, {
            method: 'get',
        });
        const posts = ((data?.order || []) as string[]).map((id) => data.posts?.[id]).filter(Boolean) as Post[];
        return posts.filter((p) => !p.delete_at && !isSystemPost(p));
    } catch {
        return [];
    }
}

/**
 * 笔记原文子串搜索（时间倒序，含 file metadata；过滤欢迎帖/系统帖）
 */
export async function searchNotebookPosts(
    serverUrl: string,
    channelId: string,
    term: string,
    limit = 50,
): Promise<Post[]> {
    try {
        const q = encodeURIComponent(term);
        const data = await doFetch(serverUrl, `${API_BASE}/notebook/search?channel_id=${encodeURIComponent(channelId)}&q=${q}&limit=${limit}`, {
            method: 'get',
        });
        const posts = ((data?.order || []) as string[]).map((id) => data.posts?.[id]).filter(Boolean) as Post[];
        return posts.filter((p) => !p.delete_at && !isSystemPost(p));
    } catch {
        return [];
    }
}

// ── Knowledge Graph Query API (plugin) ──

export async function queryGraph(
    serverUrl: string,
    userId: string,
    query: string,
    limit = 10,
): Promise<{success: boolean; entities: GraphEntity[]; relations: GraphRelation[]; total: number}> {
    return pluginFetch(serverUrl, '/api/smart-notebook/query-graph', {
        method: 'post',
        body: {userId, query, limit},
    });
}

export async function getGraphEntities(
    serverUrl: string,
    userId: string,
    limit = 30,
    offset = 0,
    query = '',
    type = '',
): Promise<{success: boolean; entities: GraphEntity[]; total: number}> {
    // 手动拼 query string：Hermes 引擎的 URLSearchParams 未实现 .set()，
    // 用它会在图谱屏直接抛「URLSearchParams.set is not implemented」
    const parts = [`user_id=${encodeURIComponent(userId)}`, `limit=${limit}`, `offset=${offset}`];
    if (query) {
        parts.push(`query=${encodeURIComponent(query)}`);
    }
    if (type) {
        parts.push(`type=${encodeURIComponent(type)}`);
    }
    return pluginFetch(serverUrl, `/api/smart-notebook/graph-entities?${parts.join('&')}`, {method: 'get'});
}

// 实体档案：分组邻居 + 全量 incident 事实时间线（零 LLM）
export async function getEntityProfile(
    serverUrl: string,
    userId: string,
    uuid: string,
): Promise<EntityProfile> {
    const qs = `user_id=${encodeURIComponent(userId)}&uuid=${encodeURIComponent(uuid)}`;
    return pluginFetch(serverUrl, `/api/smart-notebook/entity-profile?${qs}`, {method: 'get'});
}

// 重建知识图谱（后台异步；存量迁移到 3 类档案模型用）
export async function rebuildNotebookGraph(
    serverUrl: string,
    userId: string,
): Promise<{success: boolean; message: string}> {
    const qs = `user_id=${encodeURIComponent(userId)}`;
    return pluginFetch(serverUrl, `/api/smart-notebook/rebuild?${qs}`, {method: 'post'});
}

export async function getEntityRelations(
    serverUrl: string,
    userId: string,
    entityUuid: string,
    entityName: string,
): Promise<{success: boolean; relations: GraphRelation[]; total: number}> {
    const params = new URLSearchParams({user_id: userId, entity_uuid: entityUuid, entity_name: entityName});
    return pluginFetch(serverUrl, `/api/smart-notebook/entity-relations?${params}`, {method: 'get'});
}

/**
 * 关联子图（对齐 webapp fetchEntityGraph）：query=CONTAINS 严格匹配种子实体
 * （无语义兜底——语义检索对任意词都返回结果，等于搜索无意义）；
 * uuid=指定实体。返回种子实体的一跳全部关联（entities+relations+seeds）。
 */
export async function fetchEntityGraph(
    serverUrl: string,
    userId: string,
    params: {query?: string; uuid?: string},
): Promise<{entities: GraphEntity[]; relations: GraphRelation[]; seeds: string[]}> {
    // 手动拼 query string：Hermes 引擎的 URLSearchParams 未实现 .set()，
    // 用它会在图谱屏直接抛「URLSearchParams.set is not implemented」
    const parts = [`user_id=${encodeURIComponent(userId)}`];
    if (params.query) {
        parts.push(`query=${encodeURIComponent(params.query)}`);
    }
    if (params.uuid) {
        parts.push(`uuid=${encodeURIComponent(params.uuid)}`);
    }
    const qs = parts.join('&');
    try {
        const data = await pluginFetch(serverUrl, `/api/smart-notebook/entity-graph?${qs}`, {method: 'get'});
        return {
            entities: (data?.entities || []) as GraphEntity[],
            relations: (data?.relations || []) as GraphRelation[],
            seeds: (data?.seeds || []) as string[],
        };
    } catch {
        return {entities: [], relations: [], seeds: []};
    }
}

export async function getGraphRelations(
    serverUrl: string,
    userId: string,
    limit = 100,
): Promise<{success: boolean; relations: GraphRelation[]; total: number}> {
    const params = new URLSearchParams({user_id: userId, limit: String(limit)});
    return pluginFetch(serverUrl, `/api/smart-notebook/graph-relations?${params}`, {method: 'get'});
}
