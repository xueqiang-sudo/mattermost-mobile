// Copyright (c) 2015-present Optibot, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Declared Age Range（App Store 2.3.6 Age Assurance 合规）：
// 登录成功后 JS 侧调用 requestDeclaredAgeRange。iOS 26+ 首次调用时系统弹出
// 标准授权 sheet（界面由苹果提供，App 不自绘年龄 UI）；结果写入 UserDefaults，
// 每台设备只请求一次，之后直接返回已存值。iOS 26 以下系统无此框架，返回
// unsupported 且不缓存（设备日后升级系统可再请求）。企业协作工具不做未成年
// 功能限制，结果仅记录用于合规与审核演示。

import AgeDeclaration
import Foundation

@objc(AgeDeclarationModule)
class AgeDeclarationModule: NSObject {
    private static let storedKey = "com.optibot.ageDeclaration.result"

    @objc
    func requestDeclaredAgeRange(_ resolve: @escaping RCTPromiseResolveBlock,
                                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        let defaults = UserDefaults.standard
        if let stored = defaults.string(forKey: Self.storedKey) {
            resolve(["status": "cached", "ageRange": stored])
            return
        }

        guard #available(iOS 26.0, *) else {
            resolve(["status": "unsupported"])
            return
        }

        Task { @MainActor in
            do {
                let range = try await AgeDeclaration.requestDeclaredAgeRange()
                let value = String(describing: range)
                defaults.set(value, forKey: Self.storedKey)
                resolve(["status": "declared", "ageRange": value])
            } catch {
                // 用户拒绝分享 / 系统未设置 / 权限错误：记录后放行
                defaults.set("error:\(error.localizedDescription)", forKey: Self.storedKey)
                resolve(["status": "error", "message": error.localizedDescription])
            }
        }
    }
}
