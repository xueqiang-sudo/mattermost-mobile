// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 日程安排显示工具 — 日程管理页（schedules_screen）与首页跑马灯
// （workspace_screen）共用。
// 时间格式化与清洗逻辑移植自 opensquilla scheduler/display.py +
// scheduler/handlers.py（_clean_reminder_raw_text），保证客户端展示口径一致。

const MENTION_RE = /@[a-zA-Z0-9_\u4e00-\u9fff]+[）)\s]?\s*/g;

// 与 opensquilla display.py _LEADING_TIME_RE 同口径：可选「⏰ 提醒：」前缀 + 可选日期词 + 必选时间词
const LEADING_TIME_RE = /^(?:[⏰\s]*提醒[：:]\s*)?(?:今天|明天|后天|星期[一二三四五六日天]|周[一二三四五六日天]|\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2})?\s*(?:\d{1,2}[:：]\d{2}(?::\d{2})?|\d{1,2}点\d{0,2}分?)\s*/;

const WEEKDAY_NAMES = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];

// 网关返回的 next_run 是 UTC 时间；不带时区标记的字符串按 UTC 解析（补 'Z'，
// 与 webapp schedule_display.ts 同口径）
const ISO_TZ_SUFFIX = /(Z|[+-]\d{2}:?\d{2})$/;

/** 去掉日程名称里的「@用户名/@手机号」（网关为@通知写入的，展示时不需要） */
export const stripScheduleMentionPrefix = (name: string): string => {
    return (name || '').replace(/^@\S+\s*/, '').trim();
};

/** next_run ISO 时间 → 毫秒时间戳（无时区后缀按 UTC 补 'Z'）；无效返回 null */
export const parseNextRunTime = (nextRun: string | null): number | null => {
    if (!nextRun) {
        return null;
    }
    let s = nextRun.trim().replace(' ', 'T');
    if (!ISO_TZ_SUFFIX.test(s)) {
        s += 'Z';
    }
    const t = new Date(s).getTime();
    return isNaN(t) ? null : t;
};

const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * next_run ISO 时间 → 相对时间文本（移植 opensquilla format_next_run_display）：
 * 今天 16:00 / 明天 09:30 / 后天 14:00 / 本周内 星期X HH:MM / 同年 12/25 16:45 / 跨年 2027/1/16 08:00
 * 无法解析返回 null。
 */
export const formatNextRunDisplay = (nextRun: string | null): string | null => {
    const t = parseNextRunTime(nextRun);
    if (t === null) {
        return null;
    }
    const dt = new Date(t);
    const now = new Date();
    const hm = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;

    if (sameDay(dt, now)) {
        return `今天 ${hm}`;
    }
    if (sameDay(dt, addDays(now, 1))) {
        return `明天 ${hm}`;
    }
    if (sameDay(dt, addDays(now, 2))) {
        return `后天 ${hm}`;
    }
    const monday = addDays(now, -((now.getDay() + 6) % 7));
    if (dt >= monday && dt < addDays(monday, 7)) {
        const idx = (dt.getDay() + 6) % 7;
        return `${WEEKDAY_NAMES[idx]} ${hm}`;
    }
    if (dt.getFullYear() === now.getFullYear()) {
        return `${dt.getMonth() + 1}/${dt.getDate()} ${hm}`;
    }
    return `${dt.getFullYear()}/${dt.getMonth() + 1}/${dt.getDate()} ${hm}`;
};

/**
 * 日程名称/消息清洗：去 @手机号、去前导「⏰ 提醒：」与时间词、去内嵌「⏰ 提醒：」前缀，
 * 得到纯事项摘要（如「今天 16:00@手机号\n⏰ 提醒：开会」→「开会」）。
 */
export const cleanScheduleSummary = (text: string): string => {
    let out = (text || '').replace(MENTION_RE, '');
    out = out.replace(LEADING_TIME_RE, '');
    out = out.replace(/[⏰\s]*提醒[：:]/g, '');
    return out.replace(/\s+/g, ' ').trim();
};

/**
 * 组装单行展示文案：「提醒: 今天 16:00 开会」。
 * next_run 不可解析时退化为「提醒: {摘要}」，摘要也为空时兜底原始文本。
 */
export const buildScheduleDisplayText = (nextRun: string | null, raw: string): string => {
    const summary = cleanScheduleSummary(raw);
    const timeText = formatNextRunDisplay(nextRun);
    if (timeText && summary) {
        return `提醒: ${timeText} ${summary}`;
    }
    if (timeText) {
        return `提醒: ${timeText}`;
    }
    if (summary) {
        return `提醒: ${summary}`;
    }
    return stripScheduleMentionPrefix(raw) || raw;
};
