import {
  dutyOf,
  type CHAIN_ORDER as ContractChain,
  type VETO_SEATS as ContractVeto,
  type GateReport,
  type Regime,
  type SeatId,
  type SeatRole,
  type SeatUtterance,
} from '@arkhe/shared-contracts';
import { JARGON_REPLACEMENTS } from './integrityGateway.js';
import { echoGate, ECHO_MAX } from './kernel.js';

// ponytail: 契约包运行时入口指向 src/index.ts（内部 import './runtime.js'），Node 直接加载会失败，
// 这里本地声明常量，`satisfies typeof 契约常量` 在编译期锁死为同一元组；契约改 dist 入口后可直接改回 import。
export const CHAIN_ORDER = ['ceo', 'hrd', 'cost_analyst', 'cpa'] as const satisfies typeof ContractChain;
export const VETO_SEATS = ['legal_ip', 'cpa', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies typeof ContractVeto;
export const PARALLEL_SEATS = ['legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies readonly SeatRole[];
/** 顺序与 REGIME_WEIGHTS 五元组一致 */
export const FACTOR_KEYS = ['demand', 'odds', 'cash_safety', 'moat', 'org_fit'] as const;
export type FactorKey = (typeof FACTOR_KEYS)[number];
const REGIMES: readonly Regime[] = ['cash_cow', 'power_law', 'blitz', 'internal_efficiency'];

export interface SeatReply {
  stance: 'support' | 'oppose' | 'conditional';
  claim: string;
  evidence: string[];
  flipCondition: string;
  confidence: number;
  veto?: { ruleIds: string[]; reason: string };
  factors?: Partial<Record<FactorKey, number>>;
  regime?: Regime;
  subQuestions?: string[];
  kelly?: { pLow: number; pHigh: number; b: number };
  cash?: { optimistic: number[]; base: number[]; pessimistic: number[] };
  predictions?: { statement: string; prob: number; dueDays: 30 | 90 }[];
}
export interface StewardReply { conclusion: { sentence: string; utteranceIds: string[] }[] }

/** 解析模型输出：整段 JSON，或 ```json 代码块。失败返回 undefined。 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  try { return JSON.parse((fenced ? fenced[1] : text).trim()); } catch { return undefined; }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown) => Array.isArray(v) && v.every(isStr);

/** 校验 M1_SEAT_REPLY 第 1 节与职责表 DUTIES；返回人话错误列表（空 = 通过） */
export function validateSeatReply(v: unknown, seat: SeatId): string[] {
  if (!isObj(v)) return ['回复不是一个 JSON 对象'];
  const duty = dutyOf(seat);
  const e: string[] = [];
  if (!['support', 'oppose', 'conditional'].includes(v.stance as string)) e.push('stance 必须是 support / oppose / conditional');
  if (!isStr(v.claim)) e.push('claim 不能为空');
  if (!isStrArr(v.evidence) || (v.evidence as unknown[]).length < 1) e.push('evidence 至少 1 条非空字符串');
  if (!isStr(v.flipCondition)) e.push('flipCondition 不能为空，写清什么数据出现会改判');
  if (!isNum(v.confidence) || v.confidence < 0 || v.confidence > 1) e.push('confidence 必须是 0–1 的数字');
  if (v.veto !== undefined) {
    if (!duty.veto) e.push(`${seat} 席位无否决权，不能填 veto`);
    else if (!isObj(v.veto) || !isStrArr(v.veto.ruleIds) || (v.veto.ruleIds as unknown[]).length < 1 || !isStr(v.veto.reason)) e.push('veto 需要 ruleIds（≥1）和 reason');
  }
  if (v.factors !== undefined) {
    if (!isObj(v.factors)) e.push('factors 必须是对象');
    else for (const [k, x] of Object.entries(v.factors)) {
      if (!(FACTOR_KEYS as readonly string[]).includes(k)) e.push(`factors 里有未知键 ${k}`);
      else if (!isNum(x) || x < 0 || x > 100) e.push(`factors.${k} 必须是 0–100 的数字`);
    }
  }
  if (v.regime !== undefined && !REGIMES.includes(v.regime as Regime)) e.push('regime 只能是 cash_cow / power_law / blitz / internal_efficiency');
  if (v.subQuestions !== undefined && !isStrArr(v.subQuestions)) e.push('subQuestions 必须是字符串数组');
  if (v.kelly !== undefined) {
    const k = v.kelly;
    if (!isObj(k) || !isNum(k.pLow) || !isNum(k.pHigh) || !isNum(k.b) || !(0 < k.pLow && k.pLow <= k.pHigh && k.pHigh < 1) || k.b <= 0)
      e.push('kelly 需要 0<pLow≤pHigh<1 且 b>0');
  }
  if (v.cash !== undefined) {
    const c = v.cash;
    const ok12 = (xs: unknown) => Array.isArray(xs) && xs.length === 12 && xs.every(isNum);
    if (!isObj(c) || !ok12(c.optimistic) || !ok12(c.base) || !ok12(c.pessimistic)) e.push('cash 的 optimistic/base/pessimistic 各需 12 个数字');
  }
  if (v.predictions !== undefined) {
    if (!Array.isArray(v.predictions) || !v.predictions.every(p => isObj(p) && isStr(p.statement) && isNum(p.prob) && p.prob >= 0 && p.prob <= 1 && (p.dueDays === 30 || p.dueDays === 90)))
      e.push('predictions 每条需要 statement、0–1 的 prob、dueDays 为 30 或 90');
  }
  return e;
}

type Prior = Pick<SeatUtterance<SeatId>, 'id' | 'seq' | 'seat' | 'claim'>;

/** 三道门禁：schema、回音室、黑话。prior = 本会话已通过门禁的其它席位发言。 */
export function runGates(text: string, seat: SeatId, seq: number, prior: readonly Prior[]): { reply?: SeatReply; report: GateReport } {
  const json = extractJson(text);
  const schemaErrors = json === undefined ? ['输出不是合法 JSON（只允许一个 JSON 对象，可用 ```json 包裹）'] : validateSeatReply(json, seat);
  const schemaOk = schemaErrors.length === 0;
  const reply = schemaOk ? (json as SeatReply) : undefined;

  const claim = isObj(json) && typeof json.claim === 'string' ? json.claim : '';
  const echo = claim ? echoGate({ seq, seat, claim }, prior) : { max: 0, againstId: undefined, passed: true };

  const texts = reply ? [reply.claim, ...reply.evidence, reply.flipCondition, reply.veto?.reason ?? ''] : [text];
  const jargonHits = [...new Set(JARGON_REPLACEMENTS.flatMap(([rx]) => texts.flatMap(t => t.match(rx) ?? [])))];

  const reasons = [...schemaErrors];
  if (!echo.passed) reasons.push(`结论与 ${echo.againstId} 雷同（相似度 ${echo.max.toFixed(2)} ≥ ${ECHO_MAX}），请给出你自己席位的独立判断`);
  if (jargonHits.length) reasons.push(`出现黑话：${jargonHits.join('、')}，请改成具体动作和数字`);

  const uiReasons: string[] = [];
  if (!schemaOk) uiReasons.push('这一位没写出可用的结论，正在让它重写');
  if (!echo.passed) uiReasons.push('这一位和前面某位说的几乎一样，正在让它给出自己的独立判断');
  if (jargonHits.length) uiReasons.push(`用词太虚（${jargonHits.join('、')}），正在改成具体动作和数字`);

  const report: GateReport = {
    schemaOk,
    echo: echo.againstId ? { max: echo.max, againstId: echo.againstId } : { max: echo.max },
    jargonHits,
    passed: schemaOk && echo.passed && jargonHits.length === 0,
    reasons,
    uiReasons,
  };
  return { reply, report };
}
