// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * 全量异步增量同步 - 登录后后台同步所有频道消息
 * 类似微信的同步机制：基于本地已有数据，只加载新消息
 */

import {Q} from '@nozbe/watermelondb';

import {fetchPosts, fetchPostsSince} from '@actions/remote/post';
import {fetchProfilesInGroupChannels} from '@actions/remote/user';
import {queryAllMyChannel} from '@queries/servers/channel';
import {queryLastPostInChannel} from '@queries/servers/post';
import DatabaseManager from '@database/manager';
import {debugLog} from '@store/debug_log';
import {logInfo} from '@utils/log';

type SyncOptions = {
    concurrent?: number;
    messagesPerChannel?: number;
    priority?: 'high' | 'low';
};

/**
 * 登录后触发全量异步同步
 * @param serverUrl 服务器地址
 */
export async function startBackgroundSync(serverUrl: string): Promise<void> {
    debugLog('[BgSync] startBackgroundSync called');
    logInfo('BackgroundSync: Starting background message sync');

    try {
        const serverDb = DatabaseManager.serverDatabases[serverUrl];
        if (!serverDb?.database) {
            debugLog('[BgSync] no database yet, skip');
            return;
        }
        const {database} = serverDb;

        // 获取用户加入的所有频道（全部团队；原 queryMyChannels 不存在导致
        // startBackgroundSync 自诞生即 TypeError 静默失败，后台同步从未跑过）
        const myChannels = await queryAllMyChannel(database).fetch();

        if (!myChannels || myChannels.length === 0) {
            debugLog('[BgSync] no myChannels, abort');
            return;
        }

        debugLog('[BgSync] myChannels count:', myChannels.length);

        // 登录时拉取 GM 频道全部成员数据存入 ChannelMembership 表，
        // 确保转发页面等依赖 classifyChannel 的模块不会因缺数据而误分类。
        const allChannelIds = myChannels.map((c) => c.id);
        const gmChannels = await database.get('Channel').query(
            Q.where('id', Q.oneOf(allChannelIds)),
            Q.where('type', 'G'),
        ).fetch();
        const gmIds = gmChannels.map((c: any) => c.id);

        debugLog('[BgSync] GM channels to fetch:', gmIds.length, 'ids:', gmIds.map((id: string) => id.substring(0, 8)));

        if (gmIds.length > 0) {
            try {
                const result = await fetchProfilesInGroupChannels(serverUrl, gmIds, false);
                const totalMembers = (result.data || []).reduce((sum: number, d: any) => sum + (d.users?.length || 0), 0);
                debugLog('[BgSync] fetchProfilesInGroupChannels done:', {
                    channels: gmIds.length,
                    totalMembers,
                });
            } catch (err: any) {
                debugLog('[BgSync] fetchProfilesInGroupChannels failed:', err?.message || String(err));
                // 不影响后续消息同步
            }
        }


        // 按优先级分类
        const highPriorityChannels: string[] = [];
        const normalPriorityChannels: string[] = [];

        for (const channel of myChannels) {
            const channelId = channel.id;

            // 高优先级：未读消息的频道
            if (channel.lastViewedAt < channel.lastPostAt) {
                highPriorityChannels.push(channelId);
            } else {
                normalPriorityChannels.push(channelId);
            }
        }


        // 先同步高优先级频道（并发数 3）
        if (highPriorityChannels.length > 0) {
            await syncChannelsBatch(serverUrl, highPriorityChannels, {
                concurrent: 3,
                messagesPerChannel: 50,
                priority: 'high',
            });
        }

        // 再同步普通优先级频道（并发数 2）
        if (normalPriorityChannels.length > 0) {
            await syncChannelsBatch(serverUrl, normalPriorityChannels, {
                concurrent: 2,
                messagesPerChannel: 50,
                priority: 'low',
            });
        }

        logInfo('BackgroundSync: Background message sync completed');
    } catch (error) {
        debugLog('[BgSync] failed:', String(error));
        logInfo(`BackgroundSync: Background sync failed: ${error}`);
        // 不抛出错误，避免影响用户体验
    }
}

/**
 * 批量同步频道（控制并发数）
 */
async function syncChannelsBatch(
    serverUrl: string,
    channelIds: string[],
    options: SyncOptions,
): Promise<void> {
    const {concurrent = 2, messagesPerChannel = 50, priority = 'low'} = options;


    // 分批并发，避免同时发太多请求
    for (let i = 0; i < channelIds.length; i += concurrent) {
        const batch = channelIds.slice(i, i + concurrent);


        // 并发同步这一批频道
        const results = await Promise.allSettled(
            batch.map(channelId => syncSingleChannel(serverUrl, channelId, messagesPerChannel))
        );

        // 记录成功/失败数量
        const succeeded = results.filter(r => r.status === 'fulfilled').length;
        const failed = results.filter(r => r.status === 'rejected').length;


        // 如果是低优先级，批次之间等待一下，避免影响用户操作
        if (priority === 'low' && i + concurrent < channelIds.length) {
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }
}

/**
 * 同步单个频道的消息（增量同步）
 */
async function syncSingleChannel(
    serverUrl: string,
    channelId: string,
    messagesPerChannel: number,
): Promise<void> {
    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

    try {
        // 查询本地该频道最新一条消息的时间戳作为增量起点（原 getPostsForChannel
        // 是不存在的导出，幽灵导入拿到 undefined 一调用即 TypeError）
        const lastPosts = await queryLastPostInChannel(database, channelId).fetch();

        let since = 0;
        if (lastPosts.length > 0) {
            since = lastPosts[0].createAt;
        }

        if (since === 0) {
            // 首次同步：加载最近 N 条
            await fetchPosts(serverUrl, channelId, 0, messagesPerChannel, false);
        } else {
            // 增量同步：只加载 since 之后的新消息
            await fetchPostsSince(serverUrl, channelId, since, false);
        }

    } catch (error) {
        // 不抛出错误，继续同步其他频道
    }
}

/**
 * 停止后台同步（可选，用于用户主动取消）
 */
export function stopBackgroundSync(): void {
    // TODO: 如果需要取消正在进行的同步，可以在这里实现
}
