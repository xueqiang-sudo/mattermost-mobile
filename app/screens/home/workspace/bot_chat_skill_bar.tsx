// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// bot_chat_skill_bar.tsx — AI 助手 DM 技能胶囊条（对齐 webapp 2026-12-23 决策）。
//
// 六台账胶囊（客户/供应商/产品/打样/订单/流水账管理）+ 询价（有供应商的
// ERP 团队客户显示）= 选中态技能：选中后本频道发出的每条消息带
// props.ai_skill（gateway 转 [skill:xxx] 前缀，LLM 按技能路由——用户打字
// 即对该台账增删改查；询价选中后输入产品关键词，AI 遍历所有供应商团队的
// 价格表回答）。再点取消，点其他技能切换。
// 外部订单（同样仅 ERP 团队客户）= 即点即查：调插件聚合端点（循环用户
// 全部供应商团队查订单/项目），插件以 bot 身份回帖汇总卡片，不走 LLM。
//
// 选中技能时胶囊条下方固定提示行：第一行列全必填/选填字段，第二行示例句
// 点击经 onPrefill 填入输入框（改几个字就能发送）。原供应商团队名胶囊条
// （定向查某一家）按用户决策移除。

import React, {useCallback, useState} from 'react';
import {useIntl} from 'react-intl';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {useTheme} from '@context/theme';
import NetworkManager from '@managers/network_manager';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

export type SkillId = 'customer' | 'supplier' | 'product' | 'sample' | 'order' | 'ledger' | 'price';

/** 询价/外部订单胶囊暂隐藏（2026-12-24 决策）：置回 true 即恢复显示 */
const SHOW_SUPPLIER_SKILL_CHIPS = false;

// 六台账技能 + 询价（与 webapp bot_chat_skill_bar 同一套标签）
const SKILLS: Array<{id: SkillId; labelId: string; defaultLabel: string}> = [
    {id: 'customer', labelId: 'bot_chat.skill.customer', defaultLabel: '客户管理'},
    {id: 'supplier', labelId: 'bot_chat.skill.supplier', defaultLabel: '供应商管理'},
    {id: 'product', labelId: 'bot_chat.skill.product', defaultLabel: '产品管理'},
    {id: 'sample', labelId: 'bot_chat.skill.sample', defaultLabel: '打样管理'},
    {id: 'order', labelId: 'bot_chat.skill.order', defaultLabel: '订单管理'},
    {id: 'ledger', labelId: 'bot_chat.skill.ledger', defaultLabel: '流水账管理'},
    {id: 'price', labelId: 'bot_chat.skill.price', defaultLabel: '询价'},
];

// 技能 → 示例句（点击填入输入框，去掉「例如：」前缀后是可发送正文）
const SKILL_PLACEHOLDERS: Record<SkillId, {id: string; defaultMessage: string}> = {
    customer: {id: 'bot_chat.skill.placeholder.customer', defaultMessage: '例如：添加客户 张三，电话13800000000，联系人李四'},
    supplier: {id: 'bot_chat.skill.placeholder.supplier', defaultMessage: '例如：添加供应商 XX厂，电话13900000000，联系人王五'},
    product: {id: 'bot_chat.skill.placeholder.product', defaultMessage: '例如：添加产品 涤纶白丝，单价12.5'},
    sample: {id: 'bot_chat.skill.placeholder.sample', defaultMessage: '例如：添加打样 75D高弹米白，交期1月15'},
    order: {id: 'bot_chat.skill.placeholder.order', defaultMessage: '例如：添加订单 客户张三 产品白丝 数量500'},
    ledger: {id: 'bot_chat.skill.placeholder.ledger', defaultMessage: '例如：记账 支出 5000，备注材料费'},
    price: {id: 'bot_chat.skill.placeholder.price', defaultMessage: '例如：003雪花白 中弹多少钱'},
};

// 技能 → 字段引导（必填/选填一行；口径与 mcp-collab 写入工具一致；
// 询价无录入字段，只有示例问句）
const SKILL_FIELDS: Partial<Record<SkillId, {id: string; defaultMessage: string}>> = {
    customer: {id: 'bot_chat.skill.fields.customer', defaultMessage: '必填：名称、联系人、电话 ｜ 选填：地址、备注'},
    supplier: {id: 'bot_chat.skill.fields.supplier', defaultMessage: '必填：名称、联系人、电话 ｜ 选填：地址、备注'},
    product: {id: 'bot_chat.skill.fields.product', defaultMessage: '必填：产品名称 ｜ 选填：单价、数量、单位、备注'},
    sample: {id: 'bot_chat.skill.fields.sample', defaultMessage: '必填：品名、客户 ｜ 选填：数量、样品费、交期、备注'},
    order: {id: 'bot_chat.skill.fields.order', defaultMessage: '必填：品名、客户、数量、单价 ｜ 选填：总额、单位、日期、备注'},
    ledger: {id: 'bot_chat.skill.fields.ledger', defaultMessage: '必填：收入或支出、金额 ｜ 选填：用途、对方、日期'},
};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    bar: {
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    chips: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 8,
    },
    chip: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    chipActive: {
        backgroundColor: theme.buttonBg,
    },
    chipAction: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.2),
    },
    chipText: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    chipTextActive: {
        color: theme.buttonColor,
    },
    hint: {
        paddingHorizontal: 14,
        paddingBottom: 8,
    },
    hintFields: {
        ...typography('Body', 75, 'Regular'),
        color: changeOpacity(theme.centerChannelColor, 0.56),
        lineHeight: 18,
        marginBottom: 2,
    },
    hintExample: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.linkColor,
        lineHeight: 18,
    },
}));

type Props = {
    /** 当前选中技能（空串=未选中） */
    selectedSkill: string;

    /** 技能选中/取消/切换 */
    onSkillChange: (skill: SkillId | '') => void;

    /** 示例句点击：填入输入框 */
    onPrefill: (message: string) => void;

    /** ERP 团队客户（有关联供应商）：追加显示询价 + 外部订单 */
    hasSuppliers: boolean;

    /** 外部订单即点即查的目标频道 */
    channelId: string;

    serverUrl: string;
};

const BotChatSkillBar = ({selectedSkill, onSkillChange, onPrefill, hasSuppliers, channelId, serverUrl}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const style = getStyles(theme);
    const [summarizing, setSummarizing] = useState(false);

    const fm = useCallback((id: string, defaultMessage: string) =>
        intl.formatMessage({id, defaultMessage}), [intl]);

    // ── 技能胶囊：选中/取消/切换（选中后本频道消息带 props.ai_skill） ──
    const handleSkillPress = useCallback((skill: SkillId) => {
        onSkillChange(selectedSkill === skill ? '' : skill);
    }, [selectedSkill, onSkillChange]);

    // ── 外部订单：即点即查——插件聚合所有供应商团队的订单/项目并以 bot
    // 身份回帖（不走 LLM，结果确定） ──
    const handleExternalOrders = useCallback(async () => {
        if (summarizing || !channelId) {
            return;
        }
        setSummarizing(true);
        try {
            const client = NetworkManager.getClient(serverUrl);
            await client.doFetch(
                `/plugins/com.mattermost.frappe-sync/api/my-suppliers/summary?channel_id=${encodeURIComponent(channelId)}`,
                {method: 'get'},
            );
        } catch {
            // 插件未部署新版等场景静默失败（无回帖即无反馈，可重试）
        } finally {
            setSummarizing(false);
        }
    }, [summarizing, channelId, serverUrl]);

    const skills = SHOW_SUPPLIER_SKILL_CHIPS && hasSuppliers ? SKILLS : SKILLS.filter((s) => s.id !== 'price');

    // ── 选中态提示行：第一行必填/选填字段，第二行示例句（点击填入输入框） ──
    const skillHint = selectedSkill ? SKILL_PLACEHOLDERS[selectedSkill as SkillId] : null;
    const skillFields = selectedSkill ? SKILL_FIELDS[selectedSkill as SkillId] : null;
    const hintText = skillHint ? fm(skillHint.id, skillHint.defaultMessage) : null;
    const fieldsText = skillFields ? fm(skillFields.id, skillFields.defaultMessage) : null;

    const fillExample = () => {
        if (hintText) {
            // 去掉「例如：」前缀再填入输入框（填的是可发送的正文）
            onPrefill(hintText.replace(/^(例如[：:]\s*)/, ''));
        }
    };

    return (
        <View style={style.bar}>
            <ScrollView
                contentContainerStyle={style.chips}
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
            >
                {skills.map((skill) => {
                    const active = selectedSkill === skill.id;
                    return (
                        <TouchableOpacity
                            key={skill.id}
                            style={[style.chip, active && style.chipActive]}
                            onPress={() => {
                                handleSkillPress(skill.id);
                            }}
                            activeOpacity={0.7}
                        >
                            <Text
                                style={[style.chipText, active && style.chipTextActive]}
                                numberOfLines={1}
                            >
                                {fm(skill.labelId, skill.defaultLabel)}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
                {SHOW_SUPPLIER_SKILL_CHIPS && hasSuppliers && (
                    <TouchableOpacity
                        style={[style.chip, style.chipAction]}
                        onPress={handleExternalOrders}
                        activeOpacity={0.7}
                        disabled={summarizing}
                    >
                        <Text style={style.chipText} numberOfLines={1}>
                            {summarizing ? '···' : fm('bot_chat.skill.external_orders', '外部订单')}
                        </Text>
                    </TouchableOpacity>
                )}
            </ScrollView>
            {selectedSkill !== '' && (fieldsText || hintText) && (
                <View style={style.hint}>
                    {fieldsText && (
                        <Text style={style.hintFields}>{fieldsText}</Text>
                    )}
                    {hintText && (
                        <TouchableOpacity onPress={fillExample} activeOpacity={0.7}>
                            <Text style={style.hintExample}>{hintText}</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}
        </View>
    );
};

export default BotChatSkillBar;
