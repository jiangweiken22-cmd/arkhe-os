// ArkheOS M1 runtime contract. Source: docs/M1_BLUEPRINT_OPUS.md §三[2]. Locked at tag contracts-m1; read-only afterwards.
import type { SeatModelId } from './index.js';
export type Edition = 'executive' | 'spark';
export type Locale = 'zh-CN' | 'zh-TW' | 'en-US';
export type SessionSource = 'web' | 'mcp';
export type ChannelId = 'claude-cli' | 'dsh' | 'minimax-api' | 'gemini-web'; // M1 只实现前两个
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
export interface CashflowProjection {
  optimistic: number[];   // 12 个月税后净现金流
  base: number[];         // 12 个月税后净现金流
  pessimistic: number[];  // 12 个月税后净现金流
  stopLossCny: number;    // 止损线
  sourceUtteranceId: string;
}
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
  cashflow?: CashflowProjection | null;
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
  stopLossCny?: number;
  cashflow?: CashflowProjection | null;
}
export type ServerEvent =
  | { type: 'state'; from: SessionState; to: SessionState; at: number }
  | { type: 'seat.start'; seat: SeatRole; round: number; channel: ChannelId | SeatModelId } // 主模型没有通道时是模型名
  | { type: 'seat.delta'; seat: SeatRole; text: string }
  | { type: 'seat.done'; utterance: SeatUtterance }
  | { type: 'gate.reject'; seat: SeatRole; attempt: number; reasons: string[] }
  | { type: 'channel.degraded'; seat: SeatRole; from: ChannelId | SeatModelId; to: ChannelId | null; reason: string }
  | { type: 'verdict'; order: VerdictOrder; audit: AuditReport }
  | { type: 'error'; code: string; message: string };

/* HTTP API（127.0.0.1，请求头必须带 X-Arkhe-Token）
POST /api/sessions                    {edition, locale, idea, seatModels?: {[SeatRole]: {primaryModel, fallbackModel, effort}}} → {id, state}
POST /api/sessions/:id/grill          {answer}                 → {clarity, nextQuestion | null, blockers: string[]}
POST /api/sessions/:id/run                                     → 202
POST /api/sessions/:id/resume                                  → 202（从 suspended 继续）
GET  /api/sessions/:id/events         SSE: ServerEvent，支持 Last-Event-ID
GET  /api/sessions/:id/audit                                   → AuditReport
GET  /api/channels/health                                      → ChannelHealth[]
PUT  /api/bindings                    ChannelBinding[]         → ChannelBinding[]
POST /api/predictions/:id/resolve     {outcome: 0|1}           → Prediction（M2 才启用 UI）
*/
