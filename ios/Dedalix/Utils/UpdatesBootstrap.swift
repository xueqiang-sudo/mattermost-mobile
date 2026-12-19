// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import EXUpdates

/**
 expo-updates 热更新引导（自定义初始化模式，ios/Podfile.properties.json 的
 updatesCustomInit=true 关闭了 expo 的自动接管）。

 背景：本 App iOS 用 ReactNativeNavigation 的 bootstrapWithDelegate 同步创建
 RCTBridge，创建时会立即向 delegate 索要 sourceURLForBridge；而 expo-updates
 的启动流程是异步的（后台队列读 SQLite 选出缓存的更新）。若先 bootstrap，
 只能拿到内置 main.jsbundle，缓存的更新永远不会被用上。

 做法（release 启动）：
 1. 先初始化并 start AppController；
 2. 等 appController(_:didStartWithSuccess:) 回调（launchAssetUrl 就绪）后再
    回调 AppDelegate 去 bootstrap RNN，此时 sourceURLForBridge 返回缓存更新
    的 bundle 路径（见 AppDelegate.mm）；
 3. 兜底：回调 2 秒未到也放行，用内置 bundle 启动，保证不因更新流程卡死启动。
 */
@objcMembers
public final class UpdatesBootstrap: NSObject, AppControllerDelegate {

    @objc public static let shared = UpdatesBootstrap()

    private var bootstrapHandler: (() -> Void)?
    private var didBootstrap = false

    private override init() {
        super.init()
    }

    /**
     release 启动入口：启动更新控制器，就绪后（或 2s 兜底超时后）执行
     bootstrapHandler（其中创建 RNN bridge）。DEBUG 构建不调用本方法。
     */
    @objc public func start(launchOptions: [AnyHashable: Any]?, bootstrapHandler: @escaping () -> Void) {
        self.bootstrapHandler = bootstrapHandler
        AppController.initializeWithoutStarting()
        let controller = AppController.sharedInstance
        guard controller.isActiveController else {
            // 配置无效或被禁用（如缺少 Expo.plist）：直接走内置 bundle
            finishBootstrap()
            return
        }
        controller.delegate = self
        controller.start()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
            self?.finishBootstrap()
        }
    }

    // MARK: AppControllerDelegate

    public func appController(_ appController: AppControllerInterface, didStartWithSuccess success: Bool) {
        // controllerQueue 回调线程 → 切回主线程做启动收尾
        DispatchQueue.main.async { [weak self] in
            self?.finishBootstrap()
        }
    }

    // MARK: 供 AppDelegate.sourceURLForBridge 使用

    /** 缓存更新的 bundle 路径；不可用返回 nil（调用方回退内置 bundle） */
    @objc public static func launchAssetUrl() -> URL? {
        guard AppController.isInitialized() else {
            return nil
        }
        let controller = AppController.sharedInstance
        guard controller.isActiveController else {
            return nil
        }
        return controller.launchAssetUrl()
    }

    // MARK: Private

    private func finishBootstrap() {
        guard !didBootstrap else {
            return
        }
        didBootstrap = true
        let handler = bootstrapHandler
        bootstrapHandler = nil
        handler?()
    }
}
