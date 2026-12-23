<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

<h1 align="center">源策 · ArkheOS</h1>

<p align="center">
  <strong>本地优先的多人商业决策与投前风险测算工作台</strong><br />
  9 席固定顾问团 · 5 席代码级否决权 · 服务端证据锁定 · Excalidraw + Yjs 多人实时白板 · 内置 2–8 人 WebRTC 语音与共享屏 · 团队匿名盲投 · 12 项五币种同步测算工具 · 可倒带合伙人谈判演练
</p>

<p align="center">
  <a href="https://github.com/jiangweiken22-cmd/arkhe-os/actions/workflows/ci.yml"><img src="https://github.com/jiangweiken22-cmd/arkhe-os/actions/workflows/ci.yml/badge.svg" alt="CI 状态" /></a>
  <a href="https://github.com/jiangweiken22-cmd/arkhe-os/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/Release-v1.0.0-2563eb.svg" alt="Release v1.0.0" /></a>
  <a href="https://jiangweiken22-cmd.github.io/arkhe-os/?lang=zh"><img src="https://img.shields.io/badge/在线视频展映-中文_%7C_EN_1080p-0f766e.svg" alt="在线双语演示视频" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-3355e0.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933.svg?logo=nodedotjs&logoColor=white" alt="Node.js >= 22.13" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178c6.svg?logo=typescript&logoColor=white" alt="TypeScript 5.7" />
  <img src="https://img.shields.io/badge/MCP-7%20个本地%20Stdio%20工具-7c3aed.svg" alt="本地 MCP 服务" />
  <img src="https://img.shields.io/badge/语言-简体中文%20%7C%20繁體中文%20%7C%20English-0ea5e9.svg" alt="多语言" />
</p>

---

## 双语功能演示视频

点击下方封面图，可在浏览器中通过 HTTP Range 流式播放（支持按章节时间点跳转），也可直接从 [GitHub Release `v1.0.0`](https://github.com/jiangweiken22-cmd/arkhe-os/releases/tag/v1.0.0) 下载 `1920×1080` MP4 原片：

| English walkthrough (`06:59` · `1080p` · `76 MB`) | 中文完整功能演示 (`10:13` · `1080p` · `84 MB`) |
| :--- | :--- |
| [![Watch ArkheOS English Walkthrough](./docs/media/video-cover-en.jpg)](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=en) | [![观看源策 ArkheOS 中文功能演示](./docs/media/video-cover-zh.jpg)](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=zh) |
| **[Watch online](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=en)** · **[Download 1080p MP4](https://github.com/jiangweiken22-cmd/arkhe-os/releases/download/v1.0.0/ArkheOS-Overview-EN.mp4)** | **[在线观看](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=zh)** · **[下载 1080p MP4](https://github.com/jiangweiken22-cmd/arkhe-os/releases/download/v1.0.0/ArkheOS-Overview-ZH.mp4)** |
| **Chapters:** `00:00` Pre-investment review failure modes · `00:51` Bilingual UI & 7 templates · `01:33` 5-question intake gate & local SQLite · `02:14` 9 seats, 5 hard vetoes & evidence lock · `03:07` Partner model & rewindable rehearsal · `03:27` Excalidraw+Yjs whiteboard, WebRTC audio & blind votes · `04:20` 12 synced 5-currency calculators & stop-loss · `04:53` 60-buyer simulation & redacted briefs · `05:31` Remote adult use cases & paid human mentors | **章节：** `00:00` 投前评估常见盲区 · `00:44` 双语入口与现状对照基准 · `01:29` 立项五问门禁与本地存储 · `02:24` 9 席顾问、5 席否决权与证据锁定 · `03:16` 合伙人画像 10 题盲测与可倒带谈判 · `03:56` 多人实时白板送审 · `04:36` WebRTC 语音共享屏与匿名盲投 · `05:25` 五币种 12 项同步测算与现金流止损 · `06:17` 60 人买方意愿模拟与脱敏简报 · `07:13` 远程成人四大场景与付费真人导师 |

---

## 界面概览

| 9 席顾问团、立项五问门禁与五币种测算工具 | 5 席代码级否决权与服务端证据锁定 |
| :--- | :--- |
| ![9 席顾问团与立项五问门禁](./docs/media/shot-zh-01.jpg) | ![5 席代码级否决权与服务端证据锁定](./docs/media/shot-zh-02.jpg) |
| 进入正式评审前要求明确填写最大亏损上限与唯一全职负责人，模糊填项会被直接拦截；右侧五币种（`CNY / USD / EUR / GBP / SGD`）测算工具全房间实时同步。 | 法务、行业合规、跨境贸易、财税与技术 5 个席位在代码层拥有否决权；未提交新合同、批文或真实收款记录前，单靠口头反驳不会改变既有结论。 |
| **Excalidraw + Yjs 共享白板、WebRTC 语音条与合伙人谈判演练** | **60 人买方意愿模拟、价格敏感度曲线与主持人私密提示** |
| ![共享白板、WebRTC 语音条与谈判演练](./docs/media/shot-zh-03.jpg) | ![60 人买方意愿模拟与主持人私密提示](./docs/media/shot-zh-04.jpg) |
| 多人同屏编辑九宫格业务画布并脱敏提交顾问团审查，顶栏内置 2–8 人 WebRTC 语音与屏幕共享，右侧集成三源合伙人画像与可倒带谈判演练。 | 将“听起来不错、先收藏”等非承诺性反馈折算为未购买，估算保守转化区间并标注「模拟，非实证」；主持人私密提示在来宾视图与导出文件中自动剥离。 |

---

## 核心能力预览卡片

| 本地优先 AI 决策会议室 | 5 项代码级硬否决与证据锁定 | 12 项五币种同步财务测算 |
| :---: | :---: | :---: |
| ![ArkheOS 全景预览](./docs/media/social-preview-main.png) | ![ArkheOS 硬否决机制预览](./docs/media/social-preview-veto.png) | ![ArkheOS 财务测算与盲投预览](./docs/media/social-preview-finance.png) |

---

## 项目背景与定位

在投入资金启动新产品、新门店、关键招聘、长账期订单或跨境业务之前，直接用通用对话模型做评估通常会遇到四类问题：

1. **缺乏新证据也会退让**：用户一旦追问或表示自己已经决定，通用对话模型往往顺从用户立场，放弃原本提示的风险。
2. **多数票稀释致命缺陷**：多角色投票时，三四个乐观的业务席位容易掩盖单一但致命的财税、合同或行业准入问题。
3. **熟人调研客套偏差**：早期访谈中常见的“挺有意思、上线看看”会被误计为真实付费意愿。
4. **会议先入为主与敏感数据外泄**：发起人先表态后，团队成员往往不再提出反对意见；同时真实毛利率、供应商报价和客户账单不适合直接粘贴到公有云对话窗口。

源策（ArkheOS）是一套本地优先的多人商业决策与投前测算工作台。默认仅监听本机 `127.0.0.1` 并将会话、白板与账本写入 Node 内置 SQLite（`.arkhe/arkhe.db`）；需要跨地域协作时，可通过 Docker 部署在自有服务器并启用工作区口令隔离。系统在同一房间内集成了 9 席领域顾问（含 5 席代码级否决权）、`Excalidraw` + `Yjs` 多人实时白板、2–8 人 `WebRTC` 语音与屏幕共享、团队匿名盲投以及 12 项五币种同步测算工具，用于在资金投入前核算最坏现金流与退出条件。

源策（ArkheOS）属于 Arkhe 系列三个关联项目中的第一环：

```text
[1] 源策 · ArkheOS      ──►  投前审查与测算：多席位风险否决、现金流止损压测、共享白板、WebRTC 语音与可倒带谈判演练
        │
        ▼
[2] 源点少年 · ArkheCamp ──►  AI 与商业实践学习：学习 AI 与基础商业知识并动手实践，在博士团队真人老师指导下用 AI 构建与完善商业项目 idea
        │
        ▼
[3] 源创 · ArkheCoplay   ──►  作品商业周期：开发 → 上架 → 月度订阅试玩试用 → 流量共享与流量红利 → 众创众筹众付 → IP 打造 → 跨界联名变现 → 迭代裂变与新开发者
```

---

## 功能模块

### 1. 双语界面、起步模板与现状基准对照
- **顶栏中英切换（`中文` / `EN`）**：界面文案可在简体中文与英文之间即时切换，底层同时包含繁体中文语言包。
- **成人决策与少年思考双模式**：`成人决策`（`executive`）面向实际业务投资、定价、合伙与现金流核算；`少年思考`（`spark`）用于引导青少年拆解选项与识别风险，不代替使用者下结论。
- **5 张起步卡与现状机会成本基准**：从 5 类常见业务取舍场景切入，可勾选界面中的「如果不做这事」现状对照项，将“维持现有业务、保留资金与工时”设为默认参照组。暂未核实的数字可标记为待验证前提，无需强行填数。
- **立项五问门禁**：进入正式评审前，必须明确填写最大可承受亏损额（止损线）及唯一全职负责人；填写“待定”或“老板兼管”等模糊表述会被系统退回补充。
- **7 套行业顾问配置**：按软件与 AI 产品、企业服务（B2B）、电商与消费品、线下门店与餐饮、教育培训、硬件与海外出口、独立主理人与跨区业务（计入单人每周工时上限与跨区收款合规）自动装配顾问权重与核查项。

### 2. 9 席固定顾问、5 席代码级否决权与服务端证据锁定
- **9 席结构化风险审查**：9 个固定席位（总管、CEO 方向、HRD 组织分工、成本分析师，外加 5 个风控底线席位；另可按需选配最多 3 个业务前线列席顾问）分别排查方案盲区，输出判断依据、关键缺陷、改变结论所需条件以及 48 小时最小验证动作。
- **5 席代码级否决权**：法务与知识产权（`legal_ip`）、财税（`cpa`）、行业合规（`industry_compliance`）、跨境贸易合规（`intl_trade_legal`）与技术架构（`cto`）在代码层面拥有独立否决权。任一底线席位触发否决时，其他席位的赞成票无法覆盖该拦截结论。
- **服务端证据锁定**：发起人可直接向顾问发起质询或反驳，但在未提供签约合同、资质批文或真实客户收款等新增可核验事实前，服务端禁止顾问撤销否决或调高评级。若第一轮全员赞成，第二轮会自动启动 18 个月失败倒推预演（假设 18 个月后预算耗尽，反推最先失效的环节）。
- **主持人私密偏差提示**：检测到沉没成本倾向或时间压力下的仓促决策时，系统仅向房间主持人显示简短风险提示；来宾界面不可见，导出报告与公开简报会自动剔除该字段。

### 3. 合伙人立场建模、10 题留出盲测与可倒带谈判演练
- **三源合伙人画像与分歧对照卡**：支持粘贴聊天记录、发送 3 分钟 6 道题的移动端问卷供合伙人作答，并结合补充备注生成双方分歧对照卡。
- **10 题独立留出盲测**：使用 10 道留出题检验画像预测一致率。一致率达到 `>= 70%` 且显著高于随机基线时方可进入核心讨论席位；未达标时仅作为旁听席展示，并标明属于模拟推演。
- **可倒带一对一谈判演练**：正式协商预算、股权比例或报价条款前，可先与合伙人画像逐轮演练，随时点击退回任意一轮重新测试不同让步条件，并在结束后导出谈判备忘卡。

### 4. Excalidraw + Yjs 实时白板、WebRTC 语音与匿名盲投
- **多人实时白板与脱敏送审**：内置基于 `Excalidraw` 与 `Yjs` 的同端口协作白板（`/ws/collab/:sessionId`，数据持久化于本地 SQLite），显示在线成员状态并提供 3 套业务画布模板（九宫格业务画布、利弊与风险便签墙、客户付款流程图）。点击「让顾问团看这张白板」即可在本地隐去敏感文本后提取结构化摘要送交顾问审查。
- **内置语音通话与屏幕共享（2–8 人）**：讨论室顶栏提供基于 `WebRTC` 的点对点语音通话与屏幕共享，2–8 人小团队无需切换外部会议软件。未接入麦克风的成员仍可同步参与文字讨论、白板编辑与测算滑块调节。
- **限时二维码邀请与来宾权限**：生成带有效期的邀请链接与二维码；来宾进房默认为只读旁听，主持人点击「放行发言」后才开放白板编辑与算账滑块权限。
- **30 秒现场盲投或跨时区异步盲投**：支持 30 秒倒计时现场投票，或跨时区异步投票（`durationSeconds: 0`）。所有成员先独立提交结论（支持 / 有条件推进 / 暂缓）与一句话理由，锁定后再统一公开结果。
- **纯 `@真人` 对话与三方交互决策图**：仅 `@` 真人成员时 AI 席位保持静默。三方决策图将 AI 顾问、模拟买家与真人团队立场绘制在同一视图中，标出分歧节点，并支持从任意节点分叉测试备选假设。

### 5. 五币种、12 项房间同步测算工具与 12 个月现金流压测
- **5 种货币单账本切换**：支持人民币（`CNY ¥`）、美元（`USD $`）、欧元（`EUR €`）、英镑（`GBP £`）与新加坡元（`SGD S$`），同一会话共用持久化账本，适配国内核算与跨境收付。
- **12 项同步测算工具**：默认仅展开当前议题最相关的 1 项工具，按需展开全部 12 项（期望收益决策树、七角度结构化拆解、垫资与回款周期、动态合伙分股、失败倒推分析、首版功能删减清单、三个月可复制性检查、跨界扩张风险矩阵、九宫格业务体检、谈判底线准备、现状机会成本对照、历史预估偏差余量）。任一获授权成员拖动客单价、获客成本、账期或人力滑块时，房内所有屏幕同步更新并记录修改人。
- **12 个月税后现金流压测**：支持调节收入波动（`-40%` 至 `+40%`）与成本波动（`-30%` 至 `+30%`），同图对比乐观、基准、悲观三条税后现金流曲线；当悲观曲线跌破预设止损额时，图表直接标出触发止损的月份。

### 6. 60 人买方意愿模拟、5 列方案对比、链路审计与本地隐私
- **60 人买方意愿折算模拟**：按价格带与现有替代方案分层抽样模拟 60 类潜在买方，将“听着不错、先收藏”等客套回应统一折算为不购买，输出保守付费意愿区间。结果固定标注「模拟，非实证」，并附带 48 小时真实试卖回填校准表。
- **5 列平行分支对比**：将主方案与轻资产备选方案按启动资金、最大亏损额、预计回本周期、反对席位与 48 小时验证第一步并列对比。
- **推理链路审计与 42 题留出集回归门禁**：记录各席位响应耗时、模型通道切换与同质化重写日志，内置 42 条独立留出集自动化回归质量检查。
- **本地存储、脱敏、断网模式与本地文档解析**：默认仅绑定 `127.0.0.1`，所有数据存于本机 `.arkhe/arkhe.db`，无云端遥测；调用外部模型前自动隐去姓名、手机号、精确金额与创始人身份标签；支持在设置中开启纯本地断网模式（仅连接本机 `Ollama`）及自动扫描本机已安装的 AI 工具（Claude CLI、Codex CLI、本地网关、Ollama、Orca bots）；支持本地直接解析拖入的 PDF、Excel（`.xlsx`）与 CSV 账表。
- **7 工具本地 MCP 服务与 ArkheCamp 导入**：内置 stdio MCP 服务（`start_decision`、`answer`、`get_result`、`ask_advisor`、`ground_decision`、`get_rsi_status`、`orcad_status`），可接入 Claude Code、Codex 与 Orca，并提供 `/api/bridge/camp-import` 接口导入来自 ArkheCamp 的项目方案。
- **报告导出与只读简报**：支持导出剥离主持人私密提示的 Markdown 报告，或生成带有效期、可隐藏具体金额的公开只读网页简报（`#share=`）。

---

## 远程成人业务场景与付费真人导师服务

### 四类远程成人应用场景

依托中英双语切换、五币种账本、跨时区异步盲投、共享实时白板、内置 WebRTC 语音与屏幕共享，以及 Docker 多工作区隔离部署，源策（ArkheOS）与同系列的 ArkheCamp 均可远程供成人使用，覆盖四类场景：

1. **远程 AI 教学与实战演练（Remote AI Teaching & Hands-On Practice）**：讲师与成人学员在实时房间内共同绘制业务白板、语音连线讨论，并同步调整财务参数验证商业假设。
2. **AI 教育出海（Global AI Education）**：内置中英文界面、五种货币与 7 套行业模板，适配海外课程班型、国际训练营及合作教学机构。
3. **OPC 个人公司商业辅导（OPC / One-Person Company Business Coaching）**：帮助一人公司与独立创业者在投入个人积蓄与全职时间前，完成法务、财税、合规与现金流核算。
4. **跨境商业咨询服务（Cross-Border Business Advisory）**：多工作区隔离、跨境贸易合规否决、跨时区异步投票与隐藏金额的只读客户简报，可直接用于远程咨询交付。

ArkheOS 与 ArkheCamp 在流程上前后衔接：ArkheCamp 的核心功能是帮助用户学习 AI 与基础商业知识并动手实践，用 AI 辅助构建与完善自己的商业项目 idea，特色是「在线教学 + 真人后台老师（博士团队）」，主力服务线上线下结合的 Arkhe Youth 孵化营，外延也可远程供成人使用；当项目想法在 ArkheCamp 成形后，可直接导入 ArkheOS 完成投前风险审查与现金流压力测试。

### 开源免费软件与付费真人导师团队

- **MIT 开源免费软件（[MIT 协议](./LICENSE)）**：本仓库内的全部软件代码均可免费下载、审阅、本机运行，或通过 Docker 自托管在自有服务器上。
- **付费真人商业与 AI 导师团队（收费服务）**：平台背后配备与 Arkhe Youth 孵化营同源的真人商业导师与 AI 导师团队（博士及行业顾问背景）。当你在股权架构、行业准入、渠道合作或经营取舍上需要真人经验判断时，可随时在平台后方留言咨询、发起一对一连线或预约专题评审会议，结合当前房间的白板、现金流曲线与分歧图展开辅导。真人商业导师与 AI 导师团队的咨询、连线及会议属于独立按需计费服务，与开源免费软件分离。

---

## 已知限制与路线图

| 模块 | 当前实现 | 已知限制 / 路线图 |
| :--- | :--- | :--- |
| **远程部署与空间隔离** | 提供自托管 Docker 配置（`Dockerfile`、`docker-compose.remote.yml`、`deploy/Caddyfile.example`），开启远程监听要求至少 16 位 `ARKHE_ACCESS_SECRET`，并通过 `WorkspaceAuthGate` 隔离不同团队的会话、账本与主持人私密提示（跨空间访问返回 `403`）。 | 仅支持本地运行（`127.0.0.1`）或自有服务器 Docker 自托管，不提供托管式公有云多租户 SaaS。 |
| **内置语音与屏幕共享** | 房间内置点对点 WebRTC 语音通话与屏幕共享；无麦克风设备时自动降级，不影响文字、白板与测算同步。 | 面向 2–8 人小团队同房讨论设计，不适用于大型公开直播，不包含云端录屏与自动语音转写。 |
| **文档导出与分享** | 支持导出 Markdown 报告（自动剥离主持人私密提示）及可选隐藏具体金额的限时只读网页简报（`#share=`）。 | 路线图规划中（尚未实现）：Word（`DOCX`）与演示文稿（`PPTX`）格式导出。 |
| **买方与合伙人模拟** | 提供 60 人买方意愿折算模拟与三源合伙人画像（含 10 题留出盲测）。 | 界面全程标注「模拟，非实证」，用于正式访谈与试卖前梳理风险问题，不能替代 48 小时真实客户收款验证。 |

---

## 快速开始

### 环境要求

- **Node.js `>= 22.13`**（`apps/server` 与 `apps/mcp` 直接使用 Node 内置 `node:sqlite`，无需安装额外原生 C++ 编译工具链）。
- **任选一种模型通道（或使用内置录制样本零密钥离线运行）**：
  - 本机 Claude CLI（`PATH` 中可执行 `claude`），或
  - 本机 Codex CLI（`PATH` 中可执行 `codex`），或
  - 本机 OpenAI 兼容网关（`http://127.0.0.1:8326/v1/chat/completions`），或
  - 本机离线 Ollama 服务（自动检测 `http://127.0.0.1:11434`），或
  - 内置离线录制样本回放（`ARKHE_CASSETTE=...`）。

### 1. 本地启动

```bash
git clone https://github.com/jiangweiken22-cmd/arkhe-os.git
cd arkhe-os
cp .env.example .env   # 可选：自定义端口、模型网关地址或远程访问口令
npm install
npm start
```

`npm start` 会构建全部 7 个工作区，自动加载 `.env`（若存在），在 `http://127.0.0.1:8787` 启动本地服务，于 `.arkhe/token` 生成访问令牌，并在浏览器中打开工作台。

```bash
# 指定端口启动服务端且不自动打开浏览器
PORT=8790 ARKHE_NO_OPEN=1 npm run server
# 手动访问：http://127.0.0.1:8790/#t=$(cat .arkhe/token)

# 前后端开发热更新模式（终端 1 启动服务端，终端 2 启动前端 Vite :5178）
PORT=8790 ARKHE_NO_OPEN=1 npm run server
npm run dev

# 零 API 密钥离线回放完整推演样本
PORT=8790 ARKHE_CASSETTE=fixtures/golden/golden-01-go.json npm start

# 启动本地 stdio MCP 服务
npm run mcp
```

### 2. 通过本地 MCP 接入 Claude Code / Codex / Orca

```json
{
  "mcpServers": {
    "arkhe-os": {
      "command": "node",
      "args": ["/absolute/path/to/arkhe-os/apps/mcp/dist/index.js"],
      "env": {
        "ARKHE_URL": "http://127.0.0.1:8790",
        "ARKHE_TOKEN_FILE": "/absolute/path/to/arkhe-os/.arkhe/token"
      }
    }
  }
}
```

提供 7 个 MCP 工具：`start_decision`、`answer`、`get_result`、`ask_advisor`、`ground_decision`、`get_rsi_status`、`orcad_status`。

### 3. Docker 部署（本机回环或远程 HTTPS 自托管）

本机容器启动（通过 [`docker-compose.yml`](./docker-compose.yml) 仅映射 `127.0.0.1:8787` 并挂载 `.arkhe` 持久化数据卷）：

```bash
docker compose up -d --build
docker compose logs arkhe-os   # 查看日志中的 http://127.0.0.1:8787/#t=... 访问链接
```

远程多工作区隔离部署（配合 Caddy 自动配置 HTTPS）步骤详见 [`deploy/REMOTE_DEPLOY.md`](./deploy/REMOTE_DEPLOY.md) 与 [`deploy/Caddyfile.example`](./deploy/Caddyfile.example)：

```bash
ARKHE_ACCESS_SECRET="$(openssl rand -hex 32)" \
ARKHE_PUBLIC_ORIGIN="https://arkhe.example.com" \
docker compose -f docker-compose.remote.yml up -d --build
```

### 4. 环境变量

| 变量名 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `ARKHE_PORT` / `PORT` | HTTP 与 WebSocket 服务监听端口 | `8787` |
| `ARKHE_BIND_HOST` | 设为 `0.0.0.0` 开启容器或远程监听（必须配置强访问口令） | `127.0.0.1` |
| `ARKHE_ACCESS_SECRET` | 远程自托管访问口令（至少 16 位字符） | 自动生成 64 位 hex 写入 `.arkhe/token` |
| `ARKHE_PUBLIC_ORIGIN` | 公网 HTTPS 域名，用于生成邀请链接、二维码、问卷与共享简报 URL | 从反向代理转发头推导 |
| `ARKHE_NO_OPEN` | 设为 `1` 时启动后不自动打开本机浏览器 | `0`（Docker 内默认为 `1`） |
| `ARKHE_CASSETTE` | 指定录制样本 JSON 路径，用于零密钥离线回放 | 未设置（连接实时模型通道） |
| `ARKHE_OFFLINE_GROUNDING` | 设为 `1` 时仅检索内置离线语料，不发起外部网络请求 | 未设置 |
| `ARKHE_DATA_DIR` | 运行时数据目录（存放 SQLite `arkhe.db`、令牌与日志） | `.arkhe` |
| `ARKHE_OPENAI_BASE_URL` / `ARKHE_OPENAI_API_KEY` | 可选，OpenAI 兼容模型网关地址与密钥（兼容 `DSH_OPENAI_GATEWAY_API_KEY`） | `http://127.0.0.1:8326/v1` / 未设置 |
| `ARKHE_OLLAMA_HOST` | 本机 Ollama 服务地址（用于本地断网模式） | `http://127.0.0.1:11434` |
| `ARKHE_URL` / `ARKHE_TOKEN_FILE` | `apps/mcp` 连接本地服务端使用的地址与令牌文件路径 | `http://127.0.0.1:8787` / `.arkhe/token` |

### 5. 验证命令

```bash
npm run check:licenses   # 校验全部依赖均为商业兼容的宽松开源协议
npm run typecheck        # 运行全部 7 个工作区的 TypeScript 类型检查
npm run build            # 构建全部核心包与 React + Vite 前端产物
npm test                 # 运行单元测试、文案检查、白板/语音协作与分支对比测试
```

---

## 目录结构

| 目录 | 职责说明 |
| :--- | :--- |
| `packages/shared-contracts` | 9 席顾问、否决规则、协作房间、白板、匿名盲投、合伙人画像与多币种账本的共享 TypeScript 类型定义。 |
| `packages/i18n-locales` | 面向成人决策与少年思考双模式的简体中文、繁体中文与英文界面词典。 |
| `packages/core-engine` | 7 套行业模板、本地敏感信息脱敏、立项五问门禁、5 席否决/证据锁定/失败预演引擎、合伙人画像与 10 题盲测、本地 PDF/Excel/CSV 解析、60 人买方意愿模拟、12 个月现金流模型、5 列方案对比与 42 题留出集回归检查。 |
| `packages/seat-runtime` | 多通道模型路由、本机 AI 工具自动探测、Ollama 离线适配、禁用工具权限的安全 CLI 调用、熔断回退与录制样本回放。 |
| `apps/server` | HTTP + SSE + 同端口协作 WebSocket 服务（`/ws/collab/:sessionId`）、`node:sqlite` 存储、`WorkspaceAuthGate` 空间隔离、脱敏只读简报与 ArkheCamp 导入接口。 |
| `apps/mcp` | 本地 stdio MCP 服务，暴露 7 个立项、顾问追问、资料核查与状态查询工具。 |
| `apps/workbench` | React 18 + Vite 6 前端工作台（`Excalidraw` + `Yjs` 协作白板、`WebRTC` 语音与共享屏、12 项同步测算工具、交互决策图与谈判演练）。 |
| `deploy/` | `Caddyfile.example` 与 `REMOTE_DEPLOY.md` 远程 HTTPS 自托管部署文档。 |

---

## 演示视频与社区规范

- **在线双语视频播放页（GitHub Pages）**：<https://jiangweiken22-cmd.github.io/arkhe-os/>（[中文 `?lang=zh`](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=zh) · [English `?lang=en`](https://jiangweiken22-cmd.github.io/arkhe-os/?lang=en)）
- **Release `v1.0.0` 发布页**：<https://github.com/jiangweiken22-cmd/arkhe-os/releases/tag/v1.0.0>
  - 中文 `1080p` MP4（`10:13`，`84 MB`）：[`ArkheOS-Overview-ZH.mp4`](https://github.com/jiangweiken22-cmd/arkhe-os/releases/download/v1.0.0/ArkheOS-Overview-ZH.mp4)
  - 英文 `1080p` MP4（`06:59`，`76 MB`）：[`ArkheOS-Overview-EN.mp4`](https://github.com/jiangweiken22-cmd/arkhe-os/releases/download/v1.0.0/ArkheOS-Overview-EN.mp4)
- **贡献与安全报告**：详见 [`CONTRIBUTING.md`](./CONTRIBUTING.md) 与 [`SECURITY.md`](./SECURITY.md)。

---

## Arkhe 生态项目

ArkheOS 承担项目正式投入资金前的商业评审、合规硬否决与现金流止损测算，与另外两个开源仓库衔接形成完整实践链路：

| 项目 | 所处环节 | 核心能力 | 开源协议 |
| :--- | :--- | :--- | :---: |
| [**源点少年 · ArkheCamp**](https://github.com/jiangweiken22-cmd/arkhe-camp) | 学习与初步验证 | 1,060+ 双语课程（7 大支柱 × 12 大学部）、9 个零 API 浏览器实验室、DeepTutor 双循环、OpenMAIC 六幕课堂、开源社区与博士导师台 | MIT + CC-BY-4.0 |
| [**源策 · ArkheOS**](https://github.com/jiangweiken22-cmd/arkhe-os) *（本仓库）* | 决策评审与止损 | 9 席顾问、5 项代码级硬否决、Excalidraw+Yjs 白板、2-8 人 WebRTC 语音、盲投、12 项五币种现金流计算器与 7 工具 MCP 服务 | MIT |
| [**源创 · ArkheCoplay**](https://github.com/jiangweiken22-cmd/arkhe-coplay) | 上架试玩与分账 | 单文件 SQLite 自托管 HTML5 游戏与 AI 微应用平台：1.8 秒沙盒试玩、9:16 二维码引流视频、60 秒测虫赏金、众筹与万分比整数分账 | MIT |

---

## 常见问题

### 源策（ArkheOS）是什么，它和普通 AI 聊天或多角色投票工具有什么区别？

源策（ArkheOS）是一套开源、本地优先的商业决策与投前风险测算工作台，面向创业者、一人公司（OPC）经营者和商业顾问团队。普通对话模型在用户反驳时容易顺从改口，多角色投票工具也会让三四个乐观席位盖过致命的合规缺陷。ArkheOS 在代码层内置 9 席固定顾问团与 5 席硬性否决权（法务、财税、行业合规、跨境贸易、技术架构），并配合服务端证据锁定机制：在未补充签约合同、资质批文或真实收款记录前，单靠口头追问无法让顾问撤销否决。

### 公司的真实毛利率、报价单和客户数据放进 ArkheOS 安全吗？

安全。ArkheOS 默认仅监听本机 `127.0.0.1`，所有会话记录、白板内容和财务账本都存放在本地 `.arkhe/arkhe.db`（Node 内置 SQLite），无云端遥测。调用外部模型前，系统会在本地自动隐去姓名、手机号、精确金额和创始人标签，拖入的 PDF、Excel 和 CSV 账表也在本地解析。对联网零容忍的团队可在设置中开启断网模式，只走本机 Ollama 模型。需要远程多人协作时，可通过自有服务器 Docker 部署，强制要求至少 16 位访问口令，并通过 `WorkspaceAuthGate` 隔离不同团队空间。

### 本地运行或 Docker 自托管 ArkheOS 需要什么环境？没有 API 密钥能试吗？

本地运行只需 Node.js 22.13 及以上版本与 npm，直接用内置 `node:sqlite`，无需 C++ 编译工具链。克隆后运行 `npm install && npm start` 即可访问 `http://127.0.0.1:8787`。模型通道支持 Claude CLI、Codex CLI、OpenAI 兼容网关或 Ollama；暂未配 API 密钥时，可用内置录制样本（`ARKHE_CASSETTE`）离线回放。仓库附带 Docker Compose、Caddy HTTPS 指南及 7 工具本地 stdio MCP 服务。

### 多人实时白板、匿名盲投和 12 项五币种测算工具怎么配合使用？

房间支持 2-8 人通过限时链接或二维码加入，来宾默认只读旁听，主持人放行后可共同操作。房内内置持久化的 Excalidraw + Yjs 实时白板、免外部会议软件的 WebRTC 语音与屏幕共享，以及支持 30 秒现场倒计时或跨时区异步提交的匿名盲投，防止成员受创始人先发意见影响。12 项房间同步测算工具共用一套支持 CNY、USD、EUR、GBP、SGD 五种货币的账本，覆盖期望收益、垫资回款周期、动态分股与 12 个月税后现金流止损线测试，任一成员拖动参数全房实时刷新。

### ArkheOS 的开源软件免费范围和付费真人导师服务如何划分？

仓库内的全部软件代码采用 MIT 协议开源，个人和团队均可免费下载、审阅、本机运行或在自有 Docker 服务器上自托管，全部依赖已通过宽松协议核验。借助中英切换、五币种账本、跨时区盲投和工作区隔离，成人用户可将其远程用于 AI 教学实践、AI 教育出海、OPC 商业辅导与跨境商业咨询。与开源软件分离，平台背后另配备付费的真人商业与 AI 导师团队，需要真人判断股权条款、合规路径或商业策略时，可按需付费留言咨询、发起一对一连线或预约专题会议。

---

## 开源许可

本项目采用 [MIT License](./LICENSE) 开源。全部第三方依赖通过 `npm run check:licenses` 校验，确保仅包含商业兼容的宽松开源协议，无传染性开源条款。第三方致谢清单见 [`NOTICE.md`](./NOTICE.md)。
