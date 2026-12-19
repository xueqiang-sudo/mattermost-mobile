// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import * as Updates from 'expo-updates';

import {debugLog} from '@store/debug_log';

/**
 * 热更新（expo-updates）诊断日志：启动时打印当前启动的更新状态，并把
 * expo-updates 原生日志的尾部转写进 debugLog（原生日志记录了每次启动时
 * 选包/下载/落库的完整决策过程）。
 *
 * 用途：排查「更新已下发但 App 一直跑内置 bundle」类问题。
 * 排查完成后本模块可整体移除（连同 app.ts 里的调用）。
 */
export function logUpdatesDiagnostics() {
    try {
        debugLog('[Updates]',
            'enabled=', Updates.isEnabled,
            'embedded=', Updates.isEmbeddedLaunch,
            'updateId=', Updates.updateId,
            'runtime=', Updates.runtimeVersion,
            'channel=', Updates.channel,
            'emergency=', Updates.isEmergencyLaunch ? String(Updates.emergencyLaunchReason) : 'no',
            'createdAt=', Updates.createdAt ? new Date(Updates.createdAt).toISOString() : 'null');

        Updates.readLogEntriesAsync(3600 * 1000).then((entries) => {
            const tail = entries.slice(-40);
            debugLog('[Updates]', `原生日志尾部 ${tail.length}/${entries.length} 条：`);
            for (const entry of tail) {
                const time = new Date(entry.timestamp).toISOString().slice(11, 23);
                debugLog('[Updates.native]', time, entry.message);
            }
        }).catch((e: unknown) => {
            debugLog('[Updates]', 'readLogEntriesAsync 失败:', e instanceof Error ? e.message : e);
        });
    } catch (e) {
        debugLog('[Updates]', '诊断异常:', e instanceof Error ? e.message : e);
    }
}
