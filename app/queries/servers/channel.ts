// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/* eslint-disable max-lines */

import {Database, Model, Q, Query, Relation} from '@nozbe/watermelondb';
import {of as of$, Observable, combineLatest} from 'rxjs';
import {map as map$, switchMap, distinctUntilChanged, combineLatestWith} from 'rxjs/operators';

import {FAVORITES_CATEGORY} from '@constants/categories';
import {General, Permissions, Preferences} from '@constants';
import {MM_TABLES} from '@constants/database';
import {sanitizeLikeString} from '@helpers/database';
import EphemeralStore from '@store/ephemeral_store';
import {isDefaultChannel} from '@utils/channel';
import {HOME_CARD_BOT_USERNAMES} from '@utils/home_card_bots';
import {hasPermission} from '@utils/role';
import {getUserIdFromChannelName, isSystemAdmin} from '@utils/user';

import {queryChannelCategory} from './categories';
import {queryPreferencesByCategoryAndName} from './preference';
import {prepareDeletePost} from './post';
import {queryRoles} from './role';
import {observeCurrentChannelId, observeCurrentTeamId, getCurrentChannelId, observeCurrentUserId, observeConfigBooleanValue} from './system';
import {observeCurrentUser, observeTeammateNameDisplay} from './user';

import type ServerDataOperator from '@database/operator/server_data_operator';
import type {Clause} from '@nozbe/watermelondb/QueryDescription';
import type ChannelModel from '@typings/database/models/servers/channel';
import type ChannelBookmarkModel from '@typings/database/models/servers/channel_bookmark';
import type ChannelInfoModel from '@typings/database/models/servers/channel_info';
import type ChannelMembershipModel from '@typings/database/models/servers/channel_membership';
import type MyChannelModel from '@typings/database/models/servers/my_channel';
import type MyChannelSettingsModel from '@typings/database/models/servers/my_channel_settings';
import type UserModel from '@typings/database/models/servers/user';

// 新增 CATEGORY、CATEGORY_CHANNEL：用于从 Category 表查询收藏频道 ID（替代已废弃的 Preferences 方式）
const {SERVER: {CHANNEL, MY_CHANNEL, CHANNEL_MEMBERSHIP, MY_CHANNEL_SETTINGS, CHANNEL_INFO, CHANNEL_TEAM, USER, TEAM, CATEGORY, CATEGORY_CHANNEL}} = MM_TABLES;

export type ChannelMembershipsExtended = Pick<ChannelMembership, 'user_id' | 'channel_id' | 'scheme_admin'>;

export function prepareChannels(
    operator: ServerDataOperator,
    channels?: Channel[],
    channelInfos?: ChannelInfo[],
    channelMemberships?: ChannelMembershipsExtended[],
    memberships?: ChannelMembership[],
    isCRTEnabled?: boolean,
    teamId?: string,
): Array<Promise<Model[]>> {
    try {
        // Wrap each handler's Promise with .catch() to properly handle async rejections
        // (the outer try/catch only catches synchronous errors, not Promise rejections)
        const channelRecords = operator.handleChannel({channels, prepareRecordsOnly: true}).catch((e: Error) => {
            throw new Error(`handleChannel: ${e.message}`);
        });
        const channelInfoRecords = operator.handleChannelInfo({channelInfos, prepareRecordsOnly: true}).catch((e: Error) => {
            throw new Error(`handleChannelInfo: ${e.message}`);
        });
        const membershipRecords = operator.handleChannelMembership({channelMemberships, prepareRecordsOnly: true}).catch((e: Error) => {
            throw new Error(`handleChannelMembership: ${e.message}`);
        });
        const myChannelRecords = operator.handleMyChannel({channels, myChannels: memberships, prepareRecordsOnly: true, isCRTEnabled}).catch((e: Error) => {
            throw new Error(`handleMyChannel: ${e.message}`);
        });
        const myChannelSettingsRecords = operator.handleMyChannelSettings({settings: memberships, prepareRecordsOnly: true}).catch((e: Error) => {
            throw new Error(`handleMyChannelSettings: ${e.message}`);
        });

        const result: Array<Promise<Model[]>> = [channelRecords, channelInfoRecords, membershipRecords, myChannelRecords, myChannelSettingsRecords];

        if (channels?.length) {
            const channelTeams: ChannelTeam[] = [];
            if (teamId) {
                for (const c of channels) {
                    channelTeams.push({
                        id: `${c.id}-${teamId}`,
                        channel_id: c.id,
                        team_id: teamId,
                    });
                }
            } else {
                for (const c of channels) {
                    if (c.team_id) {
                        channelTeams.push({
                            id: `${c.id}-${c.team_id}`,
                            channel_id: c.id,
                            team_id: c.team_id,
                        });
                    }
                }
            }
            if (channelTeams.length) {
                result.push(operator.handleChannelTeam({channelTeams, prepareRecordsOnly: true}).catch((e: Error) => {
                    throw new Error(`handleChannelTeam: ${e.message}`);
                }));
            }
        }

        return result;
    } catch {
        return [];
    }
}

export function prepareMissingChannelsForAllTeams(operator: ServerDataOperator, channels: Channel[], channelMembers: ChannelMembership[], isCRTEnabled?: boolean, teamId?: string): Array<Promise<Model[]>> {
    const channelInfos: ChannelInfo[] = [];
    const channelMap: Record<string, Channel> = {};
    for (const c of channels) {
        channelMap[c.id] = c;
        channelInfos.push({
            id: c.id,
            header: c.header,
            purpose: c.purpose,
            guest_count: 0,
            member_count: 0,
            pinned_post_count: 0,
            files_count: 0,
        });
    }

    const memberships = channelMembers.map((cm) => {
        const channel = channelMap[cm.channel_id];
        return {
            ...cm,
            id: cm.channel_id,
            last_post_at: channel.last_post_at,
            last_root_post_at: channel.last_root_post_at,
        };
    });

    return prepareChannels(operator, channels, channelInfos, memberships, memberships, isCRTEnabled, teamId);
}

const buildChannelInfos = async (database: Database, channels: Channel[]) => {
    const channelInfos: ChannelInfo[] = [];

    if (!database) {
        throw new Error('buildChannelInfos: database is null/undefined');
    }

    let channelsQuery: ChannelModel[];
    try {
        channelsQuery = await queryAllChannels(database);
    } catch (e) {
        throw new Error(`queryAllChannels failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const storedChannelsMap = channelsQuery.reduce<Record<string, ChannelModel>>((map, channel) => {
        map[channel.id] = channel;
        return map;
    }, {});

    let channelInfosQuery: ChannelInfoModel[];
    try {
        channelInfosQuery = await queryAllChannelsInfo(database);
    } catch (e) {
        throw new Error(`queryAllChannelsInfo failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const storedChannelInfosMap = channelInfosQuery.reduce<Record<string, ChannelInfoModel>>((map, info) => {
        map[info.id] = info;
        return map;
    }, {});

    for (const c of channels) {
        const storedChannel = storedChannelsMap[c.id];
        let storedInfo: ChannelInfoModel | undefined;
        let member_count = 0;
        let guest_count = 0;
        let pinned_post_count = 0;
        let files_count = 0;
        if (storedChannel) {
            storedInfo = storedChannelInfosMap[c.id];
            if (storedInfo) {
                member_count = storedInfo.memberCount;
                guest_count = storedInfo.guestCount;
                pinned_post_count = storedInfo.pinnedPostCount;
                files_count = storedInfo.filesCount;
            }
        }

        channelInfos.push({
            id: c.id,
            header: c.header,
            purpose: c.purpose,
            guest_count,
            member_count,
            pinned_post_count,
            files_count,
        });
    }

    return channelInfos;
};

export const prepareAllMyChannels = async (operator: ServerDataOperator, channels: Channel[], channelMemberships: ChannelMembership[], isCRTEnabled?: boolean) => {
    const {database} = operator;

    const fetchedChannelIds = new Set(channels.map((c) => c.id));
    const memberships = channelMemberships.filter((m) => fetchedChannelIds.has(m.channel_id)).map((m) => ({...m, id: m.channel_id}));

    const channelInfos = await buildChannelInfos(database, channels);

    return prepareChannels(operator, channels, channelInfos, channelMemberships, memberships, isCRTEnabled);
};

export const prepareMyChannelsForTeam = async (operator: ServerDataOperator, teamId: string, channels: Channel[], channelMembers: ChannelMembership[], isCRTEnabled?: boolean) => {
    const {database} = operator;

    const channelInfos = await buildChannelInfos(database, channels);
    const memberships = channelMembers.map((cm) => {
        return {...cm, id: cm.channel_id};
    });

    return prepareChannels(operator, channels, channelInfos, channelMembers, memberships, isCRTEnabled, teamId);
};

export const prepareDeleteChannel = async (serverUrl: string, channel: ChannelModel): Promise<Model[]> => {
    const preparedModels: Model[] = [channel.prepareDestroyPermanently()];

    const relations: Array<Relation<Model|MyChannelModel> | undefined> = [channel.membership, channel.info, channel.categoryChannel];
    await Promise.all(relations.map(async (relation) => {
        try {
            const model = await relation?.fetch();
            if (model) {
                preparedModels.push(model.prepareDestroyPermanently());
                if ('settings' in model) {
                    const settings = await model.settings?.fetch();
                    if (settings) {
                        preparedModels.push(settings.prepareDestroyPermanently());
                    }
                }
            }
        } catch {
            // Record not found, do nothing
        }
    }));

    const associatedChildren: Array<Query<Model> | undefined> = [
        channel.members,
        channel.drafts,
        channel.postsInChannel,
        channel.channelTeams,
    ];
    await Promise.all(associatedChildren.map(async (children) => {
        const models = await children?.fetch();
        models?.forEach((model) => preparedModels.push(model.prepareDestroyPermanently()));
    }));

    const posts = await channel.posts?.fetch();
    if (posts?.length) {
        for await (const post of posts) {
            const preparedPost = await prepareDeletePost(post);
            preparedModels.push(...preparedPost);
        }
    }

    const bookmarks = await channel.bookmarks?.fetch();
    if (bookmarks?.length) {
        for await (const bookmark of bookmarks) {
            const prepareBookmarks = await prepareDeleteBookmarks(bookmark);
            preparedModels.push(...prepareBookmarks);
        }
    }

    const playbookRuns = await channel.playbookRuns?.fetch();
    if (playbookRuns?.length) {
        for await (const run of playbookRuns) {
            const preparedRun = await run.prepareDestroyWithRelations();
            preparedModels.push(...preparedRun);
        }
    }

    EphemeralStore.unsetChannelPlaybooksSynced(serverUrl, channel.id);

    return preparedModels;
};

export const prepareDeleteBookmarks = async (bookmark: ChannelBookmarkModel) => {
    const preparedModels: Model[] = [bookmark.prepareDestroyPermanently()];
    try {
        if (bookmark.fileId) {
            const file = await bookmark.file.fetch();
            preparedModels.push(file.prepareDestroyPermanently());
        }
    } catch {
        // Record not found, do nothing
    }
    return preparedModels;
};

export const queryAllChannels = (database: Database) => {
    if (!database) {
        throw new Error('queryAllChannels: database is null');
    }
    const collection = database.get<ChannelModel>(CHANNEL);
    if (!collection) {
        throw new Error(`queryAllChannels: collection for ${CHANNEL} is null`);
    }
    return collection.query();
};

/**
 * Builds a SQL condition matching channels that belong to a team:
 *   channel.team_id = teamId (team-scoped channels)
 *   OR channel.id IN (SELECT channel_id FROM ChannelTeam WHERE team_id = teamId) (shared channels)
 *   OR (channel.team_id = '' AND channel is in a category for this team) (DM/GM channels)
 *
 * DM/GM channels have team_id = '' but should only appear in teams where they
 * belong to a category (matching webapp behavior). The server places DM/GM channels
 * into the appropriate team's "Direct Messages" category.
 */
function channelTeamWhereSql(teamId: string): string {
    return `(c.team_id = '${teamId}' OR c.id IN (SELECT ct.channel_id FROM ${CHANNEL_TEAM} ct WHERE ct.team_id = '${teamId}') OR (c.team_id = '' AND c.id IN (SELECT cc.channel_id FROM ${CATEGORY_CHANNEL} cc INNER JOIN ${CATEGORY} cat ON cat.id = cc.category_id WHERE cat.team_id = '${teamId}')))`;
}

export const queryAllChannelsForTeam = (database: Database, teamId: string) => {
    return database.get<ChannelModel>(CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT c.* FROM ${CHANNEL} c WHERE ${channelTeamWhereSql(teamId)}`,
        ),
    );
};

export const queryAllChannelsInfo = (database: Database) => {
    if (!database) {
        throw new Error('queryAllChannelsInfo: database is null');
    }
    const collection = database.get<ChannelInfoModel>(CHANNEL_INFO);
    if (!collection) {
        throw new Error(`queryAllChannelsInfo: collection for ${CHANNEL_INFO} is null`);
    }
    return collection.query();
};

export const queryAllChannelsInfoForTeam = (database: Database, teamId: string) => {
    return database.get<ChannelInfoModel>(CHANNEL_INFO).query(
        Q.on(CHANNEL, Q.where('team_id', teamId)),
    );
};

export const queryAllMyChannel = (database: Database) => {
    return database.get<MyChannelModel>(MY_CHANNEL).query();
};

export const queryAllMyChannelsForTeam = (database: Database, teamId: string) => {
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE ${channelTeamWhereSql(teamId)}`,
        ),
    );
};

export const queryAllUnreadDMsAndGMsIds = (database: Database) => {
    return database.get<ChannelModel>(CHANNEL).query(
        Q.on(MY_CHANNEL, Q.or(
            Q.where('mentions_count', Q.gt(0)),
            Q.where('message_count', Q.gt(0)),
        )),
        Q.where('type', Q.oneOf([General.GM_CHANNEL, General.DM_CHANNEL])),
    );
};

export const getMyChannel = async (database: Database, channelId: string) => {
    try {
        const member = await database.get<MyChannelModel>(MY_CHANNEL).find(channelId);
        return member;
    } catch {
        return undefined;
    }
};

export const observeMyChannel = (database: Database, channelId: string) => {
    return database.get<MyChannelModel>(MY_CHANNEL).query(Q.where('id', channelId), Q.take(1)).observe().pipe(
        switchMap((result) => (result.length ? result[0].observe() : of$(undefined))),
    );
};

/** 频道成员按 channel_id 分组（用于 bot 两人群组判定） */
const groupMembershipsByChannel = (memberships: ChannelMembershipModel[]): Map<string, string[]> => {
    const byChannel = new Map<string, string[]>();
    for (const m of memberships) {
        const arr = byChannel.get(m.channelId) ?? [];
        arr.push(m.userId);
        byChannel.set(m.channelId, arr);
    }
    return byChannel;
};

/** 按成员分组判定哪些频道是「我 + 单个 bot」的两人群组 */
const resolveBotGmChannelIds = (database: Database, byChannel: Map<string, string[]>, excludeBotUsernames: Set<string>): Observable<Set<string>> => {
    const candidates = new Set<string>();
    for (const ids of byChannel.values()) {
        if (ids.length === 2) {
            for (const uid of ids) {
                candidates.add(uid);
            }
        }
    }
    if (candidates.size === 0) {
        return of$(new Set<string>());
    }
    return database.get<UserModel>(USER).query(Q.where('id', Q.oneOf([...candidates]))).observe().pipe(
        map$((users) => {
            const botIds = new Set(users.filter((u) => u.isBot && !excludeBotUsernames.has(u.username)).map((u) => u.id));
            const result = new Set<string>();
            if (botIds.size > 0) {
                for (const [chId, ids] of byChannel) {
                    if (ids.length === 2 && ids.some((uid) => botIds.has(uid))) {
                        result.add(chId);
                    }
                }
            }
            return result;
        }),
    );
};

/**
 * 查询频道是否为「我 + 单个首页卡片 bot（AI助手/日程安排）」的两人群组，
 * 是则返回该 bot 的用户名（用于频道列表点击时打开 bot 聊天页），否则 undefined。
 */
export const getHomeCardBotUsernameOfChannel = async (database: Database, channelId: string): Promise<string | undefined> => {
    try {
        const channel = await database.get<ChannelModel>(CHANNEL).find(channelId);
        if (channel?.type === 'D') {
            // AI 助手全局 DM（跨团队唯一一条）：DM 的 name 为两个 userId 的
            // `id1__id2` 组合，成员恰含单个首页卡片 bot 时也路由到 bot 聊天页，
            // 否则消息 tab 打开会走普通频道页（无欢迎词/AI声明，体验割裂）
            const memberIds = (channel.name || '').split('__').filter(Boolean);
            if (memberIds.length !== 2) {
                return undefined;
            }
            const dmUsers = await database.get<UserModel>(USER).query(Q.where('id', Q.oneOf(memberIds))).fetch();
            const dmBots = dmUsers.filter((u) => u.isBot && HOME_CARD_BOT_USERNAMES.includes(u.username));
            return dmBots.length === 1 ? dmBots[0].username : undefined;
        }
        if (channel?.type !== 'G') {
            return undefined;
        }
        const memberships = await database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP)
            .query(Q.where('channel_id', channelId))
            .fetch();
        if (memberships.length !== 2) {
            return undefined;
        }
        const users = await database.get<UserModel>(USER)
            .query(Q.where('id', Q.oneOf(memberships.map((m) => m.userId))))
            .fetch();
        const bots = users.filter((u) => u.isBot && HOME_CARD_BOT_USERNAMES.includes(u.username));
        return bots.length === 1 ? bots[0].username : undefined;
    } catch {
        return undefined;
    }
};

/**
 * bot 两人群组 id 集合（成员 = 我 + 单个 bot 的 GM 频道）。
 * 机器人会话的入口在首页卡片/聊天页（makeBotGroupChannel 建立），
 * 这些群组不在消息频道列表/查找/转发等消息相关列表显示。
 * excludeBotUsernames：豁免的 bot 用户名——与这些 bot 的两人群组照常显示
 * （消息频道列表用于让智能笔记/AI助手/日程安排常驻会话可见）。
 */
export const observeBotGmChannelIds = (database: Database, excludeBotUsernames: string[] = []): Observable<Set<string>> => {
    const exclude = new Set(excludeBotUsernames);
    return database.get<ChannelModel>(CHANNEL).query(Q.where('type', 'G')).observe().pipe(
        switchMap((gmChannels) => {
            const gmIds = gmChannels.map((c) => c.id);
            if (gmIds.length === 0) {
                return of$(new Set<string>());
            }
            return database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP).query(Q.where('channel_id', Q.oneOf(gmIds))).observe().pipe(
                switchMap((memberships) => resolveBotGmChannelIds(database, groupMembershipsByChannel(memberships), exclude)),
            );
        }),
    );
};

export const observeMyChannelRoles = (database: Database, channelId: string) => {
    return observeMyChannel(database, channelId).pipe(
        switchMap((v) => of$(v?.roles)),
        distinctUntilChanged(),
    );
};

export const getChannelById = async (database: Database, channelId: string) => {
    try {
        const channel = await database.get<ChannelModel>(CHANNEL).find(channelId);
        return channel;
    } catch {
        return undefined;
    }
};

export const observeChannel = (database: Database, channelId: string) => {
    return database.get<ChannelModel>(CHANNEL).query(Q.where('id', channelId), Q.take(1)).observe().pipe(
        switchMap((result) => (result.length ? result[0].observe() : of$(undefined))),
    );
};

export const getChannelByName = async (database: Database, teamId: string, channelName: string) => {
    const clauses: Clause[] = [];
    if (teamId) {
        clauses.push(Q.on(TEAM, 'id', teamId));
    }
    clauses.push(Q.where('name', channelName));
    const channels = await database.get<ChannelModel>(CHANNEL).query(...clauses).fetch();

    // Check done to force types
    if (channels.length) {
        return channels[0];
    }
    return undefined;
};

export const queryChannelsById = (database: Database, channelIds: string[]) => {
    return database.get<ChannelModel>(CHANNEL).query(Q.where('id', Q.oneOf(channelIds)));
};

export const getChannelInfo = async (database: Database, channelId: string) => {
    try {
        const info = await database.get<ChannelInfoModel>(CHANNEL_INFO).find(channelId);
        return info;
    } catch {
        return undefined;
    }
};

export const getDefaultChannelForTeam = async (database: Database, teamId: string, ignoreId?: string) => {
    let channel: ChannelModel|undefined;
    let canIJoinPublicChannelsInTeam = false;
    const roles = await queryRoles(database).fetch();

    if (roles.length) {
        canIJoinPublicChannelsInTeam = hasPermission(roles, Permissions.JOIN_PUBLIC_CHANNELS);
    }

    const clauses = [
        Q.where('team_id', teamId),
        Q.where('delete_at', Q.eq(0)),
        Q.where('type', General.OPEN_CHANNEL),
    ];

    if (ignoreId) {
        clauses.push(Q.where('id', Q.notEq(ignoreId)));
    }

    const myChannels = await database.get<ChannelModel>(CHANNEL).query(
        Q.on(MY_CHANNEL, 'id', Q.notEq('')),
        Q.and(...clauses),
        Q.sortBy('display_name', Q.asc),
    ).fetch();

    const defaultChannel = myChannels.find((c) => isDefaultChannel(c));
    const myFirstTeamChannel = myChannels[0];

    if (defaultChannel || canIJoinPublicChannelsInTeam) {
        channel = defaultChannel;
    } else {
        channel = myFirstTeamChannel || defaultChannel;
    }

    return channel;
};

export const getCurrentChannel = async (database: Database) => {
    const currentChannelId = await getCurrentChannelId(database);
    if (currentChannelId) {
        return getChannelById(database, currentChannelId);
    }

    return undefined;
};

export const getCurrentChannelInfo = async (database: Database) => {
    const currentChannelId = await getCurrentChannelId(database);
    if (currentChannelId) {
        const info = await getChannelInfo(database, currentChannelId);
        return info;
    }

    return undefined;
};

export const observeCurrentChannel = (database: Database) => {
    return observeCurrentChannelId(database).pipe(
        switchMap((id) => database.get<ChannelModel>(CHANNEL).query(Q.where('id', id), Q.take(1)).observe().pipe(
            switchMap((result) => (result.length ? result[0].observe() : of$(undefined))),
        ),
        ));
};

export async function deleteChannelMembership(operator: ServerDataOperator, userId: string, channelId: string, prepareRecordsOnly = false) {
    try {
        const {database} = operator;
        const channelMembership = await database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP).query(Q.where('user_id', Q.eq(userId)), Q.where('channel_id', Q.eq(channelId))).fetch();
        const models: Model[] = [];
        for (const membership of channelMembership) {
            models.push(membership.prepareDestroyPermanently());
        }
        if (models.length && !prepareRecordsOnly) {
            await operator.batchRecords(models, 'deleteChannelMembership');
        }
        return {models};
    } catch (error) {
        return {error};
    }
}

export const addChannelMembership = async (operator: ServerDataOperator, userId: string, channelId: string) => {
    try {
        await operator.handleChannelMembership({channelMemberships: [{channel_id: channelId, user_id: userId}], prepareRecordsOnly: false});
        return {};
    } catch (error) {
        return {error};
    }
};

export const queryUsersOnChannel = (database: Database, channelId: string) => {
    return database.get<UserModel>(USER).query(Q.on(CHANNEL_MEMBERSHIP, Q.where('channel_id', channelId)));
};

export const getMembersCountByChannelsId = async (database: Database, channelsId: string[]) => {
    const result = channelsId.reduce((r: Record<string, number>, cId) => {
        r[cId] = 0;
        return r;
    }, {});
    const q = await database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP).query(Q.where('channel_id', Q.oneOf(channelsId))).fetch();
    return q.reduce((r: Record<string, number>, m) => {
        if (r[m.channelId]) {
            r[m.channelId] += 1;
            return r;
        }

        r[m.channelId] = 1;
        return r;
    }, result);
};

export const queryChannelsByTypes = (database: Database, channelTypes: ChannelType[]) => {
    return database.get<ChannelModel>(CHANNEL).query(
        Q.where('type', Q.oneOf(channelTypes)));
};

export const queryUserChannelsByTypes = (database: Database, userId: string, channelTypes: ChannelType[]) => {
    return database.get<ChannelModel>(CHANNEL).query(
        Q.where('type', Q.oneOf(channelTypes)),
        Q.on(CHANNEL_MEMBERSHIP, Q.where('user_id', userId)));
};

export const queryTeamDefaultChannel = (database: Database, teamId: string) => {
    return database.get<ChannelModel>(CHANNEL).query(
        Q.where('team_id', teamId),
        Q.where('name', General.DEFAULT_CHANNEL),
    );
};

export const queryMyChannelsByTeam = (database: Database, teamId: string, includeDeleted = false) => {
    const deleteCondition = includeDeleted ? '' : 'AND c.delete_at = 0';
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE ${channelTeamWhereSql(teamId)} ${deleteCondition}`,
        ),
    );
};

export const observeChannelInfo = (database: Database, channelId: string) => {
    return database.get<ChannelInfoModel>(CHANNEL_INFO).query(Q.where('id', channelId), Q.take(1)).observe().pipe(
        switchMap((result) => (result.length ? result[0].observe() : of$(undefined))),
    );
};

export const queryAllMyChannelSettings = (database: Database) => {
    return database.get<MyChannelSettingsModel>(MY_CHANNEL_SETTINGS).query();
};

export const queryMyChannelSettingsByIds = (database: Database, ids: string[]) => {
    return database.get<MyChannelSettingsModel>(MY_CHANNEL_SETTINGS).
        query(
            Q.where('id', Q.oneOf(ids)),
        );
};

export const observeAllMyChannelNotifyProps = (database: Database) => {
    return queryAllMyChannelSettings(database).observeWithColumns(['notify_props']).pipe(
        map$((settings) => settings.reduce<Record<string, Partial<ChannelNotifyProps>>>((obj, setting) => {
            obj[setting.id] = setting.notifyProps;
            return obj;
        }, {})),
    );
};

export const observeNotifyPropsByChannels = (database: Database, channels: ChannelModel[]|MyChannelModel[]) => {
    const ids = channels.map((c) => c.id);
    return queryMyChannelSettingsByIds(database, ids).observeWithColumns(['notify_props']).pipe(
        map$((settings) => settings.reduce<Record<string, Partial<ChannelNotifyProps>>>((obj, setting) => {
            obj[setting.id] = setting.notifyProps;
            return obj;
        }, {})),
    );
};

export const queryMyChannelUnreads = (database: Database, currentTeamId: string) => {
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE c.delete_at = 0 AND ${channelTeamWhereSql(currentTeamId)} AND (my.is_unread = 1 OR my.mentions_count >= 0) ORDER BY my.last_post_at DESC`,
        ),
    );
};

export function observeMyChannelMentionCount(database: Database, teamId?: string, columns = ['mentions_count', 'is_unread']): Observable<number> {
    if (teamId) {
        return database.get<MyChannelModel>(MY_CHANNEL).query(
            Q.unsafeSqlQuery(
                `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id INNER JOIN ${MY_CHANNEL_SETTINGS} mcs ON mcs.id = my.id WHERE c.delete_at = 0 AND ${channelTeamWhereSql(teamId)} AND mcs.notify_props NOT LIKE '%"mark_unread":"mention"%'`,
            ),
        ).observeWithColumns(columns).pipe(
            switchMap((val) => of$(val.reduce((acc, v) => acc + v.mentionsCount, 0))),
            distinctUntilChanged(),
        );
    }

    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.on(CHANNEL, Q.where('delete_at', Q.eq(0))),
        Q.on(MY_CHANNEL_SETTINGS, Q.where('notify_props', Q.notLike('%"mark_unread":"mention"%'))),
    ).observeWithColumns(columns).pipe(
        switchMap((val) => of$(val.reduce((acc, v) => acc + v.mentionsCount, 0))),
        distinctUntilChanged(),
    );
}

export function observeMyChannelUnreads(database: Database, teamId: string) {
    const myChannels = queryMyChannelsByTeam(database, teamId).observeWithColumns(['is_unread']);
    const notifyProps = observeAllMyChannelNotifyProps(database);
    return myChannels.pipe(
        combineLatestWith(notifyProps),
        switchMap(([mycs, notify]) => of$(mycs.reduce((acc, v) => {
            const isMuted = notify?.[v.id]?.mark_unread === 'mention';
            return acc || (v.isUnread && !isMuted);
        }, false))),
        distinctUntilChanged(),
    );
}

/**
 * 团队未读数（企业微信式角标）：该团队全部非删除频道的未读消息总数
 * （is_unread 频道的 message_count 累加），团队抽屉每行角标用。
 */
export function observeTeamUnreadCount(database: Database, teamId: string): Observable<number> {
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE c.delete_at = 0 AND ${channelTeamWhereSql(teamId)} AND my.is_unread = 1`,
        ),
    ).observeWithColumns(['is_unread', 'message_count']).pipe(
        map$((mycs) => mycs.reduce((acc, v) => acc + (v.messageCount || 0), 0)),
        distinctUntilChanged(),
    );
}

/**
 * 全部频道总未读（含 DM/GM，不限团队）：汉堡按钮角标用。
 */
export function observeTotalUnreadCount(database: Database): Observable<number> {
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE c.delete_at = 0 AND my.is_unread = 1`,
        ),
    ).observeWithColumns(['is_unread', 'message_count']).pipe(
        map$((mycs) => mycs.reduce((acc, v) => acc + (v.messageCount || 0), 0)),
        distinctUntilChanged(),
    );
}

export function queryMyRecentChannels(database: Database, take: number) {
    const count: Q.Clause[] = [];

    if (take > 0) {
        count.push(Q.take(take));
    }

    return queryAllMyChannel(database).extend(
        Q.on(CHANNEL, Q.where('delete_at', Q.eq(0))),
        Q.sortBy('last_viewed_at', Q.desc),
        ...count,
    );
}

function observeChannelsForMyChannelsList(
    database: Database,
    myChannelsList$: Observable<MyChannelModel[]>,
    orderedByLastViewedAt: boolean,
): Observable<ChannelModel[]> {
    return myChannelsList$.pipe(
        switchMap((myChannels) => {
            const ids = myChannels.map((m) => m.id);
            if (!ids.length) {
                return of$([]);
            }
            const idsStr = `'${ids.join("','")}'`;
            const order = orderedByLastViewedAt ? 'order by my.last_viewed_at desc' : '';
            return database.get<ChannelModel>(CHANNEL).query(
                Q.unsafeSqlQuery(`select distinct c.* from ${MY_CHANNEL} my
                inner join ${CHANNEL} c on c.id=my.id and c.id in (${idsStr})
                ${order}`),
            ).observe();
        }),
    );
}

export function queryMyJoinedTeamChannels(database: Database) {
    return queryAllMyChannel(database).extend(
        Q.on(CHANNEL, Q.and(
            Q.where('delete_at', Q.eq(0)),
            Q.where('type', Q.oneOf([General.OPEN_CHANNEL, General.PRIVATE_CHANNEL])),
        )),
        Q.sortBy('last_viewed_at', Q.desc),
    );
}

/**
 * Joined open and P-type (invite-only group chat) channels for a single team (e.g. current enterprise).
 * When teamId is empty, yields no rows.
 */
export function queryMyJoinedTeamChannelsForTeam(database: Database, teamId: string) {
    if (!teamId) {
        return database.get<MyChannelModel>(MY_CHANNEL).query(Q.where('id', Q.eq('')));
    }
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE c.delete_at = 0 AND c.type IN ('O', 'P') AND ${channelTeamWhereSql(teamId)} ORDER BY my.last_viewed_at DESC`,
        ),
    );
}

export function queryMyGroupMessageChannels(database: Database) {
    return queryAllMyChannel(database).extend(
        Q.on(CHANNEL, Q.and(
            Q.where('delete_at', Q.eq(0)),
            Q.where('type', Q.eq(General.GM_CHANNEL)),
        )),
        Q.sortBy('last_viewed_at', Q.desc),
    );
}

/**
 * Archived open and P-type channels the user still has in my_channels, scoped to one team.
 */
export function queryMyArchivedTeamChannelsForTeam(database: Database, teamId: string) {
    if (!teamId) {
        return database.get<MyChannelModel>(MY_CHANNEL).query(Q.where('id', Q.eq('')));
    }
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my INNER JOIN ${CHANNEL} c ON c.id = my.id WHERE c.delete_at > 0 AND c.type IN ('O', 'P') AND ${channelTeamWhereSql(teamId)} ORDER BY my.last_viewed_at DESC`,
        ),
    );
}

/** Archived group messages still in my_channels (delete_at > 0 on channel row). */
export function queryMyArchivedGroupMessageChannels(database: Database) {
    return queryAllMyChannel(database).extend(
        Q.on(CHANNEL, Q.and(
            Q.where('delete_at', Q.gt(0)),
            Q.where('type', Q.eq(General.GM_CHANNEL)),
        )),
        Q.sortBy('last_viewed_at', Q.desc),
    );
}

export const observeMyJoinedTeamChannels = (database: Database): Observable<ChannelModel[]> => {
    return observeChannelsForMyChannelsList(
        database,
        queryMyJoinedTeamChannels(database).observeWithColumns(['last_viewed_at']),
        true,
    );
};

/** Open and P-type channels joined in the current team only (follows system current_team_id). */
export const observeMyJoinedTeamChannelsForCurrentTeam = (database: Database): Observable<ChannelModel[]> => {
    return observeCurrentTeamId(database).pipe(
        distinctUntilChanged(),
        switchMap((teamId) => observeChannelsForMyChannelsList(
            database,
            queryMyJoinedTeamChannelsForTeam(database, teamId).observeWithColumns(['last_viewed_at']),
            true,
        )),
    );
};

export const observeMyGroupMessageChannels = (database: Database): Observable<ChannelModel[]> => {
    return observeChannelsForMyChannelsList(
        database,
        queryMyGroupMessageChannels(database).observeWithColumns(['last_viewed_at']),
        true,
    );
};

/** Archived open/private for current team (follows system current_team_id). */
export const observeMyArchivedTeamChannelsForCurrentTeam = (database: Database): Observable<ChannelModel[]> => {
    return observeCurrentTeamId(database).pipe(
        distinctUntilChanged(),
        switchMap((teamId) => observeChannelsForMyChannelsList(
            database,
            queryMyArchivedTeamChannelsForTeam(database, teamId).observeWithColumns(['last_viewed_at']),
            true,
        )),
    );
};

export const observeMyArchivedGroupMessageChannels = (database: Database): Observable<ChannelModel[]> => {
    return observeChannelsForMyChannelsList(
        database,
        queryMyArchivedGroupMessageChannels(database).observeWithColumns(['last_viewed_at']),
        true,
    );
};

/**
 * Merge archived team channels and GMs for joined-archived UI; sort by channel recency (update_at desc).
 */
export const sortChannelsForJoinedArchivedList = (channels: ChannelModel[]): ChannelModel[] => {
    return [...channels].sort((a, b) => (b.updateAt || 0) - (a.updateAt || 0));
};

/** Mattermost DM/GM `channel.name`: sorted user ids joined by `__`. */
export const MATTERMOST_USER_ID_IN_CHANNEL_NAME_RE = /^[a-z0-9]{26}$/;

/**
 * Parses user ids from a DM or GM channel name when it follows the standard Mattermost format.
 * Otherwise returns `undefined` (caller should load members from `ChannelMembership`).
 */
export function parseUserIdsFromGroupedChannelName(channelName: string): string[] | undefined {
    const parts = channelName.split('__').filter(Boolean);
    if (parts.length < 2) {
        return undefined;
    }
    if (!parts.every((p) => MATTERMOST_USER_ID_IN_CHANNEL_NAME_RE.test(p))) {
        return undefined;
    }
    return parts;
}

/**
 * Home "current team" conversation list: includes all channels bound to `teamId`, plus DMs/GMs with no team
 * (`team_id` empty). Does not require the other party or every GM member to appear in team membership,
 * so DMs/GMs are not dropped when the roster is incomplete.
 */
export function channelBelongsToTeamScopedConversations(
    channel: ChannelModel,
    teamId: string,
    currentUserId: string,
    _teamUserIds: ReadonlySet<string>,
    _gmMemberIdsByChannelId: ReadonlyMap<string, string[]>,
): boolean {
    const boundTeam = channel.teamId ?? '';

    if (boundTeam === teamId) {
        return true;
    }
    if (channel.type === General.DM_CHANNEL && boundTeam === '') {
        const teammateId = getUserIdFromChannelName(currentUserId, channel.name);
        if (!teammateId || teammateId === currentUserId) {
            return false;
        }
        return true;
    }
    if (channel.type === General.GM_CHANNEL && boundTeam === '') {
        return true;
    }

    // 支持外部群组（shared channels）：属于其他团队但用户已加入的频道
    // 外部群组通常有 shared=true 标记，或者 team_id 不为空但用户是成员
    // 检查频道是否为共享频道或跨团队频道
    if (channel.shared || (boundTeam !== '' && boundTeam !== teamId)) {
        // 对于跨团队频道，只要用户是成员就应该显示
        // 这里假设如果频道存在于 MyChannel 表中，用户就是成员
        return true;
    }

    return false;
}

/**
 * 对话列表排序规则：
 * 1. 置顶(Favorite)聊天始终排最前面，按最近活动时间排序
 * 2. 非置顶的聊天（频道/DM/GM）按最近活动时间排序
 */
function sortRecentConversationEntries(
    entries: Array<{channel: ChannelModel; myChannel: MyChannelModel}>,
    favoriteIds?: Set<string>,
): ChannelModel[] {
    return [...entries].sort((a, b) => {
        const aIsFavorite = favoriteIds?.has(a.channel.id) ?? false;
        const bIsFavorite = favoriteIds?.has(b.channel.id) ?? false;

        // 第 1 优先级：置顶聊天排在非置顶前面
        if (aIsFavorite && !bIsFavorite) {
            return -1;
        }
        if (!aIsFavorite && bIsFavorite) {
            return 1;
        }

        // 同为置顶聊天时，按最近活动时间排序（最新的在最上面）
        if (aIsFavorite && bIsFavorite) {
            const sortTimeA = Math.max(a.myChannel.lastPostAt || 0, a.myChannel.lastViewedAt || 0, a.channel.createAt || 0);
            const sortTimeB = Math.max(b.myChannel.lastPostAt || 0, b.myChannel.lastViewedAt || 0, b.channel.createAt || 0);
            return sortTimeB - sortTimeA;
        }

        // 非置顶聊天按最近活动时间排序
        const sortTimeA = Math.max(a.myChannel.lastPostAt || 0, a.myChannel.lastViewedAt || 0, a.channel.createAt || 0);
        const sortTimeB = Math.max(b.myChannel.lastPostAt || 0, b.myChannel.lastViewedAt || 0, b.channel.createAt || 0);
        return sortTimeB - sortTimeA;
    }).map((s) => s.channel);
}

/**
 * Home sidebar: whether the current team has any visible recent conversation (after enterprise/team scoping).
 */
export const observeHasRecentConversationsForTeam = (database: Database): Observable<boolean> => {
    return observeCurrentTeamId(database).pipe(
        distinctUntilChanged(),
        switchMap((id) => {
            if (!id) {
                return of$(false);
            }
            return observeRecentConversationsForTeam(database, id).pipe(
                map$((channels) => channels.length > 0),
                distinctUntilChanged(),
            );
        }),
    );
};

/**
 * 判断 DM/GM 频道是否在首页会话列表中可见（基于 DIRECT_CHANNEL_SHOW / GROUP_CHANNEL_SHOW 偏好）。
 * 关闭对话仅将偏好设为 false，不会从数据库删除频道记录，因此在"查找群聊/联系人"和"已加入的群聊"中仍然可见。
 */
function isChannelVisibleInConversationList(
    channel: ChannelModel,
    currentUserId: string,
    showPreferenceMap: Map<string, string>,
): boolean {
    // 非 DM/GM 频道始终显示（由 category 控制）
    if (channel.type !== General.DM_CHANNEL && channel.type !== General.GM_CHANNEL) {
        return true;
    }
    // 已删除的频道不显示
    if (channel.deleteAt && channel.deleteAt !== 0) {
        return false;
    }
    // DM 频道：偏好 key 为对方用户 ID（从 channel.name 解析）
    if (channel.type === General.DM_CHANNEL) {
        const teammateId = getUserIdFromChannelName(currentUserId, channel.name);
        if (!teammateId) {
            return true; // 无法解析时默认显示
        }
        const preferenceKey = `${Preferences.CATEGORIES.DIRECT_CHANNEL_SHOW}:${teammateId}`;
        const value = showPreferenceMap.get(preferenceKey);
        if (value === undefined) {
            return true; // 无偏好记录时默认显示
        }
        // 与 getPreferenceAsBool 一致：仅显式 'false' 时隐藏
        return value !== 'false';
    }
    // GM 频道：偏好 key 为频道 ID
    if (channel.type === General.GM_CHANNEL) {
        const preferenceKey = `${Preferences.CATEGORIES.GROUP_CHANNEL_SHOW}:${channel.id}`;
        const value = showPreferenceMap.get(preferenceKey);
        if (value === undefined) {
            return true; // 无偏好记录时默认显示
        }
        return value !== 'false';
    }
    return true;
}

export const observeRecentConversationsForTeam = (database: Database, teamId: string): Observable<ChannelModel[]> => {
    // queryAllMyChannelsForTeam uses Q.unsafeSqlQuery which cannot be .extend()-ed.
    // Build the complete SQL including delete_at filter and sort in one unsafe query.
    const myChannelsQuery = database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(
            `SELECT my.* FROM ${MY_CHANNEL} my ` +
            `INNER JOIN ${CHANNEL} c ON c.id = my.id ` +
            `WHERE (${channelTeamWhereSql(teamId)}) AND c.delete_at = 0 ` +
            `ORDER BY my.last_post_at DESC`,
        ),
    );

    return myChannelsQuery.observeWithColumns(['last_post_at', 'last_viewed_at', 'is_unread', 'mentions_count', 'message_count']).pipe(
        combineLatestWith(observeCurrentUserId(database)),
        switchMap(([myChannels, currentUserId]) => {
            if (myChannels.length === 0 || !currentUserId) {
                return of$([]);
            }

            const {DIRECT_CHANNEL_SHOW, GROUP_CHANNEL_SHOW} = Preferences.CATEGORIES;
            // 须 observeWithColumns：偏好 value 从 true→false 时集合成员不变，普通 observe 不会重算
            const directPrefs = queryPreferencesByCategoryAndName(database, DIRECT_CHANNEL_SHOW).
                observeWithColumns(['value', 'name']);
            const groupPrefs = queryPreferencesByCategoryAndName(database, GROUP_CHANNEL_SHOW).
                observeWithColumns(['value', 'name']);
            // 修复：收藏数据存储在 Category/CategoryChannel 表中（非 Preferences 表），
            // 原来从 Preferences 查询 FAVORITES_CATEGORY 永远返回空结果，导致收藏排序失效。
            // 改为从 CategoryChannel 表通过 Q.on 关联 Category 表查询收藏频道 ID
            const favoriteChannelIds$ = database.get(CATEGORY_CHANNEL).query(
                Q.on(CATEGORY, Q.and(
                    Q.where('team_id', teamId),
                    Q.where('type', FAVORITES_CATEGORY),
                )),
            ).observeWithColumns(['channel_id']).pipe(
                map$((categoryChannels) => new Set(categoryChannels.map((cc) => cc.channelId))),
            );

            return combineLatest([
                combineLatest(myChannels.map((mc) => mc.channel.observe())),
                directPrefs,
                groupPrefs,
                favoriteChannelIds$,
            ]).pipe(
                map$(([channels, directPreferences, groupPreferences, favoriteIds]) => {
                    const channelMap = new Map<string, {channel: ChannelModel; myChannel: MyChannelModel}>();
                    channels.forEach((channel, index) => {
                        if (channel && index < myChannels.length) {
                            channelMap.set(channel.id, {channel, myChannel: myChannels[index]});
                        }
                    });

                    const values = [...channelMap.values()];
                    const emptyTeamUserIds = new Set<string>();
                    const emptyGmMembers = new Map<string, string[]>();

                    // 构建偏好查找表：category:name -> value
                    const showPreferenceMap = new Map<string, string>();
                    directPreferences.forEach((p) => {
                        showPreferenceMap.set(`${DIRECT_CHANNEL_SHOW}:${p.name}`, p.value);
                    });
                    groupPreferences.forEach((p) => {
                        showPreferenceMap.set(`${GROUP_CHANNEL_SHOW}:${p.name}`, p.value);
                    });

                    const teamScopedFiltered = values.filter(({channel}) => {
                        const belongs = channelBelongsToTeamScopedConversations(
                            channel,
                            teamId,
                            currentUserId,
                            emptyTeamUserIds,
                            emptyGmMembers,
                        );

                        return belongs;
                    });

                    // 过滤掉已关闭（visible=false）的 DM/GM 频道
                    const visibilityFiltered = teamScopedFiltered.filter(({channel}) =>
                        isChannelVisibleInConversationList(channel, currentUserId, showPreferenceMap),
                    );

                    // favoriteIds 已通过 CategoryChannel 表 observable 直接获取，无需再从 Preferences 构建
                    return sortRecentConversationEntries(visibilityFiltered, favoriteIds);
                }),
            );
        }),
    );
};

export const observeDirectChannelsByTerm = (database: Database, term: string, take = 20, matchStart = false) => {
    const onlyDMs = term.startsWith('@') ? "AND c.type='D'" : '';
    const value = sanitizeLikeString(term.startsWith('@') ? term.substring(1) : term);
    let username = `u.username LIKE '${value}%'`;
    let displayname = `c.display_name LIKE '${value}%'`;
    if (!matchStart) {
        username = `u.username LIKE '%${value}%' AND u.username NOT LIKE '${value}%'`;
        displayname = `(c.display_name LIKE '%${value}%' AND c.display_name NOT LIKE '${value}%')`;
    }
    const currentUserId = observeCurrentUserId(database);
    return currentUserId.pipe(
        switchMap((uId) => {
            return database.get<MyChannelModel>(MY_CHANNEL).query(
                Q.unsafeSqlQuery(`SELECT DISTINCT my.* FROM ${MY_CHANNEL} my
                INNER JOIN ${CHANNEL} c ON c.id=my.id AND c.team_id='' AND c.delete_at=0 ${onlyDMs}
                INNER JOIN ${CHANNEL_MEMBERSHIP} cm ON cm.channel_id=my.id
                LEFT JOIN ${USER} u ON u.id=cm.user_id AND (CASE WHEN c.type = 'D' THEN cm.user_id != '${uId}' ELSE 1 END)
                WHERE ${displayname} OR CASE WHEN c.type = 'G' THEN 0 ELSE ${username} END
                ORDER BY CASE c.type WHEN 'D' THEN 0 ELSE 1 END ASC, my.last_viewed_at DESC
                LIMIT ${take}`),
            ).observe();
        }),
    );
};

export const observeNotDirectChannelsByTerm = (database: Database, term: string, take = 20, matchStart = false) => {
    const teammateNameSetting = observeTeammateNameDisplay(database);

    const value = sanitizeLikeString(term.startsWith('@') ? term.substring(1) : term);
    let username = `u.username LIKE '${value}%'`;
    let nickname = `u.nickname LIKE '${value}%'`;
    let displayname = `(u.first_name || ' ' || u.last_name) LIKE '${value}%'`;
    if (!matchStart) {
        username = `(u.username LIKE '%${value}%' AND u.username NOT LIKE '${value}%')`;
        nickname = `(u.nickname LIKE '%${value}%' AND u.nickname NOT LIKE '${value}%')`;
        displayname = `((u.first_name || ' ' || u.last_name) LIKE '%${value}%' AND (u.first_name || ' ' || u.last_name) NOT LIKE '${value}%')`;
    }

    return teammateNameSetting.pipe(
        switchMap((setting) => {
            let sortBy = '';
            switch (setting) {
                case General.TEAMMATE_NAME_DISPLAY.SHOW_NICKNAME_FULLNAME:
                    sortBy = "ORDER BY CASE u.nickname WHEN '' THEN 1 ELSE 0 END, CASE (u.first_name || ' ' || u.last_name) WHEN '' THEN 1 ELSE 0 END, u.username";
                    break;
                case General.TEAMMATE_NAME_DISPLAY.SHOW_FULLNAME:
                    sortBy = "ORDER BY CASE (u.first_name || ' ' || u.last_name) WHEN '' THEN 1 ELSE 0 END, u.username";
                    break;
                default:
                    sortBy = 'ORDER BY u.username';
                    break;
            }

            return database.get<UserModel>(USER).query(
                Q.unsafeSqlQuery(`SELECT DISTINCT u.* FROM User u
                LEFT JOIN ChannelMembership cm ON cm.user_id=u.id
                LEFT JOIN Channel c ON c.id=cm.id AND c.type='${General.DM_CHANNEL}'
                WHERE cm.user_id IS NULL AND (${displayname} OR ${username} OR ${nickname}) AND u.delete_at=0
                ${sortBy} LIMIT ${take}`),
            ).observe();
        }),
    );
};

export const observeJoinedChannelsByTerm = (database: Database, term: string, take = 20, matchStart = false, scopeTeamId?: string) => {
    if (term.startsWith('@')) {
        return of$([]);
    }

    const value = sanitizeLikeString(term);
    let displayname = `c.display_name LIKE '${value}%'`;
    if (!matchStart) {
        displayname = `c.display_name LIKE '%${value}%' AND c.display_name NOT LIKE '${value}%'`;
    }
    const teamScopeClause = scopeTeamId ? ` AND c.team_id='${scopeTeamId.replace(/'/g, "''")}'` : '';
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.unsafeSqlQuery(`SELECT DISTINCT my.* FROM ${MY_CHANNEL} my
        INNER JOIN ${CHANNEL} c ON c.id=my.id AND c.delete_at=0 AND c.team_id !=''${teamScopeClause} AND ${displayname}
        ORDER BY my.last_viewed_at DESC
        LIMIT ${take}`),
    ).observe();
};

export const observeArchiveChannelsByTerm = (database: Database, term: string, take = 20, scopeTeamId?: string) => {
    if (term.startsWith('@')) {
        return of$([]);
    }

    const value = sanitizeLikeString(term);
    const displayname = `%${value}%`;
    const channelConditions: Q.Where[] = [
        Q.where('delete_at', Q.gt(0)),
        Q.where('team_id', Q.notEq('')),
        Q.where('display_name', Q.like(displayname)),
    ];
    if (scopeTeamId) {
        channelConditions.push(Q.where('team_id', Q.eq(scopeTeamId)));
    }
    return database.get<MyChannelModel>(MY_CHANNEL).query(
        Q.on(CHANNEL, Q.and(...channelConditions)),
        Q.sortBy('last_viewed_at'),
        Q.take(take),
    ).observe();
};

export const observeChannelSettings = (database: Database, channelId: string) => {
    return database.get<MyChannelSettingsModel>(MY_CHANNEL_SETTINGS).query(Q.where('id', channelId), Q.take(1)).observe().pipe(
        switchMap((result) => (result.length ? result[0].observe() : of$(undefined))),
    );
};

export const observeIsMutedSetting = (database: Database, channelId: string) => {
    return observeChannelSettings(database, channelId).pipe(switchMap((s) => of$(s?.notifyProps?.mark_unread === General.MENTION)));
};

export const observeChannelsByLastPostAt = (database: Database, myChannels: MyChannelModel[]) => {
    const ids = myChannels.map((c) => c.id);
    const idsStr = `'${ids.join("','")}'`;

    return database.get<ChannelModel>(CHANNEL).query(
        Q.unsafeSqlQuery(`SELECT DISTINCT c.* FROM ${CHANNEL} c INNER JOIN
        ${MY_CHANNEL} mc ON mc.id=c.id AND c.id IN (${idsStr})
        ORDER BY CASE mc.last_post_at WHEN 0 THEN c.create_at ELSE mc.last_post_at END DESC`),
    ).observe();
};

export const queryChannelsForAutocomplete = (database: Database, matchTerm: string, isSearch: boolean, teamId: string) => {
    const likeTerm = `%${sanitizeLikeString(matchTerm)}%`;
    const clauses: Q.Clause[] = [];
    if (isSearch) {
        clauses.push(
            Q.experimentalJoinTables([CHANNEL_MEMBERSHIP]),
            Q.experimentalNestedJoin(CHANNEL_MEMBERSHIP, USER),
        );
    }
    const orConditions: Q.Where[] = [
        Q.where('display_name', Q.like(matchTerm)),
        Q.where('name', Q.like(likeTerm)),
    ];

    if (isSearch) {
        orConditions.push(
            Q.and(
                Q.where('type', Q.oneOf([General.DM_CHANNEL, General.GM_CHANNEL])),
                Q.on(CHANNEL_MEMBERSHIP, Q.on(USER,
                    Q.or(

                        // @ts-ignore: condition type error
                        Q.unsafeSqlExpr(`first_name || ' ' || last_name LIKE '${likeTerm}'`),
                        Q.where('nickname', Q.like(likeTerm)),
                        Q.where('email', Q.like(likeTerm)),
                        Q.where('username', Q.like(likeTerm)),
                    ),
                )),
            ),
        );
    }

    const teamsToSearch = [teamId];
    if (isSearch) {
        teamsToSearch.push('');
    }

    const andConditions: Q.Where[] = [
        Q.where('team_id', Q.oneOf(teamsToSearch)),
    ];
    if (!isSearch) {
        andConditions.push(
            Q.where('type', Q.oneOf([General.OPEN_CHANNEL, General.PRIVATE_CHANNEL])),
            Q.where('delete_at', 0),
        );
    }

    clauses.push(
        ...andConditions,
        Q.or(...orConditions),
        Q.sortBy('display_name', Q.asc),
        Q.sortBy('name', Q.asc),
        Q.take(25),
    );

    return database.get<ChannelModel>(CHANNEL).query(...clauses);
};

export const queryChannelMembers = (database: Database, channelId: string) => {
    return database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP).query(
        Q.where('channel_id', channelId),
    );
};

export const observeChannelMembers = (database: Database, channelId: string) => {
    return queryChannelMembers(database, channelId).observe();
};

export const observeIsReadOnlyChannel = (database: Database, channelId: string) => {
    const channel = observeChannel(database, channelId);
    const experimentalTownSquareIsReadOnly = observeConfigBooleanValue(database, 'ExperimentalTownSquareIsReadOnly');
    const user = observeCurrentUser(database);
    return combineLatest([channel, user, experimentalTownSquareIsReadOnly]).pipe(
        switchMap(([c, u, readOnly]) => of$(isDefaultChannel(c) && !isSystemAdmin(u?.roles || '') && readOnly)),
    );
};
