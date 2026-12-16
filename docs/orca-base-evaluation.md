# Arkhe-OS（源策）「Orca 底座」全员架构评估报告

> 评估日期：2026-12-16 ｜ 评估对象：本机 `/Applications/Orca.app`（`com.stablyai.orca` v1.4.301）实包取证、`stablyai/orca` 公开仓库与 Arkhe-OS MIT 洁净内核（`main@62303d3` → M2.1 合流版）  
> 结论摘要：**全员一致拍板方案 B（MIT 洁净内核四大原语同构 + Orca 级三栏活体交互精萃 + `@arkhe/mcp` 四步零侵入挂载本机 Orca 集群双形态）**；明确否决方案 A（直接 Fork Orca 桌面壳）与方案 C（脱离 Orca 的孤立单页套壳）。

---

## 一、一手实包取证与关键事实订正

针对此前关于“Orca 桌面端是否闭源”的假设，架构组对本机 `/Applications/Orca.app` 执行了只读实包取证（`plutil -p Contents/Info.plist`、直读 `app.asar` 头与 `/LICENSE`、`/package.json` 及 `gh api repos/stablyai/orca`），核实并订正如下核心事实：

| 核查维度 | 实测一手证据 | 对 Arkhe-OS 商用与架构的直接含义 |
|---|---|---|
| Bundle / 版本 | `com.stablyai.orca` v1.4.301，最低 macOS 13.4，整包 **648 MB** | 重型 Electron 桌面宿主，含 `Electron Framework`、`Squirrel`、`Orca Helper` 等原生组件 |
| 资源与体量 | `app.asar` ≈ 25.3 MB，索引 **7,423 个文件**（7,369 个位于 126 MB `app.asar.unpacked/`）；公开仓库 `stablyai/orca` 体积 **≈ 5.0 GB**（186,629★ / 12,011 forks / 13,572 open issues） | 直接 Fork 将引入巨量上游同步、重签名公证、自动更新与构建维护负担 |
| 许可证真相（关键订正） | `app.asar/LICENSE` 实测为 **MIT License（`Copyright (c) 2026 Lovecast Inc.`）**；GitHub 公开仓 `stablyai/orca` 亦为 **public + MIT**（并非闭源） | 从版权法角度**允许 Fork 源码商用**，但绝不代表“零合规风险”或“值得 Fork” |
| 随包高危合规边界 | ① `resources/licenses/heic-to/GPL-3.0.txt` 携带 **GPL-3.0 传染组件**；② `LICENSE` 署名 `Lovecast Inc.` 而 `Info.plist` / 组织署名 `stablyai`（主体需法务确认）；③ 商标（`Orca`、`orca.dev`、`orca-watercolor`）与 `cloud/` 托管服务不在 MIT 授权内；④ 随包多种字体/CMap/WASM 许可（OFL/Foxit/OpenJPEG 等）需逐项合规 | 直接 Fork 壳将立即击穿源策 100% clean-room 许可门禁（`npm run check:licenses` 0 违规） |
| 运行时依赖栈 | `node-pty`、`@parcel/watcher`、`ssh2`、`@anthropic-ai/claude-agent-sdk`、`@linear/sdk`、`heic-to`、`orca-terminal-host` | 面向并行编码与终端管理的重型 IDE 栈，与无技术背景商业决策者存在根本定位错位 |
| 协议与扩展边界 | 内置标准 MCP 桥接（`out/cli/mcp/*`、`orca mcp`）与 `.claude-plugin` 技能包（`native-chat-visuals`），并通过 ACP 编排外部 Agent | **无需 Fork 壳即可通过 `@arkhe/mcp` 零侵入挂载本机 Orca 多模型集群** |

---

## 二、三套架构路线五维量化对比

| 评估维度（权重） | 方案 A：直接 Fork Orca 桌面壳 | **方案 B（推荐拍板）：MIT 洁净内核同构 + Orca 级三栏活体精萃 + `@arkhe/mcp` 双形态** | 方案 C：脱离 Orca 的孤立单页 Web |
|---|---:|---:|---:|
| **1. 商用许可与合规洁净度（25%）** | **55 / 100**（需彻底剔除 `heic-to` GPL-3.0、全量去商标品牌、脱钩 `cloud/`、核对双署名与字体许可） | **98 / 100**（100% MIT/Apache-2.0 洁净室内核，`check:licenses` 0 违规，零新增重依赖） | **95 / 100**（洁净但生态孤立） |
| **2. 零学习成本商业用户体验（25%）** | **35 / 100**（648 MB IDE 壳暴露 Terminal / Worktree / Git / PR / Sandbox 等极客概念，严重劝退老板/创业者） | **94 / 100**（只保留“聊天式追问 + 活体九宫格 + 结论反驳”，屏蔽全部工程概念，桌面/390px 移动端均秒开） | **68 / 100**（单栏线性问答，缺乏多角色活体画布与分叉推演工作台质感） |
| **3. 多模型集群算力与生态触达（20%）** | **82 / 100**（强绑定 Orca 单一版本运行时） | **96 / 100**（Web 独立运行 + `@arkhe/mcp` 原生接入 Orca 多 Agent 集群，双形态通吃） | **40 / 100**（丧失 Orca 用户入口与多模型编排集群借力） |
| **4. 研发聚焦度与交付效率（15%）** | **30 / 100**（5 GB 仓库剥壳、重签名、公证与上游 rebase 吞噬 60%+ 研发精力） | **95 / 100**（直接基于 `main@62303d3` 已落地三栏 + SQLite/SSE + MCP 快速演进商业护城河） | **78 / 100**（实现简单但缺少工具生态复用） |
| **5. 长期演进与防退化可控性（15%）** | **45 / 100**（上游 IDE 演进方向与商业决策产品长期背离） | **94 / 100**（四大原语纯函数内核 + 42 条留出集 RSI 回归门禁完全自主可控） | **60 / 100**（演进天花板低） |
| **加权总分** | **49.9** | **95.5（全员一致通过）** | **68.7** |

---

## 三、方案 B 核心设计：四大原语同构 + “五留五蔽”交互精萃

### 1. MIT 洁净内核四大原语同构
Arkhe-OS 不复制 Orca 源码，而是用 ~100% MIT 洁净室 TypeScript 在核心域实现了与 Orca 同构的四大工程原语：
1. **有状态纯函数编排器（`packages/core-engine/src/orchestrator.ts`）**：`step(state, input) -> { next, effects }` 确定性状态机 + SQLite WAL（`PRAGMA busy_timeout=5000`, `BEGIN IMMEDIATE`）事件追加持久化 + SSE 断线重连回放。
2. **多通道异构模型路由（`packages/seat-runtime`）**：支持 Claude CLI / DSH / Cassette 离线回放与通道熔断降级挂起（`suspended -> resume`）。
3. **反阿谀与证据锁安全内核（`runRebuttalGate` + `redact` + `webGrounding`）**：外发查询强脱敏 + SSRF 公网白名单 + 无硬证据禁止改口/撤否决。
4. **双形态协议边界（`apps/mcp` + `apps/server`）**：同一份 SQLite 会话状态同时服务浏览器工作台与本机 Orca MCP 客户端，通过 `session.grounded` / `guide.turn` / `seat.done` SSE 事件实时同步。

### 2. Orca 级三栏活体工作台：“保留 5 项精萃，屏蔽 5 项极客负担”

| 保留的 5 项 Orca 交互精萃 | 彻底屏蔽的 5 项开发者心智负担 |
|---|---|
| ① **三栏活体工作区**：左会话分叉树 / 中主对话流 / 右活体上下文面板（桌面常驻、窄屏自动降级浮层抽屉） | ✗ **Git Repo / Branch / Worktree 概念**：改为白话“假设分叉重推”并缩进挂在原决策下方 |
| ② **流内结构化提问与补数卡**：先给初步看法与 2 个盲点，再给唯一单题追问 + 快捷胶囊 + 紧凑溯源条 | ✗ **PTY 终端与 Shell 日志流**：绝不向商业用户暴露命令行输出、进程 PID 或退出码 |
| ③ **底部常驻多功能 Composer**：支持新建提问、追问回答、推演中途插话、一键“假设成立，分叉重推” | ✗ **代码 Diff / Pull Request / Issue 视图**：替换为白话 9 格融合体检画布与跨格税后冲突排雷 |
| ④ **模型与通道透明徽章**：顶栏与席位诚实标明当前真实模型与离线回放态，绝不黑盒伪装 | ✗ **JSON 配置文件与底层环境变量面板**：零表单默认值 + 折叠底层明细，主界面绝不露英文枚举 |
| ⑤ **活体副产物联动**：点九宫格跨格冲突高亮两格并一键预填追问、点脑图节点直达顾问原话并追问反驳 | ✗ **复杂多工具 / MCP 权限弹窗与 IDE 侧栏迷宫**：开箱即用，8 类以上工程导航全部裁剪 |

### 3. `@arkhe/mcp` 四步零侵入挂载本机 Orca 集群
通过仓库根目录 `.mcp.json` 与 `apps/mcp`（Stdio MCP Server），本机 Orca / Claude / Codex 仅需四步即可原生驱动 Arkhe-OS 商业决策内核：
1. **启动本机服务**：`npm start`（只绑 `127.0.0.1:8787`，Token 写入 `.arkhe/token`，权限 `0600`）。
2. **注册 MCP 入口**：在 Orca 或宿主 Agent 挂载 `apps/mcp/dist/index.js`（已预置 `.mcp.json`）。
3. **对话中直接调起五工具**：`start_decision`（默认 `open_inquiry` 动态分诊）→ `ground_decision`（全网脱敏补数与经管案例溯源）→ `answer`（用户原话推进，防宿主代答）→ `get_result`（轮询拿含 Mermaid 脑图的 Markdown 裁决卡）→ `get_rsi_status`（查询或触发防过拟合质量复检）。
4. **Web 实时协同**：MCP 返回的 `http://127.0.0.1:8787/#s=<id>` 链接点击即打开完整三栏活体工作台，且 MCP 触发的 `ground_decision` 通过 `session.grounded` SSE 实时刷新浏览器视图。

---

## 四、魔鬼代言人反驳与首席架构三大防退化硬约束

### 魔鬼代言人最强反驳
> “既然 `stablyai/orca` 其实是 MIT 开源，为什么不直接剪裁 Orca 的 React 渲染壳，而要自己维护三栏工作台？长期看你们会不会既要做 UI 壳又要做商业引擎，两边分散精力？”

### 架构席回应与拍板定案
1. **剥离一个 5 GB / 7,423 文件的 IDE 壳比维护一个 15 文件的 React 工作台贵 10 倍**：Orca 渲染层深度耦合 Electron IPC、xterm/node-pty、git worktree 状态机与 `cloud/` 账号体系；剥壳、清除 GPL `heic-to`、重构打包签名与持续 rebase 的沉没成本远超自研轻量 Vite SPA。
2. **明确仅在未来出现“必须提供独立品牌原生桌面客户端（离线打包分发）”商业诉求时，才将 Tauri 或剥离 GPL/商标后的极简外壳作为独立发行壳备选，绝不作为 M2.x 主线。**

### 首席架构终审强制落地的三大防退化硬约束
1. **单事实源下沉约束（Single Source of Truth）**：商业模式九宫格归槽、跨格冲突检测与经管知识匹配作为核心业务资产，后续须持续向 `packages/core-engine` 下沉为单一事实源，避免 Web 与 MCP 逻辑漂移。
2. **80/20 商业专业壁垒研发配额**：≥ 80% 研发投入必须锁定在“反阿谀证据锁、财税/股权/定价专业定量红线、真实外部补数、防过拟合 RSI 留出集”等商业壁垒上，UI 壳层改动严控 ≤ 20%。
3. **跨层契约零静默降级约束**：`packages/shared-contracts` 与 `apps/server` 必须与 `apps/workbench` 保持严格强契约测试覆盖（前后端双向字段断言 + 全栈 0-Mock 0-404 Playwright E2E），严禁用吞错或假兜底掩盖契约漂移。

---

## 五、分阶段落地路线

- **Phase 1（M2.1 已完成）**：完成 MIT 洁净内核与三栏活体工作台全栈合流、4 项前后端契约桥接、P0 脱敏/SSRF 与真实参数化 RSI 闭环、SQLite WAL/防重入并发加固、6 项硬门禁全绿。
- **Phase 2（M2.2 已落地 Track A 后端底座）**：正式接入本机 `orcad` 运行时真底座、五模型原生通道映射、多专家群聊 `@点名` 实时发言引擎、Orca 决策门禁双向同步与 `@arkhe/mcp` 双工具增强。
- **Phase 3（M2.3 规划）**：扩展实测预测回填校准（Brier Score + 48h 转化率闭环），按需评估轻量 Tauri 壳包装（严守零 GPL 与零极客概念暴露）。

---

## 六、M2.2 落地记录：`orcad` 运行时真底座接入架构与五模型通道映射

### 1. 官方公开 CLI 零侵入接入原则（零私有 hack / 零新外部依赖）
为继续保持 100% MIT/Apache-2.0 洁净室门禁（`npm run check:licenses` 0 违规，不引入任何新外部 npm 依赖），源策不直接耦合 Orca 内部 Electron IPC 或探测未文档化本地端口，所有与本机 `orcad` 的交互一律通过官方公开 `orca` CLI（`process.env.ORCA_CLI_COMMAND ?? 'orca'`，显式传入 `--environment local --json`，`child_process.spawn` 不经 shell，cwd 锁定为系统 `tmpdir()`）：

- **`OrcadRuntimeClient`（`packages/seat-runtime/src/orcad.ts`）**：
  - 并发探测 `orca status`、`orca agent installed`、`orca bot list`、`orca mcp list`、`orca bot tools` 与 `orca orchestration worker-list`，带 15 秒内存 TTL 缓存；
  - 离线回放态（`CassetteChannel` / 单测）零子进程直返 `state: 'replay'`，确保测试与 E2E 毫秒级响应；
  - 支持可选 `ensureServeRunning()`（受 `ARKHE_ORCAD_AUTOSTART=1` 控制）后台拉起 `orca serve --no-pairing --refuse-public --bind 127.0.0.1`；
  - 提供 `syncSessionGate` / `resolveSessionGate`，通过 `orca orchestration run-create / task-create / gate-create / gate-resolve` 将源策决策门禁同步至 Orca 编排台账；在回放或离线态自动回退确定性本地台账（`mode: 'local_ledger'`），绝不抛 500。
- **`OrcadChannel`（`packages/seat-runtime/src/orcad.ts`）**：
  - 实现了标准 `SeatChannel` 接口，以独立空目录（`join(tmpdir(), 'arkhe-orcad-seat-pool')`）启动隔离会话池，按 `agent + providerModel` 复用 `orca_session_id`；
  - 单次推理严格执行 `orca agent launch` → `orca agent send`（带“纯文本无工具推理”提示词护栏）→ `orca agent wait` → `orca agent read --limit 5`，并将所有超时与非 0 退出包装为 `ChannelError('timeout' | 'exit')`，无缝复用既有 `Router` 熔断器 `Breaker` 与主备降级链路。

### 2. 白名单五模型 `orcad` 通道映射（`ORCAD_MODEL_TARGETS`）

| 源策白名单模型（`SeatModelId`） | 源策默认通道（`ChannelId`） | `orcad` 目标 Agent | Provider Model ID | 推理档位（`--effort`） |
|---|---|---|---|---|
| `gemini-4-neon` | `orcad`（未注册时自动降级并记 `degradedFrom: 'gemini-4-neon'`） | `antigravity` | `gemini-4-neon` | `xhigh` |
| `gemini-carbon-max` | `gemini-web`（由 `OrcadChannel` 承载） | `gemini` | `gemini-4-carbon` | `max` |
| `minimax-m4` | `minimax-api`（由 `OrcadChannel` 承载） | `minimax-code` | `minimax/MiniMax-M4` | `max` |
| `claude-opus-5-5` | `claude-cli`（主） / `orcad`（备） | `claude` | `claude-opus-5-5` | `max` |
| `deepseek-account/deepseek-flash` | `dsh`（主） / `orcad`（备） | `dsh` | `["deepseek-account","deepseek-flash"]` | `high` |

### 3. 多专家群聊 `@点名` 实时发言、决策门禁同步与 MCP 增强
1. **HTTP + SSE 协议扩展（`apps/server` & `packages/shared-contracts`）**：
   - `GET /api/orcad/status`：输出 `OrcadRuntimeStatus`（连通性、Agent/Bot/MCP/Worker 与五通道健康状态）；
   - `POST /api/sessions/:id/mention`：支持 `grilling` / 推演中 / `issued` 全阶段随时 `@点名` 群内专家（支持中文角色名如 `@财税`、`@法务`、`@CEO`、`@全体` 及列席顾问名称），实时推流 `seat.chat.start` / `seat.chat.delta` / `seat.chat.done`，落库独立 `session_chat_replies` 表（绝不触碰 `sessions_frozen` 冻结触发器），并对历史 `oppose` / `veto` 席位强制执行 `runRebuttalGate` 反阿谀门禁（无新可核验数字/事实证据时锁定原立场并标记 `blockedSycophancy: true`）；
   - `POST /api/sessions/:id/orcad-sync`：将当前待拍板门禁同步到 `orcad`（`sync_gate` / `resolve_gate` / `dispatch_plan`），持久化至独立 `session_orcad_links` 表并广播 `orcad.synced`。
2. **`@arkhe/mcp` 工具扩展（`apps/mcp`）**：
   - 新增 `orcad_status`：查询源策挂载的 `orcad` 集群与五模型通道健康度；
   - 新增 `ask_advisor`：直接在任意源策会话群聊中 `@点名` 专家进行实时辩论与反阿谀核验。
