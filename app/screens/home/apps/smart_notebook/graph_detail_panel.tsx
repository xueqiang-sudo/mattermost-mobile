// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 实体详情面板（对齐 webapp smart_notebook_graph 的 detail panel）：
// 单击图谱节点弹出：实体名 + summary + 聚集跳转按钮 + 关闭；
// 非中心实体显示「双击跳转到该实体」提示（双击=整图替换为该实体的一跳邻居）。

import React from 'react';
import {useIntl} from 'react-intl';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import type {GraphEntity} from './smart_notebook_api';

type Props = {
    entity: GraphEntity;
    isCenter: boolean;
    onActivate: () => void;
    onClose: () => void;
};

const GraphDetailPanel = ({entity, isCenter, onActivate, onClose}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const style = getStyleSheet(theme);

    return (
        <View style={style.panel}>
            <View style={style.headerRow}>
                <Text
                    style={style.name}
                    numberOfLines={1}
                >
                    {entity.name}
                </Text>
                <View style={style.actions}>
                    {!isCenter && (
                        <TouchableOpacity
                            style={style.focusBtn}
                            onPress={onActivate}
                        >
                            <Text style={style.focusBtnText}>
                                {intl.formatMessage({id: 'smart_notebook.graph_focus', defaultMessage: '聚焦'})}
                            </Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        onPress={onClose}
                        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                    >
                        <CompassIcon
                            name='close'
                            size={18}
                            color={changeOpacity(theme.centerChannelColor, 0.56)}
                        />
                    </TouchableOpacity>
                </View>
            </View>
            {entity.summary ? (
                <Text style={style.summary}>
                    {entity.summary}
                </Text>
            ) : null}
            {!isCenter && (
                <Text style={style.hint}>
                    {intl.formatMessage({id: 'smart_notebook.graph.double_tap_hint', defaultMessage: '双击跳转到该实体'})}
                </Text>
            )}
        </View>
    );
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    panel: {
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 8,
        borderRadius: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.12),
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    name: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flex: 1,
        marginRight: 8,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    focusBtn: {
        borderRadius: 8,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.buttonBg, 0.4),
        paddingHorizontal: 10,
        paddingVertical: 4,
    },
    focusBtnText: {
        ...typography('Body', 75),
        color: theme.buttonBg,
    },
    summary: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        marginTop: 6,
    },
    hint: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 6,
    },
}));

export default GraphDetailPanel;
