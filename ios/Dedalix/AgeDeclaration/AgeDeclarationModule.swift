// Copyright (c) 2015-present Optibot, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Declared Age Range（App Store 2.3.6 Age Assurance 合规）：
// 登录成功后 JS 侧调用 requestDeclaredAgeRange。iOS 26+ 首次调用时系统弹出
// 标准授权 sheet（界面由苹果提供，需从当前 ViewController 呈现）；结果写入
// UserDefaults，每台设备只请求一次，之后直接返回已存值。iOS 26 以下系统无
// 此框架，返回 unsupported 且不缓存（设备日后升级系统可再请求）。企业协作
// 工具不做未成年功能限制，结果仅记录用于合规与审核演示。
// 框架真名为 DeclaredAgeRange（不是 AgeDeclaration），API 与官方
// expo-age-range 包同源：AgeRangeService.shared.requestAgeRange(ageGates:in:)。
// 需 entitlement：com.apple.developer.declared-age-range（见 Dedalix.entitlements）。

import DeclaredAgeRange
import Foundation

@objc(AgeDeclarationModule)
class AgeDeclarationModule: NSObject, RCTBridgeModule {
    // RCTBridgeModule @required：模块 JS 名（与 .m 的 RCT_EXTERN_MODULE 注册同名；
    // 运行时若 category 的空名实现生效，桥会回退到类名，结果一致）
    @objc
    public static func moduleName() -> String {
        return "AgeDeclarationModule"
    }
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
            guard let viewController = RCTPresentedViewController() else {
                defaults.set("error:no presenter", forKey: Self.storedKey)
                resolve(["status": "error", "message": "no presenting view controller"])
                return
            }

            do {
                // 单闸门 18（成年）：企业协作工具只关心成年与否
                let response = try await AgeRangeService.shared.requestAgeRange(
                    ageGates: 18,
                    nil,
                    nil,
                    in: viewController
                )
                switch response {
                case .sharing(let range):
                    let value = "lower=\(range.lowerBound)" + (range.upperBound.map { " upper=\($0)" } ?? "")
                    defaults.set(value, forKey: Self.storedKey)
                    resolve(["status": "declared", "ageRange": value])
                case .declinedSharing:
                    defaults.set("declined", forKey: Self.storedKey)
                    resolve(["status": "declined"])
                @unknown default:
                    defaults.set("unknown", forKey: Self.storedKey)
                    resolve(["status": "unknown"])
                }
            } catch AgeRangeService.Error.notAvailable {
                defaults.set("error:notAvailable", forKey: Self.storedKey)
                resolve(["status": "error", "message": "notAvailable"])
            } catch AgeRangeService.Error.invalidRequest {
                defaults.set("error:invalidRequest", forKey: Self.storedKey)
                resolve(["status": "error", "message": "invalidRequest"])
            } catch {
                defaults.set("error:\(error.localizedDescription)", forKey: Self.storedKey)
                resolve(["status": "error", "message": error.localizedDescription])
            }
        }
    }
}
