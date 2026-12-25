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
