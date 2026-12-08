// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 首页常驻卡片 bot（AI助手/日程安排）的两人群组 — 显示名与聊天页入口映射。
// 复用首页卡片的 i18n 文案（home.grid.ai / home.grid.schedules），
// 频道列表里这些群组显示本地化功能名，点击打开与首页卡片一致的 bot 聊天页。

export type HomeCardBotConfig = {
    labelId: string;
    defaultMessage: string;
    showSchedulesDrawer: boolean;
};

export const HOME_CARD_BOT_CHAT: Record<string, HomeCardBotConfig> = {
    huaxian_bot: {labelId: 'home.grid.ai', defaultMessage: 'AI助手', showSchedulesDrawer: false},
    sche_bot: {labelId: 'home.grid.schedules', defaultMessage: '日程安排', showSchedulesDrawer: true},
    prod_bot: {labelId: 'home.grid.product_mgmt', defaultMessage: '产品管理', showSchedulesDrawer: false},
    finance_bot: {labelId: 'home.grid.ledger', defaultMessage: '流水账', showSchedulesDrawer: false},
};

export const HOME_CARD_BOT_USERNAMES = Object.keys(HOME_CARD_BOT_CHAT);

/**
 * GM 频道显示名覆盖：排除当前用户后的成员恰好是单个首页卡片 bot 时，
 * 返回本地化功能名（如「AI助手」「日程安排」）；否则返回 undefined。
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
