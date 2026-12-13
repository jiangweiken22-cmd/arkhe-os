# 《源策 · ArkheOS》Opus 5.5 蓝图：补充功能、全量映射、M1 契约与审美 Token（2026-12-12）

前提说明：
- 我没有读取仓库文件。下文类型命名需要与 v0.1.0 的 `shared-contracts` 对齐。已有同义类型时沿用现有命名，只补运行时字段。
- “BlockSuite 不用改 TipTap”按“弃用 BlockSuite，笔记用 TipTap”理解。

---

## 一、建议补充的功能

### 成人版 Executive

**A1 本机脱敏层**
- 给谁用：全体成人用户。
- 做什么：请求发往 `claude -p` 或 DSH 之前，把人名、客户名、金额、手机号替换成占位符，结果回流后再还原。每个通道单独配置是否脱敏。
- 为什么值：从 M1 起，商业机密就会经订阅 CLI 发往云端，这是第一天就存在的泄露面。
- 里程碑：**M1**

**A2 决策快照冻结**
- 给谁用：投委会、复盘的人。
- 做什么：裁决令签发时冻结输入事实、各席位原文、模型 ID、提示词哈希和因子值。之后只能追加，不能修改。
- 为什么值：Brier 校准和 RSI 都依赖“当时知道什么”。快照可以改，复盘就会被后见之明污染。
- 里程碑：**M1**

**A3 推演成本与时延账单**
- 给谁用：管订阅额度的创始人。
- 做什么：每次推演列出各席位走的通道、token 用量、耗时、是否降级。额度用到阈值时提示改绑。
- 为什么值：按角色绑模需要真实数据做取舍。CTO 席位核算“Token 吞毛利”时可以直接引用这份账单。
- 里程碑：**M1**

**A4 全票一致加赛**
- 给谁用：决策人。
- 做什么：所有席位立场相同且没有否决时，自动加一轮红队席位专找反例，结果写进审计单。
- 为什么值：雅卡德只能挡住字面附和。立场全部一致才是讨好的真实信号。
- 里程碑：**M2**

**A5 少数派对账**
- 给谁用：CEO、投委会。
- 做什么：被否掉的少数派意见登记为预测。T+90 回填结果时显示“少数派当时是否说对”，并计入该席位的 Brier。
- 为什么值：反对意见说对了就有回报，席位不会学会附和。
- 里程碑：**M2**

**A6 人工改数留痕**
- 给谁用：投委会、合伙人。
- 做什么：人修改 LLM 抽取的因子时，记录原值、新值和理由。裁决令上显示“人工改动 n 项，分数变化 Δ”。
- 为什么值：反讨好也要防止老板自己调参数凑结论。
- 里程碑：**M2**

**A7 假设登记簿**
- 给谁用：创始人。
- 做什么：Grill Me 产出的每条关键假设绑定“什么证据能推翻它”和截止日。登记簿直接生成 48h 证伪包工单，并挂到哨兵上。
- 为什么值：把 Grill Me、证伪包、哨兵三处串成一条线，避免各做各的。
- 里程碑：**M2** 登记，**M4** 派单，**M6** 接哨兵。

**A8 止损线运行时告警**
- 给谁用：创始人、CFO。
- 做什么：用户录入实际现金流后，累计净亏损达到 Grill Me 锁定止损线的 80% 亮黄灯，达到 100% 亮红灯，并生成撤退清单。
- 为什么值：止损线只在立项时锁定、运行时没人看，就等于没锁。
- 里程碑：**M4**

**A9 一页纸裁决令**
- 给谁用：董事会、合伙人。
- 做什么：固定模板，包含结论、仓位上限、止损线、责任人、少数派意见、复核日，可以直接转发。
- 为什么值：M1 的验收标准本来就是“裁决令”，现在定版式，M5 不用返工。
- 里程碑：**M1**

### 少年版 Spark

**S1 引导强度三档**
- 给谁用：孩子和家长。
- 做什么：苏格拉底档只提问，提示档给半步，示范档给成品。默认苏格拉底档，家长可以设置允许的最高档。
- 为什么值：把“默认引导、允许代写”的平衡交给家长和孩子决定。
- 里程碑：**M3**

**S2 代写标记 + 讲回来**
- 给谁用：孩子。
- 做什么：导师写的成品高亮标注“导师写的”。孩子用一句话讲清它做什么之后，高亮消失，算作“认领”。
- 为什么值：允许代写的同时保留学习环节。诚实标注出处本身也是创业基本功。
- 里程碑：**M3**

**S3 家长周报**
- 给谁用：家长。
- 做什么：每周一页，包含做了哪些点子、问了导师几次、各引导档位占比、代写占比。
- 为什么值：家长不用实时盯着，也能知道孩子在做什么。
- 里程碑：**M3**

**S4 真实小买卖账本**
- 给谁用：孩子。
- 做什么：记录摆摊、二手、手作的真实收支，自动喂给小金库续航计算器。
- 为什么值：真实的钱比模拟数据更有说服力。这是成人版“真实业务复盘”在少年版的对应功能。
- 里程碑：**M3**

**S5 失败卡**
- 给谁用：孩子。
- 做什么：被淘汰的点子存成卡片，必须填写“我学到了什么”，之后可以复活重来。
- 为什么值：对应成人版的淘汰区，能降低挫败感，也给导师留下复盘素材。
- 里程碑：**M3**

**S6 术语一句话解释**
- 给谁用：孩子。
- 做什么：每个商业词都可以点开，看到一句话定义和一个身边的例子，三语都有。
- 为什么值：术语词典从“翻译”变成“教会”。
- 里程碑：**M3**

**S7 能力徽章**
- 给谁用：孩子。
- 做什么：徽章只对应能力，比如“第一次算出毛利”“第一次改掉自己的假设”。不做积分、连续打卡和排行榜。
- 为什么值：符合“简洁不幼稚”，也避免沉迷设计。
- 里程碑：**M3**

**S8 路演彩排**
- 给谁用：孩子。
- 做什么：路演前，导师扮演投委会，提出 3 个最可能被问到的问题，计时 3 分钟。
- 为什么值：路演桥两端都有准备，家长的点评会更具体。
- 里程碑：**M3**

### 苏格拉底导师的平衡方案（替换 ROADMAP M3 中“100% 拒绝代写”）

- **默认行为**：使用苏格拉底档。孩子求助时，导师的首条回复以问题开头，最多附带一个下一步提示。
- **孩子明确要成品时**（例如“直接写给我”）：导师先问一次“你想先自己试哪一部分？”。孩子坚持，就直接给成品，并按 S2 标记。
  - 不设硬拦截。
  - 不允许无限推诿：孩子第 2 次坚持时必须给出成品。
- **家长权限**：可以把上限锁在苏格拉底档或提示档。
- **硬门禁只保留三类**：不安全内容、索取个人信息、引导联系陌生人。
- **回归测试**：
  - 普通求助的首条回复含提问的比例 ≥95%。
  - 孩子坚持请求时，2 轮内交付成品的比例为 100%。
  - 安全类请求拦截率为 100%。
- **导师看屏**：按原设计实现。孩子呼出导师时截取当前窗口一帧。看屏期间屏幕角落常亮状态灯，孩子可以一键暂停。

---

## 二、会话功能 → 里程碑映射表

| 会话 § | 功能 | 里程碑 | 备注 |
|---|---|---|---|
| 1 | 命名、三语、双版同核双肤 | v0.1.0 ✅ | 新功能的文案三语同步，进入各里程碑验收 |
| 1 | 成人版看屏助理（Computer Use + Browser Use，跨应用代劳） | M6 | 每次代劳前先确认。**ROADMAP 漏写 Browser Use** |
| 1 | Spark 导师看屏 | **M3** | 只看不操作。**ROADMAP 漏排**，原先只在 M6 写了成人版 |
| 1 | Spark 业务语言：小金库续航、点子能量雷达、公平契约、原创护盾 | M3 | 配合 S6 |
| 1 | Spark 苏格拉底导师 | M3 | 按上一节的平衡方案，不做硬门禁 |
| 1 | Spark 隐私沙箱（PIPL/COPPA）、家长同意 | 暂缓 | 用户 2026-12-13 决定：少年版暂不做护栏，以后再加 |
| 1 | 少年路演厅 ↔ 成人版虚拟投委会 | M3 | |
| 2.1 | Grill Me：85% 清晰度闸门 | M1 | 规则已有，M1 接入 LLM 追问 |
| 2.1 | 锁定最大可承受净亏损止损线 | M1 | 写进裁决令。运行时告警见 A8（M4） |
| 2.1 | 拦截“老板兼管/待定”责任人 | M1 | |
| 2.2 | 按角色绑模 | M1 / M2 | M1 接 `claude -p` 和 DSH。M2 接 Gemini.app Carbon（网页额度）、Antigravity Neon、MiniMax M4，只用白名单模型 |
| 2.2 | 热备熔断 | M1 | |
| 2.2 | **恢复切回主通道** | M1 | **ROADMAP 只写了切换，没写切回** |
| 2.3 | 科层指挥链 | M1 | |
| 2.3 | 双场域（圆桌 + 走廊私聊） | M2 | |
| 2.3 | 红蓝军 18 个月事前验尸 | M2 | |
| 2.3 | 只与大内总管沟通 | M1 | |
| 2.3 | 审计单：做了什么、链路、轮数、回音室拦截次数 | M1 | |
| 2.3 | 审计单：**各席位翻转阈值**、少数派意见、结论 | M1 | 需要席位输出强制字段 `flipCondition` 和 `stance`，已写进契约 |
| 2.4 | 剥离倾向词、分配 `ANON-PROP-*` 盲审 ID | M1 | |
| 2.4 | 雅卡德 <60% 回音室门禁 | M1 | 见风险 2 |
| 2.4 | 去黑话网关 | M1 | |
| 2.5 | 法务与知识产权专席 | M1 | |
| 2.5 | CPA 专席（专票缺口、社保系数、60–90 天账期压款） | M1 | 三态现金流需要支持应收账期参数 |
| 2.5 | 行业合规专席（二清、PIPL/COPPA） | M1 | |
| 2.5 | 国际法务专席（海外主体、EAR、常设机构、GDPR） | M1 | |
| 2.5 | CTO 毒舌主程专席（排期幻觉、Token 吞毛利） | M1 | Token 数据取自 A3 |
| 2.6 | 六帽 + 紫金帽 | M2 | |
| 2.6 | 百人消费者群 | M2 | 合成画像 + 用户导入，界面标“模拟” |
| 2.6 | 5-Whys 深访 | M2 | |
| 2.6 | 多棱镜：升维破局、我方降维、巨头降维 | M2 | 三个方向都要做 |
| 2.7 | 四流派打分切换、综合分 | M1 | |
| 2.7 | Strategic Sharpe、1/4 凯利、淘汰与观望锁 0% | M1 | |
| 2.7 | 税后三态现金流沙盘 | M1 | |
| 2.7 | Thought Git Fork | M2 | |
| 2.7 | 点子基因杂交 | M6 | |
| 2.7 | 7×24 条件挂单哨兵 | M6 | |
| 2.8 | 真人 + 智能体混合讨论 | M4 | |
| 2.8 | Excalidraw + Yjs 画图即算账 | M4 | |
| 2.8 | **双向编译**（拖动曲线反推漏斗参数） | M4 | **ROADMAP 只写了单向** |
| 2.8 | 匿名底牌盲投 | M4 | |
| 2.8 | TipTap 双链笔记 | M4 | 弃用 BlockSuite |
| 2.8 | WBS 人机双轨看板、48h 证伪包、硬停损红线 | M4 | |
| 2.8 | **30 秒组织传话筒 KPI 防变形测试** | M4 | **ROADMAP 漏写** |
| 2.8 | LiveKit 作战室、AI 语音参会、屏幕共享 | M6 | |
| 2.8 | 1v1 谈判陪练舱（存档回档） | M6 | |
| 2.9 | 深度报告、双链笔记、纪要、PPTX | M5 | |
| 2.9 | 花叔风格概念解说短片 | **移出排期** | 用户决定。ROADMAP 第 5 节的 Remotion 风险一并删除 |
| 2.10 | Brier 校准 | M2 | M1 只记录预测 |
| 2.10 | **5 个**历史黄金案例 | M1 | **ROADMAP 写的是 3 个，改为 5 个** |
| 2.10 | 反讨好与说人话回归 | M1 | |
| 2.10 | RSI 沙盒分支迭代 | M6 | |
| 2.10 | MIT + Apache-2.0 净室、`check-licenses` | 每个里程碑 | |
| 3 | 五梯队协作、5/5 终审委员会 | 工程约定 | 不是产品功能 |

---

## 三、M1 执行蓝图

### [1] 执行步骤与目录隔离

| 写入方 | 只能写这些目录 | 只读依赖 |
|---|---|---|
| Carbon / 架构 | `packages/shared-contracts/**`，根目录的 `package.json`、`package-lock.json`、`tsconfig*`、`scripts/**`、`docs/**` | 无 |
| **Neon** | `packages/core-engine/**`、`packages/seat-runtime/**`、`apps/server/**` | contracts、fixtures |
| **MiniMax M4** | `apps/workbench/**`、`packages/i18n-locales/**` | contracts |
| DSH | `fixtures/{golden,adversarial,cassettes}/**` | contracts |

协作规则：
- **契约变更**：由 Carbon 发起 RFC，Neon 和 MiniMax 双方确认后，由 Carbon 合入。
- **新依赖**：D0 一次性提齐，由 Carbon 安装并跑 `check:licenses`。中途需要新依赖时交给 Carbon 处理，避免 lockfile 冲突。
- **开工前**：先提交当前未提交的 `.gitignore` 和 `docs/ROADMAP.md`，再打 tag `contracts-m1`。

| 天 | 负责人 | 任务 |
|---|---|---|
| D0 | Carbon | 锁定契约（见 [2]），打 tag |
| D1–3 | Neon | **seat-runtime**：<br>• `claude-cli` 适配器：`spawn('claude', ['-p','--output-format','stream-json','--verbose','--model',m])`，提示词走 stdin，不经过 shell，参数以本机 `claude --help` 为准<br>• DSH 适配器：HTTP 调用 `127.0.0.1:8326`<br>• 熔断器；每个通道并发上限 2<br>• cassette 录制和回放 |
| D3–6 | Neon | **core-engine**：纯函数 reducer `step()`、算法内核、接通三道门禁 |
| D5–8 | Neon | **server**：<br>• 存储：优先用 `node:sqlite`（Node ≥22.13 无需 flag），否则用 `better-sqlite3`（MIT）<br>• `events` 表只追加；`predictions.prob` 用触发器禁止 UPDATE<br>• SSE 支持 `Last-Event-ID` 续传<br>• 只绑定 `127.0.0.1`，校验 `Host`/`Origin`，请求头带启动时生成的随机 token，防止网页跨站和 DNS rebinding 访问本地服务 |
| D1–5 | DSH | 5 个黄金案例；对抗用例（讨好、黑话、伪造“老板看好”）；用 Neon 的录制器生成 cassette |
| D1–8 | MiniMax | 基于 cassette mock 开发五个页面：<br>• Grill Me 对话页<br>• 推演实时流<br>• 审计单（结论逐句可点击，跳转到原发言）<br>• 通道健康与降级横幅<br>• 一页纸裁决令 |
| D9–10 | 全员 | 联调；断网测试和 kill 单个通道测试；双版 × 三语截图验收 |

测试策略：**CI 用 cassette 回放，保证结果确定**。真实通道只做每日冒烟测试。

### [2] 共享接口契约（`packages/shared-contracts/src/runtime.ts`，M1 锁定后只读）

```ts
export type Edition = 'executive' | 'spark';
export type Locale = 'zh-CN' | 'zh-TW' | 'en-US';
export type ChannelId = 'claude-cli' | 'dsh' | 'minimax-api'; // M1 只实现前两个
export type SeatRole = 'steward' | 'ceo' | 'hrd' | 'cost_analyst'
  | 'cpa' | 'legal_ip' | 'industry_compliance' | 'intl_trade_legal' | 'cto';
export const CHAIN_ORDER = ['ceo', 'hrd', 'cost_analyst', 'cpa'] as const satisfies readonly SeatRole[];
export const VETO_SEATS = ['legal_ip', 'cpa', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies readonly SeatRole[];

export interface ChannelBinding { role: SeatRole; primary: ChannelId; fallbacks: ChannelId[]; model: string; timeoutMs: number }
export type BreakerState = 'closed' | 'open' | 'half_open';
export interface ChannelHealth { id: ChannelId; state: BreakerState; failures: number; since: number; lastError?: string }

export interface SeatCallRequest {
  sessionId: string; seat: SeatRole; anonProposalId: `ANON-PROP-${string}`;
  system: string; prompt: string; /* 已脱敏 */ round: 1 | 2; attempt: 0 | 1 | 2;
}
export interface SeatCallResult {
  channel: ChannelId; model: string; text: string; latencyMs: number;
  usage?: { inputTokens: number; outputTokens: number };
}
export interface SeatChannel {
  readonly id: ChannelId;
  call(req: SeatCallRequest, model: string, signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult>;
}

export type Stance = 'support' | 'oppose' | 'conditional';
export interface GateReport {
  schemaOk: boolean; echo: { max: number; againstId?: string };
  jargonHits: string[]; passed: boolean; reasons: string[];
}
export interface SeatUtterance {
  id: string; sessionId: string; seq: number; // 会话内单调递增，零前视的唯一时钟
  round: 1 | 2; seat: SeatRole; attempt: 0 | 1 | 2;
  stance: Stance; claim: string; evidence: string[]; flipCondition: string; // 四字段
  confidence: number; veto?: { ruleIds: string[]; reason: string };         // 仅 VETO_SEATS 可以填
  gate: GateReport; channel: ChannelId; model: string; createdAt: number;
}

export type Regime = 'cash_cow' | 'power_law' | 'blitz' | 'internal_efficiency';
export type Verdict = 'go' | 'pilot' | 'watch' | 'graveyard' | 'blocked';
export interface Factor {
  key: string; value: number; /* 0–100 */ asOfSeq: number; sourceUtteranceIds: string[];
  humanEdited?: { from: number; reason: string };
}
export interface CashScenario { label: 'optimistic' | 'base' | 'pessimistic'; monthlyNetAfterTax: number[] /* 12 个月 */ }
export interface QuantResult {
  regime: Regime; score: number; factors: Factor[]; strategicSharpe: number | null;
  kelly: { pLow: number; pHigh: number; b: number; fraction: number };
  disclaimer: 'not_investment_advice';
}
export interface Prediction {
  id: string; sessionId: string; seat?: SeatRole; statement: string; prob: number;
  lockedAt: number; dueAt: number; outcome?: 0 | 1; resolvedAt?: number;
}
export interface VerdictOrder {
  sessionId: string; verdict: Verdict; quant: QuantResult | null; // blocked 时为 null
  stopLossCny: number; owner: string; reviewDates: { t30: string; t90: string };
  dissents: AuditReport['dissents']; predictions: Prediction[]; snapshotHash: string; // A2
}
export type SessionState = 'draft' | 'grilling' | 'anonymizing' | 'decomposing' | 'deliberating'
  | 'veto_review' | 'scoring' | 'summarizing' | 'issued' | 'suspended';
export interface AuditReport {
  sessionId: string; path: SessionState[]; rounds: number;
  echoBlocks: number; rewrites: number; failedGates: number;
  vetoes: { seat: SeatRole; ruleIds: string[]; reason: string; utteranceId: string }[];
  flipThresholds: { seat: SeatRole; condition: string; utteranceId: string }[];
  dissents: { seat: SeatRole; claim: string; utteranceId: string }[];
  conclusion: { sentence: string; utteranceIds: string[] }[]; // 每句至少 1 条溯源
  channels: { seat: SeatRole; channel: ChannelId; model: string; degradedFrom?: ChannelId | SeatModelId; latencyMs: number; tokens?: number }[];
}
export type ServerEvent =
  | { type: 'state'; from: SessionState; to: SessionState; at: number }
  | { type: 'seat.start'; seat: SeatRole; round: number; channel: ChannelId }
  | { type: 'seat.delta'; seat: SeatRole; text: string }
  | { type: 'seat.done'; utterance: SeatUtterance }
  | { type: 'gate.reject'; seat: SeatRole; attempt: number; reasons: string[] }
  | { type: 'channel.degraded'; seat: SeatRole; from: ChannelId; to: ChannelId | null; reason: string }
  | { type: 'verdict'; order: VerdictOrder; audit: AuditReport }
  | { type: 'error'; code: string; message: string };

/* HTTP API（127.0.0.1，请求头必须带 X-Arkhe-Token）
POST /api/sessions                    {edition, locale, idea}  → {id, state}
POST /api/sessions/:id/grill          {answer}                 → {clarity, nextQuestion | null, blockers: string[]}
POST /api/sessions/:id/run                                     → 202
POST /api/sessions/:id/resume                                  → 202（从 suspended 继续）
GET  /api/sessions/:id/events         SSE: ServerEvent，支持 Last-Event-ID
GET  /api/sessions/:id/audit                                   → AuditReport
GET  /api/channels/health                                      → ChannelHealth[]
PUT  /api/bindings                    ChannelBinding[]         → ChannelBinding[]
POST /api/predictions/:id/resolve     {outcome: 0|1}           → Prediction（M2 才启用 UI）
*/
```

编排器签名（`packages/core-engine`，纯函数，I/O 全部由 server 执行）：

```ts
export type Effect = { kind: 'call_seat'; req: SeatCallRequest } | { kind: 'emit'; event: ServerEvent };
export function step(s: Orchestration, input: OrchestrationInput): { next: Orchestration; effects: Effect[] };
```

### 科层指挥链状态机

| 当前状态 | 条件 | 下一状态 |
|---|---|---|
| `draft` | 用户提交点子 | `grilling` |
| `grilling` | 清晰度 ≥0.85、止损线已锁定、责任人有效 | `anonymizing` |
| `grilling` | 以上条件任一不满足 | 留在 `grilling`，继续追问 |
| `anonymizing` | 剥离倾向词，分配 `ANON-PROP-*` | `decomposing` |
| `decomposing` | CEO 拆题完成 | `deliberating`（round 1） |
| `deliberating` | 按 `CHAIN_ORDER` 串行发言，每席位都能看到前序发言；随后五专席并行 | 全部完成后进入 `veto_review` |
| `veto_review` | 有任一否决 | 裁决记为 `blocked`，直接进入 `summarizing`，仍然出审计单 |
| `veto_review` | 无否决，且 CEO 判定存在未决分歧 | `deliberating`（round 2，最多 1 次） |
| `veto_review` | 无否决，无未决分歧 | `scoring` |
| `scoring` | 打分、凯利、Sharpe 计算完成 | `summarizing` |
| `summarizing` | 大内总管生成结论，每句绑定溯源 | `issued`（冻结快照，记录预测） |
| 任意状态 | 某席位的全部通道都处于 `open` | `suspended`，已完成的发言保留，可以 resume |

**单个席位内部的循环**：
1. 调用模型。
2. 跑三道门禁：schema、回音室、黑话。
3. 门禁通过，记录发言。
4. 门禁不通过且 `attempt < 2`，带上失败原因要求重写。
5. 第 2 次重写仍不通过，保留原文并标红。这条发言不参与因子抽取，计入审计单的 `failedGates`。

**通道故障和门禁失败分开处理**：
- 门禁失败不计入熔断。
- 熔断条件：连续 3 次超时或非零退出，状态变为 `open` 并持续 60 秒。之后进入 `half_open`，发 1 次探测。探测成功就回到 `closed`，**并切回主通道**。
- `claude -p` 超时设置：首个 token 30 秒，总时长 120 秒。

### [3] 算法内核与断言（`packages/core-engine/src/kernel.ts`，纯函数，不调用 `Date.now()`）

先与 v0.1.0 的现有实现比对。有差异的地方，先补测试再统一。

```ts
import type { SeatUtterance, Factor, Verdict, CashScenario, Prediction } from '@arkhe/shared-contracts';
const invariant = (c: unknown, m: string): asserts c => { if (!c) throw new Error(`INVARIANT: ${m}`); };

/* ① 回音室门禁：中文用字 bigram，英文和数字按词；先剔除数字，避免引用同一个数字被误判 */
export const ECHO_MAX = 0.6;
export function shingles(text: string): Set<string> {
  const out = new Set<string>();
  for (const run of text.toLowerCase().replace(/\d+(\.\d+)?%?/g, ' ').match(/[a-z]+|\p{Script=Han}+/gu) ?? []) {
    if (!/\p{Script=Han}/u.test(run)) { out.add(run); continue; }
    const cs = [...run];
    if (cs.length === 1) out.add(run);
    for (let i = 0; i < cs.length - 1; i++) out.add(cs[i] + cs[i + 1]);
  }
  return out;
}
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
type U = Pick<SeatUtterance, 'id' | 'seq' | 'seat' | 'claim'>;
export function echoGate(cand: Omit<U, 'id'>, prior: readonly U[]) {
  const c = shingles(cand.claim);
  let max = 0, againstId: string | undefined;
  for (const p of prior) {
    invariant(p.seq < cand.seq, `零前视：prior.seq=${p.seq} ≥ cand.seq=${cand.seq}`);
    if (p.seat === cand.seat) continue; // 自己的发言不算附和
    const s = jaccard(c, shingles(p.claim));
    if (s > max) { max = s; againstId = p.id; }
  }
  return { max, againstId, passed: max < ECHO_MAX };
}

/* ② 量化打分 + 1/4 凯利 + Strategic Sharpe */
export const CUTS = { go: 75, pilot: 60, watch: 45 } as const; // 低于 45 为 graveyard
export const KELLY_CAP = 0.25;
export function quantScore(fs: readonly Factor[], w: Readonly<Record<string, number>>, decisionSeq: number): number {
  const keys = Object.keys(w);
  const sum = keys.reduce((s, k) => s + w[k], 0);
  invariant(Math.abs(sum - 1) < 1e-9, `权重和=${sum}`);
  let score = 0;
  for (const k of keys) {
    const f = fs.find(x => x.key === k);
    invariant(f, `缺因子 ${k}`);
    invariant(Number.isFinite(f.value) && f.value >= 0 && f.value <= 100, `因子 ${k} 越界或 NaN`);
    invariant(f.asOfSeq <= decisionSeq, `零前视：因子 ${k} 来自裁决之后`);
    invariant(f.sourceUtteranceIds.length > 0 || f.humanEdited, `因子 ${k} 无来源`);
    score += w[k] * f.value;
  }
  return score;
}
export function toVerdict(score: number, vetoed: boolean): Verdict {
  invariant(Number.isFinite(score), 'score NaN');
  if (vetoed) return 'blocked';
  return score >= CUTS.go ? 'go' : score >= CUTS.pilot ? 'pilot' : score >= CUTS.watch ? 'watch' : 'graveyard';
}
/** b：成功时每投入 1 元净赚 b 元；失败时亏掉全部投入。按概率下界计算，估计偏乐观时少下注。 */
export function quarterKelly(pLow: number, pHigh: number, b: number, v: Verdict): number {
  invariant([pLow, pHigh, b].every(Number.isFinite), '输入含 NaN/Infinity');
  invariant(0 < pLow && pLow <= pHigh && pHigh < 1, 'p 区间非法');
  invariant(b > 0, '赔率 b 必须 >0');
  if (v !== 'go' && v !== 'pilot') return 0; // watch、graveyard、blocked 锁定 0%
  return Math.min(KELLY_CAP, Math.max(0, (b * pLow - (1 - pLow)) / b / 4));
}
/** 三态加权（0.25/0.5/0.25）后的 12 个月期末累计净现金，除以悲观情景的最大累计亏损 */
export function strategicSharpe(s: readonly CashScenario[]): number | null {
  const cum = (xs: readonly number[]) => xs.reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x], []);
  const by = Object.fromEntries(s.map(x => [x.label, cum(x.monthlyNetAfterTax)]));
  invariant(by.optimistic?.length === 12 && by.base?.length === 12 && by.pessimistic?.length === 12, '三态需各 12 个月');
  const exp = 0.25 * by.optimistic[11] + 0.5 * by.base[11] + 0.25 * by.pessimistic[11];
  const dd = -Math.min(0, ...by.pessimistic);
  invariant(Number.isFinite(exp) && Number.isFinite(dd), 'NaN');
  return dd === 0 ? null : exp / dd; // 无回撤时不可比较，返回 null
}

/* ③ Brier 校准：只统计已回填、且回填时间不晚于 now 的预测 */
export const BRIER_MIN_N = 10; // 样本少于 10 条时，界面标注“未校准”
export function brier(preds: readonly Prediction[], nowMs: number) {
  invariant(Number.isFinite(nowMs), 'now 必须由调用方注入');
  const done = preds.filter(p => p.outcome !== undefined && p.resolvedAt !== undefined && p.resolvedAt <= nowMs);
  for (const p of done) {
    invariant(p.prob >= 0 && p.prob <= 1, `${p.id} 概率越界`);
    invariant(p.outcome === 0 || p.outcome === 1, `${p.id} 结果必须是二元`);
    invariant(p.lockedAt < p.resolvedAt!, `零前视：${p.id} 在锁定之前已知结果`);
  }
  if (done.length === 0) return { score: null, skill: null, n: 0, calibrated: false };
  const score = done.reduce((s, p) => s + (p.prob - p.outcome!) ** 2, 0) / done.length;
  const base = done.reduce((s, p) => s + p.outcome!, 0) / done.length;
  const ref = base * (1 - base); // 基准：每次都报历史基率时的 Brier
  return { score, skill: ref === 0 ? null : 1 - score / ref, n: done.length, calibrated: done.length >= BRIER_MIN_N };
}
// 按席位校准（供 A5 和 RSI 使用）：brier(preds.filter(p => p.seat === seat), now)
```

自检（`kernel.selfcheck.test.ts`，用 `node:assert/strict`）：

```ts
assert.equal(echoGate({ seq: 2, seat: 'cto', claim: '毛利率太低，不建议做' },
  [{ id: 'u1', seq: 1, seat: 'cpa', claim: '毛利率太低，不建议做' }]).passed, false);
assert.throws(() => echoGate({ seq: 1, seat: 'cto', claim: 'x' }, [{ id: 'u2', seq: 3, seat: 'cpa', claim: 'x' }]));
assert.ok(Math.abs(quarterKelly(0.6, 0.6, 1, 'go') - 0.05) < 1e-12);
assert.equal(quarterKelly(0.9, 0.9, 5, 'watch'), 0);
assert.equal(quarterKelly(0.4, 0.5, 1, 'go'), 0);
assert.throws(() => quarterKelly(NaN, 0.5, 1, 'go'));
assert.ok(Math.abs(brier([
  { id: 'a', sessionId: 's', statement: '', prob: 0.8, lockedAt: 1, dueAt: 2, outcome: 1, resolvedAt: 3 },
  { id: 'b', sessionId: 's', statement: '', prob: 0.3, lockedAt: 1, dueAt: 2, outcome: 0, resolvedAt: 3 },
], 10).score! - 0.065) < 1e-12);
```

---

## 四、[4] 前端审美 Token

**成人版方向：董事会文件 + 交易终端**
- 界面以灰阶为主，颜色只用来表达裁决语义。
- 信息密度高，数字用等宽字形对齐。
- 每句结论旁带溯源角标。
- 动效只用于状态变化。

**少年版方向：工作台，而不是游乐场**

少年版沿用成人版的骨架和语义色，降低信息密度，一屏只做一件事。“简洁不幼稚”按以下规则落地：
- 不用吉祥物、卡通插画、圆体字或手写字体。
- 只有一个暖色主色，不用彩虹配色。
- 用真实数字和单位（“还能撑 6 周”），不用星星评分。
- 字号更大，留白更多，圆角大一级，但不做气泡造型。
- 图标统一用线性风格，不用渐变和 3D。
- 不做弹跳动效、撒花和音效。

```css
/* apps/workbench/src/styles/tokens.css */
:root {
  /* 8px 栅格；4px 只用于图标和细边框的内距 */
  --space-half: 4px; --space-1: 8px; --space-2: 16px; --space-3: 24px;
  --space-4: 32px; --space-6: 48px; --space-8: 64px;
  /* 只用系统字体：不打包 OFL 字体，许可证门禁无需开例外 */
  --font-sans: -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  /* 动效 */
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-exit: cubic-bezier(0.3, 0, 1, 1);
  --dur-fast: 120ms; --dur-base: 200ms; --dur-slow: 320ms;
  /* 裁决语义色：双版共享，含义不随版本变化 */
  --c-go: #137a3f; --c-pilot: #1f6fb2; --c-watch: #8a5a00;
  --c-graveyard: #5b606b; --c-veto: #b42318; --c-simulated: #6b3fc4; /* “模拟”角标 */
}
:lang(zh-TW) { --font-sans: -apple-system, "PingFang TC", "Microsoft JhengHei", "Noto Sans CJK TC", system-ui, sans-serif; }

[data-edition="executive"] {
  --c-bg: #f6f6f4; --c-surface: #ffffff; --c-line: #e2e3e7;
  --c-ink: #16181d; --c-ink-2: #474c57; --c-ink-3: #6a7080;
  --c-accent: #1f4fd1;
  --fs-xs: 12px; --fs-sm: 13px; --fs-base: 14px; --fs-md: 16px;
  --fs-lg: 20px; --fs-xl: 24px; --fs-2xl: 32px;
  --lh-body: 1.5; --lh-tight: 1.25;
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 10px;
  --row-h: 32px; /* 表格行高 */
  font-variant-numeric: tabular-nums;
}
[data-edition="executive"][data-theme="dark"] {
  --c-bg: #0f1115; --c-surface: #171a20; --c-line: #2a2e37;
  --c-ink: #eceef2; --c-ink-2: #b4b9c4; --c-ink-3: #8a909c; --c-accent: #7aa2ff;
  --c-go: #4cc27e; --c-pilot: #6cb0f0; --c-watch: #e0a83a; --c-veto: #ff7a6e; --c-graveyard: #9aa0ab;
}

[data-edition="spark"] {
  --c-bg: #fffaf3; --c-surface: #ffffff; --c-line: #ece4d8;
  --c-ink: #1d1b18; --c-ink-2: #55504a; --c-ink-3: #6e675f;
  --c-accent: #c2410c; /* 唯一暖色主色 */
  --c-accent-2: #0f766e; /* 只用于“进行中”状态 */
  --fs-xs: 14px; --fs-sm: 15px; --fs-base: 17px; --fs-md: 20px;
  --fs-lg: 24px; --fs-xl: 30px; --fs-2xl: 36px;
  --lh-body: 1.6; --lh-tight: 1.3;
  --radius-sm: 8px; --radius-md: 12px; --radius-lg: 16px;
  --row-h: 48px; /* 触控目标 ≥44px */
  --content-max: 720px; /* 一屏一事 */
}

@media (prefers-reduced-motion: reduce) {
  :root { --dur-fast: 0ms; --dur-base: 0ms; --dur-slow: 0ms; }
}
```

所有文字色与背景色的对比度目标为 WCAG AA（≥4.5:1）。落地时 MiniMax 需要用工具逐对复核，尤其是 `--c-watch` 和 `--c-accent`。

---

## 五、原计划最大的 3 个风险

**1. 把订阅 CLI 当作推理后端，额度、速率和结果确定性都靠不住**
- **问题**：
  - 一次科层推演大约 9 个席位，算上重写和第 2 轮，共需 15 到 40 次调用。
  - `claude -p` 每次调用都要冷启动进程，耗时数秒。
  - 订阅有速率和额度上限，五专席并行时容易被限流。
  - 模型输出不确定，“黄金案例回归”会随机失败。
  - 另外需要确认各家订阅条款是否允许这种程序化调用。
- **对策**：
  - CI 一律用 cassette 回放，真实通道只做每日冒烟测试。
  - 每个通道并发上限 2。
  - 用 A3 账单监控消耗。
  - 契约里已经预留 API 类型的通道枚举，额度不够时可以换成按量计费的 API。

**2. 雅卡德 <60% 被当成反讨好的主门禁，效度不够**
- **问题**：
  - 字面相似度会漏掉换个说法的附和。
  - 它又会误伤引用同一条事实或同一条法规的正常发言。
  - 强制重写还会逼出“为不同而不同”的假反对。
- **对策**：
  - 只比对 `claim` 字段，并且先剔除数字（内核已实现）。
  - 重写提示允许席位“明确表示同意，但必须补充新的 evidence”。
  - 增加立场层信号：`stance` 一致率和新证据数。
  - 配合 A4 全票加赛。
  - 雅卡德降为辅助指标。

**3. 凯利仓位和量化分的伪精确**
- **问题**：
  - p 和 b 都是 LLM 抽取、再由人确认的主观估计，误差远大于 1/4 系数带来的缩放。
  - 界面上的“建议仓位 3.7%”会被当成计算结论。
- **对策**：
  - 输入改为概率区间，按下界 pLow 计算（内核已实现）。
  - Brier 样本少于 10 条时，标注“未校准”，并把仓位取整到 0%、2%、5%、10% 四档显示。
  - 配合 A6 人工改数留痕。
  - 保留“非投资建议”的标注。