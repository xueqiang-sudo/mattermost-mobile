// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

// 热更新打包（npx expo export，由发布脚本设置 DEDALIX_UPDATES_EXPORT=1）需要
// expo 序列化器输出带资源哈希的 bundle；日常 APK/IPA 构建仍走 RN 默认配置
const defaultConfig = process.env.DEDALIX_UPDATES_EXPORT === '1'
    ? require('expo/metro-config').getDefaultConfig(__dirname)
    : getDefaultConfig(__dirname);

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = {
    server: {
        // "start": "node scripts/with-env.js react-native start --host 127.0.0.1 --reset-cache --client-logs",
        // RN 0.77 默认关闭；配合 start 脚本的 --client-logs 将 JS 日志转发到 Metro 终端
        forwardClientLogs: true,
    },
    transformer: {
        babelTransformerPath: require.resolve('react-native-svg-transformer/react-native'),
        // expo-updates 热更新要求：为资源计算哈希（构建期内嵌 manifest 与更新导出都依赖）
        assetPlugins: ['expo-asset/tools/hashAssetFiles'],
    },
    resolver: {
        ...defaultConfig.resolver,
        assetExts: defaultConfig.resolver.assetExts.filter((ext) => ext !== 'svg'),
        sourceExts: [...defaultConfig.resolver.sourceExts, 'svg'],
        extraNodeModules: {
            events: require.resolve('events'),
        },
    },
};

module.exports = mergeConfig(defaultConfig, config);
