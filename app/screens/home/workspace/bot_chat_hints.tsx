// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// bot_chat_hints.tsx — AI 助手 DM 欢迎提示卡（小薇式全宽卡片行 + 底部胶囊）。
//
// 三种身份视图（身份判定与数据获取在 bot_chat_screen 完成）：
//   · ERP 用户        — 报价/KPI/库存/物料/客户问句卡 + 长尾胶囊（无生产相关）
//   · 非ERP+供应商     — 供应商问句卡（动态公司名，发送即选中胶囊）+ 六项台账卡
//   · 非ERP无供应商    — 六项台账卡
//
// 交互语义分叉：
//   · send    卡片（↗）— 点击直接发送（问句一步拿答案；供应商卡带
//     props.erp_context_team 并选中对应胶囊）
//   · prefill 卡片（✎）— 点击预填输入框（录入模板带占位字段，用户改完再发）
// 全部文案走 i18n（bot_chat.hint.*），opensquilla / 插件零参与。

import React, {useMemo} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {Text, TouchableOpacity, View} from 'react-native';

import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import type {SupplierInfo} from '../apps/api';

/** 一条提示条目 */
export type HintItem = {
    /** 发送（↗）或预填（✎）的完整文本 */
    text: string;
    mode: 'send' | 'prefill';
    /** 供应商卡：发送时带 props.erp_context_team 并选中对应胶囊 */
    teamId?: string;
};

export type HintSection = {
    /** 分节标题（空串 = 不显示） */
    title: string;
    cards: HintItem[];
};

export type HintChip = {
    /** 胶囊短标签 */
    label: string;
    item: HintItem;
};

export type HintConfig = {
    sections: HintSection[];
    chips: HintChip[];
};

/** 按身份构建提示配置（i18n 静态文案 + 供应商动态卡） */
export function buildHintConfig(args: {isErp: boolean; suppliers: SupplierInfo[]}, intl: IntlShape): HintConfig {
    const {isErp, suppliers} = args;
    const fm = (id: string, defaultMessage: string, values?: Record<string, string>) =>
        intl.formatMessage({id, defaultMessage}, values);

    if (isErp) {
        return {
            sections: [{
                title: '',
                cards: [
                    {text: fm('bot_chat.hint.erp.price1', '003雪花白 多少钱？'), mode: 'send'},
                    {text: fm('bot_chat.hint.erp.kpi1', '本月销售额和毛利是多少？'), mode: 'send'},
                    {text: fm('bot_chat.hint.erp.kpi2', '应收欠款多少？哪些发票逾期？'), mode: 'send'},
                    {text: fm('bot_chat.hint.erp.stock', '0009 的库存还剩多少？'), mode: 'send'},
                    {text: fm('bot_chat.hint.erp.material', '帮我找 75D高弹米白的物料'), mode: 'send'},
                    {text: fm('bot_chat.hint.erp.customer', '张三这个客户下了几单？有风险吗？'), mode: 'send'},
                ],
            }],
            chips: [
                {label: fm('bot_chat.hint.chip.aging', '账龄分析'), item: {text: fm('bot_chat.hint.erp.q.aging', '客户欠款的账龄分布是怎样的？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.hot', '热销产品'), item: {text: fm('bot_chat.hint.erp.q.hot', '哪些产品最好卖？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.delivery', '待发货'), item: {text: fm('bot_chat.hint.erp.q.delivery', '有哪些待发货的订单？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.cashflow', '现金流'), item: {text: fm('bot_chat.hint.erp.q.cashflow', '这个月现金流怎么样？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.purchase', '采购订单'), item: {text: fm('bot_chat.hint.erp.q.purchase', '最近的采购订单有哪些？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.attendance', '考勤请假'), item: {text: fm('bot_chat.hint.erp.q.attendance', '本月考勤情况怎么样？谁请假了？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.project', '项目进展'), item: {text: fm('bot_chat.hint.erp.q.project', '项目进展和任务完成情况怎么样？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.approvals', '待审批'), item: {text: fm('bot_chat.hint.erp.q.approvals', '我有哪些待审批的单子？'), mode: 'send'}},
                {label: fm('bot_chat.hint.chip.remind', '提醒我'), item: {text: fm('bot_chat.hint.q.remind', '明天早上9点提醒我开会'), mode: 'send'}},
            ],
        };
    }

    // ── 非ERP用户 ──
    const sections: HintSection[] = [];

    if (suppliers.length > 0) {
        const cards: HintItem[] = [];
        for (const s of suppliers.slice(0, 2)) {
            cards.push({
                text: fm('bot_chat.hint.sup.order', '{company}的订单到哪一步了？', {company: s.team_name}),
                mode: 'send',
                teamId: s.team_id,
            });
            if (s.project_count > 0) {
                cards.push({
                    text: fm('bot_chat.hint.sup.project', '{company}的项目进展怎么样？', {company: s.team_name}),
                    mode: 'send',
                    teamId: s.team_id,
                });
            }
        }
        sections.push({title: fm('bot_chat.hint.section.supplier', '我的供应商'), cards});
    }

    sections.push({
        title: fm('bot_chat.hint.section.ledger', '我的台账'),
        cards: [
            {text: fm('bot_chat.hint.customer.save', '保存客户信息，名称张三，电话13800000000'), mode: 'prefill'},
            {text: fm('bot_chat.hint.supplier.query', '我的供应商有哪些？'), mode: 'send'},
            {text: fm('bot_chat.hint.product.save', '添加产品：全棉面料，单价25'), mode: 'prefill'},
            {text: fm('bot_chat.hint.sample.save', '打样：客户张三，2米，交期1月15号'), mode: 'prefill'},
            {text: fm('bot_chat.hint.order.query', '我在张三那里下了哪些订单？'), mode: 'send'},
            {text: fm('bot_chat.hint.ledger.query', '这个月支出多少？'), mode: 'send'},
        ],
    });

    return {
        sections,
        chips: [
            {label: fm('bot_chat.hint.chip.expense', '记一笔支出'), item: {text: fm('bot_chat.hint.ledger.t.expense', '记一笔支出500元，餐饮'), mode: 'prefill'}},
            {label: fm('bot_chat.hint.chip.order', '记订单'), item: {text: fm('bot_chat.hint.order.t.save', '记订单：客户张三，全棉面料100米，单价25'), mode: 'prefill'}},
            {label: fm('bot_chat.hint.chip.remind', '提醒我'), item: {text: fm('bot_chat.hint.q.remind', '明天早上9点提醒我开会'), mode: 'send'}},
        ],
    };
}

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8},
    greeting: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    sectionTitle: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.48),
        marginTop: 16,
        marginBottom: 8,
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.04),
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 8,
    },
    cardText: {
        flex: 1,
        ...typography('Body', 100, 'Regular'),
        color: theme.centerChannelColor,
    },
    cardIcon: {
        ...typography('Body', 200, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        marginLeft: 8,
    },
    chipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 8,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    chipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
}));

/** 按时段返回问候语 */
function greetingText(intl: IntlShape): string {
    const fm = (id: string, defaultMessage: string) => intl.formatMessage({id, defaultMessage});
    const hour = new Date().getHours();
    if (hour < 6 || hour >= 18) {
        return fm('bot_chat.hint.greet.evening', '晚上好呀');
    }
    if (hour < 12) {
        return fm('bot_chat.hint.greet.morning', '上午好呀');
    }
    return fm('bot_chat.hint.greet.afternoon', '下午好呀');
}

type Props = {
    config: HintConfig;
    onPress: (item: HintItem) => void;
};

/** 渲染欢迎提示卡（问候 + 分节全宽卡片 + 底部胶囊） */
export const BotChatHints = ({config, onPress}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyles(theme);

    const greeting = useMemo(() => greetingText(intl), [intl]);
    const startText = intl.formatMessage({id: 'bot_chat.hint.greet.start', defaultMessage: '，我们可以从这里开始'});

    return (
        <View style={styles.container}>
            <Text style={styles.greeting}>
                {greeting}{startText} 🤖
            </Text>
            {config.sections.map((section, si) => (
                <View key={section.title || `section-${si}`}>
                    {section.title !== '' && <Text style={styles.sectionTitle}>{section.title}</Text>}
                    {section.cards.map((item, i) => (
                        <TouchableOpacity
                            key={`${item.text}-${i}`}
                            style={styles.card}
                            activeOpacity={0.7}
                            onPress={() => onPress(item)}
                        >
                            <Text
                                style={styles.cardText}
                                numberOfLines={2}
                            >
                                {item.text}
                            </Text>
                            <Text style={styles.cardIcon}>{item.mode === 'send' ? '↗' : '✎'}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            ))}
            <View style={styles.chipsRow}>
                {config.chips.map((chip) => (
                    <TouchableOpacity
                        key={chip.label}
                        style={styles.chip}
                        activeOpacity={0.7}
                        onPress={() => onPress(chip.item)}
                    >
                        <Text style={styles.chipText}>{chip.label}</Text>
                    </TouchableOpacity>
                ))}
            </View>
        </View>
    );
};
