// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {type ReactNode, useCallback, useMemo, useState} from 'react';
import {DeviceEventEmitter, Dimensions, type GestureResponderEvent, type LayoutChangeEvent, Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle} from 'react-native';
import tinyColor from 'tinycolor2';

import {updateDraftMessage} from '@actions/local/draft';
import CompassIcon from '@components/compass_icon';
import Files from '@components/files';
import FormattedText from '@components/formatted_text';
import JumboEmoji from '@components/jumbo_emoji';
import AiTag from '@components/tag/ai_tag';
import {Events, Screens} from '@constants';
import {PostTypes} from '@constants/post';
import {PROFILE_PICTURE_SIZE} from '@constants/view';
import {THREAD} from '@constants/screens';
import {useServerUrl} from '@context/server';
import StatusUpdatePost from '@playbooks/components/status_update_post';
import {PLAYBOOKS_UPDATE_STATUS_POST_TYPE} from '@playbooks/constants/plugin';
import {isEdited as postEdited, isPostFailed, isSystemMessage} from '@utils/post';
import {blendColors, makeStyleSheetFromTheme} from '@utils/theme';

import Acknowledgements from './acknowledgements';
import AddMembers from './add_members';
import Content from './content';
import Failed from './failed';
import Message from './message';
import QuotedPostPreview from './quoted_post_preview';
import Reactions from './reactions';

import type ChannelModel from '@typings/database/models/servers/channel';
import type PostModel from '@typings/database/models/servers/post';
import type UserModel from '@typings/database/models/servers/user';
import type {SearchPattern} from '@typings/global/markdown';
import type {AvailableScreens} from '@typings/screens/navigation';

/** 三角与气泡上沿留白，避免负 margin 参与异常拉伸；略对齐头像侧 */
const WECHAT_BUBBLE_TAIL_MARGIN_TOP = 6;

/** 气泡三角半高（borderTopWidth），与 bubbleTailLeft/Right 一致 */
const WECHAT_BUBBLE_TAIL_HALF_HEIGHT = 5;

/**
 * 仅头像行：气泡顶与头像顶对齐时，箭头垂直中心对准头像中心（微信私聊效果）
 */
const weChatBubbleTailMarginTopAvatarOnly = (PROFILE_PICTURE_SIZE / 2) - WECHAT_BUBBLE_TAIL_HALF_HEIGHT;

/** 微信气泡（含尾巴）相对屏宽上限（本人右栏另用 90% 约束整列） */
const WECHAT_BUBBLE_MAX_WIDTH_SCREEN_RATIO = 0.80;

const POST_RECALL_TIME_LIMIT_MS = 2 * 60 * 1000;

type BodyProps = {
    appsEnabled: boolean;
    channel?: ChannelModel;
    hasFiles: boolean;
    hasReactions: boolean;
    highlight: boolean;
    highlightReplyBar: boolean;
    isCRTEnabled?: boolean;
    isEphemeral: boolean;
    isFirstReply?: boolean;
    isJumboEmoji: boolean;
    isLastReply?: boolean;
    isOwnPost?: boolean;
    author?: UserModel;
    isPendingOrFailed: boolean;
    isPostAcknowledgementEnabled?: boolean;
    isPostAddChannelMember: boolean;
    location: AvailableScreens;
    post: PostModel;
    searchPatterns?: SearchPattern[];
    showAddReaction?: boolean;
    theme: Theme;
    weChatAvatarOnlyRow?: boolean;
    onLongPress?: (event?: GestureResponderEvent) => void;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => {
    return {
        ackAndReactionsContainer: {
            flex: 1,
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignContent: 'flex-start',
            marginTop: 12,
        },
        ackAndReactionsOwnWeChat: {
            flex: 0,
            alignSelf: 'flex-end',
            justifyContent: 'flex-end',
        },
        bubble: {
            borderRadius: 12,
            maxWidth: '85%',
            overflow: 'hidden',
            paddingHorizontal: 12,
            paddingVertical: 8,
        },

        /** 微信风格：小圆角 5px；visible 避免与主文测量舍入叠加后裁切最后一行（配合 messageBodyWeChat 底边距） */
        bubbleWeChat: {
            borderRadius: 5,
            overflow: 'visible',
        },

        /** 微信风格：气泡+尾巴容器；alignItems 避免子项在交叉轴被 stretch 拉高 */
        bubbleWithTailWrapper: {
            flexDirection: 'row',
            alignSelf: 'flex-start',
            alignItems: 'flex-start',
        },
        bubbleWithTailWrapperOwn: {
            alignSelf: 'flex-end',
            alignItems: 'flex-start',
        },

        /** 气泡三角尾巴：向左指（他人消息） */
        bubbleTailLeft: {
            width: 0,
            height: 0,
            borderTopWidth: 5,
            borderBottomWidth: 5,
            borderRightWidth: 6,
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            marginRight: -1,
            marginTop: WECHAT_BUBBLE_TAIL_MARGIN_TOP,
        },

        /** 气泡三角尾巴：向右指（本人消息），borderLeftColor 需动态传入 */
        bubbleTailRight: {
            width: 0,
            height: 0,
            borderLeftWidth: 6,
            borderTopWidth: 5,
            borderBottomWidth: 5,
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            marginLeft: -1,
            marginTop: WECHAT_BUBBLE_TAIL_MARGIN_TOP,
        },

        /** Own messages: width capped by bubbleWithTailWrapper maxWidth — WeChat-style. Right alignment uses bubbleWithTailWrapperOwn only. */
        bubbleOwnWeChat: {
            maxWidth: '100%',
        },

        /** Others' messages: inner bubble fills wrapper (wrapper limits screen width). */
        bubbleOthersWeChat: {
            maxWidth: '100%',
        },
        messageBody: {
            paddingVertical: 2,
            flex: 1,
        },

        /** WeChat: same body wrapper for own and others (others path was the stable baseline). */
        messageBodyWeChat: {
            flex: 0,
            alignSelf: 'stretch',
            paddingBottom: 4,
        },

        // 纯媒体消息（仅图片/视频）不需要气泡内边距，避免出现微信里没有的大面积填充色。
        messageBodyMediaOnlyWeChat: {
            paddingVertical: 0,
            paddingBottom: 0,
        },

        /** 纯媒体 + 本人：子项在加宽的 messageBody 内靠右，避免附件相对气泡左偏 */
        messageBodyMediaOnlyOwnWeChat: {
            alignItems: 'flex-end',
        },

        /** 本人 + 正文 + 附件：与纯媒体一致靠右，配合 Files alignAttachmentsEnd */
        messageBodyOwnWeChatAttachmentsEnd: {
            alignItems: 'flex-end',
        },
        messageContainer: {width: '100%'},
        replyBar: {
            backgroundColor: theme.centerChannelColor,
            opacity: 0.1,
            marginLeft: 1,
            marginRight: 7,
            width: 3,
            flexBasis: 3,
        },
        replyBarFirst: {paddingTop: 10},
        replyBarLast: {paddingBottom: 10},
        replyMention: {
            backgroundColor: theme.mentionHighlightBg,
            opacity: 1,
        },
        message: {
            color: theme.centerChannelColor,
            fontSize: 15,
            lineHeight: 20,
        },
        messageContainerWithReplyBar: {
            flexDirection: 'row',
        },
        messageContainerFullWidth: {
            width: '100%',
        },
        messageRowOwnWeChat: {
            alignSelf: 'flex-end',
            maxWidth: '100%',
        },
    };
});

const useWeChatStyle = (location: AvailableScreens) =>
    location === Screens.CHANNEL || location === Screens.PERMALINK;

const Body = ({
    appsEnabled, channel, hasFiles, hasReactions, highlight, highlightReplyBar,
    isCRTEnabled, isEphemeral, isFirstReply, isJumboEmoji, isLastReply, isOwnPost, author, isPendingOrFailed, isPostAcknowledgementEnabled, isPostAddChannelMember,
    location, post, searchPatterns, showAddReaction, theme, weChatAvatarOnlyRow, onLongPress,
}: BodyProps) => {
    const style = getStyleSheet(theme);
    const isSystem = isSystemMessage(post);
    const isEdited = !isSystem && postEdited(post);  // 系统消息不显示"已编辑"标记
    const isFailed = isPostFailed(post);
    const [layoutWidth, setLayoutWidth] = useState(0);
    const hasBeenDeleted = Boolean(post.deleteAt);
    const serverUrl = useServerUrl();
    let body;
    let message;

    /**
     * 处理重新编辑按钮点击
     * 将撤回的消息内容重新填充到输入框
     */
    const handleReedit = useCallback(async () => {
        const draftRootId = post.rootId || '';
        const textMessage = post.messageSource || post.message;

        if (draftRootId) {
            DeviceEventEmitter.emit(Events.POST_DRAFT_SET_REPLY_ROOT, {channelId: post.channelId, rootId: draftRootId});
        } else {
            DeviceEventEmitter.emit(Events.POST_DRAFT_CLEAR_REPLY_ROOT);
        }

        await updateDraftMessage(serverUrl, post.channelId, draftRootId, textMessage);

        DeviceEventEmitter.emit(Events.POST_DRAFT_FOCUS, {location: Screens.CHANNEL, channelId: post.channelId});
    }, [post.channelId, post.messageSource, post.rootId, post, serverUrl]);

    const nBindings = Array.isArray(post.props?.app_bindings) ? post.props?.app_bindings.length : 0;
    const nAttachments = Array.isArray(post.props?.attachments) ? post.props?.attachments.length : 0;

    const isReplyPost = Boolean(post.rootId && (!isEphemeral || !hasBeenDeleted) && location !== THREAD);
    const hasContent = Boolean((post.metadata?.embeds?.length || (appsEnabled && nBindings)) || nAttachments);

    const replyBarStyle = useMemo<StyleProp<ViewStyle>|undefined>(() => {
        if (!isReplyPost || (isCRTEnabled && location === Screens.PERMALINK)) {
            return undefined;
        }

        const barStyle: StyleProp<ViewStyle> = [style.replyBar];

        if (isFirstReply) {
            barStyle.push(style.replyBarFirst);
        }

        if (isLastReply) {
            barStyle.push(style.replyBarLast);
        }

        if (highlightReplyBar) {
            barStyle.push(style.replyMention);
        }

        return barStyle;
    }, [highlightReplyBar, isCRTEnabled, isFirstReply, isLastReply, isReplyPost, location, style]);

    const onLayout = useCallback((e: LayoutChangeEvent) => {
        setLayoutWidth(e.nativeEvent.layout.width);
    }, []);

    const weChatStyleActive = useWeChatStyle(location);
    const weChatBubbleTailMarginTop = weChatAvatarOnlyRow ?
        weChatBubbleTailMarginTopAvatarOnly :
        WECHAT_BUBBLE_TAIL_MARGIN_TOP;
    const weChatBubbleMaxWidth = useMemo(
        () => Math.floor(Dimensions.get('window').width * WECHAT_BUBBLE_MAX_WIDTH_SCREEN_RATIO),
        [],
    );
    const weChatContentMaxWidth = useMemo(() => {
        return Math.floor(weChatBubbleMaxWidth - 24);
    }, [weChatBubbleMaxWidth]);
    const isSmartNotebookChannel = channel?.name?.startsWith('sn_') === true;

    const chatBubbleSurface = useMemo(() => {
        if (!weChatStyleActive) {
            return null;
        }
        const isLightTheme = tinyColor(theme.centerChannelBg).isLight();

        // 主题自适应：弱化高饱和块状色，让气泡与主界面更融合（深色主题尤为明显）。
        const ownBg = isLightTheme ?
            blendColors(theme.centerChannelBg, theme.buttonBg, 0.38, true) :
            blendColors(theme.centerChannelBg, theme.buttonBg, 0.3, true);
        const othersBg = isLightTheme ?
            blendColors(theme.centerChannelBg, '#FFFFFF', 0.72, true) :
            blendColors(theme.centerChannelBg, '#FFFFFF', 0.1, true);
        const border = isLightTheme ?
            blendColors(othersBg, theme.centerChannelColor, 0.16, true) :
            blendColors(othersBg, '#FFFFFF', 0.14, true);
        const ownText = tinyColor(ownBg).isDark() ? '#FFFFFF' : theme.centerChannelColor;

        return {
            ownBg,
            othersBg,
            border,
            ownText,
        };
    }, [theme, weChatStyleActive]);

    // Strip !{file:ID} markers inserted by the webapp rich text editor.
    // The <Files> component renders attachments via post.file_ids; the raw
    // marker text should never appear in the chat bubble.
    const FILE_MARKER_RE = /!\{file:[a-z0-9_-]+\}\s*/g;
    let displayMessage = (post.message || post.messageSource).replace(FILE_MARKER_RE, '').trim();

    // Strip video platform URLs that are rendered as VideoLink cards
    // This prevents showing the raw URL in the message text when a card is displayed
    const embeds = post.metadata?.embeds;
    if (embeds && embeds.length > 0) {
        const embedUrl = embeds[0]?.url;
        if (embedUrl && embeds[0]?.type === 'opengraph') {
            // Check if it's a video platform link
            const videoPlatformPattern = /(?:kuaishou\.com|douyin\.com|iesdouyin\.com|bilibili\.com|b23\.tv|youtube\.com|youtu\.be)/i;
            if (videoPlatformPattern.test(embedUrl)) {
                // Remove the URL from the message text
                // Handle both plain URL and markdown link formats
                const escapedUrl = embedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const urlPatterns = [
                    new RegExp(`\\[([^\\]]*)\\]\\(${escapedUrl}\\)\\s*`, 'g'),  // Markdown link [text](url)
                    new RegExp(`${escapedUrl}\\s*`, 'g'),  // Plain URL
                ];
                for (const pattern of urlPatterns) {
                    displayMessage = displayMessage.replace(pattern, '').trim();
                }
            }
        }
    }

    // Strip @bot mention prefix in bot GM channels (aligned with webapp post_message_view.tsx).
    // The server prepends @bot_username to messages in 2-member bot GM channels
    // so that bots can detect the mention. We hide this from the user.
    // 【文件消息修复】\s+ 改为 \s*：文件消息的正文是 "!{file:ID}"，上方的
    // FILE_MARKER_RE 已把标记连同尾随空白剥掉，剩 "@huaxian_bot" 结尾没有空格，
    // 旧正则 \s+ 匹配不到 → @bot 原样显示在文件上方。文字消息不受影响。
    if (channel?.type === 'G' && channel?.groupCategory?.startsWith('botgm_')) {
        displayMessage = displayMessage.replace(/^@\w+\s*/, '').trim();
    }
    const quotedPostId = post.props?.quoted_post_id;
    // AI 生成标识（微信风格）：DM 由 AI 助手页面的常驻声明统一标识（逐条
    // 徽章重复且盖章不全时显乱），仅群聊/频道的 bot 回复逐条显示
    const showAiTagOnBubble = weChatStyleActive && channel?.type !== 'D' && Boolean(post.props?.ai_generated) && !hasBeenDeleted;
    const hasTextMessage = Boolean(displayMessage.length || (isEdited && !hasFiles));
    const isMediaOnlyWeChat = weChatStyleActive && !hasBeenDeleted && hasFiles && !hasTextMessage && !hasContent;
    const isSystemPost = isSystemMessage(post);
    const showBubble = weChatStyleActive && !hasBeenDeleted && !isSystemPost;

    /** 微信附件宽度：与他人同一内容上限；本人带正文+附件由 Files 的 maxPortraitWidth 约束 */
    const filesPassLayoutWidth = useMemo(() => {
        if (!weChatStyleActive || !hasFiles) {
            return 0;
        }
        if (isOwnPost && hasTextMessage) {
            return 0;
        }
        return weChatContentMaxWidth;
    }, [weChatStyleActive, hasFiles, hasTextMessage, isOwnPost, weChatContentMaxWidth]);

    const filesMaxPortraitWidth = useMemo(() => {
        if (weChatStyleActive && hasFiles && isOwnPost && hasTextMessage) {
            return weChatContentMaxWidth;
        }
        return undefined;
    }, [weChatStyleActive, hasFiles, hasTextMessage, isOwnPost, weChatContentMaxWidth]);
    const bubbleStyle = useMemo(() => {
        if (!showBubble || !chatBubbleSurface) {
            return undefined;
        }
        const base = [style.bubble, style.bubbleWeChat];
        const borderShell = {
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: chatBubbleSurface.border,
        };
        if (isOwnPost) {
            // 智能笔记本频道：自己的消息不带背景色和边框，与 webapp 一致
            if (isSmartNotebookChannel) {
                return [...base, style.bubbleOwnWeChat, {
                    backgroundColor: 'transparent',
                    borderTopRightRadius: 0,
                }];
            }
            return [...base, style.bubbleOwnWeChat, {
                backgroundColor: chatBubbleSurface.ownBg,
                borderTopRightRadius: 0,
                ...borderShell,
            }];
        }
        return [...base, style.bubbleOthersWeChat, {
            backgroundColor: chatBubbleSurface.othersBg,
            borderTopLeftRadius: 0,
            ...borderShell,
        }];
    }, [showBubble, chatBubbleSurface, isOwnPost, isSmartNotebookChannel, style.bubble, style.bubbleOwnWeChat, style.bubbleOthersWeChat, style.bubbleWeChat]);

    if (hasBeenDeleted) {
        const isRecallInferred = post.deleteAt >= post.createAt && (post.deleteAt - post.createAt) <= POST_RECALL_TIME_LIMIT_MS;
        const within2MinFromCreateAt = (post.createAt + POST_RECALL_TIME_LIMIT_MS) > Date.now();
        const textMessage = post.messageSource || post.message;
        const canRecallEditPost = isOwnPost && isRecallInferred && within2MinFromCreateAt && Boolean(textMessage);

        if (isRecallInferred) {
            if (isOwnPost) {
                body = (
                    <View style={{flexDirection: 'row', alignItems: 'center'}}>
                        <FormattedText
                            style={style.message}
                            id='mobile.post_body.recalled_self'
                            defaultMessage='你撤回了一条消息'
                        />
                        {canRecallEditPost && (
                            <Pressable onPress={handleReedit}>
                                <Text style={[style.message, {color: theme.buttonBg, marginLeft: 8}]}>
                                    重新编辑
                                </Text>
                            </Pressable>
                        )}
                    </View>
                );
            } else {
                const rawUsername = author?.username || '';
                let username = '';
                if (rawUsername) {
                    username = rawUsername.startsWith('@') ? rawUsername : `@${rawUsername}`;
                }
                body = (
                    <FormattedText
                        style={style.message}
                        id='mobile.post_body.recalled_other'
                        defaultMessage='{username}撤回了一条消息'
                        values={{username}}
                    />
                );
            }
        } else {
            body = (
                <FormattedText
                    style={style.message}
                    id='post_body.deleted'
                    defaultMessage='(message deleted)'
                />
            );
        }
    } else if (post.type === PLAYBOOKS_UPDATE_STATUS_POST_TYPE && post.props != null) {
        message = (
            <StatusUpdatePost
                location={location}
                post={post}
                theme={theme}
            />
        );
    } else if (isPostAddChannelMember) {
        message = (
            <AddMembers
                location={location}
                post={post}
                theme={theme}
            />
        );
    } else if (isJumboEmoji) {
        const weChatOwnBubble = weChatStyleActive && isOwnPost;
        message = (
            <JumboEmoji
                baseTextStyle={weChatOwnBubble && chatBubbleSurface ? [style.message, {color: chatBubbleSurface.ownText}] : style.message}
                compactWeChat={weChatStyleActive}
                isEdited={isEdited}
                value={post.message}
            />
        );
    } else if (displayMessage.length || (isEdited && !hasFiles)) { // isEdited && !hasFiles: 纯文本帖子被编辑为空时显示"已编辑"，文件帖子不显示
        const weChatOwnBubble = weChatStyleActive && isOwnPost;
        message = (
            <Message
                baseTextStyle={weChatOwnBubble && chatBubbleSurface ? [style.message, {color: chatBubbleSurface.ownText}] : undefined}
                highlight={highlight}
                isEdited={isEdited}
                isPendingOrFailed={isPendingOrFailed}
                isReplyPost={isReplyPost}
                layoutWidth={weChatStyleActive ? weChatContentMaxWidth : layoutWidth}
                location={location}
                post={post}
                searchPatterns={searchPatterns}
                theme={theme}
                unboundedMarkdownHeight={weChatStyleActive}
                value={displayMessage}
            />
        );
    }

    const acknowledgementsVisible = isPostAcknowledgementEnabled && post.metadata?.priority?.requested_ack;
    const reactionsVisible = hasReactions && showAddReaction;

    // 文件部分：独立渲染在气泡外，不带背景色
    const filesSection = (hasFiles && !hasBeenDeleted && post.type !== PostTypes.CUSTOM_VOICE_ASR) ? (
        <Files
            failed={isFailed}
            alignAttachmentsEnd={weChatStyleActive && Boolean(isOwnPost)}
            layoutWidth={filesPassLayoutWidth > 0 ? filesPassLayoutWidth : undefined}
            maxPortraitWidth={filesMaxPortraitWidth}
            location={location}
            post={post}
            isReplyPost={isReplyPost}
            isMediaOnlyMessage={isMediaOnlyWeChat}
            shrinkWrapNonImage={weChatStyleActive}
            onLongPress={onLongPress}
        />
    ) : null;

    // 是否有文本内容（决定是否需要气泡）
    // WeChat 模式下引用预览在气泡外渲染，不计入气泡内容判断
    const hasTextOrContent = Boolean(message) || hasContent || (!weChatStyleActive && Boolean(quotedPostId));

    if (!hasBeenDeleted) {
        body = (
            <View
                style={[
                    style.messageBody,
                    weChatStyleActive && style.messageBodyWeChat,
                    isMediaOnlyWeChat && style.messageBodyMediaOnlyWeChat,
                    isMediaOnlyWeChat && isOwnPost && style.messageBodyMediaOnlyOwnWeChat,
                    weChatStyleActive && isOwnPost && hasFiles && !isMediaOnlyWeChat && style.messageBodyOwnWeChatAttachmentsEnd,
                ]}
            >
                {Boolean(quotedPostId) && !weChatStyleActive && (
                    <QuotedPostPreview
                        quotedPostId={quotedPostId}
                        channelId={post.channelId}
                        location={location}
                        isOwnPost={isOwnPost}
                    />
                )}
                {message}
                {post.message.includes('📋') && post.message.includes('咨询') && !isReplyPost && (
                    <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 8, padding: 8, backgroundColor: 'rgba(255, 152, 0, 0.08)', borderRadius: 6}}>
                        <CompassIcon name='information-outline' size={16} color='#f59e0b'/>
                        <Text style={{fontSize: 12, color: '#92400e', marginLeft: 6, flex: 1}}>
                            {'💡 请点击回复按钮回复消息，否则咨询者收不到您的回复'}
                        </Text>
                    </View>
                )}
                {hasContent &&
                <Content
                    isReplyPost={isReplyPost}
                    layoutWidth={weChatStyleActive ? weChatContentMaxWidth : layoutWidth}
                    location={location}
                    onLongPress={onLongPress}
                    post={post}
                    theme={theme}
                />
                }
                {/* 文件在气泡内渲染（非 weChat 风格时保持原行为） */}
                {!weChatStyleActive && filesSection}
                {(acknowledgementsVisible || reactionsVisible) && (
                    <View style={[style.ackAndReactionsContainer, weChatStyleActive && isOwnPost && style.ackAndReactionsOwnWeChat]}>
                        {acknowledgementsVisible && (
                            <Acknowledgements
                                hasReactions={hasReactions}
                                location={location}
                                post={post}
                                theme={theme}
                            />
                        )}
                        {reactionsVisible && (
                            <Reactions
                                location={location}
                                post={post}
                                theme={theme}
                            />
                        )}
                    </View>
                )}
            </View>
        );
    }

    // WeChat 风格：引用预览在气泡外（下方，无背景色）
    const quotedSection = (weChatStyleActive && quotedPostId && !hasBeenDeleted) ? (
        <View style={{alignSelf: isOwnPost ? 'flex-end' : 'flex-start', marginTop: 4, paddingHorizontal: 4}}>
            <QuotedPostPreview
                quotedPostId={quotedPostId}
                channelId={post.channelId}
                location={location}
                isOwnPost={isOwnPost}
                plain={true}
            />
        </View>
    ) : null;

    // WeChat 风格：有文件时，文本在气泡内，文件在气泡外（无背景色）
    const showFilesOutsideBubble = weChatStyleActive && filesSection && hasTextOrContent;
    // 纯文件消息（无文本）：不显示气泡
    const skipBubbleForMediaOnly = weChatStyleActive && filesSection && !hasTextOrContent;

    let bubbleSection: ReactNode;
    if (!bubbleStyle || skipBubbleForMediaOnly) {
        bubbleSection = (
            <>
                {body}
                {weChatStyleActive && filesSection}
                {quotedSection}
                {showAiTagOnBubble &&
                    <View style={{alignSelf: 'flex-start', marginTop: 2}}>
                        <AiTag size='xs' testID='post_body.ai.tag'/>
                    </View>
                }
            </>
        );
    } else if (weChatStyleActive && chatBubbleSurface) {
        bubbleSection = (
            <>
                <View
                    style={[
                        style.bubbleWithTailWrapper,
                        isOwnPost && style.bubbleWithTailWrapperOwn,
                        {maxWidth: weChatBubbleMaxWidth},
                    ]}
                >
                    {!isOwnPost && (
                        <View
                            style={[
                                style.bubbleTailLeft,
                                {borderRightColor: chatBubbleSurface.othersBg, marginTop: weChatBubbleTailMarginTop},
                            ]}
                        />
                    )}
                    <View style={bubbleStyle}>
                        {body}
                    </View>
                    {isOwnPost && !isSmartNotebookChannel && (
                        <View
                            style={[
                                style.bubbleTailRight,
                                {borderLeftColor: chatBubbleSurface.ownBg, marginTop: weChatBubbleTailMarginTop},
                            ]}
                        />
                    )}
                </View>
                {/* AI 生成标识：私聊昵称行隐藏，徽章显示在气泡下方 */}
                {showAiTagOnBubble &&
                    <View style={{alignSelf: 'flex-start', marginTop: 2}}>
                        <AiTag size='xs' testID='post_body.ai.tag'/>
                    </View>
                }
                {/* 文件渲染在气泡外，不带背景色 */}
                {showFilesOutsideBubble && filesSection}
                {/* 引用预览渲染在气泡外（下方），不带背景色 */}
                {quotedSection}
            </>
        );
    } else {
        bubbleSection = (
            <View style={bubbleStyle}>
                {body}
            </View>
        );
    }

    const bubbleContent = (
        <Pressable
            onLongPress={onLongPress}
            delayLongPress={200}
        >
            {bubbleSection}
        </Pressable>
    );

    const content = (
        <>
            <View style={replyBarStyle}/>
            {bubbleContent}
            {isFailed &&
            <Failed
                post={post}
                theme={theme}
            />
            }
        </>
    );

    return (
        <View
            style={[
                style.messageContainerWithReplyBar,
                weChatStyleActive && isOwnPost ? style.messageRowOwnWeChat : style.messageContainerFullWidth,
            ]}
            onLayout={onLayout}
        >
            {content}
        </View>
    );
};

export default Body;
