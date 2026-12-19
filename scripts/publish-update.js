#!/usr/bin/env node
/**
 * Dedalix 热更新发布脚本（在开发机上运行；Node 18+）。
 *
 * 用法：
 *   node scripts/publish-update.js                      # 双平台（android+ios）发布到配置的服务器
 *   node scripts/publish-update.js --platform android   # 只发 android
 *   node scripts/publish-update.js --dry-run            # 只打包不上传，产物在 dist-update/publish/
 *
 * 步骤：
 *   1. 校验 app.json 的 runtimeVersion 与 android versionName / ios CFBundleShortVersionString 一致
 *   2. DEDALIX_UPDATES_EXPORT=1 npx expo export 打出各平台 Hermes bundle + 哈希资源
 *   3. 构造 expo-updates 协议 manifest（hash = base64url(SHA-256)）
 *   4. 组装发布目录 manifests/ bundles/ assets/，rsync/scp 上传到更新服务器
 *
 * 配置：scripts/updates.config.json（domain / sshHost / remoteRoot / channel）
 *      上传方式默认 rsync（不可用时退回 scp -r），走 SSH，国内→国内。
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist-update');
const PUBLISH = path.join(DIST, 'publish');

// ---------- 参数 ----------

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
let platformArg = 'both';
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--platform') {
        platformArg = args[i + 1];
    }
}
const PLATFORMS = platformArg === 'both' ? ['android', 'ios'] : [platformArg];
if (PLATFORMS.some((p) => !['android', 'ios'].includes(p))) {
    console.error('用法: node scripts/publish-update.js [--platform android|ios|both] [--dry-run]');
    process.exit(1);
}

// ---------- 配置 ----------

const CONFIG_PATH = path.join(__dirname, 'updates.config.json');
if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`缺少配置文件 ${CONFIG_PATH}，请参照 scripts/updates.config.example.json 创建`);
    process.exit(1);
}
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const {domain, sshHost, remoteRoot, channel = 'production'} = config;
if (!domain || !sshHost || !remoteRoot) {
    console.error('updates.config.json 缺少 domain / sshHost / remoteRoot');
    process.exit(1);
}
const publicUrl = domain.replace(/\/+$/, '');

// ---------- 版本校验（防 runtimeVersion 与 App 版本号脱钩） ----------

const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const runtimeVersion = appJson.expo && appJson.expo.runtimeVersion;
if (!runtimeVersion) {
    console.error('app.json 缺少 expo.runtimeVersion');
    process.exit(1);
}

function assertPlatformVersion(platform, actual, source) {
    if (actual !== runtimeVersion) {
        console.error(
            `版本不一致：app.json runtimeVersion=${runtimeVersion}，${source}=${actual}。\n` +
            '纯 JS 热更新必须与线上二进制版本号一致；发了新二进制请同步更新 app.json / strings.xml / Expo.plist 三处版本。'
        );
        process.exit(1);
    }
    console.log(`[check] ${platform}: runtimeVersion ${runtimeVersion} ✓`);
}

const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
const androidVersion = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1];
if (PLATFORMS.includes('android')) {
    assertPlatformVersion('android', androidVersion, 'android versionName');
}

if (PLATFORMS.includes('ios')) {
    const plist = fs.readFileSync(path.join(ROOT, 'ios/Dedalix/Info.plist'), 'utf8');
    const iosVersion = (plist.match(/CFBundleShortVersionString<\/key>\s*<string>([^<]+)</) || [])[1];
    assertPlatformVersion('ios', iosVersion, 'ios CFBundleShortVersionString');
    const expoPlist = fs.readFileSync(path.join(ROOT, 'ios/Dedalix/Expo.plist'), 'utf8');
    const plistRuntime = (expoPlist.match(/EXUpdatesRuntimeVersion<\/key>\s*<string>([^<]+)</) || [])[1];
    if (plistRuntime !== runtimeVersion) {
        console.error(`ios/Dedalix/Expo.plist EXUpdatesRuntimeVersion=${plistRuntime} 与 app.json 不一致`);
        process.exit(1);
    }
}

// ---------- 打包 ----------

fs.rmSync(DIST, {recursive: true, force: true});
fs.rmSync(PUBLISH, {recursive: true, force: true});

const sha256Base64Url = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('base64url');

function exportPlatform(platform) {
    const outDir = path.join(DIST, platform);
    console.log(`\n[export] ${platform}: npx expo export ...`);
    execFileSync(
        'npx',
        ['expo', 'export', '--platform', platform, '--output-dir', outDir],
        {cwd: ROOT, stdio: 'inherit', env: {...process.env, DEDALIX_UPDATES_EXPORT: '1'}}
    );
    return outDir;
}

function buildManifest(platform, outDir) {
    const metadata = JSON.parse(fs.readFileSync(path.join(outDir, 'metadata.json'), 'utf8'));
    const fileMetadata = metadata.fileMetadata[platform];
    if (!fileMetadata) {
        throw new Error(`metadata.json 缺少 ${platform} 的 fileMetadata`);
    }

    const updateId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    // launchAsset（Hermes bundle）
    const bundleRel = fileMetadata.bundle;
    const bundleFile = path.join(outDir, bundleRel);
    const bundleName = path.basename(bundleRel);
    const launchAsset = {
        hash: sha256Base64Url(bundleFile),
        key: bundleName,
        type: 'hbc',
        url: `${publicUrl}/bundles/${updateId}/${bundleName}`,
    };
    // 归档到发布目录
    const bundleDest = path.join(PUBLISH, 'bundles', updateId, bundleName);
    fs.mkdirSync(path.dirname(bundleDest), {recursive: true});
    fs.copyFileSync(bundleFile, bundleDest);

    // assets（哈希命名，跨平台共享，重复文件只上传一份）
    const assets = [];
    for (const asset of fileMetadata.assets || []) {
        const file = path.join(outDir, asset.path);
        const name = path.basename(asset.path);
        const dest = path.join(PUBLISH, 'assets', name);
        fs.mkdirSync(path.dirname(dest), {recursive: true});
        if (!fs.existsSync(dest)) {
            fs.copyFileSync(file, dest);
        }
        assets.push({
            hash: sha256Base64Url(file),
            key: name,
            // iOS 客户端解析 assets 时 fileExtension 为必填字段（ExpoUpdatesUpdate.swift
            // requiredValue），缺失会导致 manifest 解析崩溃；type 为 Android/协议侧字段
            fileExtension: asset.ext || 'bin',
            type: asset.ext || 'bin',
            url: `${publicUrl}/assets/${name}`,
        });
    }

    const manifest = {
        id: updateId,
        createdAt,
        runtimeVersion,
        assets,
        launchAsset,
    };

    const manifestDir = path.join(PUBLISH, 'manifests', channel, platform);
    fs.mkdirSync(manifestDir, {recursive: true});
    const manifestPath = path.join(manifestDir, `${runtimeVersion}.json`);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
    console.log(`[manifest] ${platform}: id=${updateId} bundle=${bundleName}(${(fs.statSync(bundleFile).size / 1048576).toFixed(1)}MB) assets=${assets.length}`);
    return manifest;
}

for (const platform of PLATFORMS) {
    const outDir = exportPlatform(platform);
    buildManifest(platform, outDir);
}

// ---------- 上传 ----------

if (DRY_RUN) {
    console.log(`\n[dry-run] 发布产物在 ${PUBLISH}（未上传）`);
    console.log('目录结构：manifests/ bundles/ assets/，可直接手工拷到服务器 ' + remoteRoot);
    process.exit(0);
}

function run(cmd, rest) {
    execFileSync(cmd, rest, {stdio: 'inherit'});
}

console.log(`\n[upload] ${sshHost}:${remoteRoot}`);
fs.mkdirSync(PUBLISH, {recursive: true});
try {
    run('rsync', ['-av', '--partial', `${PUBLISH}/`, `${sshHost}:${remoteRoot}/`]);
} catch (e) {
    console.log('rsync 不可用，改用 scp ...');
    run('ssh', [sshHost, `mkdir -p ${remoteRoot}/manifests ${remoteRoot}/bundles ${remoteRoot}/assets`]);
    run('scp', ['-r', `${PUBLISH}/manifests`, `${PUBLISH}/bundles`, `${PUBLISH}/assets`, `${sshHost}:${remoteRoot}/`]);
}

console.log('\n发布完成 ✓');
console.log(`manifest: ${publicUrl}/ (channel=${channel}, runtime=${runtimeVersion})`);
console.log('用户下次启动 App 时自动获取；已在运行中的 App 重启后生效。');
