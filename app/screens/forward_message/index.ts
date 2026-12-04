// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Q} from '@nozbe/watermelondb';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {combineLatest, of} from 'rxjs';
import {combineLatestWith, map, shareReplay, switchMap} from 'rxjs/operators';

import {observeCurrentChannelId, observeCurrentTeamId, observeCurrentUserId} from '@queries/servers/system';
import {observeBotGmChannelIds, queryChannelsById} from '@queries/servers/channel';
import {observeTeam} from '@queries/servers/team';
import {observeCurrentUser, observeUserIdsInTeam} from '@queries/servers/user';
import {queryCategoriesByTeamIds} from '@queries/servers/categories';
import {queryPreferencesByCategoryAndName} from '@queries/servers/preference';
import {MM_TABLES} from '@constants/database';
import {FAVORITES_CATEGORY} from '@constants/categories';
import {General, Preferences} from '@constants';
import {buildGmMemberMap} from '@utils/channel_classification';
import {debugLog} from '@store/debug_log';

import ForwardMessage from './forward_message';

import type {WithDatabaseArgs} from '@typings/database/database';
import type CategoryModel from '@typings/database/models/servers/category';
import type CategoryChannelModel from '@typings/database/models/servers/category_channel';
import type ChannelModel from '@typings/database/models/servers/channel';
import type ChannelMembershipModel from '@typings/database/models/servers/channel_membership';
import type MyChannelModel from '@typings/database/models/servers/my_channel';
import type UserModel from '@typings/database/models/servers/user';

const {SERVER: {CATEGORY_CHANNEL, CHANNEL_MEMBERSHIP, MY_CHANNEL, USER}} = MM_TABLES;

const enhanced = withObservables([], ({database, serverUrl}: WithDatabaseArgs) => {
    const currentChannelId = observeCurrentChannelId(database);
    const currentTeamId = observeCurrentTeamId(database);
    const currentUserId = observeCurrentUserId(database);
    const currentUser = observeCurrentUser(database);

    const team = currentTeamId.pipe(
        switchMap((teamId) => (teamId ? observeTeam(database, teamId) : of(null))),
    );

    // Team member IDs for classification (reactive)
    const teamMemberIds = currentTeamId.pipe(
        switchMap((teamId) =>
            teamId ? observeUserIdsInTeam(database, teamId) : of(new Set<string>()),
        ),
    );

    // All categories for the current team (built-in + custom)
    const allCategories = currentTeamId.pipe(
        switchMap(async (teamId) => {
            if (!teamId) return [];
            try {
                return await queryCategoriesByTeamIds(database, [teamId]).fetch();
            } catch {
                return [];
            }
        }),
        switchMap((result) => of(result as CategoryModel[])),
    );

    const builtInCategories = allCategories.pipe(
        map((cats) => cats.filter((c) => c.type !== 'custom')),
    );
    const customCategoriesObs = allCategories.pipe(
        map((cats) => cats.filter((c) => c.type === 'custom')),
    );

    // Built-in category IDs → their CategoryChannel records (for DM/GM team-scoping)
    const builtInCategoryIds = builtInCategories.pipe(
        map((cats) => cats.map((c) => c.id)),
    );
    const builtInCategoryChannelIds = builtInCategoryIds.pipe(
        switchMap((ids) =>
            ids.length > 0
                ? database.get<CategoryChannelModel>(CATEGORY_CHANNEL).query(
                    Q.where('category_id', Q.oneOf(ids)),
                ).observe()
                : of([] as CategoryChannelModel[]),
        ),
        map((ccs) => {
            const ids = new Set<string>();
            for (const cc of ccs) {
                ids.add(cc.channelId);
            }
            return ids;
        }),
    );

    // Custom category channel IDs (for exclusion from built-in pool)
    const customCategoryIds = customCategoriesObs.pipe(
        map((cats) => cats.map((c) => c.id)),
    );
    const customCategoryChannelIds = customCategoryIds.pipe(
        switchMap((ids) =>
            ids.length > 0
                ? database.get<CategoryChannelModel>(CATEGORY_CHANNEL).query(
                    Q.where('category_id', Q.oneOf(ids)),
                ).observe()
                : of([] as CategoryChannelModel[]),
        ),
        map((ccs) => {
            const ids = new Set<string>();
            for (const cc of ccs) {
                ids.add(cc.channelId);
            }
            return ids;
        }),
    );

    // Custom categories with resolved channelIds (for grouping in component)
    const customCategories = customCategoriesObs.pipe(
        switchMap(async (cats) => {
            try {
                const categoriesWithChannels = await Promise.all(
                    cats.map(async (cat) => {
                        const categoryChannels = await cat.categoryChannels.fetch();
                        const channelIds = categoryChannels.map((cc) => cc.channelId);
                        return {
                            id: cat.id,
                            displayName: cat.displayName,
                            channelIds,
                        };
                    }),
                );
                return categoriesWithChannels;
            } catch {
                return [];
            }
        }),
        switchMap((result) => of(result)),
    );

    // Favorited channel IDs (from Favorites category's CategoryChannel)
    const favoritedChannelIds = builtInCategories.pipe(
        switchMap((cats) => {
            const fav = cats.find((c) => c.type === FAVORITES_CATEGORY);
            if (!fav) return of(new Set<string>());
            return database.get<CategoryChannelModel>(CATEGORY_CHANNEL).query(
                Q.where('category_id', fav.id),
            ).observe().pipe(
                map((ccs) => {
                    const ids = new Set<string>();
                    for (const cc of ccs) {
                        ids.add(cc.channelId);
                    }
                    return ids;
                }),
            );
        }),
    );

    // All user-joined channels from MyChannel table (aligned with chat list)
    const allUserChannels = database.get<MyChannelModel>(MY_CHANNEL).query().observe().pipe(
        switchMap((myChannels) => {
            const ids = myChannels.map((m) => m.id);
            if (ids.length === 0) {
                return of([] as ChannelModel[]);
            }
            return queryChannelsById(database, ids).observe();
        }),
    );

    // Filtered channels: team-scoped, DM/GM/smart-notebook only if in built-in or custom category
    const channels = allUserChannels.pipe(
        combineLatestWith(currentTeamId, builtInCategoryChannelIds, customCategoryChannelIds, observeBotGmChannelIds(database)),
        map(([chs, teamId, builtInIds, customIds, botGmIds]) => {
            return chs.filter((ch) => {
                // 智能笔记频道（sn_ 前缀）不在转发列表显示，仅在应用-智能笔记里使用
                if (ch.name?.startsWith('sn_')) {
                    return false;
                }
                // bot 两人群组不在转发列表显示（机器人会话入口在首页/聊天页）
                if (botGmIds.has(ch.id)) {
                    return false;
                }
                const isDmOrGm = ch.type === 'D' || ch.type === 'G';
                // Match chat list: DM/GM are team-scoped via category membership
                // Include channels in BOTH built-in AND custom categories so custom-category
                // DM/GM channels are not dropped (the component handles grouping).
                return isDmOrGm
                    ? (builtInIds.has(ch.id) || customIds.has(ch.id))
                    : ch.teamId === teamId;
            });
        }),
    );

    // GM member map for classifyChannel — mirrors collapsible_channel_list.tsx:
    // derives from filtered channels (not allUserChannels) and uses observe()
    // so CHANNEL_MEMBERSHIP data streams in reactively as it syncs.
    const gmMemberMap = channels.pipe(
        switchMap((chs) => {
            const gmIds = chs
                .filter((c) => c.type === 'G' || c.type === 'P')
                .map((c) => c.id);
            if (gmIds.length === 0) {
                return of(new Map<string, string[]>());
            }
            return database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP)
                .query(Q.where('channel_id', Q.oneOf(gmIds)))
                .observe()
                .pipe(
                    map((memberships) => {
                        const gmMap = buildGmMemberMap(chs, memberships as unknown as ChannelMembershipModel[]);
                        debugLog('[Forward][gmMap] emit:', {
                            channelCount: chs.length,
                            gmMembershipRows: memberships.length,
                            mapSize: gmMap.size,
                        });
                        return gmMap;
                    }),
                );
        }),
    );

    // Synchronize channels with gmMemberMap — mirrors classified observable in
    // collapsible_channel_list.tsx: combineLatestWith ensures classification
    // never runs with empty member data.
    const syncedChannelsGmMap = combineLatest([channels, gmMemberMap]).pipe(
        shareReplay(1),
    );

    // GM member UserProfiles for display name construction (aligned with channel_item/index.ts).
    // Provides a Map<channelId, UserModel[]> so getChannelDisplayName can filter self by ID.
    const gmUserProfiles = channels.pipe(
        switchMap((chs) => {
            const gmChannelIds = chs
                .filter((c) => c.type === General.GM_CHANNEL)
                .map((c) => c.id);
            if (gmChannelIds.length === 0) {
                return of(new Map<string, UserModel[]>());
            }
            return database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP)
                .query(Q.where('channel_id', Q.oneOf(gmChannelIds)))
                .observe()
                .pipe(
                    switchMap((memberships) => {
                        const allUserIds = [...new Set(memberships.map((m) => m.userId))];
                        if (allUserIds.length === 0) {
                            return of(new Map<string, UserModel[]>());
                        }
                        return database.get<UserModel>(USER)
                            .query(Q.where('id', Q.oneOf(allUserIds)))
                            .observe()
                            .pipe(
                                map((users) => {
                                    // Build channelId → userIds from memberships
                                    const channelToUserIds = new Map<string, string[]>();
                                    for (const m of memberships) {
                                        const ids = channelToUserIds.get(m.channelId) ?? [];
                                        ids.push(m.userId);
                                        channelToUserIds.set(m.channelId, ids);
                                    }
                                    // Build userId → UserModel
                                    const userIdToUser = new Map<string, UserModel>();
                                    for (const u of users) {
                                        userIdToUser.set(u.id, u);
                                    }
                                    // Build channelId → UserModel[]
                                    const result = new Map<string, UserModel[]>();
                                    for (const [chId, userIds] of channelToUserIds) {
                                        result.set(chId, userIds.map((uid) => userIdToUser.get(uid)).filter(Boolean) as UserModel[]);
                                    }
                                    return result;
                                }),
                            );
                    }),
                );
        }),
    );

    // Bot user IDs from channel members (narrower scope than all bots)
    const botUserIds = channels.pipe(
        switchMap((chs) => {
            const channelIds = chs
                .filter((c) => c.type === 'G' || c.type === 'P' || c.type === 'D')
                .map((c) => c.id);
            if (channelIds.length === 0) {
                return of(new Set<string>());
            }
            return database.get<ChannelMembershipModel>(CHANNEL_MEMBERSHIP)
                .query(Q.where('channel_id', Q.oneOf(channelIds)))
                .observe()
                .pipe(
                    switchMap((memberships) => {
                        const userIds = [...new Set(memberships.map((m) => m.userId))];
                        if (userIds.length === 0) {
                            return of(new Set<string>());
                        }
                        return database.get<UserModel>(USER)
                            .query(Q.where('id', Q.oneOf(userIds)))
                            .observe()
                            .pipe(
                                map((users) => {
                                    const botIds = new Set<string>();
                                    for (const u of users) {
                                        if (u.isBot) {
                                            botIds.add(u.id);
                                        }
                                    }
                                    return botIds;
                                }),
                            );
                    }),
                );
        }),
    );

    // Hidden DM/GM channels (user manually closed them via preferences)
    const hiddenDmPrefs = queryPreferencesByCategoryAndName(
        database, Preferences.CATEGORIES.DIRECT_CHANNEL_SHOW, undefined, 'false',
    ).observeWithColumns(['value']);
    const hiddenGmPrefs = queryPreferencesByCategoryAndName(
        database, Preferences.CATEGORIES.GROUP_CHANNEL_SHOW, undefined, 'false',
    ).observeWithColumns(['value']);
    const hiddenChannelIds = hiddenDmPrefs.pipe(
        combineLatestWith(hiddenGmPrefs),
        map(([dms, gms]) => {
            const hidden = new Set<string>();
            // GM prefs: name = channel ID
            for (const p of gms) {
                hidden.add(p.name);
            }
            // DM prefs: name = other user ID (mapped to `dm_user:<userId>` later)
            for (const p of dms) {
                hidden.add(`dm_user:${p.name}`);
            }
            return hidden;
        }),
    );

    return {
        currentChannelId,
        currentUserId,
        currentUser,
        channelsWithGm: syncedChannelsGmMap,
        team,
        teamMemberIds,
        botUserIds,
        favoritedChannelIds,
        hiddenChannelIds,
        customCategories,
        gmUserProfiles,
        serverUrl: of(serverUrl),
    };
});

export default withDatabase(enhanced(ForwardMessage));