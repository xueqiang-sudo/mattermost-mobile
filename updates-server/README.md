# Dedalix 热更新服务器部署

按你们的惯例：Claude 准备好部署包，部署由你自己执行。

## 部署步骤

### 1. 传文件到目标机器

把仓库里的 `updates-server/` 目录放到服务器（示例路径 `/opt/dedalix-updates-server`）：

```bash
scp -r updates-server root@服务器:/opt/dedalix-updates-server
```

### 2. 建存储目录并启动服务

```bash
ssh root@服务器
mkdir -p /var/opt/dedalix-updates/{manifests,bundles,assets}
cp /opt/dedalix-updates-server/dedalix-updates.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now dedalix-updates
systemctl status dedalix-updates   # 应显示 active (running)，监听 127.0.0.1:7788
```

要求：服务器装有 Node 18+（`node -v` 检查）。

### 3. DNS + 证书

- DNS 把 `update.optibot.cn` A 记录指到这台机器
- 证书（Let's Encrypt 示例）：`certbot certonly --nginx -d update.optibot.cn`

### 4. nginx（与现有 AI 代理共存）

```bash
cp /opt/dedalix-updates-server/nginx-updates.conf /etc/nginx/conf.d/update.optibot.cn.conf
nginx -t && systemctl reload nginx
```

### 5. 验证

```bash
# 无更新时应返回 204 + expo-protocol-version: 1
curl -i https://update.optibot.cn/ \
  -H 'Expo-Platform: android' \
  -H 'Expo-Runtime-Version: 2.40.0' \
  -H 'expo-channel-name: production'
```

发布第一个更新后（`node scripts/publish-update.js --dry-run` 先本地验证），同一命令应返回 200 + manifest JSON。

## 日常发布（在开发机上）

```bash
node scripts/publish-update.js                # 双平台
node scripts/publish-update.js --platform android
node scripts/publish-update.js --dry-run      # 只打包不上传
```

配置见 `scripts/updates.config.json`（从 `scripts/updates.config.example.json` 复制，填服务器地址）。

## 重要约束

1. **只能热更新 JS 代码**。新增图片/字体资源、任何原生改动（`android/`、`ios/`、带原生代码的依赖）必须发新版二进制走应用商店。
2. **runtimeVersion 绑定 App 版本号**。发新版二进制时需同步更新 4 处版本号：`android/app/build.gradle` versionName、`ios/Dedalix/Info.plist`、`app.json` 的 `expo.runtimeVersion`、`android res values/strings.xml` 的 `expo_runtime_version` + `ios/Dedalix/Expo.plist` 的 `EXUpdatesRuntimeVersion`。发布脚本会自动校验，不一致会拒绝发布。
3. 停止给某版本发更新：删掉服务器上对应的 `manifests/<channel>/<platform>/<runtime>.json` 即可，该版本用户回到内置 bundle。
