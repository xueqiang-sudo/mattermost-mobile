// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 日期列表页 → sn_ 频道当日视图 的模块级一次性传递（对齐 webapp utils/smart_notebook_jump.ts）：
// 日期列表点某天先 set，频道当日视图挂载/换频道时 consume，无值默认今天。

let pendingNotebookDate: string | null = null;

export function setPendingNotebookDate(date: string) {
    pendingNotebookDate = date;
}

export function consumePendingNotebookDate(): string | null {
    const date = pendingNotebookDate;
    pendingNotebookDate = null;
    return date;
}

// 当日视图当前日期的展示文案（今天/昨天/M月D日）：模块级存取 + 事件通知，
// 供频道 header 标题后缀显示（替代成员数 (1)）。
export const NOTEBOOK_DAY_CHANGED_EVENT = 'notebook_day_changed';
export const NOTEBOOK_DAY_REQUESTED_EVENT = 'notebook_day_requested';

let currentDayLabel = '';

export function setCurrentNotebookDayLabel(label: string) {
    currentDayLabel = label;
}

export function getCurrentNotebookDayLabel(): string {
    return currentDayLabel;
}

// 历史日期补录（对齐 webapp 2026-12-30 标记法）：日视图选中历史日期时记录
// 该日期字符串，createPost 读取并注入 props.notebook_day=YYYY-MM-DD——
// create_at 保持真实发送时间（排序/显示/增量同步都自然），归属由标记决定
// （服务端日期聚合与当日查询按标记归日）。今天/离开日视图时为 null。
let notebookBackdateDay: string | null = null;

export function setNotebookBackdateDay(day: string | null) {
    notebookBackdateDay = day;
}

export function getNotebookBackdateDay(): string | null {
    return notebookBackdateDay;
}
