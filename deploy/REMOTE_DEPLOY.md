# ArkheOS 远程安全部署指南 / Remote Secure Deployment Guide

默认情况下，ArkheOS 仅绑定 `127.0.0.1`（纯本机运行，零公网暴露）。
当你需要把同一台服务部署到云主机 / 团队内网服务器，供跨时区团队、独立用户或多空间隔离使用时，按以下步骤开启**远程安全模式**。

## 1. 安全红线与必需环境变量

| 环境变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `ARKHE_BIND_HOST` | 设为 `0.0.0.0` 开启容器/远程监听；未设置或非 `0.0.0.0` 时仅绑定 `127.0.0.1` 或私有局域网 IP | `127.0.0.1` |
| `ARKHE_ACCESS_SECRET` | **强访问口令（至少 16 位，推荐 32+ 位随机十六进制）**。若设 `0.0.0.0` 但未提供此变量，服务会自动生成 64 位强随机令牌写入 `.arkhe/token`，绝不无鉴权暴露公网 | 自动生成 64 位 hex |
| `ARKHE_PUBLIC_ORIGIN` | 你的公网 HTTPS 域名（如 `https://arkhe.example.com`），用于生成真人邀请短链、二维码、3 分钟手机问卷链接、只读简报分享链接与 ArkheCamp 跳转链接 | 兼容 `X-Forwarded-Proto` + `X-Forwarded-Host` |
| `ARKHE_PORT` | 服务监听端口 | `8787` |
| `ARKHE_NO_OPEN` | 设为 `1` 禁止服务端自动拉起本机浏览器 | `0`（Docker 内默认为 `1`） |

生成强密钥示例：

```bash
export ARKHE_ACCESS_SECRET="$(openssl rand -hex 32)"
export ARKHE_PUBLIC_ORIGIN="https://arkhe.example.com"
```

## 2. 使用 Docker Compose + Caddy 自动 HTTPS 启动

1. 复制并修改 `deploy/Caddyfile.example` 中的域名 `arkhe.example.com` 为你的真实域名。
2. 启动服务：

```bash
ARKHE_ACCESS_SECRET="$(openssl rand -hex 32)" \
ARKHE_PUBLIC_ORIGIN="https://arkhe.example.com" \
docker compose -f docker-compose.remote.yml up -d --build
```

3. SSE 实时流注意事项：
   - 反代层必须关闭响应缓冲（Caddy 中为 `flush_interval -1`，Nginx 中为 `proxy_buffering off; proxy_cache off;`），并透传 `X-Forwarded-Proto` 与 `X-Forwarded-Host`。

## 3. 多工作区隔离（Workspace Spaces）

同一台远程服务器可安全服务多位独立用户或不同项目团队，彼此会话、账本与私密心智教练完全隔离：

```bash
curl -X POST https://arkhe.example.com/api/workspaces/auth \
  -H 'content-type: application/json' \
  -d '{"workspaceCode":"team-alpha","passcode":"your-strong-passcode"}'
```

- 首次认证会创建该工作区并返回作用域令牌 `workspaceToken`（通过 `X-Arkhe-Token` 请求头使用）。
- 不同 `workspaceCode` 之间的会话列表、详情、SSE 与私密心智教练严格隔离（跨空间访问返回 `403`）。

## 4. 跨时区异步协作与只读脱敏简报

- **跨时区异步盲投**：调用 `POST /api/sessions/:id/blind-vote/start` 时传 `durationSeconds: 0`（或 `durationSec: 0`），关闭 30 秒强制倒计时，所有人投完自动开票或由房主手动开票。
- **只读脱敏简报分享**：调用 `POST /api/sessions/:id/share-brief`（可选 `maskAmounts: true` 与 `expiresInHours`），生成限期公开只读链接 `GET /api/shared/:token`，服务端强制剥离私密心智教练与谈判预演。
- **ArkheCamp 跨系统接入**：调用 `POST /api/bridge/camp-import` 传入项目与三情景现金流 JSON，自动创建 `spark` 或 `executive` 讨论会话并返回直达链接。
