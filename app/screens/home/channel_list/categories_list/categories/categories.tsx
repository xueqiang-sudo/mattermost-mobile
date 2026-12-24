// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {DeviceEventEmitter, StyleSheet, View} from 'react-native';

import {switchToChannelById} from '@actions/remote/channel';
import Loading from '@components/loading';
import {Events, Screens} from '@constants';
import {CHANNEL} from '@constants/screens';
import {useServerUrl} from '@context/server';
import {useIsTablet} from '@hooks/device';
import {useTeamSwitch} from '@hooks/team_switch';
import NetworkManager from '@managers/network_manager';
import PerformanceMetricsManager from '@managers/performance_metrics_manager';
import {fetchMyChannelsForTeam} from '@actions/remote/channel';
import {fetchCategories} from '@actions/remote/category';
import {fetchProfilesInGroupChannels} from '@actions/remote/user';
import {addChannelToDefaultCategory} from '@actions/local/category';
import {getChannelById, getHomeCardBotUsernameOfChannel} from '@queries/servers/channel';
import DatabaseManager from '@database/manager';
import {goToScreen} from '@screens/navigation';
import {HOME_CARD_BOT_CHAT} from '@utils/home_card_bots';

import CollapsibleChannelList from './collapsible_channel_list';
import LoadCategoriesError from './error';
import UnreadCategories from './unreads';

import type CategoryModel from '@typings/database/models/servers/category';
import type ChannelModel from '@typings/database/models/servers/channel';

type Props = {
    categories: CategoryModel[];
    currentTeamId: string;
    currentUserId: string;
    onlyUnreads: boolean;
    unreadsOnTop: boolean;
}

const styles = StyleSheet.create({
    mainList: {
        flex: 1,
        backgroundColor: '#F5F5F5',
    },
    loadingView: {
        alignItems: 'center',
        justifyContent: 'center',
        flex: 1,
    },
});

const Categories = ({
    categories,
    currentTeamId,
    currentUserId,
    onlyUnreads,
    unreadsOnTop,
}: Props) => {
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const isTablet = useIsTablet();
    const switchingTeam = useTeamSwitch();
    const teamId = categories[0]?.teamId;
    const showOnlyUnreadsCategory = onlyUnreads && !unreadsOnTop;

    // Split into built-in categories (all non-custom) and custom categories
    const {builtInCategories, customCategories} = useMemo(() => {
        const builtIn: CategoryModel[] = [];
        const custom: CategoryModel[] = [];

        for (const cat of categories) {
            if (cat.type === 'custom') {
                custom.push(cat);
            } else {
                builtIn.push(cat);
            }
        }
        custom.sort((a, b) => a.sortOrder - b.sortOrder);

        return {builtInCategories: builtIn, customCategories: custom};
    }, [categories]);

    const [initiaLoad, setInitialLoad] = useState(!categories.length);

    const onChannelSwitch = useCallback(async (c: Channel | ChannelModel) => {
        // 首页卡片 bot 会话（AI助手）→ 打开与首页卡片一致的 bot 聊天页。
        // G 型两人群组与 D 型全局 DM 都识别；D 型必须传 direct=true，
        // 否则 bot_chat 会走 makeBotGroupChannel 分支另建一条 GM
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const botUsername = await getHomeCardBotUsernameOfChannel(database, c.id);
        if (botUsername) {
            const cfg = HOME_CARD_BOT_CHAT[botUsername];
            const title = intl.formatMessage({id: cfg.labelId, defaultMessage: cfg.defaultMessage});
            goToScreen(
                Screens.WORKSPACE_BOT_CHAT,
                title,
                {botUsername, title, direct: c.type === 'D'},
                {topBar: {visible: false}},
            );
            return;
        }

        DeviceEventEmitter.emit(Events.ACTIVE_SCREEN, CHANNEL);
        PerformanceMetricsManager.startMetric('mobile_channel_switch');
        // Pass currentTeamId explicitly to prevent switchToChannel from using
        // channel.teamId which may differ for cross-team channels.
        switchToChannelById(serverUrl, c.id, currentTeamId);
    }, [serverUrl, currentTeamId, intl]);

    useEffect(() => {
        const t = setTimeout(() => {
            setInitialLoad(false);
        }, 0);

        return () => clearTimeout(t);
    }, []);

    useEffect(() => {
        if (switchingTeam) {
            return;
        }

        PerformanceMetricsManager.endMetric('mobile_team_switch', serverUrl);
    }, [switchingTeam]);

    // 对齐 webapp：团队切换时自动绑定智能笔记本频道
    const ensuredTeamsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!currentTeamId || !currentUserId || switchingTeam) {
            return;
        }

        if (ensuredTeamsRef.current.has(currentTeamId)) {
            return;
        }
        ensuredTeamsRef.current.add(currentTeamId);

        const ensureSmartNotebookTeam = async () => {
            try {
                const client = NetworkManager.getClient(serverUrl);
                const result: any = await client.doFetch('/api/v4/channels/ensure_smart_notebook_team', {
                    method: 'post',
                    body: {team_id: currentTeamId},
                });

                // 1. 先同步服务端的频道和分类数据（必须在本地 upsert 之前）
                // 因为后续的 addChannelToDefaultCategory 是纯本地操作，
                // 如果之后再 fetchCategories，prune 逻辑会删掉我们刚加的 category_channel
                const [channelResult] = await Promise.all([
                    fetchMyChannelsForTeam(serverUrl, currentTeamId),
                    fetchCategories(serverUrl, currentTeamId),
                ]);

                // 拉取 GM 频道全量成员写入 ChannelMembership 表
                if (channelResult?.channels) {
                    const gms = channelResult.channels.filter(
                        (c: {type: string}) => c.type === 'G',
                    );
                    if (gms.length > 0) {
                        fetchProfilesInGroupChannels(serverUrl, gms.map((c: {id: string}) => c.id), false).catch(() => {});
                    }
                }

                // 2. 智能笔记本频道是用户级别的，同一个 channel_id 跨多个团队共享。
                // 后端 ensure_smart_notebook_team 已经把它绑到用户所属的所有 team（channelteams 表），
                // 但 mobile 的 fetchMyChannelsForTeam 走标准 API（GET /users/me/teams/{teamId}/channels）
                // 只返回 channel.team_id == teamId 的频道，不包含 channelteams 关联的跨团队频道。
                // 所以必须显式 upsert 本地 Channel 和 ChannelTeam 记录。
                if (result?.channel_id && result?.channel) {
                    try {
                        const {operator, database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

                        // 2.1 Upsert 本地 Channel 记录：把 team_id 写成当前 team，让标准 scope SQL 命中
                        const channelForCurrentTeam = {...result.channel, team_id: currentTeamId};
                        const channelModels = await operator.handleChannel({
                            channels: [channelForCurrentTeam],
                            prepareRecordsOnly: true,
                        }) || [];

                        // 2.2 Upsert 本地 ChannelTeam 关联（后端返回所有已绑定的 team_ids）
                        const teamIds: string[] = Array.isArray(result.team_ids) ? result.team_ids : [];
                        const ctPayload = teamIds.map((tid: string) => ({
                            id: `${result.channel_id}-${tid}`,
                            channel_id: result.channel_id,
                            team_id: tid,
                        }));

                        const ctModels = ctPayload.length
                            ? (await operator.handleChannelTeam({
                                channelTeams: ctPayload,
                                prepareRecordsOnly: true,
                            }) || [])
                            : [];

                        if (channelModels.length || ctModels.length) {
                            await operator.batchRecords(
                                [...channelModels, ...ctModels],
                                'ensureSmartNotebookTeamUpsert',
                            );
                        }

                        // 2.3 加到当前团队的默认分类（内部群）
                        // 注意：这必须在 fetchCategories 之后，否则 prune 逻辑会删掉刚加的 category_channel
                        const localChannel = await getChannelById(database, result.channel_id);

                        if (localChannel) {
                            await addChannelToDefaultCategory(serverUrl, localChannel, false, currentTeamId);
                        }
                    } catch (error) {
                        // Silent error handling
                    }
                }
            } catch (error) {
                // Silent error handling
            }
        };

        ensureSmartNotebookTeam();
    }, [currentTeamId, currentUserId, switchingTeam, serverUrl]);

    if (!categories.length) {
        return <LoadCategoriesError/>;
    }

    return (
        <>
            {!switchingTeam && !initiaLoad && showOnlyUnreadsCategory &&
            <View key={teamId || 'no-team'} style={styles.mainList}>
                <UnreadCategories
                    currentTeamId={teamId}
                    isTablet={isTablet}
                    onChannelSwitch={onChannelSwitch}
                    onlyUnreads={showOnlyUnreadsCategory}
                />
            </View>
            }
            {!switchingTeam && !initiaLoad && !showOnlyUnreadsCategory && (
                <CollapsibleChannelList
                    key={teamId || 'no-team'}
                    builtInCategories={builtInCategories}
                    customCategories={customCategories}
                    currentUserId={currentUserId}
                    currentTeamId={currentTeamId}
                    locale={intl.locale}
                    isTablet={isTablet}
                    onChannelSwitch={onChannelSwitch}
                />
            )}
            {(switchingTeam || initiaLoad) && (
                <View style={styles.loadingView}>
                    <Loading
                        size='large'
                        themeColor='sidebarText'
                        testID='categories.loading'
                    />
                </View>
            )}
        </>
    );
};

export default Categories;
