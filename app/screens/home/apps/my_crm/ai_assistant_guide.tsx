// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// AI 助手引导组件（日程页同款三件套，各 my_crm 列表页共用）：
//   AiHintCard   提示卡：💡 文案指向右上角机器人，整卡可点进 AI 助手
//   AiEmptyState 空态：大号可点机器人 + 引导文案 + 「与 AI 助手聊天」按钮
// 样式集中在此，避免各页复制产生漂移。

import React from 'react';
import {useIntl} from 'react-intl';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    hintCard: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginHorizontal: 16,
        marginTop: 12,
        padding: 12,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.08),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.16),
    },
    hintIcon: {
        marginRight: 8,
        marginTop: 2,
    },
    hintText: {
        flex: 1,
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        lineHeight: 19,
    },

    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyIconTouch: {
        padding: 8,
    },
    emptyIcon: {
        marginBottom: 16,
    },
    emptyText: {
        ...typography('Body', 200, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        textAlign: 'center',
        paddingHorizontal: 32,
    },
    aiButton: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 16,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 18,
        backgroundColor: theme.buttonBg,
    },
    aiButtonText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonColor,
        marginLeft: 6,
    },
}));

type HintCardProps = {

    /** 提示文案 id/defaultMessage（内容为「点击右上角 🤖 机器人…」式引导） */
    messageId: string;
    defaultMessage: string;
    onPress: () => void;
};

export function AiHintCard({messageId, defaultMessage, onPress}: HintCardProps) {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyles(theme);

    return (
        <TouchableOpacity
            style={styles.hintCard}
            onPress={onPress}
            activeOpacity={0.7}
            testID='ai_guide.hint_card'
        >
            <CompassIcon
                name='lightbulb-outline'
                size={18}
                color={theme.buttonBg}
                style={styles.hintIcon}
            />
            <Text style={styles.hintText}>
                {intl.formatMessage({id: messageId, defaultMessage})}
            </Text>
        </TouchableOpacity>
    );
}

type EmptyStateProps = {

    /** 空态引导文案（「暂无××，请点击右上角机器人添加××」） */
    messageId: string;
    defaultMessage: string;

    /** 文案插值（如 {type: '客户'}） */
    values?: Record<string, string>;
    onPress: () => void;
    testID?: string;
};

export function AiEmptyState({messageId, defaultMessage, values, onPress, testID}: EmptyStateProps) {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyles(theme);

    return (
        <View style={styles.emptyContainer}>
            <TouchableOpacity
                style={styles.emptyIconTouch}
                onPress={onPress}
                activeOpacity={0.7}
                testID={testID ? `${testID}.robot` : 'ai_guide.empty_robot'}
            >
                <CompassIcon
                    name='robot-happy'
                    size={64}
                    color={theme.buttonBg}
                    style={styles.emptyIcon}
                />
            </TouchableOpacity>
            <Text style={styles.emptyText}>
                {intl.formatMessage({id: messageId, defaultMessage}, values)}
            </Text>
            <TouchableOpacity
                style={styles.aiButton}
                onPress={onPress}
                activeOpacity={0.7}
            >
                <CompassIcon
                    name='robot-happy'
                    size={20}
                    color={theme.buttonColor}
                />
                <Text style={styles.aiButtonText}>
                    {intl.formatMessage({id: 'schedules.chat_with_ai', defaultMessage: '与 AI 助手聊天'})}
                </Text>
            </TouchableOpacity>
        </View>
    );
}
