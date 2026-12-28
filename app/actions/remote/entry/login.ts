// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {NativeModules, Platform} from 'react-native';

import {fetchConfigAndLicense} from '@actions/remote/systems';
import {startBackgroundSync} from '@actions/remote/channel_sync';
import DatabaseManager from '@database/manager';
import {getServerCredentials} from '@init/credentials';
import IntuneManager from '@managers/intune_manager';
import PerformanceMetricsManager from '@managers/performance_metrics_manager';
import SecurityManager from '@managers/security_manager';
import WebsocketManager from '@managers/websocket_manager';
import {debugLog} from '@store/debug_log';

type AfterLoginArgs = {
    serverUrl: string;
}

export async function loginEntry({serverUrl}: AfterLoginArgs): Promise<{error?: unknown}> {
    debugLog('[Login] loginEntry called', serverUrl?.substring(0, 40));
    const operator = DatabaseManager.serverDatabases[serverUrl]?.operator;
    if (!operator) {
        debugLog('[Login] loginEntry: no operator, abort');
        return {error: `${serverUrl} database not found`};
    }

    // There are cases where the target may be reset and a performance metric
    // be added after login. This would be done with a wrong value, so we make
    // sure we don't do this by skipping the load metric here.
    PerformanceMetricsManager.skipLoadMetric();

    // But still we want to log the TTI
    PerformanceMetricsManager.startTimeToInteraction();

    try {
        // Use maxRetries=2 to ensure DiagnosticId is fetched reliably
        const clData = await fetchConfigAndLicense(serverUrl, false, undefined, 2);
        if (clData.error) {
            return {error: clData.error};
        }

        const credentials = await getServerCredentials(serverUrl);
        if (credentials?.token) {
            const intunePolicy = await IntuneManager.getPolicy(serverUrl);
            SecurityManager.addServer(serverUrl, clData.config, false, intunePolicy);
            WebsocketManager.createClient(serverUrl, credentials.token, credentials.preauthSecret);
            await WebsocketManager.initializeClient(serverUrl, 'Login');

            // Declared Age Range（App Store 2.3.6 Age Assurance 合规）：登录成功
            // 后请求声明年龄区间——iOS 26+ 首次弹系统授权 sheet（原生模块每设备
            // 只请求一次，结果落 UserDefaults）；iOS 26 以下/Android 静默跳过。
            // 不阻塞登录流程，结果仅记录（企业协作工具不做未成年限制）。
            // 模块缺失显式打日志（旧包无此代码/注册失败时零日志无法定位）。
            if (Platform.OS === 'ios') {
                const ageModule = (NativeModules as {AgeDeclarationModule?: {requestDeclaredAgeRange?: () => Promise<unknown>}}).AgeDeclarationModule;
                if (ageModule?.requestDeclaredAgeRange) {
                    // 登录→首页转场瞬间 RCTPresentedViewController 拿到的是正在销毁
                    // 的登录屏，从它呈现系统 sheet 静默失败且 promise 永不返回（真机
                    // 实测 requesting 后无 result）→ 延迟 3s 等界面稳定再触发；15s
                    // 未返回自动重试一次（此时 UI 必然稳定），彻底排除转场窗口
                    const requestAge = (attempt: number) => {
                        debugLog(`[AgeDeclaration] requesting (attempt ${attempt})...`);
                        let settled = false;
                        ageModule.requestDeclaredAgeRange!().
                            then((result: unknown) => {
                                settled = true;
                                debugLog('[AgeDeclaration] result:', JSON.stringify(result));
                            }).
                            catch((err: unknown) => {
                                settled = true;
                                debugLog('[AgeDeclaration] error:', String(err));
                            });
                        setTimeout(() => {
                            if (!settled && attempt === 1) {
                                debugLog('[AgeDeclaration] timeout (原生未返回), retrying...');
                                requestAge(2);
                            }
                        }, 15000);
                    };
                    setTimeout(() => requestAge(1), 3000);
                } else {
                    debugLog('[AgeDeclaration] module missing (旧包或原生模块未注册)');
                }
            }

            // 启动后台全量异步增量同步（不阻塞登录流程）
            debugLog('[Login] calling startBackgroundSync');
            startBackgroundSync(serverUrl).catch(err => {
                debugLog('[Login] startBackgroundSync rejected:', String(err));
            });
        }

        return {};
    } catch (error) {
        return {error};
    }
}
