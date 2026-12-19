# Dedalix 热更新服务器部署

按你们的惯例：Claude 准备好部署包，部署由你自己执行。

三种部署形态，**当前选择第一种**：

- **独立镜像 + 自带 HTTPS（当前方案）**：不依赖目标机器任何 nginx，独占 9443 端口。
  镜像已在本机构建导出，见「独立镜像部署步骤」。
- nginx 跑在 docker 容器里（复用其反代）：用 `docker-compose.yml` + `nginx-updates-docker.conf`（备选）
- 宿主机 nginx（少见）：用 `dedalix-updates.service` + `nginx-updates.conf`（备选）

## 独立镜像部署步骤（当前方案：证书已打进镜像）

服务地址：`https://update.optibot.cn:9443`（已写死进 App，见 app.json / AndroidManifest / Expo.plist）

### 0. 准备

本机已产出（dist-update/ 已 gitignore）：
- 镜像包：`dist-update/dedalix-updates-1.1.tar.gz`（node:20-alpine + server.js + 内置证书）

目标机器要求：装有 docker，9443 端口空闲。

### 1. 传到目标机器（只需一个文件）

```bash
scp dist-update/dedalix-updates-1.1.tar.gz root@目标机器:/opt/
```

### 2. 目标机器上执行

```bash
ssh root@目标机器
docker load < /opt/dedalix-updates-1.1.tar.gz

# 存储目录（发布脚本会 rsync 到这里）
mkdir -p /var/opt/dedalix-updates/{manifests,bundles,assets}

docker run -d --name dedalix-updates --restart always \
  -p 9443:9443 \
  -v /var/opt/dedalix-updates:/var/opt/dedalix-updates \
  dedalix-updates:1.1

docker logs dedalix-updates   # 应显示「HTTPS 已启动: https://0.0.0.0:9443」
```

### 3. DNS

`update.optibot.cn` A 记录 → 目标机器公网 IP。

### 4. 验证（任意机器）

```bash
curl -i https://update.optibot.cn:9443/ \
  -H 'Expo-Platform: android' \
  -H 'Expo-Runtime-Version: 2.40.0' \
  -H 'expo-channel-name: production'
# 无更新：HTTP 204 + 头 expo-protocol-version: 1
# 发布过更新后：HTTP 200 + manifest JSON
```

### 5. 证书续期（有效期至 2027-03-19）

内置证书到期/换新后二选一：

```bash
# 方式A：重新构建镜像（在开发机，然后照步骤 1-2 重传重跑）
cd updates-server && docker build -t dedalix-updates:1.2 . && docker save dedalix-updates:1.2 | gzip > ../dist-update/dedalix-updates-1.2.tar.gz

# 方式B：不重做镜像，运行时挂载覆盖内置证书
docker rm -f dedalix-updates
mkdir -p /opt/dedalix-certs
# 新证书放成 fullchain.pem / privkey.pem
docker run -d --name dedalix-updates --restart always \
  -p 9443:9443 \
  -v /var/opt/dedalix-updates:/var/opt/dedalix-updates \
  -v /opt/dedalix-certs:/certs:ro \
  dedalix-updates:1.1
# 两种方式换证书后都需保证容器（重新）启动，Node 在启动时读证书
```

### 安全注意

- 镜像内含私钥：镜像 tar 只走 scp 等加密通道，不要放公开可下载的地方
- 证书源目录 `updates-server/update.optibot.cn_nginx/` 已加入 .gitignore，**不要提交到 git**

## docker 部署步骤（备选：复用 nginx 容器反代，不占用独立端口）

### 1. 传文件

把仓库 `updates-server/` 目录放到目标机器（示例 `/opt/dedalix-updates-server`）：

```bash
scp -r updates-server root@目标机器:/opt/dedalix-updates-server
```

### 2. 建存储目录

```bash
ssh root@目标机器
mkdir -p /var/opt/dedalix-updates/{manifests,bundles,assets}
```

### 3. 找到 nginx 容器的 docker 网络名，改 docker-compose.yml

```bash
docker ps                       # 找到 nginx 容器名
docker inspect <nginx容器名> --format '{{json .NetworkSettings.Networks}}'
```

把 `docker-compose.yml` 里的 `name: nginx-net` 改成实际网络名，然后：

```bash
cd /opt/dedalix-updates-server && docker compose up -d
docker logs dedalix-updates     # 应显示「服务已启动 ... 监听 7788」
```

### 4. DNS + 证书

- DNS 把 `update.optibot.cn` A 记录指到这台机器
- 签证书（如果宿主机有 certbot）：`certbot certonly --standalone` 需要 80 端口空闲时短暂停 nginx 容器；
  或用你机器上现有的签证书方式。证书文件要能被 nginx 容器读到（保持现有挂载习惯，挂新域名证书进容器）。

### 5. nginx 容器加 server block

把 `nginx-updates-docker.conf` 复制到 nginx 容器挂载的 conf.d 目录（按你现有挂载路径，典型是宿主机
`/etc/nginx/conf.d/` 或 compose 里 volumes 挂的目录），确认其中证书路径改成容器内实际路径，然后：

```bash
docker exec <nginx容器名> nginx -t
docker exec <nginx容器名> nginx -s reload
```

### 6. 验证（在任意机器）

```bash
curl -i https://update.optibot.cn:9443/ \
  -H 'Expo-Platform: android' \
  -H 'Expo-Runtime-Version: 2.40.0' \
  -H 'expo-channel-name: production'
# 无更新时：HTTP 204 + 头 expo-protocol-version: 1
# 发布过更新后：HTTP 200 + manifest JSON
```

## 宿主机 nginx 部署步骤（备选）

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
curl -i https://update.optibot.cn:9443/ \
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
