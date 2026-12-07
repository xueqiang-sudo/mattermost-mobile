// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Q} from '@nozbe/watermelondb';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';
import {asyncScheduler, combineLatest, of as of$} from 'rxjs';
import {distinctUntilChanged, map, shareReplay, switchMap, throttleTime} from 'rxjs/operators';

import {observeChannelsWithCalls} from '@calls/state';
import {General, Preferences} from '@constants';
import {MM_TABLES} from '@constants/database';
import {withServerUrl} from '@context/server';
import {getDisplayNamePreferenceAsBool} from '@helpers/api/preference';
import {observeIsChannelFavorited} from '@queries/servers/categories';
import {observeIsMutedSetting, observeMyChannel, queryChannelMembers, observeChannelInfo} from '@queries/servers/channel';
import {queryDraft} from '@queries/servers/drafts';
import {observeLastPostInChannel} from '@queries/servers/post';
import {queryDisplayNamePreferences} from '@queries/servers/preference';
import {observeCurrentChannelId, observeCurrentTeamId, observeCurrentUserId} from '@queries/servers/system';
import {observeTeam} from '@queries/servers/team';
import {observeCurrentUser, queryUsersByUsername} from '@queries/servers/user';
import {getTimezone, username2Nickname} from '@utils/user';
import {Post} from '@constants';

import ChannelItem, {ROW_HEIGHT, ROW_HEIGHT_CENTER_LIST, ROW_HEIGHT_CONVERSATION, ROW_HEIGHT_WITH_TEAM} from './channel_item';
import {HOME_CONVERSATION_LAST_POST_THROTTLE_MS} from './conversation_list_constants';

import type {WithDatabaseArgs} from '@typings/database/database';
import type ChannelModel from '@typings/database/models/servers/channel';
import type UserModel from '@typings/database/models/servers/user';

type EnhanceProps = WithDatabaseArgs & {
    channel: ChannelModel | Channel;
    showTeamName?: boolean;
    serverUrl?: string;
    shouldHighlightActive?: boolean;
    shouldHighlightState?: boolean;
    isOnHome?: boolean;
    showChannelTypeTag?: boolean;
}

const enhance = withObservables(['channel', 'shouldHighlightActive', 'shouldHighlightState', 'isOnHome', 'showTeamName'], ({
    channel,
    database,
    serverUrl,
    shouldHighlightActive = false,
    shouldHighlightState = false,
    isOnHome = false,
    showTeamName,
}: EnhanceProps) => {
    const currentUserId = observeCurrentUserId(database);
    const myChannel = observeMyChannel(database, channel.id);

    const hasDraft = shouldHighlightState ? queryDraft(database, channel.id).observeWithColumns(['message', 'files', 'metadata']).pipe(
        switchMap((drafts) => {
            if (!drafts.length) {
                return of$(false);
            }

            const draft = drafts[0];
            const standardPriority = draft?.metadata?.priority?.priority === '';

            if (!draft.message && !draft.files.length && standardPriority) {
                return of$(false);
            }

            return of$(true);
        }),
        distinctUntilChanged(),
    ) : of$(false);

    const isActive = shouldHighlightActive ?
        observeCurrentChannelId(database).pipe(
            switchMap((id) => of$(id ? id === channel.id : false)),
            distinctUntilChanged(),
        ) : of$(false);

    const isMuted = shouldHighlightState ?
        myChannel.pipe(
            switchMap((mc) => {
                if (!mc) {
                    return of$(false);
                }
                return observeIsMutedSetting(database, mc.id);
            }),
        ) : of$(false);

    const teamId = 'teamId' in channel ? channel.teamId : channel.team_id;
    const shouldLoadTeamName = Boolean(teamId && showTeamName !== false);
    const teamDisplayName = shouldLoadTeamName ?
        observeTeam(database, teamId!).pipe(
            switchMap((team) => of$(team?.displayName || '')),
            distinctUntilChanged(),
        ) : of$('');

    const membersCount =
        channel.type === General.GM_CHANNEL ||
        channel.type === General.OPEN_CHANNEL ||
        channel.type === General.PRIVATE_CHANNEL ?
            queryChannelMembers(database, channel.id).observeCount(false) :
            of$(0);

    const isUnread = shouldHighlightState ?
        myChannel.pipe(
            switchMap((mc) => of$(mc?.isUnread)),
            distinctUntilChanged(),
        ) : of$(false);

    const mentionsCount = shouldHighlightState ?
        myChannel.pipe(
            switchMap((mc) => of$(mc?.mentionsCount ?? 0)),
            distinctUntilChanged(),
        ) : of$(0);

    const messageCount = shouldHighlightState ?
        myChannel.pipe(
            switchMap((mc) => of$(mc?.messageCount ?? 0)),
            distinctUntilChanged(),
        ) : of$(0);

    const hasCall = observeChannelsWithCalls(serverUrl || '').pipe(
        switchMap((calls) => of$(Boolean(calls[channel.id]))),
        distinctUntilChanged(),
    );

    const lastPostSource = observeLastPostInChannel(database, channel.id).pipe(
        shareReplay({bufferSize: 1, refCount: true}),
    );
    const lastPost = isOnHome ?
        lastPostSource.pipe(
            throttleTime(HOME_CONVERSATION_LAST_POST_THROTTLE_MS, asyncScheduler, {leading: true, trailing: true}),
            shareReplay({bufferSize: 1, refCount: true}),
        ) :
        lastPostSource;
    const lastPostAt = (isOnHome && shouldHighlightState) ?
        combineLatest([lastPost, myChannel]).pipe(
            map(([post, mc]) => Math.max(post?.createAt ?? 0, mc?.lastPostAt ?? 0)),
            distinctUntilChanged(),
        ) : of$(0);

    const lastPostWithFiles = isOnHome ?
        lastPost.pipe(
            switchMap((post) => {
                if (!post) {
                    return of$({post: null, files: []});
                }
                return post.files.observe().pipe(
                    map((files) => ({post, files})),
                );
            }),
            shareReplay({bufferSize: 1, refCount: true}),
        ) : of$({post: null, files: []});

    const channelInfoObservable = isOnHome ? observeChannelInfo(database, channel.id) : of$(undefined);

    // bot 两人群（botgm_）：服务端会给消息加 @bot 前缀，预览前剥除（见 lastPostPreview）
    // channel 可能是 ChannelModel（groupCategory）或原始 API 对象（group_category），两种都取
    const channelWithCategory = channel as {groupCategory?: string; group_category?: string};
    const isBotGmChannel = channel.type === General.GM_CHANNEL &&
        Boolean((channelWithCategory.groupCategory ?? channelWithCategory.group_category)?.startsWith('botgm_'));

    const lastPostPreview = isOnHome ?
        combineLatest([lastPostWithFiles, channelInfoObservable]).pipe(
            switchMap(([postWithFiles, channelInfo]) => {
                const post = postWithFiles?.post;
                const postType = post?.type ?? '';
                let message = post?.message ?? '';

                // bot 两人群（botgm_）：服务端给每条消息加 @bot 前缀（供机器人识别），
                // 列表预览与聊天区（post body）一致地剥掉；文件消息剥掉 !{file} 标记后
                // 可能只剩 "@bot"（无尾随空格），用 \s* 兜底。
                if (isBotGmChannel) {
                    message = message.replace(/^@\w+\s*/, '').trim();
                }

                // Handle system join/add team messages - look up user by username and use display name
                if (post && (postType === Post.POST_TYPES.JOIN_TEAM || postType === Post.POST_TYPES.ADD_TO_TEAM)) {
                    const propsUsername = post.props?.username as string | undefined;
                    const addedUsername = post.props?.addedUsername as string | undefined;
                    const usernamesToLookup = [propsUsername, addedUsername].filter(Boolean) as string[];

                    if (usernamesToLookup.length > 0) {
                        return queryUsersByUsername(database, usernamesToLookup).observe().pipe(
                            switchMap((users) => {
                                const userMap = new Map(users.map((u) => [u.username, u]));
                                const actorUser = propsUsername ? userMap.get(propsUsername) : undefined;
                                const actorDisplay = actorUser ? `@${username2Nickname(actorUser, {includeFullName: false})}` : (propsUsername ? `@${propsUsername}` : '');

                                if (postType === Post.POST_TYPES.JOIN_TEAM) {
                                    message = `${actorDisplay} 加入了此企业`;
                                } else {
                                    const addedUser = addedUsername ? userMap.get(addedUsername) : undefined;
                                    const addedDisplay = addedUser ? `@${username2Nickname(addedUser, {includeFullName: false})}` : (addedUsername ? `@${addedUsername}` : '');
                                    message = `${addedDisplay} 被 ${actorDisplay} 添加至此企业`;
                                }
                                return of$({
                                    message,
                                    files: postWithFiles?.files?.map((f) => ({
                                        mimeType: f.mimeType,
                                        name: f.name,
                                    })) ?? [],
                                    header: channelInfo?.header ?? '',
                                    channelType: channel.type,
                                });
                            }),
                        );
                    }
                }

                return of$({
                    message,
                    files: postWithFiles?.files?.map((f) => ({
                        mimeType: f.mimeType,
                        name: f.name,
                    })) ?? [],
                    header: channelInfo?.header ?? '',
                    channelType: channel.type,
                });
            }),
            distinctUntilChanged((a, b) => a.message === b.message && JSON.stringify(a.files) === JSON.stringify(b.files) && a.header === b.header),
        ) : of$({message: '', files: [], header: '', channelType: channel.type});

    const lastPostType = isOnHome ?
        lastPost.pipe(
            switchMap((post) => of$(post?.type ?? '')),
            distinctUntilChanged(),
        ) : of$('');

    const currentTimezone = observeCurrentUser(database).pipe(
        map((user) => getTimezone(user?.timezone) || null),
        distinctUntilChanged(),
    );

    const isMilitaryTime = queryDisplayNamePreferences(database).
        observeWithColumns(['value']).pipe(
            map((prefs) => getDisplayNamePreferenceAsBool(prefs, Preferences.USE_MILITARY_TIME)),
            distinctUntilChanged(),
        );

    // 修复 DM/GM 频道置顶(isFavorite)始终为 false 的问题：
    // DM/GM 频道的 teamId 为空字符串，但收藏数据实际存储在当前团队 ID 下，
    // 需要 fallback 到 currentTeamId 才能正确查询收藏状态
    // （参考 favorite_box/index.ts 和 channel_info/index.ts 的处理方式）
    const isFavoriteTeamId$ = teamId ? of$(teamId) : observeCurrentTeamId(database);
    const isFavorite = isFavoriteTeamId$.pipe(
        switchMap((tId) => tId ? observeIsChannelFavorited(database, tId, channel.id) : of$(false)),
        distinctUntilChanged(),
    );

    const displayNameCustomized = 'observe' in channel ?
        channel.observe().pipe(
            switchMap((c) => of$(Boolean(c?.displayNameCustomized))),
            distinctUntilChanged(),
        ) : of$(false);

    const currentUser = observeCurrentUser(database).pipe(
        distinctUntilChanged((a, b) => a?.id === b?.id && a?.username === b?.username && a?.nickname === b?.nickname && a?.firstName === b?.firstName && a?.lastName === b?.lastName),
    );

    // GM 频道：动态查询成员的最新用户资料，用于构建实时显示名
    const {SERVER: {CHANNEL_MEMBERSHIP, USER}} = MM_TABLES;
    const gmMembers = channel.type === General.GM_CHANNEL ?
        queryChannelMembers(database, channel.id).observe().pipe(
            switchMap((members) => {
                const userIds = members.map((m) => m.userId);
                if (userIds.length === 0) {
                    return of$([] as UserModel[]);
                }
                return database.get<UserModel>(USER)
                    .query(Q.where('id', Q.oneOf(userIds)))
                    .observe()
                    .pipe(
                        distinctUntilChanged((a, b) => {
                            if (a.length !== b.length) return false;
                            return a.every((u, i) => u.id === b[i]?.id && u.nickname === b[i]?.nickname && u.username === b[i]?.username && u.firstName === b[i]?.firstName && u.lastName === b[i]?.lastName);
                        }),
                    );
            }),
        ) : of$([] as UserModel[]);

    return {
        channel: 'observe' in channel ? channel.observe() : of$(channel),
        currentUserId,
        currentUser,
        currentTimezone,
        displayNameCustomized,
        gmMembers,
        hasDraft,
        isActive,
        isFavorite,
        isMuted,
        membersCount,
        isUnread,
        mentionsCount,
        messageCount,
        teamDisplayName,
        hasCall,
        lastPostAt,
        lastPostPreview,
        lastPostType,
        isMilitaryTime,
    };
});

export {ROW_HEIGHT, ROW_HEIGHT_CENTER_LIST, ROW_HEIGHT_CONVERSATION, ROW_HEIGHT_WITH_TEAM};
export default React.memo(withDatabase(withServerUrl(enhance(ChannelItem))));
