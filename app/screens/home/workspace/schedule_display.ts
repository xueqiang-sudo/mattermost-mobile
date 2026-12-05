// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 日程安排显示工具 — 抽屉（bot_chat_screen）与日程管理页（schedules_screen）共用。

/** 去掉日程名称里的「@用户名 」前缀（网关为@通知写入的，展示时不需要） */
export const stripScheduleMentionPrefix = (name: string): string => {
    return (name || '').replace(/^@\S+\s*/, '').trim();
};

// 网关返回的 next_run 是 UTC 时间；不带时区标记的字符串按 UTC 解析（补 'Z'），
// 否则 new Date() 会当本地时间，导致差 8 小时
const ISO_TZ_SUFFIX = /(Z|[+-]\d{2}:?\d{2})$/;

/** UTC ISO 时间转本地显示（M/D HH:mm）；无效/空值返回 '-' */
export const formatScheduleTime = (isoStr: string | null): string => {
    if (!isoStr) {
        return '-';
    }
    try {
        let s = isoStr.trim().replace(' ', 'T');
        if (!ISO_TZ_SUFFIX.test(s)) {
            s += 'Z';
        }
        const d = new Date(s);
        if (Number.isNaN(d.getTime())) {
            return isoStr;
        }
        const month = d.getMonth() + 1;
        const day = d.getDate();
        const hours = d.getHours().toString().padStart(2, '0');
        const mins = d.getMinutes().toString().padStart(2, '0');
        return `${month}/${day} ${hours}:${mins}`;
    } catch {
        return isoStr;
    }
};
