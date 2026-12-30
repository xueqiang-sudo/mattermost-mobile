// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef, useState, type ReactElement} from 'react';
import {type StyleProp, StyleSheet, type ViewStyle, DeviceEventEmitter} from 'react-native';
import {type Edge, SafeAreaView} from 'react-native-safe-area-context';

import {markChannelAsRead, unsetActiveChannelOnServer} from '@actions/remote/channel';
import {fetchPosts, fetchPostsBefore} from '@actions/remote/post';
import {PER_PAGE_DEFAULT} from '@client/rest/constants';
// import BatchUndoMenu from '@components/post_draft/batch_undo_menu';
import PostList from '@components/post_list';
import {Events, Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useAppState, useIsTablet} from '@hooks/device';
import useDidUpdate from '@hooks/did_update';
import {useDebounce} from '@hooks/utils';
import {deleteBatchPosts, deletePostFromBatch, removePostFromBatch, storeBatchForUndo} from '@utils/batch_posts';
import EphemeralStore from '@store/ephemeral_store';

import Intro from './intro';

import type PostModel from '@typings/database/models/servers/post';
import type {AnimatedStyle} from 'react-native-reanimated';

type Props = {
    channelId: string;
    contentContainerStyle?: StyleProp<AnimatedStyle<ViewStyle>>;
    isCRTEnabled: boolean;
    lastViewedAt: number;
    nativeID: string;
    posts: PostModel[];
    shouldShowJoinLeaveMessages: boolean;
    unreadCount: number;
    /** Smart notebook: filter posts by notebook_note_id */
    selectedNoteId?: string | null;
    isNewNote?: boolean;
    /** Hide welcome posts (e.g. from bot initial messages) */
    hideWelcomePosts?: boolean;

    /** 智能笔记日视图：日期区间边界（由增强包装层消费做区间查询，组件透传） */
    dayFrom?: number;
    dayDate?: string;
    dayTo?: number;

    /** 日视图模式：禁用「加载更早」（历史日期区间外不加载） */
    loadMoreDisabled?: boolean;

    /** 额外列表头（渲染在标准 Intro 之上、随消息滚动，如 AI 助手欢迎词） */
    headerContent?: ReactElement;
}

const edges: Edge[] = [];
const styles = StyleSheet.create({
    flex: {flex: 1},
    containerStyle: {paddingTop: 12},
});

const ChannelPostList = ({
    channelId, contentContainerStyle, isCRTEnabled,
    lastViewedAt, nativeID, posts, shouldShowJoinLeaveMessages, unreadCount,
    selectedNoteId, isNewNote, hideWelcomePosts, headerContent, loadMoreDisabled,
}: Props) => {
    const appState = useAppState();
    const isTablet = useIsTablet();
    const serverUrl = useServerUrl();
    const canLoadPostsBefore = useRef(true);
    const canLoadPost = useRef(true);
    const [fetchingPosts, setFetchingPosts] = useState(EphemeralStore.isLoadingMessagesForChannel(serverUrl, channelId));
    const oldPostsCount = useRef<number>(posts.length);

    // Batch undo state
    const [showUndoMenu, setShowUndoMenu] = useState(false);
    const [selectedPost, setSelectedPost] = useState<{postId: string; batchId: string; postIds: string[]} | null>(null);

    const onEndReached = useDebounce(useCallback(async () => {
        if (!fetchingPosts && canLoadPostsBefore.current && posts.length) {
            const lastPost = posts[posts.length - 1];
            const result = await fetchPostsBefore(serverUrl, channelId, lastPost?.id || '');
            canLoadPostsBefore.current = false;
            if (!('error' in result)) {
                canLoadPostsBefore.current = (result.posts?.length ?? 0) > 0;
            }
        }
    }, [fetchingPosts, serverUrl, channelId, posts]), 500);

    useDidUpdate(() => {
        setFetchingPosts(EphemeralStore.isLoadingMessagesForChannel(serverUrl, channelId));
    }, [serverUrl, channelId]);

    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(Events.LOADING_CHANNEL_POSTS, ({serverUrl: eventServerUrl, channelId: eventChannelId, value}) => {
            if (eventServerUrl === serverUrl && eventChannelId === channelId) {
                setFetchingPosts(value);
            }
        });

        return () => listener.remove();
    }, [serverUrl, channelId]);

    useEffect(() => {
        // If we have too few posts so the onEndReached may have been called while fetching
        // we call fetchPosts to make sure we have at least the latest page of posts
        // 日视图模式（loadMoreDisabled）：帖子由日视图按日期同步，不做首屏补拉
        if (!loadMoreDisabled && !fetchingPosts && canLoadPost.current && posts.length < PER_PAGE_DEFAULT) {
            // We do this just once
            canLoadPost.current = false;
            fetchPosts(serverUrl, channelId);
        }

        // We only want to run this when the number of posts changes or we stop fetching posts
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fetchingPosts, posts]);

    useDidUpdate(() => {
        if (oldPostsCount.current < posts.length && appState === 'active') {
            oldPostsCount.current = posts.length;
            markChannelAsRead(serverUrl, channelId, true);
        }
    }, [posts.length]);

    useDidUpdate(() => {
        if (appState === 'active') {
            markChannelAsRead(serverUrl, channelId, true);
        }
        if (appState !== 'active') {
            unsetActiveChannelOnServer(serverUrl);
        }
    }, [appState === 'active']);

    useEffect(() => {
        return () => {
            unsetActiveChannelOnServer(serverUrl);
        };

        // We only want to run this on unmount
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Listen for batch creation events and store them
    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(
            Events.POST_BATCH_CREATED,
            ({batchId, postIds, channelId: eventChannelId}) => {
                if (eventChannelId === channelId) {
                    storeBatchForUndo(batchId, postIds, channelId);
                }
            },
        );

        return () => listener.remove();
    }, [channelId]);

    // Listen for show batch undo menu event (triggered by long-press on batch post)
    useEffect(() => {
        const listener = DeviceEventEmitter.addListener(
            Events.SHOW_BATCH_UNDO_MENU,
            ({postId, batchId, postIds}) => {
                setSelectedPost({postId, batchId, postIds});
                setShowUndoMenu(true);
            },
        );

        return () => listener.remove();
    }, []);

    // Handler for long-press on batch post
    const handleLongPressBatchPost = useCallback((postId: string, batchId: string, postIds: string[]) => {
        setSelectedPost({postId, batchId, postIds});
        setShowUndoMenu(true);
    }, []);

    const handleUndoSingle = useCallback(async (postId: string) => {
        if (!selectedPost) {
            return;
        }

        const result = await deletePostFromBatch(serverUrl, postId);
        if (result.data) {
            removePostFromBatch(selectedPost.batchId, postId);
            setShowUndoMenu(false);
            setSelectedPost(null);
        }
    }, [selectedPost, serverUrl]);

    const handleUndoAll = useCallback(async () => {
        if (!selectedPost) {
            return;
        }

        const result = await deleteBatchPosts(serverUrl, selectedPost.batchId);
        if (result.data) {
            setShowUndoMenu(false);
            setSelectedPost(null);
        }
    }, [selectedPost, serverUrl]);

    const handleHideMenu = useCallback(() => {
        setShowUndoMenu(false);
        setSelectedPost(null);
    }, []);

    // Smart notebook: filter posts by selected note_id
    const filteredPosts = useMemo(() => {
        if (!selectedNoteId && !isNewNote) {
            return posts; // show all
        }
        return posts.filter((p: PostModel) => {
            const props = p.props;
            // Show welcome posts only if not hidden
            if (props?.welcome_post) {
                return !hideWelcomePosts;
            }
            if (selectedNoteId) {
                // Only show posts matching the selected note_id
                const noteId = (props?.notebook_note_id as string | undefined) || p.id;
                return noteId === selectedNoteId;
            }
            // isNewNote mode: hide all normal posts (show empty channel)
            return false;
        });
    }, [posts, selectedNoteId, isNewNote]);

    // 标准频道 Intro（当前为空实现）
    const intro = (<Intro channelId={channelId}/>);

    // 【倒序列表】PostList inverted=true：ListHeaderComponent 在视觉底部
    // （输入框上方），ListFooterComponent 才是视觉顶部。调用方的额外列表头
    // （如 AI 助手欢迎词）须走 footer 才能显示在消息顶部并随消息滚动
    const footerHeader = headerContent;

    const postList = (
        <PostList
            channelId={channelId}
            contentContainerStyle={[contentContainerStyle, !isCRTEnabled && styles.containerStyle]}
            isCRTEnabled={isCRTEnabled}
            footer={footerHeader}
            header={intro}
            lastViewedAt={lastViewedAt}
            location={Screens.CHANNEL}
            nativeID={nativeID}
            onEndReached={loadMoreDisabled ? undefined : onEndReached}
            posts={filteredPosts}
            shouldShowJoinLeaveMessages={shouldShowJoinLeaveMessages}
            showMoreMessages={true}
            showNewMessageLine={false}
            testID='channel.post_list'
            unreadCount={unreadCount}
        />
    );

    if (isTablet) {
        return (
            <>
                {postList}
            </>
        );
    }

    return (
        <SafeAreaView
            edges={edges}
            style={styles.flex}
        >
            {postList}
        </SafeAreaView>
    );
};

export default ChannelPostList;
