# dedalix-updates 独立镜像（自带 HTTPS + 证书，不依赖宿主机 nginx）
#
# 构建：  docker build -t dedalix-updates:1.0 .
# 导出：  docker save dedalix-updates:1.0 | gzip > dist-update/dedalix-updates-1.0.tar.gz
# 目标机：docker load 后只需挂载存储目录即可 docker run（见 README）
#
# 证书已打进镜像（/certs/，有效期至 2027-03-19）：
#   - 续期/换证书 → 重新 build 镜像，或运行时挂 -v /新证书目录:/certs:ro 覆盖内置证书
#   - 私钥在镜像内，镜像 tar 只应走 scp 等加密通道传输，不要上传公开仓库
#   - update.optibot.cn_nginx/ 证书源目录已在 .gitignore，勿提交到 git
#
# 运行时挂载：
#   /var/opt/dedalix-updates   更新存储（manifests/bundles/assets，发布脚本 rsync 到这里）

FROM node:20-alpine

WORKDIR /app
COPY server.js /app/server.js
COPY update.optibot.cn_nginx/update.optibot.cn_bundle.crt /certs/fullchain.pem
COPY update.optibot.cn_nginx/update.optibot.cn.key /certs/privkey.pem
RUN chmod 600 /certs/privkey.pem

# 以 root 运行：存储目录无需额外授权即可读写。暴露面仅 9443 端口上的更新服务。
ENV UPDATES_HOST=0.0.0.0 \
    UPDATES_PORT=9443 \
    UPDATES_TLS_CERT=/certs/fullchain.pem \
    UPDATES_TLS_KEY=/certs/privkey.pem

EXPOSE 9443

CMD ["node", "/app/server.js"]
