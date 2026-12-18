// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import RNUtils from '@dedalix/rnutils';
import JCore from 'jcore-react-native';
import JPush from 'jpush-react-native';
import {AppState, DeviceEventEmitter, NativeModules, Platform, type AppStateStatus} from 'react-native';

import {openNotification} from '@actions/remote/notifications';
import {Events, Screens} from '@constants';
import {hasAcceptedAgreement} from '@init/agreement';
import {
    buildNotificationFromJPushExtras,
    hasRequiredJPushExtras,
    resolveJPushServerUrl,
} from '@init/jpush_notification';
import {handleInAppNotification} from '@init/push_notifications';
import NetworkManager from '@managers/network_manager';
import EphemeralStore from '@store/ephemeral_store';
import NavigationStore from '@store/navigation_store';
import {debugLog} from '@store/debug_log';
import {areSystemNotificationsEnabled} from '@utils/notification/message_notification_pref';

const JPUSH_APP_KEY = 'e5e6799b552158d3a1d22d0a';
const JPUSH_CHANNEL = 'developer-default';

const TAG = '[JPushManager]';

const REGISTRATION_ID_RETRY_DELAYS_MS = [0, 800, 2000, 5000, 12000];

/**
 * 极光推送通知事件回调参数形状
 * 来自 jpush-react-native API: addNotificationListener
 */
type JPushNotificationEvent = {
    messageID: string;
    title: string;
    content: string;
    badge: string;
    ring: string;
    extras: Record<string, string>;
    notificationEventType: 'notificationArrived' | 'notificationOpened';
};

class JPushManager {
    private connected = false;
    private registerId = '';
    private initialized = false;
    private listenersAttached = false;
    private registrationRetryTimeouts: Array<ReturnType<typeof setTimeout>> = [];
    private appReady = false;
    private pendingColdStartNotification: JPushNotificationEvent | null = null;
    private loggedIn = false;
    private systemNotificationsEnabled = true;
    private lastNotifyPush: UserNotifyPropsPush | string | undefined;
    private lastUserId = '';

    /** 待 Registration 连接成功后设置的别名+标签（userId；alias 与 tag 双绑定，服务端默认推 alias） */
    private pendingUserId = '';
    /** 6027（alias 绑定超限）自愈重试次数，成功或重新绑定后清零 */
    private aliasRebindAttempts = 0;
    private appLifecycleAttached = false;
    private appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
    private lastAppState: AppStateStatus = AppState.currentState;

    /**
     * 初始化极光推送 SDK
     * 隐私合规：必须在用户同意隐私协议后才能调用
     */
    async init() {
        if (this.initialized) {
            debugLog(TAG, '已初始化，跳过重复 init');
            return;
        }

        // 隐私合规检查：用户必须已同意隐私协议
        const agreed = await hasAcceptedAgreement();
        if (!agreed) {
            debugLog(TAG, '用户尚未同意隐私协议，跳过 JPush 初始化');
            return;
        }

        debugLog(TAG, '开始初始化极光推送', {
            platform: Platform.OS,
            '__DEV__ Value': __DEV__,
            production: !__DEV__,
            appKey: `${JPUSH_APP_KEY.slice(0, 8)}...`,
            channel: JPUSH_CHANNEL,
        });

        if (__DEV__) {
            // API 要求 setLoggerEnable 必须在 init 之前调用
            JPush.setLoggerEnable(true);
            // eslint-disable-next-line no-unused-expressions, @typescript-eslint/no-explicit-any
            JCore && typeof (JCore as any).setLoggerEnable === 'function' && (JCore as any).setLoggerEnable(true);
            debugLog(TAG, '已开启极光 SDK 调试日志');
        }

        try {
            // Android: 后台保持长连接，确保 App 退后台/杀进程也能即时收到推送
            // iOS: 开启后台长连接
            JPush.setBackgroundEnable(true);
            debugLog(TAG, '已开启后台长连接');

            // 必须在 init 之前注册：否则 Android onConnected 可能在 JS 返回前就触发，导致永远收不到「已连接」
            this.setupListeners();

            // 通知渠道已在原生层 MainApplication.initializeSdk() 中通过
            // CustomPushNotificationHelper.createNotificationChannels() 创建（含振动/LED/锁屏），
            // 不再调用 setChannelAndSound 以免用不完整的配置覆盖已创建好的渠道。

            // Android 忽略参数（从 AndroidManifest.xml meta-data 读取），iOS 使用参数配置
            JPush.init({
                appKey: JPUSH_APP_KEY,
                channel: JPUSH_CHANNEL,
                production: !__DEV__,
            });
            this.initialized = true;
            debugLog(TAG, '极光 SDK 初始化成功');

            // Android：stopPush() 会持久化到下次启动；resume 由 syncForNotifyPush 在权限校验通过后调用
            if (Platform.OS === 'android') {
                debugLog(TAG, '设置保留最近通知条数');
                JPush.setLatestNotificationNumber({notificationMaxNumber: 1});
                const jpushModule = NativeModules.JPushModule as {
                    setLinkMergeEnable?: (enable: boolean) => void;
                } | undefined;
                jpushModule?.setLinkMergeEnable?.(false);
                debugLog(TAG, '检查推送接收状态');
                JPush.isPushStopped((stopped) => {
                    debugLog(TAG, '推送接收状态', {stopped});
                });
                this.logKeepLongConnInBackground();
            }

            this.scheduleRegistrationIdRetries();

            // DeviceEventEmitter 不排队：晚订阅的设置页会错过连接事件，启动后立刻重放当前状态
            setTimeout(() => this.emitStateForListeners(), 0);
        } catch (error) {
            debugLog(TAG, '极光 SDK 初始化失败', error);
            this.initialized = false;
        }
    }

    /**
     * App 启动时调用：注册前后台监听，并清除通知栏极光通知
     */
    onAppStart() {
        this.attachAppLifecycle();
        this.clearDisplayedNotifications('appStart');
    }

    /**
     * 监听 App 进入前台（含从后台回来），统一清理极光通知栏
     */
    private attachAppLifecycle() {
        if (this.appLifecycleAttached) {
            return;
        }
        this.appLifecycleAttached = true;
        this.lastAppState = AppState.currentState;
        this.appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
            if (this.lastAppState !== 'active' && nextState === 'active') {
                this.clearDisplayedNotifications('foreground');
                // eslint-disable-next-line no-void
                void this.syncOnForegroundIfLoggedIn();
            }
            this.lastAppState = nextState;
        });
        debugLog(TAG, '已注册 App 前后台监听（进入前台时清理通知）');
    }

    /**
     * 统一清理系统通知栏中的极光/应用推送通知。
     * JPush.clearAllNotifications 仅清 SDK 内部记录；须配合 RNUtils 清除系统通知中心已投递通知。
     */
    clearDisplayedNotifications(source: 'appStart' | 'foreground' | 'notificationOpened' | 'logout') {
        try {
            if (typeof RNUtils.clearAllDeliveredNotifications === 'function') {
                RNUtils.clearAllDeliveredNotifications();
            } else {
                debugLog(TAG, 'RNUtils.clearAllDeliveredNotifications 不可用，请重新编译原生工程');
            }
            JPush.clearLocalNotifications();
            JPush.clearAllNotifications();
            // 仅在 App 启动时清角标（此时用户尚未登录，角标应无意义）
            if (source === 'appStart' && typeof JPush.setBadge === 'function') {
                JPush.setBadge({badge: 0, appBadge: 0});
            }
            debugLog(TAG, '已清除通知栏推送通知', {source});
        } catch (error) {
            debugLog(TAG, '清除通知栏推送失败', {source, error});
        }
    }

    private logKeepLongConnInBackground() {
        if (Platform.OS !== 'android') {
            return;
        }
        if (typeof JPush.getKeepLongConnInBackground !== 'function') {
            debugLog(TAG, 'getKeepLongConnInBackground 不可用');
            return;
        }
        JPush.getKeepLongConnInBackground((result: {keepLongConn?: boolean}) => {
            debugLog(TAG, '后台长连接保持状态', {
                keepLongConn: result?.keepLongConn,
                result,
            });
        });
    }

    /**
     * 将内存中的连接/注册状态再次广播给 JS 监听方（解决页面晚于事件挂载导致一直显示未连接）
     */
    emitStateForListeners() {
        const effectivelyConnected = this.connected || Boolean(this.registerId);
        DeviceEventEmitter.emit(Events.JPUSH_CONNECT_STATUS, {connectEnable: effectivelyConnected});
        if (this.registerId) {
            DeviceEventEmitter.emit(Events.JPUSH_REGISTER_ID, {registerID: this.registerId});
        }
        debugLog(TAG, `已重放状态: sdkConnected=${this.connected}, hasRegId=${Boolean(this.registerId)}, effective=${effectivelyConnected}`);
    }

    /**
     * 进入通知管理页时再次向 SDK 拉取 RegistrationID（连接事件可能早于页面订阅）
     */
    refreshRegistrationFromSdk() {
        if (!this.initialized) {
            debugLog(TAG, 'refreshRegistrationFromSdk 跳过：尚未初始化');
            return;
        }
        this.emitStateForListeners();
        this.scheduleRegistrationIdRetries();
    }

    /**
     * 标记 App 导航已就绪，如有暂存冷启动通知则立即处理
     * 由 launch.ts 在 launchApp 流程末尾调用
     */
    markAppReady() {
        this.appReady = true;
        this.processPendingColdStartNotification('markAppReady');
    }

    /**
     * 获取并清空冷启动暂存通知
     * 由 launch.ts 的 initialLaunch 主动拉取
     */
    getPendingColdStartNotification(): JPushNotificationEvent | null {
        const pending = this.pendingColdStartNotification;
        this.pendingColdStartNotification = null;
        return pending;
    }

    /**
     * 设置登录状态
     * 由 launch.ts 在用户进入 Home 后调用
     */
    setLoggedIn(status: boolean) {
        this.loggedIn = status;
        if (status) {
            this.processPendingColdStartNotification('setLoggedIn');
        }
    }

    isLoggedIn(): boolean {
        return this.loggedIn;
    }

    /**
     * 登出/会话终止时清理极光推送状态：清设备全部标签、停 Android push、清 pending 与通知栏。
     * 保留 registerId 与 initialized，下次登录由 syncForNotifyPush 恢复。
     */
    resetForLogout(source: string) {
        debugLog(TAG, 'resetForLogout', {source});
        this.loggedIn = false;
        this.pendingUserId = '';
        this.lastUserId = '';
        this.lastNotifyPush = undefined;
        this.pendingColdStartNotification = null;
        EphemeralStore.clearPendingJPushNotification();

        this.clearDisplayedNotifications('logout');

        // 登出时角标清零
        if (typeof JPush.setBadge === 'function') {
            JPush.setBadge({badge: 0, appBadge: 0});
        }

        if (this.initialized) {
            const sequence = Date.now();
            debugLog(TAG, '清除设备别名与标签', {sequence, source});
            JPush.deleteTags({sequence});
            JPush.deleteAlias({sequence: sequence + 1});
            this.stopPush();
        }
    }

    private clearRegistrationIdRetries() {
        for (const t of this.registrationRetryTimeouts) {
            clearTimeout(t);
        }
        this.registrationRetryTimeouts = [];
    }

    /** RegistrationID 在 init 后常延迟数秒才可用，分段重试拉取 */
    private scheduleRegistrationIdRetries() {
        this.clearRegistrationIdRetries();
        for (const ms of REGISTRATION_ID_RETRY_DELAYS_MS) {
            const handle = setTimeout(() => {
                this.getRegistrationId();
            }, ms);
            this.registrationRetryTimeouts.push(handle);
        }
        debugLog(TAG, `已安排 RegistrationID 拉取重试: ${REGISTRATION_ID_RETRY_DELAYS_MS.join(',')}ms`);
    }

    /**
     * 设置极光事件监听
     */
    private setupListeners() {
        if (this.listenersAttached) {
            return;
        }
        this.listenersAttached = true;

        JPush.addTagAliasListener((result: {code: number; sequence: number; alias?: string; tags?: string[]}) => {
            if (result.code === 0) {
                this.aliasRebindAttempts = 0;
                debugLog(TAG, '绑定操作成功', {alias: result.alias, tags: result.tags, sequence: result.sequence});
            } else if (result.code === 6027 && result.alias) {
                // 别名绑定超限（一个 alias 最多绑 10 台，卸载残留占满名额）：
                // 请插件调极光 Device API 清空该别名全部绑定，成功后重试 setAlias
                debugLog(TAG, '别名绑定超限(6027)，请求服务端清理后重试', {alias: result.alias, sequence: result.sequence, attempts: this.aliasRebindAttempts});
                void this.rebindAliasAfterCleanup(result.alias);
            } else {
                // 失败（含 6014 频率限制等）只记录：回前台/下次启动时 syncForNotifyPush 会重试绑定
                debugLog(TAG, '绑定操作失败', {code: result.code, sequence: result.sequence, alias: result.alias, tags: result.tags});
            }
        });

        JPush.addConnectEventListener((result) => {
            const status = result.connectEnable ? '已连接' : '未连接';
            debugLog(TAG, `极光连接状态变化: ${status}`, result);
            this.connected = result.connectEnable;
            DeviceEventEmitter.emit(Events.JPUSH_CONNECT_STATUS, result);
            if (result.connectEnable) {
                this.getRegistrationId();
            }
        });

        JPush.addNotificationListener((notification: JPushNotificationEvent) => {
            if (!this.systemNotificationsEnabled) {
                debugLog(TAG, '系统通知未开启，忽略极光远端通知', {
                    eventType: notification.notificationEventType,
                });
                return;
            }
            if (!this.loggedIn) {
                debugLog(TAG, '未登录，忽略极光远端通知', {
                    eventType: notification.notificationEventType,
                });
                if (notification.notificationEventType === 'notificationOpened') {
                    this.clearDisplayedNotifications('notificationOpened');
                    this.handleNotificationOpened(notification);
                }
                return;
            }
            debugLog(TAG, '收到极光远端通知', {
                eventType: notification.notificationEventType,
                title: notification.title,
                content: notification.content,
                channel_id: notification.extras?.channel_id,
                post_id: notification.extras?.post_id,
                sender_name: notification.extras?.sender_name,
                appState: AppState.currentState,
            });
            DeviceEventEmitter.emit(Events.JPUSH_NOTIFICATION_EVENT, notification);

            if (notification.notificationEventType === 'notificationOpened') {
                this.clearDisplayedNotifications('notificationOpened');
                this.handleNotificationOpened(notification);
            } else {
                this.handleNotificationArrived(notification);
            }
        });

        debugLog(TAG, '事件监听已注册: connectEventListener, notificationListener');
    }

    /**
     * 处理用户点击通知栏通知事件（notificationOpened）
     * 热启动直接处理；冷启动暂存由 initialLaunch 消费
     */
    private handleNotificationOpened(notification: JPushNotificationEvent) {
        const {extras} = notification;
        if (!extras) {
            debugLog(TAG, '[handleNotificationOpened] 通知 extras 为空，无法处理');
            return;
        }

        if (!this.appReady) {
            this.pendingColdStartNotification = notification;
            debugLog(TAG, '[handleNotificationOpened] 冷启动，暂存通知等待 App 就绪');
            return;
        }

        if (!this.loggedIn) {
            debugLog(TAG, '[handleNotificationOpened] 未登录，忽略通知跳转');
            return;
        }

        // eslint-disable-next-line no-void
        void this.openChannelByExtras(notification);
    }

    private processPendingColdStartNotification(source: 'markAppReady' | 'setLoggedIn') {
        const pending = this.pendingColdStartNotification;
        if (!pending) {
            return;
        }

        if (!this.appReady || !this.loggedIn) {
            debugLog(TAG, `[${source}] 冷启动通知等待 App 就绪与登录态恢复`, {
                appReady: this.appReady,
                loggedIn: this.loggedIn,
            });
            return;
        }

        debugLog(TAG, `[${source}] App 就绪且已登录，处理暂存冷启动通知`);
        this.pendingColdStartNotification = null;
        this.handleNotificationOpened(pending);
    }

    /**
     * 通过 extras 打开频道；serverUrl 来自应用配置，不读推送 extras
     */
    private async openChannelByExtras(notification: JPushNotificationEvent) {
        const {extras} = notification;

        if (!hasRequiredJPushExtras(extras, notification.content)) {
            debugLog(TAG, '[openChannelByExtras] extras 缺少必填字段', {extras});
            return;
        }

        const serverUrl = await resolveJPushServerUrl();
        if (!serverUrl) {
            debugLog(TAG, '[openChannelByExtras] 无法解析 serverUrl（CONNECT_URL / DefaultServerUrl / 当前服务器）');
            return;
        }

        debugLog(TAG, '[openChannelByExtras]', {
            serverUrl,
            channelId: extras.channel_id,
            postId: extras.post_id,
        });

        const notificationData = buildNotificationFromJPushExtras(notification, serverUrl);

        const screensInStack = NavigationStore.getScreensInStack();
        const visibleScreen = NavigationStore.getVisibleScreen();
        const isAtLoginOrOnboarding = visibleScreen === Screens.LOGIN ||
            screensInStack.includes(Screens.LOGIN);

        if (isAtLoginOrOnboarding) {
            debugLog(TAG, '[openChannelByExtras] 当前在登录/引导页，忽略通知跳转');
            return;
        }

        EphemeralStore.setPendingJPushNotification(serverUrl, notificationData);

        const isAtHome = screensInStack.includes(Screens.HOME);

        if (!isAtHome) {
            debugLog(TAG, '[openChannelByExtras] 尚未进入 Home，保留暂存通知');
            return;
        }

        try {
            await openNotification(serverUrl, notificationData);
        } catch (error) {
            debugLog(TAG, '[openChannelByExtras] 处理失败', error);
        } finally {
            EphemeralStore.clearPendingJPushNotification();
        }
    }

    /**
     * 处理通知到达事件（notificationArrived）
     * App 前台：显示 in-app overlay；后台：原生层已展示通知，JS 无需额外处理
     */
    private async handleNotificationArrived(notification: JPushNotificationEvent) {
        const {extras} = notification;
        if (!extras) {
            return;
        }

        if (!this.loggedIn) {
            debugLog(TAG, '[handleNotificationArrived] 未登录，忽略前台通知');
            return;
        }

        if (AppState.currentState !== 'active') {
            return;
        }

        if (!hasRequiredJPushExtras(extras, notification.content)) {
            debugLog(TAG, '[handleNotificationArrived] 前台抵达但 extras 不完整');
            return;
        }

        const serverUrl = await resolveJPushServerUrl();
        if (!serverUrl) {
            debugLog(TAG, '[handleNotificationArrived] 无法解析 serverUrl');
            return;
        }

        debugLog(TAG, '[handleNotificationArrived] 前台通知到达', {
            serverUrl,
            channelId: extras.channel_id,
        });

        try {
            const notificationData = buildNotificationFromJPushExtras(notification, serverUrl, {
                userInteraction: false,
                foreground: true,
            });

            await handleInAppNotification(
                serverUrl,
                notificationData as unknown as NotificationWithData,
            );
        } catch (error) {
            debugLog(TAG, '[handleNotificationArrived] 前台通知处理失败', error);
        }
    }

    /**
     * 获取 Registration ID
     */
    private getRegistrationId() {
        JPush.getRegistrationID((result) => {
            if (result.registerID) {
                this.clearRegistrationIdRetries();
                debugLog(TAG, `获取 Registration ID 成功: ${result.registerID}`);
                this.registerId = result.registerID;
                DeviceEventEmitter.emit(Events.JPUSH_REGISTER_ID, result);

                // 部分环境下 onConnected 事件未传到 JS，有 RegistrationID 即视为已连上极光
                if (!this.connected) {
                    this.connected = true;
                    DeviceEventEmitter.emit(Events.JPUSH_CONNECT_STATUS, {connectEnable: true});
                }

                this.applyPendingUserTags();
            } else {
                debugLog(TAG, 'Registration ID 仍为空，将依赖后续重试或连接回调', result);
            }
        });
    }

    /**
     * 按系统通知权限 + 用户 notify_props.push 同步极光：
     * 权限关闭或 push=none 则停止接收；否则 init/resume 并设置别名
     */
    async syncForNotifyPush(push: UserNotifyPropsPush | string | undefined, userId: string) {
        this.lastNotifyPush = push;

        if (!userId) {
            debugLog(TAG, 'syncForNotifyPush 跳过，缺少 userId');
            return;
        }
        this.lastUserId = userId;

        debugLog(TAG, 'syncForNotifyPush 开始', {
            push,
            userId,
            initialized: this.initialized,
        });

        const systemEnabled = await areSystemNotificationsEnabled();
        this.systemNotificationsEnabled = systemEnabled;

        const shouldReceivePush = systemEnabled && push !== 'none';
        debugLog(TAG, 'syncForNotifyPush 决策', {
            systemEnabled,
            push,
            shouldReceivePush,
        });
        if (!shouldReceivePush) {
            debugLog(TAG, '停止接收极光推送', {
                push,
                systemNotificationsEnabled: systemEnabled,
            });
            this.pendingUserId = '';
            if (this.initialized) {
                this.stopPush();
            }
            return;
        }

        if (!this.initialized) {
            this.init();
        }
        this.resumePush();
        this.pendingUserId = userId;
        this.applyPendingUserTags();
        debugLog(TAG, '已按 notify_props.push 同步极光', {push, userId, hasRegistration: Boolean(this.registerId)});
    }

    /** 从系统设置返回前台时，对齐 notify_props.push 并重新同步极光 */
    private async syncOnForegroundIfLoggedIn() {
        if (!this.loggedIn || !this.lastUserId) {
            debugLog(TAG, 'syncOnForegroundIfLoggedIn 跳过', {
                loggedIn: this.loggedIn,
                hasLastUserId: Boolean(this.lastUserId),
            });
            return;
        }
        debugLog(TAG, 'syncOnForegroundIfLoggedIn 重新同步', {
            push: this.lastNotifyPush,
            userId: this.lastUserId,
        });
        const {syncActiveUserPushWithSystemSettings} = await import('@utils/notification/push_system_sync');
        await syncActiveUserPushWithSystemSettings();
    }

    /**
     * 设置页检测到系统通知权限变化时调用（与 notify_props.push 一并生效）
     */
    async syncForSystemNotificationPermission(push: UserNotifyPropsPush | string | undefined, userId: string) {
        await this.syncForNotifyPush(push, userId);
    }

    /**
     * Registration 连接成功（已取得 RegistrationID）后再设置别名与标签
     */
    private applyPendingUserTags() {
        if (!this.pendingUserId || !this.initialized) {
            return;
        }
        if (!this.registerId) {
            debugLog(TAG, '等待 Registration 连接成功后再设置绑定', {userId: this.pendingUserId});
            return;
        }
        this.setUserBinding(this.pendingUserId);
    }

    /**
     * 设置用户绑定（覆盖式）：alias = userId + tag = userId 双绑定。
     * 服务端插件默认推 alias；tag 作为降级目标（alias 撞 6027 名额时设备仍可收推送）。
     * @param userId 用户 ID
     */
    setUserBinding(userId: string) {
        if (!this.initialized) {
            debugLog(TAG, 'setUserBinding 跳过，JPush 尚未初始化');
            return;
        }
        if (!this.registerId) {
            debugLog(TAG, 'setUserBinding 跳过，Registration 尚未连接成功');
            return;
        }
        this.aliasRebindAttempts = 0;
        const sequence = Date.now();
        debugLog(TAG, '设置用户别名与标签', {alias: userId, tag: userId, sequence, registerId: this.registerId});
        JPush.setAlias({sequence, alias: userId});
        JPush.updateTags({sequence: sequence + 1, tags: [userId]});
    }

    /**
     * 6027 自愈：请求插件清空该别名的全部设备绑定（清掉卸载残留的死绑定），稍候重试 setAlias。
     * 最多重试 2 次，避免清理不生效时无限循环；下次 setUserBinding 会重置计数。
     */
    private async rebindAliasAfterCleanup(alias: string) {
        if (this.aliasRebindAttempts >= 2) {
            debugLog(TAG, '别名重绑已达上限，等待下次启动/前台同步再试', {alias, attempts: this.aliasRebindAttempts});
            return;
        }
        this.aliasRebindAttempts++;

        try {
            const serverUrl = await resolveJPushServerUrl();
            if (!serverUrl) {
                debugLog(TAG, '别名清理跳过：无法解析 serverUrl', {alias});
                return;
            }
            const client = NetworkManager.getClient(serverUrl);
            await client.doFetch('/plugins/com.mattermost.jpush/api/alias-cleanup', {method: 'POST'});
            debugLog(TAG, '服务端别名清理完成，2 秒后重试绑定', {alias, attempts: this.aliasRebindAttempts});
            await new Promise((resolve) => setTimeout(resolve, 2000));
            JPush.setAlias({sequence: Date.now(), alias});
        } catch (error) {
            debugLog(TAG, '别名清理/重绑失败', {alias, error});
        }
    }

    /**
     * 停止推送服务（仅 Android）
     */
    stopPush() {
        if (Platform.OS === 'android') {
            debugLog(TAG, '停止推送服务');
            JPush.stopPush();
        }
    }

    /**
     * 恢复推送服务（仅 Android）
     */
    resumePush() {
        if (Platform.OS === 'android') {
            debugLog(TAG, '恢复推送服务');
            JPush.resumePush();
        }
    }

    /**
     * 是否已完成极光 SDK 初始化
     */
    isInitialized(): boolean {
        return this.initialized;
    }

    /**
     * 获取连接状态
     */
    isConnected(): boolean {
        return this.connected;
    }

    /**
     * 获取当前 Registration ID
     */
    getCurrentRegisterId(): string {
        return this.registerId;
    }
}

export default new JPushManager();
