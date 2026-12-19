// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {NativeModules, Platform} from 'react-native';
import VoiceRecorder from '@dedalix/voice-recorder';

import LocalConfig from '@assets/config.json';
import {CallsManager} from '@calls/calls_manager';
import DatabaseManager from '@database/manager';
import {getAllServerCredentials} from '@init/credentials';
import JPushManager from '@init/jpush';
import ManagedApp from '@init/managed_app';
import {requestPermissionIfNeeded} from '@init/push_notifications';
import {logUpdatesDiagnostics} from '@init/updates_diagnostics';
import GlobalEventHandler from '@managers/global_event_handler';
import NetworkManager from '@managers/network_manager';
import SecurityManager from '@managers/security_manager';
import SessionManager from '@managers/session_manager';
import WebsocketManager from '@managers/websocket_manager';
import {initialLaunch} from '@init/launch';
import {registerScreens} from '@screens/index';
import {registerNavigationListeners, resetToStartupLoading} from '@screens/navigation';
import EphemeralStore from '@store/ephemeral_store';
import NavigationStore from '@store/navigation_store';
import {clearCachedUpdateApk} from '@utils/file/apk_download';
import {logDebug, logError} from '@utils/log';
import {showDebugPanelOverlay} from '@utils/debug_panel_overlay';

// Controls whether the main initialization (database, etc...) is done, either on app launch
// or on the Share Extension, for example.
let baseAppInitialized = false;

let serverCredentials: ServerCredential[];

// Fallback Polyfill for Promise.allSettle
Promise.allSettled = Promise.allSettled || (<T>(promises: Array<Promise<T>>) => Promise.all(
    promises.map((p) => p.
        then((value) => ({
            status: 'fulfilled',
            value,
        })).
        catch((reason) => ({
            status: 'rejected',
            reason,
        })),
    ),
));

export async function initialize() {
    if (!baseAppInitialized) {
        baseAppInitialized = true;

        // 热更新诊断：打当前启动状态 + expo-updates 原生日志尾部（排查期临时）
        logUpdatesDiagnostics();

        serverCredentials = await getAllServerCredentials();
        const serverUrls = serverCredentials.map((credential) => credential.serverUrl);

        await DatabaseManager.init(serverUrls);
        await NetworkManager.init(serverCredentials);
        await SecurityManager.init();

        GlobalEventHandler.init();
        ManagedApp.init();
        SessionManager.init();
        CallsManager.initialize();
    }
}

export async function start() {
    // 关键：resetToStartupLoading 之前的任何异常都会导致原生 splash 永远卡住。
    // 用 try/catch 隔离非关键初始化，确保 Navigation.setRoot 一定能执行。
    try {
        // Clean relevant information on ephemeral stores
        NavigationStore.reset();
        EphemeralStore.setCurrentThreadId('');
        EphemeralStore.setProcessingNotification('');
        JPushManager.setLoggedIn(false);
        JPushManager.onAppStart();

        registerNavigationListeners();
        registerScreens();
    } catch (error) {
        // 即使 JPush 或 screen 注册崩溃，也要继续设置导航根，否则用户永远卡在启动页。
        logError('[app.start] Pre-navigation init failed (splash would be stuck without recovery)', error);
        // 兜底：确保 screens 至少注册过，否则 setRoot 后找不到组件
        try {
            registerScreens();
        } catch (e) {
            logError('[app.start] registerScreens fallback also failed', e);
        }
    }

    // Initialize debug panel console interceptor as early as possible so logs during
    // app startup are captured. The overlay is shown after RNN is ready (see below).
    if (__DEBUG_PANEL__) {
        const {initConsoleInterceptor} = require('@utils/debug_logger');
        initConsoleInterceptor();
    }

    await resetToStartupLoading();

    await initialize();

    // 清理临时录音文件
    try {
        logDebug('[app.start] 开始清理临时录音文件');
        const deletedCount = await VoiceRecorder.cleanExpiredRecordingFiles('c_voice_asr_', 86400000); // 24小时
        logDebug(`[app.start] 清理完成，删除了 ${deletedCount} 个临时录音文件`);
    } catch (error) {
        logError('[app.start] 清理临时录音文件失败', error);
    }

    try {
        await clearCachedUpdateApk();
        logDebug('[app.start] 已清理缓存的更新 APK');
    } catch (error) {
        logError('[app.start] 清理缓存更新 APK 失败', error);
    }

    await requestPermissionIfNeeded();

    await WebsocketManager.init(serverCredentials);

    // 隐私合规：Android 由原生 PrivacyConsentActivity 在 React Native 之前完成
    // iOS 无需隐私弹窗（App Store 无此要求）
    if (Platform.OS === 'android' && NativeModules.PrivacyConsent) {
        NativeModules.PrivacyConsent.allowSensorAccess();
    }
    JPushManager.init();
    initialLaunch();

    // Debug panel overlay is NOT shown automatically at startup.
    // Users can open it manually when needed to avoid covering error messages.
    // if (__DEBUG_PANEL__) {
    //     setTimeout(showDebugPanelOverlay, 1500);
    // }
}
