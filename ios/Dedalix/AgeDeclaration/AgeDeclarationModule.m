// Copyright (c) 2015-present Optibot, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(AgeDeclarationModule, NSObject)

RCT_EXTERN_METHOD(requestDeclaredAgeRange:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
