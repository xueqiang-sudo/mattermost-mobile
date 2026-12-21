// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// bot_chat_banner.tsx — AI 助手 DM 能力说明横幅（群公告样式）。
//
// 固定渲染在 header 下方（不随消息流滚动）：灰底圆角、标题「我能做什么」，
// 默认展开 4-5 行说明，点标题折叠成一行。内容按身份区分（ERP / 非ERP），
// 纯静态文案（i18n），无卡片无按钮。供应商查询引导由输入框上方的
// 供应商胶囊条承担（选中即自动发查询消息，见 bot_chat_screen）。

import React, {useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {Text, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        marginHorizontal: 12,
        marginTop: 8,
        borderRadius: 10,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
        overflow: 'hidden',
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    titleIcon: {
        marginRight: 6,
    },
    title: {
        flex: 1,
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    body: {
        paddingHorizontal: 14,
        paddingBottom: 10,
    },
    line: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        lineHeight: 20,
        marginBottom: 2,
    },
}));

type Props = {
    isErp: boolean;
};

/** 群公告式能力说明横幅（可折叠） */
export const BotChatBanner = ({isErp}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyles(theme);
    const [expanded, setExpanded] = useState(true);

    const lines = useMemo(() => {
        const fm = (id: string, defaultMessage: string) =>
            intl.formatMessage({id: `bot_chat.banner.${id}`, defaultMessage});
        if (isErp) {
            // ERP 用户：纯查询能力（依据 mcp-erpnext 查询接口，只查不写）
            return [
                fm('erp.l1', '价格：颜色编号+规格报价（003雪花白 中弹多少钱）'),
                fm('erp.l2', '经营：销售额、毛利、应收应付、逾期发票、现金流、损益'),
                fm('erp.l3', '分析：营收趋势、账龄分布、热销排行、待发货'),
                fm('erp.l4', '库存：批次库存与可用量（0009 还剩多少）'),
                fm('erp.l5', '找料：按规格颜色匹配（帮我找 75D高弹米白）'),
                fm('erp.l6', '销售/采购：订单、发票、报价单、送货单、采购单、供应商'),
                fm('erp.l7', '客户：档案、下单数、欠款风险'),
                fm('erp.l8', '项目：项目与任务进展'),
                fm('erp.l9', '人事：考勤、请假、薪资'),
                fm('erp.l10', '提醒：明天9点提醒我开会'),
            ];
        }
        // 非ERP用户：写入走对话录入（mm_* 块 → 插件入库），查询走 mcp-collab
        return [
            fm('collab.l1', '记账：说一句就入库——客户、供应商、产品、打样、订单、流水账'),
            fm('collab.l2', '查台账：我的客户、供应商、产品、打样、订单列表'),
            fm('collab.l3', '流水统计：这个月支出、收入、净额'),
            fm('collab.l4', '查供应商：点下方选一家，我直接报订单和项目进度'),
            fm('collab.l5', '提醒：明天9点提醒我开会'),
        ];
    }, [isErp, intl]);

    const title = intl.formatMessage({id: 'bot_chat.banner.title', defaultMessage: '我能做什么'});

    return (
        <TouchableOpacity
            style={styles.container}
            activeOpacity={0.8}
            onPress={() => setExpanded((v) => !v)}
        >
            <View style={styles.titleRow}>
                <CompassIcon
                    name='robot-happy-outline'
                    size={18}
                    color={changeOpacity(theme.centerChannelColor, 0.8)}
                    style={styles.titleIcon}
                />
                <Text style={styles.title}>{title}</Text>
                <CompassIcon
                    name={expanded ? 'chevron-up' : 'chevron-right'}
                    size={18}
                    color={changeOpacity(theme.centerChannelColor, 0.4)}
                />
            </View>
            {expanded && (
                <View style={styles.body}>
                    {lines.map((l) => (
                        <Text
                            key={l}
                            style={styles.line}
                        >
                            {l}
                        </Text>
                    ))}
                </View>
            )}
        </TouchableOpacity>
    );
};
