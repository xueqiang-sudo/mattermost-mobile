// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 首页卡片 bot 的两人群组 — 显示名与聊天页入口映射。
// 统一 AI 助手架构：所有功能（日程/产品/打样/订单/流水账/客户/供应商）都由
// huaxian_bot 一个会话承担，旧 sche_bot / prod_bot / finance_bot 群归档，
// 频道列表只识别 AI 助手群组。

export type HomeCardBotConfig = {
    labelId: string;
    defaultMessage: string;
};

export const HOME_CARD_BOT_CHAT: Record<string, HomeCardBotConfig> = {
    huaxian_bot: {labelId: 'home.grid.ai', defaultMessage: 'AI助手'},
};

export const HOME_CARD_BOT_USERNAMES = Object.keys(HOME_CARD_BOT_CHAT);

/**
 * GM 频道显示名覆盖：排除当前用户后的成员恰好是单个首页卡片 bot 时，
 * 返回本地化功能名（如「AI助手」）；否则返回 undefined。
 * otherMembers 为空时回退用静态 displayName（已滤掉当前用户）判断。
 */
export const getHomeCardBotGmLabel = (
    otherMembers: Array<{id: string; username: string; isBot: boolean}> | undefined,
    displayName: string,
    formatMessage: (msg: {id: string; defaultMessage: string}) => string,
): string | undefined => {
    const labelOf = (username: string) => {
        const cfg = HOME_CARD_BOT_CHAT[username];
        return cfg ? formatMessage({id: cfg.labelId, defaultMessage: cfg.defaultMessage}) : undefined;
    };

    if (otherMembers && otherMembers.length > 0) {
        if (otherMembers.length !== 1) {
            return undefined;
        }
        const m = otherMembers[0];
        return m.isBot ? labelOf(m.username) : undefined;
    }

    return labelOf((displayName || '').trim());
};
