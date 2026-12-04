// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 通用纵向滚动（跑马灯）列表：条目每隔 interval 滚动一行，循环播放。
// 条目数不超过可见行数时不滚动。

import React, {useCallback, useEffect, useRef} from 'react';
import {Animated, Text, TouchableOpacity, View} from 'react-native';

import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

type MarqueeItem = {
    key: string;
    text: string;
    subText?: string;
    onPress?: () => void;
};

type Props = {
    items: MarqueeItem[];
    theme: Theme;
    rowHeight?: number;
    visibleRows?: number;
    interval?: number;

    /** 无数据时显示的占位文案 */
    emptyText?: string;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 12,
        overflow: 'hidden',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
    },
    rowText: {
        flex: 1,
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.9),
    },
    rowSub: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.55),
        marginLeft: 8,
    },
    empty: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        paddingVertical: 12,
        paddingHorizontal: 12,
        textAlign: 'center',
    },
}));

const MarqueeList = ({
    items,
    theme,
    rowHeight = 40,
    visibleRows = 2,
    interval = 3000,
    emptyText = '暂无数据',
}: Props) => {
    const styles = getStyleSheet(theme);
    const offset = useRef(new Animated.Value(0)).current;
    const indexRef = useRef(0);

    const scrollable = items.length > visibleRows;

    const step = useCallback(() => {
        const next = indexRef.current + 1;
        Animated.timing(offset, {
            toValue: -next * rowHeight,
            duration: 400,

            // JS driver：native driver 在重渲染时可能重置 transform（见抽屉动画的教训）
            useNativeDriver: false,
        }).start(() => {
            // 内容复制了一份，滚过末尾后瞬间归零，视觉无缝衔接
            if (next >= items.length) {
                offset.setValue(0);
                indexRef.current = 0;
            } else {
                indexRef.current = next;
            }
        });
    }, [offset, rowHeight, items.length]);

    useEffect(() => {
        // 数据更新时从头开始播放
        offset.setValue(0);
        indexRef.current = 0;
        if (!scrollable) {
            return undefined;
        }

        const timer = setInterval(step, interval);
        return () => clearInterval(timer);
    }, [scrollable, items, offset, rowHeight, interval, step]);

    if (!items.length) {
        return (
            <View style={styles.container}>
                <Text style={styles.empty}>{emptyText}</Text>
            </View>
        );
    }

    const renderRow = (item: MarqueeItem) => (
        <TouchableOpacity
            key={item.key}
            style={[styles.row, {height: rowHeight}]}
            onPress={item.onPress}
            disabled={!item.onPress}
            activeOpacity={0.7}
        >
            <Text
                style={styles.rowText}
                numberOfLines={1}
            >{item.text}</Text>
            {item.subText ? (
                <Text
                    style={styles.rowSub}
                    numberOfLines={1}
                >
                    {item.subText}
                </Text>
            ) : null}
        </TouchableOpacity>
    );

    if (!scrollable) {
        return (
            <View style={styles.container}>
                {items.slice(0, visibleRows).map(renderRow)}
            </View>
        );
    }

    return (
        <View style={[styles.container, {height: rowHeight * visibleRows}]}>
            <Animated.View style={{transform: [{translateY: offset}]}}>
                {items.concat(items).map(renderRow)}
            </Animated.View>
        </View>
    );
};

export default MarqueeList;
