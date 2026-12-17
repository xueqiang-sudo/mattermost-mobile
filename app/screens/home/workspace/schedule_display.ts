// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 日程安排显示工具 — 日程管理页（schedules_screen）使用。

/** 去掉日程名称里的「@用户名 」前缀（网关为@通知写入的，展示时不需要） */
export const stripScheduleMentionPrefix = (name: string): string => {
    return (name || '').replace(/^@\S+\s*/, '').trim();
};
