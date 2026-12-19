#!/usr/bin/env node
/**
 * Dedalix 热更新（expo-updates 协议）更新服务器 — 单文件实现，无第三方依赖。
 *
 * 部署位置：你的国内服务器（与 AI 代理共用 nginx，见 nginx-updates.conf）。
 * 客户端：App 内置的 expo-updates SDK（android/ios），配置见 app.json 与原生工程。
 *
 * 协议（Expo Updates spec v1，与 SDK 52 客户端实现逐字段核对）：
 * - App 启动时 GET <updates.url>，请求头带：
 *     Expo-Platform: android|ios
 *     Expo-Runtime-Version: <App 版本号，如 2.40.0>
 *     expo-channel-name: production   （来自 App 内置 request headers）
 * - 本服务响应二选一：
 *     204（无更新）+ 头 expo-protocol-version: 1
 *     200 + application/expo+json + manifest JSON + 头 expo-protocol-version: 1
 *   客户端拿到 manifest 后自行按 id 比对去重，无需服务器做 304/ETag。
 * - 静态资源 /bundles/... /assets/... 由本服务或 nginx 直接提供（哈希命名，不可变）。
 *
 * 存储布局（发布脚本 scripts/publish-update.js 生成并上传）：
 *   <UPDATES_ROOT>/manifests/<channel>/<platform>/<runtimeVersion>.json  # 完整 manifest
 *   <UPDATES_ROOT>/bundles/<updateId>/<bundle 文件>
 *   <UPDATES_ROOT>/assets/<哈希文件>
 *
 * 运行：node server.js
 * 环境变量：UPDATES_ROOT（默认 /var/opt/dedalix-updates）
 *           UPDATES_HOST / UPDATES_PORT（默认 127.0.0.1:7788，供 nginx 反代）
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.UPDATES_ROOT || '/var/opt/dedalix-updates';
const HOST = process.env.UPDATES_HOST || '0.0.0.0';
const PORT = parseInt(process.env.UPDATES_PORT || '9443', 10);
const TLS_CERT = process.env.UPDATES_TLS_CERT || '';
const TLS_KEY = process.env.UPDATES_TLS_KEY || '';
const PROTOCOL_VERSION = '1';

/** 防路径穿越：确保解析后的路径仍在 ROOT 内 */
function safeJoin(root, ...segments) {
    const resolved = path.resolve(root, ...segments);
    if (!resolved.startsWith(path.resolve(root) + path.sep) && resolved !== path.resolve(root)) {
        return null;
    }
    return resolved;
}

function sendNoUpdate(res) {
    res.writeHead(204, {'expo-protocol-version': PROTOCOL_VERSION});
    res.end();
}

/**
 * manifest 端点：按请求头定位 manifests/<channel>/<platform>/<runtime>.json。
 * 任一维度缺失即视为该版本无更新（204），App 继续用内置/已缓存 bundle。
 */
function handleManifestRequest(req, res) {
    const platform = (req.headers['expo-platform'] || '').toLowerCase();
    const runtimeVersion = req.headers['expo-runtime-version'] || '';
    const channel = (req.headers['expo-channel-name'] || 'production').trim();

    if (!platform || !runtimeVersion) {
        // 非 expo-updates 客户端（浏览器探测等）：也按无更新处理
        sendNoUpdate(res);
        return;
    }

    const manifestPath = safeJoin(ROOT, 'manifests', channel, platform, `${runtimeVersion}.json`);
    if (!manifestPath || !fs.existsSync(manifestPath)) {
        console.log(`[manifest] 无更新: channel=${channel} platform=${platform} runtime=${runtimeVersion}`);
        sendNoUpdate(res);
        return;
    }

    fs.readFile(manifestPath, (err, data) => {
        if (err) {
            console.error(`[manifest] 读取失败: ${manifestPath}`, err.message);
            sendNoUpdate(res);
            return;
        }
        console.log(`[manifest] 返回更新: channel=${channel} platform=${platform} runtime=${runtimeVersion} (${data.length} bytes)`);
        res.writeHead(200, {
            'expo-protocol-version': PROTOCOL_VERSION,
            'Content-Type': 'application/expo+json; charset=utf-8',
            'Cache-Control': 'no-store',
        });
        res.end(data);
    });
}

/** 静态资源：/bundles/... 与 /assets/...（哈希命名不可变，可长缓存） */
function handleStaticRequest(req, res, urlPath) {
    // 去掉前导斜杠，避免 path.resolve 把 url 当绝对路径跳出 ROOT；拒绝目录回溯
    const relative = urlPath.replace(/^\/+/, '');
    if (relative.split('/').some((seg) => seg === '..')) {
        console.log(`[static] 拒绝路径回溯: ${urlPath}`);
        res.writeHead(404, {'Content-Type': 'text/plain'});
        res.end('not found');
        return;
    }
    const filePath = safeJoin(ROOT, relative);
    if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        console.log(`[static] 404: ${urlPath}`);
        res.writeHead(404, {'Content-Type': 'text/plain'});
        res.end('not found');
        return;
    }
    console.log(`[static] 200: ${urlPath} (${fs.statSync(filePath).size} bytes)`);
    res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
}

const handler = (req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    try {
        if (urlPath === '/' || urlPath === '/manifest' || urlPath === '/manifest/') {
            handleManifestRequest(req, res);
        } else if (urlPath.startsWith('/bundles/') || urlPath.startsWith('/assets/')) {
            handleStaticRequest(req, res, urlPath);
        } else {
            res.writeHead(404, {'Content-Type': 'text/plain'});
            res.end('not found');
        }
    } catch (e) {
        console.error('[server] 处理请求出错:', e);
        if (!res.headersSent) {
            sendNoUpdate(res);
        }
    }
};

// HTTPS 模式（独立部署、无 nginx 时）：设置 UPDATES_TLS_CERT / UPDATES_TLS_KEY 即启用，
// 此时 PORT 上跑 https。注意：证书续期后需 docker restart 重新加载（Node 启动时读取证书）。
if (TLS_CERT && TLS_KEY) {
    https.createServer(
        {cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY)},
        handler
    ).listen(PORT, HOST, () => {
        console.log(`dedalix-updates HTTPS 已启动: https://${HOST}:${PORT}`);
        console.log(`存储目录: ${ROOT}`);
    });
} else {
    http.createServer(handler).listen(PORT, HOST, () => {
        console.log(`dedalix-updates 服务已启动: http://${HOST}:${PORT}`);
        console.log(`存储目录: ${ROOT}`);
    });
}
