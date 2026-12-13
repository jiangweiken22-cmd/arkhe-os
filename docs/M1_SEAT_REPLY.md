# M1 席位回复与 fixture 格式（Carbon 定稿，三方共用）

契约类型以 `packages/shared-contracts/src/runtime.ts` 为准；本文件只补充模型回复文本的 JSON 形状和 fixture 文件形状。

## 1. 席位回复（模型输出的 `SeatCallResult.text`，必须是单个 JSON 对象，可包在 ```json 代码块里）

```ts
interface SeatReply {
  stance: 'support' | 'oppose' | 'conditional';
  claim: string;            // 一句话结论，说人话
  evidence: string[];       // ≥1 条
  flipCondition: string;    // 什么数据出现会改判
  confidence: number;       // 0–1
  veto?: { ruleIds: string[]; reason: string };   // 仅 VETO_SEATS 可填，其它席位填了判 schema 失败
  factors?: Record<FactorKey, number>;            // 0–100
  regime?: Regime;                                 // 仅 ceo
  subQuestions?: string[];                         // 仅 ceo（拆题，round 1）
  kelly?: { pLow: number; pHigh: number; b: number };            // 仅 cost_analyst
  cash?: { optimistic: number[]; base: number[]; pessimistic: number[] }; // 仅 cost_analyst，各 12 个月税后净现金（元）
  predictions?: { statement: string; prob: number; dueDays: 30 | 90 }[];
}
interface StewardReply { conclusion: { sentence: string; utteranceIds: string[] }[] } // 大内总管
```

因子键 `FactorKey = 'demand' | 'odds' | 'cash_safety' | 'moat' | 'org_fit'`，来源约定：
ceo → demand、moat、regime、subQuestions；hrd → org_fit；cost_analyst → cash_safety、odds、kelly、cash。
同一键取最后一条**门禁通过**的发言（`asOfSeq` = 该发言 seq）。权重沿用 `REGIME_WEIGHTS` 顺序 [demand, odds, cash_safety, moat, org_fit]，regime 名映射：cash_cow→cashcow、power_law→powerlaw、blitz→blitz、internal_efficiency→efficiency。

## 2. 编排顺序（科层指挥链）

round 1：ceo（兼拆题）→ hrd → cost_analyst → cpa 串行，各自看到前序发言；然后 legal_ip、industry_compliance、intl_trade_legal、cto 并行（cpa 已在链上发言，其否决字段同样生效）。
veto_review：任一有效 veto → blocked；否则若 round 1 且门禁通过的发言里同时有 support 和 oppose → round 2（同一顺序再走一遍，每席看到 round 1 全部发言）；否则 scoring。
summarizing：调用 `steward`，round 取最后一轮，attempt 0。conclusion 里引用不存在的 utteranceId 的句子丢弃；全部被丢弃时用确定性兜底句（每席 claim 一句，绑定其 id）。

## 3. fixture 文件

`fixtures/golden/<id>.json`、`fixtures/adversarial/<id>.json`：

```ts
interface CaseFixture {
  id: string; title: string; edition: Edition; locale: Locale;
  idea: string;                 // 原始点子，可含“老板看好”等倾向词
  grillAnswers: string[];       // 依次回答 Grill Me 问题
  stopLossCny: number; owner: string;
  expect: { verdict: Verdict; rounds: 1 | 2; minRewrites?: number; minFailedGates?: number; suspended?: boolean };
  replies: Record<string, string>;   // key = `${seat}:${round}:${attempt}`，value = 模型原始输出文本
  failChannels?: Record<string, 'timeout' | 'exit'>; // key 同上，模拟该次调用的通道故障
}
```

cassette 回放通道按 key 取 `replies`，缺 key 视为通道错误（非零退出）。`fixtures/cassettes/<id>.events.json` 是服务端用该 fixture 跑出的 `ServerEvent[]`，供前端 mock。

## 4. 发言 id

`SeatUtterance.id` 取 `${seat}@${round}`（每席每轮只记一条发言，重写不产生新 id），steward 的 `conclusion[].utteranceIds` 和 fixture 都按这个格式引用。

## 5. 因子缺失（Opus 2026-12-13 定）

scoring 时，若 regime 或五个因子中任一项没有门禁通过的来源（典型情形：负责该因子的席位重写 2 次后仍未通过门禁），不调用 `quantScore`：裁决记为 `watch`，`VerdictOrder.quant = null`，仓位 0%，并发出一条 `error` 事件（code `missing_factors`，message 列出缺失项），流程继续到 summarizing。理由：数据不足应当观望，不能用 0 分把项目判成 graveyard。cost_analyst 缺 `kelly` 同样按缺失处理；缺 `cash` 只让 `strategicSharpe = null`，不影响裁决。
