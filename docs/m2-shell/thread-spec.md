# M2 对话流规格：`buildThread`

> 作者：Claude-Opus 5.5 · 2026-12-13 · 依据 main `9cbe9d2`
> 实现：Neon 写 `apps/workbench/src/thread.ts`、`stopLoss.ts` 和对应测试；M4 按 `design.md` §4 给每种条目做组件。
> 附录 A、B 是参考实现，我已在本机用 Node 跑过：39 个金额用例全部通过，两份录制的断言全部成立。可以直接翻译成 TS。

## 0. 总则

- 对话流由一个纯函数推导：`buildThread(snapshot, records, deltas) → Thread`。组件只负责渲染，不保存业务状态。
- 刷新页面的流程：先取会话快照，再用 `lastEventId=0` 重放 SSE，重新推导一遍，界面就恢复原样。
- 只有两样东西是本地 UI 状态：确认片“改一下”的编辑态，以及输入框草稿。它们都不进 `buildThread`。
- `seat.delta` 不落库，SSE 帧里也没有 `id:`（见 `server.ts` 里的 ponytail 注释），重放时收不到。所以 delta 不放进 `records`，而是作为第三个参数 `deltas` 单独传入。收到某席位的 `seat.done` 后，调用方清掉这个席位的 delta。
- 一次性喂入全部事件，和每来一条就用前缀重算，两种算法的结果必须完全一致，见 §5 的 R0。

## 1. 输入

```ts
import type { AuditReport, Edition, Locale, SeatRole, SeatUtterance, ServerEvent, SessionState, Verdict, VerdictOrder } from '@arkhe/shared-contracts';

/** P1 需要新增 GET /api/sessions/:id，返回这个结构（见 §6） */
export interface SessionSnapshot {
  id: string; edition: Edition; locale: Locale;
  idea: string;
  questions: string[];   // 5 道 Grill 题，按 locale 取好（服务端 GRILL 表）
  answers: string[];     // 0–5 条
  stopLossCny: number;   // 0 表示还没确认
  owner: string;         // '' 表示还没填
  state: SessionState;   // 'grilling' 表示还没开跑
  grill: { clarity: number; nextQuestion: string | null; blockers: string[]; blockerCodes: BlockerCode[] };
}
export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

/** 一帧 SSE。ndjson 夹具每行就是 { id, ...event }：const { id, ...ev } = JSON.parse(line) */
export interface EventRecord { id: number; ev: ServerEvent }

export type Deltas = Partial<Record<SeatRole, string>>;
```

## 2. 输出类型

```ts
export interface Thread {
  items: ThreadItem[];
  composer: ComposerMode;
  /** true 的条件：5 问答完、没有门槛、state 仍是 grilling、还没有任何事件。
   *  调用方据此发一次 POST /run，每个 sessionId 只发一次（本地加锁）；服务端已用 409 防重复开跑。 */
  autoRun: boolean;
}

export type ThreadItem =
  | UserItem | GrillQuestionItem | StopLossItem | OwnerAskItem | ReadyItem | BlockedItem
  | SuspendedItem | ProcessItem | VerdictItem | ErrorItem;

/** 用户气泡（design §4.3） */
export interface UserItem { kind: 'user'; id: 'u:idea' | `u:a${number}` | 'u:owner'; role: 'idea' | 'answer' | 'owner'; text: string }

/** 总管提问。clarity 只挂在“当前要回答的那一问”上，且至少答过一问 */
export interface GrillQuestionItem { kind: 'grill_q'; id: `q:${number}`; index: 1 | 2 | 3 | 4 | 5; total: 5; text: string; clarity: number | null }

/** 止损线确认片（design §4.4）
 *  proposed：从第 5 问抽到了金额，等用户点“对”或“改一下”
 *  ask：没抽到，总管直接问“这件事最多能亏多少钱？”
 *  confirmed：服务端已存 stopLossCny > 0 */
export interface StopLossItem { kind: 'stop_loss'; id: 'stop_loss'; status: 'proposed' | 'ask' | 'confirmed'; amount: number | null; source: string | null }

/** “这件事谁来负责？” retry=true 表示上一次的回答无效，总管解释后重问 */
export interface OwnerAskItem { kind: 'owner_ask'; id: 'owner' | 'owner:retry'; retry: boolean }

/** “信息齐了，我请 9 位成员来讨论，大约需要 5 分钟。” */
export interface ReadyItem { kind: 'ready'; id: 'ready'; seatTotal: number }

/** 止损和责任人都齐了，但清晰度还没到门槛。reasons 用服务端 blockers 原文 */
export interface BlockedItem { kind: 'blocked'; id: 'blocked'; reasons: string[] }

/** 挂起提示条（design §4.7）。恢复后从 items 里消失 */
export interface SuspendedItem { kind: 'suspended'; id: `suspended:${number}`; reason: string }

/** 推演过程卡（design §4.5） */
export interface ProcessItem {
  kind: 'process'; id: 'process';
  status: 'running' | 'suspended' | 'done';
  state: SessionState;                 // 最近一次 state 事件的 to
  startedAt: number | null;            // 第一条 state 事件的 at
  endedAt: number | null;              // state→issued 的 at
  rounds: 1 | 2;
  entries: ProcessEntry[];             // 按事件顺序
  seatsDone: number;                   // 当前轮 status=done 的席位数，含总管
  seatTotal: number;                   // 9
  current: null
    | { kind: 'seats'; seats: SeatRole[] }   // 正在发言（并行时多个）
    | { kind: 'phase'; state: SessionState }; // 没人在发言时显示阶段名
}
export type ProcessEntry = SeatEntry | NoteEntry;
export interface SeatEntry {
  type: 'seat'; id: `s:${SeatRole}@${1 | 2}`; seat: SeatRole; round: 1 | 2;
  status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent';
  utterance: SeatUtterance | null;     // done 时有；总管没有 utterance
  preview: string | null;              // running 时 deltas[seat] 的最后 60 个字
  degradedFrom: string | null;         // 本次换过备用通道时，原定的通道或模型名
  latencyMs: number | null;            // 出裁决后从 audit.channels 回填，重写的席位为各次之和
}
export interface NoteEntry {
  type: 'note'; id: `n:${number}`;
  code: 'rewrite' | 'degraded' | 'resumed' | 'round2' | 'absent' | 'missing_factors';
  seat?: SeatRole; reasons?: string[]; from?: string; to?: string; pausedMs?: number; message?: string;
}

/** 裁决卡（design §4.6） */
export interface VerdictItem {
  kind: 'verdict'; id: 'verdict';
  verdict: Verdict;
  veto: AuditReport['vetoes'][number] | null;   // 只有 blocked 时有
  headline: string;                     // conclusion[0].sentence
  reasons: AuditReport['conclusion'];   // conclusion[1..3]，带溯源 id
  moreCount: number;                    // conclusion.length - 4，最小 0
  score: number | null;                 // Math.round(quant.score)；quant 为 null 时 null
  stopLossCny: number;
  investPct: number | null;             // Math.round(kelly.fraction * 100)
  investCny: number | null;             // Math.round(stopLossCny * kelly.fraction)
  dissents: VerdictOrder['dissents'];
  flips: AuditReport['flipThresholds'];
  owner: string;
  reviewDates: VerdictOrder['reviewDates'];
  predictionCount: number;
  snapshotHash: string;
  order: VerdictOrder; audit: AuditReport;   // 原样带上，给审计抽屉用
}

/** 不属于任何席位的错误，渲染成 toast（design §4.10），不在对话流里占位 */
export interface ErrorItem { kind: 'error'; id: `e:${number}`; code: string; message: string }

export type ComposerMode =
  | { mode: 'answer'; index: number }   // 回答第 index+1 问
  | { mode: 'stop_loss' }               // 输入框收数字；确认片上有按钮时也可以直接点
  | { mode: 'owner' }
  | { mode: 'blocked' }                 // 可输入补充说明（本期发给 /grill 无效，见 §6.3），占位符提示原因
  | { mode: 'running' }                 // 禁用
  | { mode: 'suspended' }               // 禁用，挂起提示条上有“继续推演”
  | { mode: 'rerun' };                  // 出结论后：发送 = 换个前提再推一次
```

**条目顺序固定**：`user(idea)` → `grill_q`/`user` 交替 → `stop_loss` → `owner_ask` → `user(owner)` → `owner_ask(retry)` → `ready` 或 `blocked` → `suspended`（仅挂起中）→ `process` → `verdict`。`error` 项可以出现在 `process` 之后的任何位置，组件把它们抽出去当 toast，不在流里渲染。

## 3. 映射表

### 3.1 Grill 阶段（来自快照；`records` 为空时只有这部分）

设 `n = answers.length`。

| 条件 | 追加的条目 | composer |
|---|---|---|
| 总是 | `user(idea)` | |
| 对 `i = 0 … min(n, 4)` | `grill_q(i+1)`；若 `i < n`，再加 `user(answer i)` | `n < 5` 时为 `answer(n)` |
| `n = 5` 且 `stopLossCny = 0` | `stop_loss`：抽到金额为 `proposed`，否则为 `ask`（§4） | `stop_loss` |
| `n = 5` 且 `stopLossCny > 0` | `stop_loss(confirmed)`，再加 `owner_ask` | `owner` |
| 上一行之后，`owner` 非空 | `user(owner)` | |
| 上一行之后，`blockerCodes` 含 `owner` | `owner_ask(retry)` | `owner` |
| 责任人有效，`blockerCodes` 仍非空 | `blocked` | `blocked` |
| 责任人有效，`blockerCodes` 为空 | `ready`；若 `state = grilling` 且没有任何事件，`autoRun = true` | `running` |

用户操作和接口的对应：

| 用户做了什么 | 请求 |
|---|---|
| 说第一句话 | `POST /api/sessions {edition, locale, idea}` |
| 回答第 k 问 | `POST /grill {answer}` |
| 确认片点“对”，或在输入框输入数字 | `POST /grill {stopLossCny}`。输入框里的文字也用 §4 的同一个函数解析，解析不出就让确认片保持 `ask` |
| 回答责任人，或点“我自己” | `POST /grill {owner}`。“我自己”发送的文字是“我”。`INVALID_OWNER_PATTERNS` 只拦“我兼管”，所以“我”能通过 |
| `autoRun` 变为 true | `POST /run` |
| 点“继续推演” | `POST /resume` |

每次 `/grill` 返回后都重新取一次快照再重算，不要在前端手工拼 `answers`。

### 3.2 推演阶段（逐条处理 `records`）

只要 `records` 非空，就在 Grill 条目之后追加一个 `process`。下表中 `last[seat]` 指该席位最近一次 `seat.start` 对应的那一行。

| 事件 | 处理 |
|---|---|
| `state` | `startedAt ??= at`；`state = to` |
| `state`，`to = suspended` | `status = suspended`，记下 `pausedAt = at`，生成 `suspended` 项。`reason` 取最近一条 `channel.degraded(to = null)` 的 `reason` |
| `state`，`from = suspended` | `status = running`，去掉 `suspended` 项，追加 `note(resumed, pausedMs = at - pausedAt)` |
| `state`，`veto_review → deliberating` | `rounds = 2`，追加 `note(round2)` |
| `state`，`to = issued` | `status = done`，`endedAt = at` |
| `seat.start` | 按 `seat@round` 找行，没有就新建一行（`running`），已有就设回 `running`。**重写和挂起后的重发都复用同一行**，不新增行 |
| `seat.delta` | 不进 `records`。重算时，`status = running` 的行取 `deltas[seat].slice(-60)` 作为 `preview` |
| `gate.reject` | `last[seat].status = rewriting`，追加 `note(rewrite, seat, reasons)` |
| `channel.degraded`，`to` 非空 | `last[seat].degradedFrom = from`，追加 `note(degraded, seat, from, to)` |
| `channel.degraded`，`to = null` | `last[seat].status = waiting`，记下 `reason`。随后一定跟着 `state → suspended` |
| `seat.done` | `last[u.seat]`：`status = done`，`utterance = u` |
| `verdict` | 生成 `verdict` 项（字段见 §2）；`last.steward.status = done`；按 `audit.channels` 回填 `latencyMs`（见下） |
| `error`，`code = seat_failed` | 席位名取 `message` 第一个空格前的部分，该行 `status = absent`，追加 `note(absent, seat)` |
| `error`，`code = missing_factors` | 追加 `note(missing_factors, message)` |
| `error`，`code = bad_input` 或 `stale_input` | 忽略，调用方 `console.warn`。这是编排器拒收的输入，不是用户可见的错误 |
| `error`，其他 code | 追加 `error` 项（toast） |

全部事件处理完之后：

- `seatsDone` 等于当前轮里 `status = done` 的行数（总管也算一行）。
- `current` 的取值：`status = done` 时为 `null`；挂起时为 `{phase: suspended}`；有 `running` 或 `rewriting` 的行时为 `{seats: [...]}`；否则为 `{phase: state}`。
- **`latencyMs` 回填**：`audit.channels` 按调用顺序排列，每次调用一条，被打回的那次也有一条（real-01 里 `cost_analyst` 出现两次）。每个席位按出现顺序对应它的第 1 次、第 2 次结果（`gate.reject` 和 `seat.done` 各算一次结果），同一行的多次耗时相加。挂起导致的那次失败调用不在 `channels` 里，不用处理。
- `composer` 的取值：有 `verdict` 时为 `rerun`；挂起时为 `suspended`；其他情况为 `running`。

**ProcessCard 文案的拼法**（M4 用，数据全部来自 `ProcessItem`）：

- 运行中：`{current 的席位名或阶段名} · 第 {rounds} 轮 · {seatsDone}/{seatTotal} 位 · {计时}`。计时取 `now - startedAt - 累计 pausedMs`，前端每秒刷新。
- 阶段名：`decomposing` 是“拆解问题”，`veto_review` 是“检查否决”，`scoring` 是“打分中”，`summarizing` 是“总管在写结论”，`anonymizing` 是“隐去敏感信息”，`deliberating` 是“讨论中”。
- 收起：`讨论了 {rounds} 轮 · {seatsDone} 位参与 · {endedAt - startedAt - 累计 pausedMs}`。

## 4. 止损金额抽取

`extractStopLoss(text: string) → { amount: number; source: string; candidates: number } | null`

`source` 是匹配到的原文片段，给确认片的引用行用；`candidates` 是去重后的候选金额个数，大于 1 时确认片要显示“我理解的是”，让用户核对。完整代码见附录 A。

### 4.1 规则

1. **切小句**：按 `。；;！!？?，`、换行切开，英文逗号也切，但千分位逗号（后面紧跟 3 位数字）不切。
2. **匹配金额**：可选的 `¥`/`￥`，然后是阿拉伯数字（含千分位、小数）或中文数字（零〇一二两三四五六七八九十百千万亿），再跟可选的单位 `万 w W 千 k K 亿`，然后是可选的尾数（`2万5`），最后是可选的 `元 块 rmb cny`。
3. **排除非金额**：金额后面紧跟 `张 个 人 位 次 台 座 天 周 月 年 小时 份 倍 平 米 公里 km % 美元 美金 刀 $` 的，丢弃。
4. **裸数字**（没有 `¥`、没有单位、也没有“元”）只在两种情况下接受：整段话就是这个数；或者所在小句里有止损类词，且数值 ≥ 100。
5. **中文数字**：必须含一个真正的数字字（单独的“万”不算）。前面紧跟“几”“数”“多”的丢弃（“几万块”“数十万”）。没有单位、也没有“元”时，必须含 `百千万亿` 之一。
6. **尾数**：`2万5` 表示 25,000，`2千5` 不接受。中文数字的尾数按上一级单位的十分之一算：两万五 = 25,000，三千五 = 3,500。
7. **选哪一个**：
   - 先找含强词（`止损 亏损 最多能亏 最多亏 亏到 亏完 赔`）的小句；没有，再找含弱词（`预算 投入 成本 上限 花`）的小句；都没有，就用全部候选。
   - 在选中的那组里取最靠前的那个小句。小句里有多个金额时取最大值，所以“2–3 万”取 3 万，按偏保守的方向估。
8. **结果**取整为元，必须大于 0。

### 4.2 用例（附录 A 的 39 个，全部通过）

| 输入 | 期望 |
|---|---|
| `¥50万` `50w` `50W` `五十万` `500000` `500,000` `50万元` | 500000 |
| `1.5万` | 15000 |
| `5k` | 5000 |
| `2万5` `两万五` | 25000 |
| `三千五百元` `三千五` | 3500 |
| `一百二十万` `1,200,000 元` | 1200000 |
| `十万` | 100000 |
| `两万零五百` | 20500 |
| `8000元` `8000块` | 8000 |
| `最多亏 3 万，预算 10 万` `预算 10 万，最多亏 3 万` | 30000（强词优先） |
| `预算 2 万，其中网络 3000 元` | 20000（同一小句取最大） |
| `2–3 万` | 30000 |
| `不超过5万` | 50000 |
| `3 个月内亏损不超过 8000` | 8000（强词小句里的裸数字） |
| real-01 / fault-01 的第 5 问原文 | 20000 |
| `3 个月` `40%` `15 张` `没有预算` `0` `0元` `几万块` `数十万` `5000美元` `$5000` `一号位负责` `卖 2万张月卡` `预算 300` | null |

已知限制：外币一律不认（返回 null，走 `ask`）；“三四万”这类约数返回 null。这两种情况让用户自己输入数字，比猜错安全。

## 5. 断言清单

夹具：`docs/m1-e2e/real-01.*`、`fault-01.*`。测试里的快照这样拼：`answers` 取自 `*.grill.json`，`questions` 用服务端 zh-CN 的 GRILL 表，`stopLossCny = 20000`，`owner = '林舟，自习室店长'`，`state = 'issued'`，`blockerCodes = []`。

下面的数字都是附录 B 在这两份录制上实际跑出来的。

### 通用

- **R0 前缀一致**：对 `k = 0 … N`，逐个算 `buildThread(snap, records.slice(0, k))`，最后一次的结果与一次性喂入全部事件的结果深度相等。
- **R1 纯函数**：输入对象全部 `Object.freeze` 后调用不报错，且两次调用的结果深度相等。
- **R2 条目顺序**：共 17 项，依次为 `user, (grill_q, user)×5, stop_loss, owner_ask, user, ready, process, verdict`。`stop_loss.status = confirmed`，`amount = 20000`。
- **R3 composer**：全部事件喂完后为 `rerun`；`autoRun = false`。

### real-01（27 个事件）

| # | 断言 |
|---|---|
| A1 | `process.status = done`，`rounds = 1`，`seatsDone = 9`，`endedAt - startedAt = 284423` |
| A2 | `entries` 共 10 项，顺序为 `ceo, hrd, cost_analyst, note(rewrite), cpa, legal_ip, industry_compliance, intl_trade_legal, cto, steward` |
| A3 | `cost_analyst` 只有一行，`latencyMs = 102929`（52000 + 50929），`utterance.attempt = 1` |
| A4 | `note(rewrite).reasons = ['cash 的 optimistic/base/pessimistic 各需 12 个数字']` |
| A5 | 其余席位的 `latencyMs`：ceo 31780，hrd 23086，cpa 33413，legal_ip 34140，industry_compliance 34176，intl_trade_legal 17221，cto 35563，steward 23456 |
| A6 | 所有行 `degradedFrom = null`；`intl_trade_legal` 的 `utterance.stance = support`，其余 7 位为 `conditional` |
| A7 | `verdict.verdict = watch`，`score = 55`，`investPct = 0`，`investCny = 0`，`stopLossCny = 20000` |
| A8 | `dissents` 1 条（`intl_trade_legal`），`flips` 8 条，`reasons` 3 条，`moreCount = 12`，`predictionCount = 21` |
| A9 | `reviewDates = {t30: '2027-01-12', t90: '2027-03-13'}`，`snapshotHash` 以 `c4edd9bd308e` 开头 |

real-01 的中间态（`records.slice(0, k)`）：

| k | 最后一个事件 | 断言 |
|---|---|---|
| 0 | 无 | 没有 `process`，`composer = running`，`autoRun = false`（因为 `state = issued`） |
| 2 | `anonymizing → decomposing` | `process.status = running`，`current = {phase: decomposing}`，`seatsDone = 0` |
| 3 | `seat.start ceo` | `current = {seats: [ceo]}` |
| 9 | `gate.reject cost_analyst` | `current = {seats: [cost_analyst]}`（`rewriting` 也算在发言），`seatsDone = 2` |
| 13 | `seat.done cpa` | `current = {phase: deliberating}`，`seatsDone = 4` |
| 17 | 第 4 个并行 `seat.start` | `current.seats = [legal_ip, industry_compliance, intl_trade_legal, cto]` |
| 21 | `seat.done cto` | `seatsDone = 8` |
| 24 | `scoring → summarizing` | `current = {phase: summarizing}` |
| 26 | `summarizing → issued` | `status = done`，`current = null`，还没有 `verdict` 项，`composer = running` |

### fault-01（31 个事件）

| # | 断言 |
|---|---|
| F1 | `k = 4`（`channel.degraded`，`to = null`）：`ceo` 行 `status = waiting`；还没有 `suspended` 项 |
| F2 | `k = 5`（`→ suspended`）：倒数第二项是 `suspended`，`reason = 'claude-cli: spawn claude ENOENT; dsh: dsh: fetch failed'`；`process.status = suspended`；`composer = suspended` |
| F3 | `k = 6`（`suspended → decomposing`）：`suspended` 项消失，`status = running`，`entries` 里出现 `note(resumed)`，`pausedMs = 30198` |
| F4 | `k = 7`（第 2 次 `seat.start ceo`）：`ceo` 仍然只有一行，`status = running` |
| F5 | 全部喂完：`entries` 共 11 项，`ceo` 在 `note(resumed)` 之前，`ceo.latencyMs = 23811` |
| F6 | `verdict = watch`，`score = 52`，`moreCount = 6`，`predictionCount = 21`，`snapshotHash` 以 `5c9124ed6ed4` 开头 |
| F7 | `endedAt - startedAt = 321059`。界面上的收起文案要减去 `pausedMs`，显示 4 分 51 秒 |

### Grill 阶段（`records = []`，快照用 real-01 的回答）

| # | 快照 | 断言 |
|---|---|---|
| G1 | `answers = []` | 条目为 `user, grill_q`；`composer = {answer, index: 0}` |
| G2 | 2 条回答，`clarity = 0.42` | 3 个 `grill_q`，只有最后一个的 `clarity = 0.42`，前两个为 null |
| G3 | 5 条回答，`stopLossCny = 0` | 最后一项是 `stop_loss(proposed, 20000)`，`source = '2 万元'`；`composer = stop_loss` |
| G4 | 第 5 问答“看情况” | `stop_loss(ask, amount = null)` |
| G5 | `stopLossCny = 20000`，`owner = ''` | 以 `stop_loss(confirmed), owner_ask` 结尾；`composer = owner` |
| G6 | `owner = '老板兼管'`，`blockerCodes = [owner]` | 以 `owner_ask, user, owner_ask(retry)` 结尾 |
| G7 | `owner = '林舟'`，`blockerCodes = []`，`state = grilling` | 以 `ready` 结尾；`autoRun = true` |
| G8 | 同 G7，但 `records` 非空 | `autoRun = false` |

### deltas

| # | 断言 |
|---|---|
| D1 | `records.slice(0, 3)`，`deltas = {ceo: 'x' × 100}`：`ceo.preview` 长度为 60 |
| D2 | `records.slice(0, 4)`（ceo 已 done），同样的 deltas：`ceo.preview = null` |

## 6. 服务端需要补的东西（P1，Neon）

1. **`GET /api/sessions/:id`** 返回 §1 的 `SessionSnapshot`。`questions` 按会话的 locale 从 GRILL 表取；`grill` 复用现有的 `grillStatus(r)`。
2. **`blockerCodes`**：`evaluateProblemCharter` 现在只返回文案。请让 `grillStatus` 同时返回 code，判断逻辑和 `redlineAssumptions` 的三个分支一一对应（owner、stop_loss、clarity）。前端靠 code 判断要追问什么，不靠解析文案。
3. **清晰度卡住时的出路**：清晰度只看回答长度（≥ 16 字得满分），而 `/grill` 最多收 5 条回答，多出来的会被 `slice` 丢掉。所以如果某条回答太短，用户就没有办法补救。本期建议：`blocked` 条目给一个“换个说法重来”的按钮，用同一个点子新建会话，从头再答；不要在输入框里假装能补充。下一期再加“修改第 k 问回答”的接口。
4. **脱敏还原**：`5f1fd92` 已经在发出 `seat.done` 和 `verdict` 之前还原占位符，但还原只用本次调用自己的映射。席位如果在回复里沿用了别的席位文本里的占位符，就还原不了（实际只会在总管汇总时出现）。前端兜底：渲染时把残留的 `[AMOUNT_n]` 这类占位符显示成“某金额”小块（design §6）。
5. 会话列表 `GET /api/sessions` 已有（`store.list()`），侧栏直接用。

## 7. 本期不做（原则 3）

- 中途取消推演：没有接口，`running` 时输入框旁不放“停止”。
- 单独追问某个席位：没有接口，抽屉里不放输入框。
- `seat.delta` 断线续传：服务端不落库，刷新后 `preview` 为空，属于预期行为。

## 附录 A：`extractStopLoss` 参考实现（JS，已通过 §4.2 全部用例）

```js
const D = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const U = { 十: 10, 百: 100, 千: 1e3, 万: 1e4, 亿: 1e8 };
export function cnToNumber(s) {
  let total = 0, section = 0, num = 0, after = 0, lastAfter = 0;
  for (const ch of s) {
    if (ch in D) { num = D[ch]; lastAfter = after; after = 0; continue; }
    const u = U[ch];
    if (u === undefined) return null;
    if (u < 1e4) section += (num || 1) * u;
    else { total = (total + section + num || 1) * u; section = 0; }
    num = 0; after = u; lastAfter = 0;
  }
  if (num) section += lastAfter >= 100 ? num * lastAfter / 10 : num;
  return total + section;
}
const MUL = { 万: 1e4, w: 1e4, W: 1e4, 千: 1e3, k: 1e3, K: 1e3, 亿: 1e8 };
const AMOUNT = /([¥￥]\s*)?(?:(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)|([零〇一二两三四五六七八九十百千万亿]+))\s*(万|w|W|千|k|K|亿)?(?:(\d)(?![\d.]))?\s*(元|块|rmb|RMB|cny|CNY)?/g;
const NOT_MONEY = /^\s*(?:张|个|人|位|次|台|座|天|周|月|年|小时|份|倍|平|米|公里|km|%|％|美元|美金|刀|\$)/;
const STRONG = /止损|亏损|最多(?:能)?(?:亏|赔)|亏到|亏完|赔/;
const WEAK = /预算|投入|成本|上限|花/;
export function extractStopLoss(text) {
  const clauses = text.split(/[。；;！!？?\n，]|,(?!\d{3})/).filter(c => c.trim());
  const found = [];
  clauses.forEach((c, ci) => {
    for (const m of c.matchAll(AMOUNT)) {
      const [all, yen, arabic, cn, unit, tail, cur] = m;
      if (NOT_MONEY.test(c.slice(m.index + all.length))) continue;
      let v;
      if (arabic) {
        v = Number(arabic.replace(/,/g, '')) * (unit ? MUL[unit] : 1);
        if (tail && (unit === '万' || unit === 'w' || unit === 'W')) v += Number(tail) * 1e3;
        else if (tail) continue;
        // 裸数字（无 ¥、无单位、无“元”）：整段就是这个数，或所在小句有止损类词且 ≥ 100
        if (!yen && !unit && !cur && text.trim() !== all.trim() && !(STRONG.test(c) && v >= 100)) continue;
      } else {
        if (tail) continue;
        if (!/[零〇一二两三四五六七八九十]/.test(cn) || /[几数多]$/.test(c.slice(0, m.index))) continue; // “几万块”“数十万”不算
        v = cnToNumber(cn);
        if (v === null) continue;
        v *= unit ? MUL[unit] : 1;
        if (!unit && !cur && !/[百千万亿]/.test(cn)) continue;
      }
      v = Math.round(v);
      if (Number.isFinite(v) && v > 0) found.push({ amount: v, clause: ci, text: all.trim() });
    }
  });
  if (!found.length) return null;
  const pick = (re) => found.filter(f => re.test(clauses[f.clause]));
  const pool = pick(STRONG).length ? pick(STRONG) : pick(WEAK).length ? pick(WEAK) : found;
  const first = pool[0].clause;
  const best = pool.filter(f => f.clause === first).reduce((a, b) => (b.amount > a.amount ? b : a));
  return { amount: best.amount, source: best.text, candidates: new Set(found.map(f => f.amount)).size };
}
```

## 附录 B：`buildThread` 参考实现（JS，已通过 §5 全部断言）

翻成 TS 时按 §2 补上类型。`error` 事件里没有 `seat` 字段，所以 `seat_failed` 从 `message` 前缀取席位名，代码里用 ponytail 注释标了这一点。

```js
import { extractStopLoss } from './x.mjs';
export const SEAT_TOTAL = 9; // 4 链式 + 4 并行专席 + 总管
const PLACEHOLDER = /\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]/g;
export const segments = t => t.split(/(\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\])/).filter(Boolean)
  .map(v => PLACEHOLDER.test(v) ? (PLACEHOLDER.lastIndex = 0, { t: 'mask' }) : { t: 'text', v });

export function buildThread(snap, recs, deltas = {}) {
  const items = [];
  const codes = snap.grill.blockerCodes;
  items.push({ kind: 'user', id: 'u:idea', role: 'idea', text: snap.idea });
  const n = snap.answers.length;
  for (let i = 0; i < Math.min(n + 1, 5); i++) {
    items.push({ kind: 'grill_q', id: `q:${i}`, index: i + 1, total: 5, text: snap.questions[i], clarity: i === n && n > 0 ? snap.grill.clarity : null });
    if (i < n) items.push({ kind: 'user', id: `u:a${i}`, role: 'answer', text: snap.answers[i] });
  }
  let composer = n < 5 ? { mode: 'answer', index: n } : null;
  if (n === 5) {
    const guess = extractStopLoss(snap.answers[4]);
    const confirmed = snap.stopLossCny > 0;
    items.push({ kind: 'stop_loss', id: 'stop_loss', status: confirmed ? 'confirmed' : guess ? 'proposed' : 'ask',
      amount: confirmed ? snap.stopLossCny : guess?.amount ?? null, source: guess?.source ?? null });
    if (!confirmed) composer = { mode: 'stop_loss' };
    else {
      const bad = codes.includes('owner');
      items.push({ kind: 'owner_ask', id: 'owner', retry: false });
      if (snap.owner) items.push({ kind: 'user', id: 'u:owner', role: 'owner', text: snap.owner });
      if (snap.owner && bad) items.push({ kind: 'owner_ask', id: 'owner:retry', retry: true });
      if (!snap.owner || bad) composer = { mode: 'owner' };
      else if (codes.length) { items.push({ kind: 'blocked', id: 'blocked', reasons: snap.grill.blockers }); composer = { mode: 'blocked' }; }
      else items.push({ kind: 'ready', id: 'ready', seatTotal: SEAT_TOTAL });
    }
  }
  const autoRun = !recs.length && snap.state === 'grilling' && items.at(-1).kind === 'ready';
  if (!recs.length) return { items, composer: composer ?? { mode: 'running' }, autoRun };

  const p = { kind: 'process', id: 'process', status: 'running', state: 'grilling', startedAt: null, endedAt: null,
    rounds: 1, entries: [], seatsDone: 0, seatTotal: SEAT_TOTAL, current: null };
  const rows = new Map(), last = {}, results = {};
  let suspended = null, pausedAt = 0, downReason = '', verdict = null;
  const note = (id, code, extra = {}) => p.entries.push({ type: 'note', id: `n:${id}`, code, ...extra });
  const result = (seat, row) => (results[seat] ??= []).push(row);

  for (const { id, ev } of recs) {
    switch (ev.type) {
      case 'state':
        p.startedAt ??= ev.at; p.state = ev.to;
        if (ev.to === 'suspended') { p.status = 'suspended'; pausedAt = ev.at; suspended = { kind: 'suspended', id: `suspended:${id}`, reason: downReason }; }
        if (ev.from === 'suspended') { p.status = 'running'; suspended = null; downReason = ''; note(id, 'resumed', { pausedMs: ev.at - pausedAt }); }
        if (ev.from === 'veto_review' && ev.to === 'deliberating') { p.rounds = 2; note(id, 'round2'); }
        if (ev.to === 'issued') { p.status = 'done'; p.endedAt = ev.at; }
        break;
      case 'seat.start': {
        const key = `${ev.seat}@${ev.round}`;
        let r = rows.get(key);
        if (!r) { r = { type: 'seat', id: `s:${key}`, seat: ev.seat, round: ev.round, status: 'running', utterance: null, preview: null, degradedFrom: null, latencyMs: null }; rows.set(key, r); p.entries.push(r); }
        r.status = 'running'; last[ev.seat] = r;
        break;
      }
      case 'gate.reject': last[ev.seat].status = 'rewriting'; result(ev.seat, last[ev.seat]); note(id, 'rewrite', { seat: ev.seat, reasons: ev.reasons }); break;
      case 'channel.degraded':
        if (ev.to) { last[ev.seat].degradedFrom = ev.from; note(id, 'degraded', { seat: ev.seat, from: ev.from, to: ev.to }); }
        else { last[ev.seat].status = 'waiting'; downReason = ev.reason; }
        break;
      case 'seat.done': Object.assign(last[ev.utterance.seat], { status: 'done', utterance: ev.utterance }); result(ev.utterance.seat, last[ev.utterance.seat]); break;
      case 'verdict': {
        const o = ev.order, a = ev.audit, q = o.quant;
        if (last.steward) { last.steward.status = 'done'; result('steward', last.steward); }
        const seen = {};
        for (const c of a.channels) { const r = results[c.seat]?.[seen[c.seat] = (seen[c.seat] ?? -1) + 1]; if (r) r.latencyMs = (r.latencyMs ?? 0) + c.latencyMs; }
        verdict = { kind: 'verdict', id: 'verdict', verdict: o.verdict, veto: o.verdict === 'blocked' ? a.vetoes[0] ?? null : null,
          headline: a.conclusion[0]?.sentence ?? '', reasons: a.conclusion.slice(1, 4), moreCount: Math.max(0, a.conclusion.length - 4),
          score: q ? Math.round(q.score) : null, stopLossCny: o.stopLossCny,
          investPct: q ? Math.round(q.kelly.fraction * 100) : null, investCny: q ? Math.round(o.stopLossCny * q.kelly.fraction) : null,
          dissents: o.dissents, flips: a.flipThresholds, owner: o.owner, reviewDates: o.reviewDates,
          predictionCount: o.predictions.length, snapshotHash: o.snapshotHash, order: o, audit: a };
        break;
      }
      case 'error': {
        if (ev.code === 'bad_input' || ev.code === 'stale_input') break; // 编排器内部错误，调用方 console.warn
        const seat = ev.code === 'seat_failed' ? ev.message.split(' ')[0] : null; // ponytail: error 事件没有 seat 字段，按消息前缀取
        if (seat && last[seat]) { last[seat].status = 'absent'; note(id, 'absent', { seat }); }
        else if (ev.code === 'missing_factors') note(id, 'missing_factors', { message: ev.message });
        else items.push({ kind: 'error', id: `e:${id}`, code: ev.code, message: ev.message });
      }
    }
  }
  for (const r of rows.values()) r.preview = r.status === 'running' && deltas[r.seat] ? deltas[r.seat].slice(-60) : null;
  p.seatsDone = [...rows.values()].filter(r => r.round === p.rounds && r.status === 'done').length;
  const busy = [...rows.values()].filter(r => r.status === 'running' || r.status === 'rewriting');
  p.current = p.status === 'done' ? null : p.status === 'suspended' ? { kind: 'phase', state: 'suspended' }
    : busy.length ? { kind: 'seats', seats: busy.map(r => r.seat) } : { kind: 'phase', state: p.state };
  if (suspended) items.push(suspended);
  items.push(p);
  if (verdict) items.push(verdict);
  return { items, autoRun: false,
    composer: verdict ? { mode: 'rerun' } : p.status === 'suspended' ? { mode: 'suspended' } : { mode: 'running' } };
}
```

## 附录 C：断言脚本（附录 B 跑 §5 用的原始脚本）

```js
import { readFileSync } from 'node:fs';
import { buildThread } from './thread.mjs';
const D = process.argv[2];
const Q = ['谁会为它付钱？已经有过真实付款或试单吗？','现在靠哪些人、设备或产能来交付？','东西怎么送到客户手里？每单成本多少？','账期、发票和税务上有什么要求？','预算多少？出现什么信号就停？'];
for (const name of ['real-01', 'fault-01']) {
  const g = JSON.parse(readFileSync(`${D}/${name}.grill.json`, 'utf8'));
  const recs = readFileSync(`${D}/${name}.events.ndjson`, 'utf8').trim().split('\n').map(l => { const { id, ...ev } = JSON.parse(l); return { id, ev }; });
  const snap = { id: g.sessionId, edition: 'executive', locale: 'zh-CN', idea: g.idea, questions: Q, answers: g.answers, stopLossCny: 20000, owner: '林舟，自习室店长', state: 'issued', grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] } };
  const full = buildThread(snap, recs);
  // 前缀重算一致性
  let same = true;
  for (let k = 0; k <= recs.length; k++) { const t = buildThread(snap, recs.slice(0, k)); if (k === recs.length && JSON.stringify(t) !== JSON.stringify(full)) same = false; }
  const p = full.items.find(i => i.kind === 'process'), v = full.items.find(i => i.kind === 'verdict');
  console.log('==', name, 'items', full.items.length, full.items.map(i => i.kind).join(','), 'same', same, 'composer', full.composer.mode);
  console.log(' process', p.status, 'rounds', p.rounds, 'seatsDone', p.seatsDone, 'dur', (p.endedAt - p.startedAt), 'entries', p.entries.length);
  console.log(' ', p.entries.map(e => e.type === 'seat' ? `${e.seat}:${e.status}:${e.latencyMs}` : `note:${e.code}${e.pausedMs !== undefined ? ':' + e.pausedMs : ''}`).join(' '));
  console.log(' verdict', v.verdict, v.score, v.investPct, v.investCny, 'dissents', v.dissents.length, 'flips', v.flips.length, 'reasons', v.reasons.length, 'more', v.moreCount, 'pred', v.predictionCount, v.reviewDates, v.snapshotHash.slice(0, 12));
  // 关键中间态
  const at = k => buildThread(snap, recs.slice(0, k));
  const desc = k => { const t = at(k); const pp = t.items.find(i => i.kind === 'process'); return `k=${k} kinds=${t.items.map(i => i.kind).slice(-3).join('/')} status=${pp?.status} cur=${JSON.stringify(pp?.current)} composer=${t.composer.mode} done=${pp?.seatsDone}`; };
  const ks = name === 'real-01' ? [0, 2, 3, 9, 13, 17, 21, 24, 26] : [3, 4, 5, 6, 7];
  for (const k of ks) console.log('  ', desc(k));
}
// grill 阶段
const base = { id: 'x', edition: 'executive', locale: 'zh-CN', idea: 'i', questions: Q, stopLossCny: 0, owner: '', state: 'grilling', grill: { clarity: 0, nextQuestion: null, blockers: [], blockerCodes: ['owner','stop_loss'] } };
const g = JSON.parse(readFileSync(`${D}/real-01.grill.json`, 'utf8'));
const show = (s, label) => { const t = buildThread(s, []); console.log(label, t.items.map(i => i.kind + (i.status ? ':' + i.status : '') + (i.amount ? ':' + i.amount : '') + (i.retry ? ':retry' : '')).join(','), t.composer, t.autoRun); };
show({ ...base, answers: [] }, 'g0');
show({ ...base, answers: g.answers.slice(0, 2) }, 'g2');
show({ ...base, answers: g.answers }, 'g5');
show({ ...base, answers: [...g.answers.slice(0, 4), '看情况'] }, 'g5ask');
show({ ...base, answers: g.answers, stopLossCny: 20000, grill: { ...base.grill, blockerCodes: ['owner'] } }, 'gOwner');
show({ ...base, answers: g.answers, stopLossCny: 20000, owner: '老板兼管', grill: { ...base.grill, blockerCodes: ['owner'] } }, 'gOwnerBad');
show({ ...base, answers: g.answers, stopLossCny: 20000, owner: '林舟', grill: { ...base.grill, blockerCodes: [] } }, 'gReady');
{ // deltas 与输入不可变
  const recs = readFileSync(`${D}/real-01.events.ndjson`, 'utf8').trim().split('\n').map(l => { const { id, ...ev } = JSON.parse(l); return { id, ev }; });
  const snap = { id: 's', edition: 'executive', locale: 'zh-CN', idea: g.idea, questions: Q, answers: g.answers, stopLossCny: 20000, owner: '林舟', state: 'deliberating', grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] } };
  const freeze = o => (Object.values(o).forEach(v => v && typeof v === 'object' && freeze(v)), Object.freeze(o));
  freeze(recs); freeze(snap);
  const a = buildThread(snap, recs.slice(0, 3), { ceo: 'x'.repeat(100) }), b = buildThread(snap, recs.slice(0, 4), { ceo: 'x'.repeat(100) });
  const row = t => t.items.find(i => i.kind === 'process').entries[0];
  console.log('delta', row(a).preview.length, row(b).preview, 'pure', JSON.stringify(buildThread(snap, recs)) === JSON.stringify(buildThread(snap, recs)));
  const t2 = buildThread({ ...base, answers: g.answers.slice(0, 2), grill: { ...base.grill, clarity: 0.42 } }, []);
  console.log('clarity', t2.items.filter(i => i.kind === 'grill_q').map(i => i.clarity));
}
```
