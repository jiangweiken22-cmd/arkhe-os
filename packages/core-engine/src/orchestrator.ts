// 科层指挥链编排器：纯函数 reducer，I/O 由 server 执行。时间只来自 input.now。
import { createHash } from 'node:crypto';
import {
  dutyOf, isCoreSeat, isGuestSeat, seatDisplayName, verdictDisplayName,
  type AudiencePanelSummary, type AuditReport, type CashflowProjection, type ChannelId, type CoreSeat, type Edition,
  type EvidenceRef, type Factor, type ForkPremise, type Locale, type MidRunNote, type Prediction, type QuantResult, type Regime, type SeatCallRequest,
  type SeatCallResult, type SeatId, type SeatModelId, type SeatSpec, type SeatUtterance, type ServerEvent,
  type SessionMode, type SessionState, type Verdict, type VerdictOrder,
} from '@arkhe/shared-contracts';
import { formatAudienceBrief, formatAudienceOpponentsBrief } from './audience.js';
import { buildDecisionMap } from './decisionMap.js';
import { CHAIN_ORDER, FACTOR_KEYS, PARALLEL_SEATS, extractJson, runGates, type SeatReply } from './gates.js';
import { maskFounderProposal } from './integrityGateway.js';
import { ECHO_MAX, quantScore, quarterKelly, strategicSharpe, toVerdict } from './kernel.js';
import { formatKnowledgeBriefForPrompt, matchKnowledgeForInquiry } from './knowledge.js';
import { classifyInquiryTopic } from './openInquiry.js';
import { seatPrompt, systemPrompt } from './prompts.js';
import { REGIME_WEIGHTS } from './quantAndPnlEngine.js';
import { redact, restore } from './redact.js';
import type { RsiRuntimeConfig } from './rsi.js';
import { formatGroundingBriefForPrompt, toGroundedEvidenceRefs, type GroundingBrief } from './webGrounding.js';

export type Effect = { kind: 'call_seat'; req: SeatCallRequest<SeatId> } | { kind: 'emit'; event: ServerEvent<SeatId> };

export type OrchestrationInput =
  | {
    type: 'start';
    now: number;
    audience?: AudiencePanelSummary | null;
    audiencePredictions?: readonly Prediction<SeatId>[];
    audienceEvidence?: readonly EvidenceRef[];
  }
  | { type: 'seat_result'; seat: SeatId; round: 1 | 2; attempt: 0 | 1 | 2; result: SeatCallResult; degradedFrom?: ChannelId | SeatModelId; now: number }
  | { type: 'seat_failed'; seat: SeatId; round: 1 | 2; attempt: 0 | 1 | 2; reason: string; allChannelsOpen: boolean; now: number }
  | { type: 'human_note'; note: MidRunNote; now: number }
  | { type: 'resume'; now: number };

type PromptArgs = Parameters<typeof seatPrompt>[0];
interface Pending { attempt: 0 | 1 | 2; args: PromptArgs; req: SeatCallRequest<SeatId>; redactMap?: Record<string, string> }

/** 可序列化 JSON；step 不原地修改。 */
export interface Orchestration {
  sessionId: string; edition: Edition; locale: Locale;
  state: SessionState; path: SessionState[];
  idea: string; context: string[]; anonId: `ANON-PROP-${string}` | null; proposal: string;
  stopLossCny: number; owner: string;
  mode?: SessionMode;
  premise?: ForkPremise;
  premiseGaps?: string[];
  humanNotes?: MidRunNote[];
  seats?: SeatSpec[];
  audience?: AudiencePanelSummary | null;
  audiencePredictions?: Prediction<SeatId>[];
  audienceEvidence?: EvidenceRef[];
  groundingBrief?: GroundingBrief | null;
  rsiConfig?: Partial<RsiRuntimeConfig> | null;
  autoPreMortem?: boolean;
  preMortemActive?: boolean;
  round: 1 | 2; seq: number;
  /** 本轮进度：0..3 = CHAIN_ORDER 下标，4 = 四专席（及列席顾问）并行 */
  phase: number;
  subQuestions: string[];
  utterances: SeatUtterance<SeatId>[];
  /** 门禁通过发言的完整回复（因子、凯利、预测来源），key = utterance id */
  replies: Record<string, SeatReply>;
  pending: Partial<Record<SeatId, Pending>>;
  suspended: { from: SessionState; reissue: SeatId[] } | null;
  counters: { rewrites: number; failedGates: number; echoBlocks: number };
  channels: AuditReport<SeatId>['channels'];
  verdict: Verdict | null; quant: QuantResult | null; notes: string[];
  predictions: Prediction<SeatId>[];
  order: VerdictOrder<SeatId> | null; audit: AuditReport<SeatId> | null;
}

export function initOrchestration(p: {
  sessionId: string; edition: Edition; locale: Locale; idea: string;
  stopLossCny: number; owner: string; grillAnswers?: readonly string[];
  seats?: readonly SeatSpec[];
  mode?: SessionMode;
  premise?: ForkPremise | null;
  premiseGaps?: readonly string[];
  humanNotes?: readonly MidRunNote[];
  audience?: AudiencePanelSummary | null;
  audiencePredictions?: readonly Prediction<SeatId>[];
  audienceEvidence?: readonly EvidenceRef[];
  groundingBrief?: GroundingBrief | null;
  rsiConfig?: Partial<RsiRuntimeConfig> | null;
  autoPreMortem?: boolean;
}): Orchestration {
  return {
    sessionId: p.sessionId, edition: p.edition, locale: p.locale, state: 'grilling', path: ['grilling'],
    idea: p.idea, context: [...(p.grillAnswers ?? [])], anonId: null, proposal: '',
    stopLossCny: p.stopLossCny, owner: p.owner,
    ...(p.mode ? { mode: p.mode } : {}),
    ...(p.premise ? { premise: { ...p.premise } } : {}),
    ...(p.premiseGaps?.length ? { premiseGaps: [...p.premiseGaps] } : {}),
    ...(p.humanNotes?.length ? { humanNotes: p.humanNotes.map(n => ({ ...n })) } : {}),
    ...(p.seats?.length ? { seats: p.seats.map(s => ({ ...s, ...(s.persona ? { persona: { ...s.persona } } : {}), ...(s.model ? { model: { ...s.model } } : {}) })) } : {}),
    ...(p.audience ? { audience: structuredClone(p.audience) } : {}),
    ...(p.audiencePredictions?.length ? { audiencePredictions: p.audiencePredictions.map(x => ({ ...x })) } : {}),
    ...(p.audienceEvidence?.length ? { audienceEvidence: structuredClone([...p.audienceEvidence]) } : {}),
    ...(p.groundingBrief ? { groundingBrief: structuredClone(p.groundingBrief) } : {}),
    ...(p.rsiConfig ? { rsiConfig: { ...p.rsiConfig } } : {}),
    ...(p.autoPreMortem ? { autoPreMortem: true } : {}),
    round: 1, seq: 0, phase: 0, subQuestions: [],
    utterances: [], replies: {}, pending: {}, suspended: null,
    counters: { rewrites: 0, failedGates: 0, echoBlocks: 0 }, channels: [],
    verdict: null, quant: null, notes: [], predictions: [], order: null, audit: null,
  };
}

const DAY = 86_400_000;
const REGIME_KEY = { cash_cow: 'cashcow', power_law: 'powerlaw', blitz: 'blitz', internal_efficiency: 'efficiency' } as const;
/** M1_SEAT_REPLY §1 因子来源约定（严格限定核心席位，列席顾问绝不参与打分） */
const SOURCE: Record<string, CoreSeat> = {
  demand: 'ceo', moat: 'ceo', regime: 'ceo', org_fit: 'hrd',
  cash_safety: 'cost_analyst', odds: 'cost_analyst', kelly: 'cost_analyst', cash: 'cost_analyst',
};

function activeChainOrder(s: Orchestration): CoreSeat[] {
  if (s.mode !== 'open_inquiry' || !s.seats?.length) return [...CHAIN_ORDER];
  const seated = new Set<string>(s.seats.map(x => x.id));
  const filtered = CHAIN_ORDER.filter(seat => seated.has(seat));
  return filtered.length ? filtered : ['ceo'];
}

function activeParallelSeats(s: Orchestration): SeatId[] {
  const guests = (s.seats ?? []).filter(x => isGuestSeat(x.id)).map(x => x.id);
  if (s.mode !== 'open_inquiry' || !s.seats?.length) return [...PARALLEL_SEATS, ...guests];
  const seated = new Set<string>(s.seats.map(x => x.id));
  const cores = PARALLEL_SEATS.filter(seat => seated.has(seat));
  return [...cores, ...guests];
}

class Ctx {
  effects: Effect[] = [];
  constructor(public s: Orchestration, public now: number) {}
  emit(event: ServerEvent<SeatId>) { this.effects.push({ kind: 'emit', event }); }
  go(to: SessionState) {
    this.emit({ type: 'state', from: this.s.state, to, at: this.now });
    this.s.state = to; this.s.path.push(to);
  }
  /** 发出（或挂起时排队）某席位的调用 */
  send(seat: SeatId) {
    if (this.s.suspended) { if (!this.s.suspended.reissue.includes(seat)) this.s.suspended.reissue.push(seat); return; }
    this.effects.push({ kind: 'call_seat', req: this.s.pending[seat]!.req });
  }
  call(seat: SeatId, attempt: 0 | 1 | 2, args: PromptArgs) {
    const s = this.s;
    const { text: prompt, map } = redact(seatPrompt(args));
    const spec = s.seats?.find(x => x.id === seat);
    const req: SeatCallRequest<SeatId> = {
      sessionId: s.sessionId, seat, anonProposalId: s.anonId!, round: s.round, attempt,
      system: systemPrompt(seat, s.locale, s.edition, spec),
      prompt,
    };
    s.pending[seat] = { attempt, args, req, redactMap: map };
    this.send(seat);
  }
  callFresh(seat: SeatId, extra?: string) {
    const s = this.s;
    const prior = s.utterances.filter(u => u.gate.passed)
      .map(({ id, seat, stance, claim, flipCondition }) => ({ id, seat, stance, claim, flipCondition }));
    const parts: string[] = [];
    if (extra) parts.push(extra);
    if (s.premise) {
      parts.push(`【反事实假设前提】本次推演基于以下假设前提：${s.premise.text}`);
    }
    if (s.premiseGaps?.length) {
      parts.push(`【前提缺口提醒】以下信息尚未完全补齐：${s.premiseGaps.join('、')}。请在分析中标明该假设边界，不要编造事实。`);
    }
    if (s.humanNotes?.length) {
      parts.push('【用户中途插话（本轮必须正面回应）】\n' + s.humanNotes.map(n => `- ${n.author}：${n.text}`).join('\n'));
    }
    if (s.preMortemActive && s.round === 2) {
      parts.push('全票一致警报（事前验尸红队）：假设 18 个月后该项目彻底失败，请结合各自职责指出最致命的隐含假设与死因。');
    }
    if (s.audience) {
      if (seat === 'ceo' || seat === 'cost_analyst') {
        parts.push(formatAudienceBrief(s.audience));
      } else if ((PARALLEL_SEATS as readonly SeatId[]).includes(seat) || isGuestSeat(seat)) {
        parts.push(formatAudienceOpponentsBrief(s.audience));
      }
    }
    const rsiCfg = s.rsiConfig ?? undefined;
    const knowledgeBrief = formatKnowledgeBriefForPrompt(
      matchKnowledgeForInquiry({
        idea: s.idea,
        kind: s.groundingBrief?.kind ?? classifyInquiryTopic(s.idea, { tightenSeatRouting: rsiCfg?.tightenSeatRouting }).kind,
        answers: s.context,
        topK: rsiCfg?.knowledgeTopK ?? 2,
        ...(rsiCfg?.frameworkThreshold !== undefined ? { frameworkThreshold: rsiCfg.frameworkThreshold } : {}),
        ...(rsiCfg?.caseThreshold !== undefined ? { caseThreshold: rsiCfg.caseThreshold } : {}),
        ...(rsiCfg?.minLexicalScore !== undefined ? { minLexicalScore: rsiCfg.minLexicalScore } : {}),
        ...(rsiCfg?.requireBalancedCases !== undefined ? { requireBalancedCases: rsiCfg.requireBalancedCases } : {}),
      }),
      seat,
      520,
    );
    const groundingText = formatGroundingBriefForPrompt(s.groundingBrief, 460);
    const combinedExternal = [knowledgeBrief, groundingText].filter(Boolean).join('\n');
    if (combinedExternal) {
      parts.push([...combinedExternal].length <= 1000 ? combinedExternal : `${[...combinedExternal].slice(0, 999).join('')}…`);
    }
    if (rsiCfg?.boostAntiSycophancyPrompt && seat !== 'steward') {
      parts.push('【反阿谀红队提示】严禁仅凭口头乐观预期放行方案；任何无外部实证的高利润或高转化假设必须指出反证与量化止损边界。');
    }
    const mergedExtra = parts.length ? parts.join('\n') : undefined;
    this.call(seat, 0, { anonId: s.anonId!, proposal: s.proposal, subQuestions: s.subQuestions, prior, round: s.round, locale: s.locale, ...(mergedExtra ? { extra: mergedExtra } : {}) });
  }
}

export function step(s0: Orchestration, input: OrchestrationInput): { next: Orchestration; effects: Effect[] } {
  const c = new Ctx(structuredClone(s0), input.now);
  const s = c.s;
  const reject = (code: string, message: string) => { c.emit({ type: 'error', code, message }); return { next: s0, effects: c.effects }; };

  if (input.type === 'start') {
    if (s.state !== 'grilling') return reject('bad_input', `start 只能在 grilling 状态调用，当前 ${s.state}`);
    if (input.audience !== undefined) s.audience = input.audience ? structuredClone(input.audience) : null;
    if (input.audiencePredictions?.length) s.audiencePredictions = input.audiencePredictions.map(x => ({ ...x }));
    if (input.audienceEvidence?.length) s.audienceEvidence = structuredClone([...input.audienceEvidence]);
    if (s.audience) c.emit({ type: 'audience.panel', panel: s.audience });
    c.go('anonymizing');
    const m = maskFounderProposal(s.idea);
    s.anonId = m.anonymousMaskId as `ANON-PROP-${string}`;
    s.proposal = [m.neutralizedProposal, ...s.context.map(a => `补充：${a}`)].join('\n');
    c.go('decomposing');
    const firstSeat = activeChainOrder(s)[0] ?? 'ceo';
    c.callFresh(firstSeat, firstSeat === 'ceo' ? '请先把提案拆成 3–5 个子问题，填入 subQuestions。' : undefined);
    return { next: s, effects: c.effects };
  }

  if (input.type === 'human_note') {
    if (s.state === 'issued') return reject('session_issued', '已出结论的会话不能中途插话，请使用分叉重推');
    s.humanNotes = [...(s.humanNotes ?? []), { ...input.note }];
    c.emit({ type: 'human.note', note: input.note });
    return { next: s, effects: c.effects };
  }

  if (input.type === 'resume') {
    if (s.state !== 'suspended' || !s.suspended) return reject('bad_input', `resume 只能在 suspended 状态调用，当前 ${s.state}`);
    const { from, reissue } = s.suspended;
    s.suspended = null;
    c.go(from);
    for (const seat of reissue) c.send(seat);
    advance(c);
    return { next: s, effects: c.effects };
  }

  const p = s.pending[input.seat];
  if (!p || p.req.round !== input.round || p.attempt !== input.attempt)
    return reject('stale_input', `没有待处理的调用 ${input.seat}:${input.round}:${input.attempt}`);

  if (input.type === 'seat_failed') {
    if (input.allChannelsOpen) {
      // 全部通道熔断：挂起，保留已完成发言，resume 时按断点重发
      if (!s.suspended) { const from = s.state; c.go('suspended'); s.suspended = { from, reissue: [] }; }
      if (!s.suspended!.reissue.includes(input.seat)) s.suspended!.reissue.push(input.seat);
      return { next: s, effects: c.effects };
    }
    // ponytail: 非全熔断的单次故障（router 已试过 fallback）按“该席缺席”处理，不重试；需要重试策略时放在 server。
    c.emit({ type: 'error', code: 'seat_failed', message: `${input.seat} 调用失败：${input.reason}` });
    s.notes.push(`${input.seat}@${input.round} 通道故障缺席：${input.reason}`);
    delete s.pending[input.seat];
    if (input.seat === 'steward') finish(c, null);
    else advance(c);
    return { next: s, effects: c.effects };
  }

  // seat_result
  const r = input.result;
  s.channels.push({
    seat: input.seat, channel: r.channel, model: r.model, latencyMs: r.latencyMs,
    ...(input.degradedFrom ? { degradedFrom: input.degradedFrom } : {}),
    ...(r.usage ? { tokens: r.usage.inputTokens + r.usage.outputTokens } : {}),
  });
  if (input.seat === 'steward') {
    const map = p.redactMap ?? {};
    delete s.pending.steward;
    finish(c, r.text, map);
    return { next: s, effects: c.effects };
  }

  const seq = s.seq + 1;
  const prior = s.utterances.filter(u => u.gate.passed && u.seat !== input.seat);
  const { reply, report } = runGates(r.text, input.seat, seq, prior);
  if (!report.passed && report.echo.max >= ECHO_MAX) s.counters.echoBlocks++;
  if (!report.passed && input.attempt < 2) {
    c.emit({ type: 'gate.reject', seat: input.seat, attempt: input.attempt, reasons: report.reasons, ...(report.uiReasons ? { uiReasons: report.uiReasons } : {}) });
    s.counters.rewrites++;
    c.call(input.seat, (input.attempt + 1) as 1 | 2, { ...p.args, reasons: report.reasons });
    return { next: s, effects: c.effects };
  }
  if (!report.passed) s.counters.failedGates++;

  const raw = extractJson(r.text) as Partial<SeatReply> | undefined;
  const pick = reply ?? (raw && typeof raw === 'object' ? raw : {});
  const map = p.redactMap ?? {};
  const unredact = (t: string) => restore(t, map);
  const restoredReply: SeatReply | undefined = reply ? {
    ...reply,
    claim: unredact(reply.claim),
    evidence: reply.evidence.map(unredact),
    flipCondition: unredact(reply.flipCondition),
    ...(reply.veto ? { veto: { ruleIds: reply.veto.ruleIds.map(unredact), reason: unredact(reply.veto.reason) } } : {}),
    ...(reply.subQuestions ? { subQuestions: reply.subQuestions.map(unredact) } : {}),
    ...(reply.predictions ? { predictions: reply.predictions.map(pr => ({ ...pr, statement: unredact(pr.statement) })) } : {}),
  } : undefined;
  const u: SeatUtterance<SeatId> = {
    id: `${input.seat}@${input.round}`, sessionId: s.sessionId, seq, round: input.round, seat: input.seat, attempt: input.attempt,
    stance: (['support', 'oppose', 'conditional'] as const).find(x => x === pick.stance) ?? 'conditional',
    // 标红发言保留原文：schema 都不过时 claim 用原始输出；输出前还原本次调用的脱敏占位符
    claim: unredact(typeof pick.claim === 'string' && pick.claim ? pick.claim : r.text),
    evidence: Array.isArray(pick.evidence) ? pick.evidence.filter((x): x is string => typeof x === 'string').map(unredact) : [],
    flipCondition: typeof pick.flipCondition === 'string' ? unredact(pick.flipCondition) : '',
    confidence: typeof pick.confidence === 'number' && Number.isFinite(pick.confidence) ? pick.confidence : 0,
    ...(restoredReply?.veto && report.passed && dutyOf(input.seat).veto ? { veto: restoredReply.veto } : {}),
    gate: report, channel: r.channel, model: r.model, createdAt: input.now,
  };
  s.seq = seq;
  s.utterances.push(u);
  if (report.passed && restoredReply) {
    s.replies[u.id] = restoredReply;
    if (input.seat === 'ceo' && input.round === 1 && restoredReply.subQuestions) s.subQuestions = [...restoredReply.subQuestions];
  }
  c.emit({ type: 'seat.done', utterance: u });
  delete s.pending[input.seat];
  advance(c);
  return { next: s, effects: c.effects };
}

/** 当前批次全部完成后推进状态机 */
function advance(c: Ctx) {
  const s = c.s;
  if (s.suspended || Object.keys(s.pending).length > 0) return;
  if (s.state !== 'decomposing' && s.state !== 'deliberating') return;
  if (s.state === 'decomposing') c.go('deliberating');
  s.phase++;
  const chain = activeChainOrder(s);
  if (s.phase < chain.length) return c.callFresh(chain[s.phase]);
  if (s.phase === chain.length) {
    const parallels = activeParallelSeats(s);
    if (parallels.length > 0) {
      for (const seat of parallels) c.callFresh(seat);
      return;
    }
  }
  vetoReview(c);
}

function vetoReview(c: Ctx) {
  const s = c.s;
  c.go('veto_review');
  const cur = s.utterances.filter(u => u.round === s.round && u.gate.passed);
  if (cur.some(u => u.veto && dutyOf(u.seat).veto)) {
    s.verdict = 'blocked';
    return summarize(c);
  }
  const hasHumanNotes = (s.humanNotes?.length ?? 0) > 0;
  const firstSeat = activeChainOrder(s)[0] ?? 'ceo';
  if (s.round === 1 && (hasHumanNotes || (cur.some(u => u.stance === 'support') && cur.some(u => u.stance === 'oppose')))) {
    s.round = 2; s.phase = 0;
    c.go('deliberating');
    return c.callFresh(firstSeat);
  }
  if (s.round === 1 && s.autoPreMortem && cur.length > 0 && cur.every(u => u.stance === 'support')) {
    s.round = 2; s.phase = 0; s.preMortemActive = true;
    c.go('deliberating');
    return c.callFresh(firstSeat);
  }
  scoring(c);
}

function scoring(c: Ctx) {
  const s = c.s;
  c.go('scoring');
  const passed = s.utterances.filter(u => u.gate.passed);
  /** 来源席位上最后一条门禁通过、且带该字段的发言 */
  const latest = <T>(key: string, get: (r: SeatReply) => T | undefined) => {
    for (let i = passed.length - 1; i >= 0; i--) {
      const u = passed[i];
      const v = u.seat === SOURCE[key] ? get(s.replies[u.id]) : undefined;
      if (v !== undefined) return { u, v };
    }
    return undefined;
  };
  const factors: Factor[] = [];
  const missing: string[] = [];
  for (const k of FACTOR_KEYS) {
    const hit = latest(k, r => r.factors?.[k]);
    if (hit) factors.push({ key: k, value: hit.v, asOfSeq: hit.u.seq, sourceUtteranceIds: [hit.u.id] });
    else missing.push(k);
  }
  const regime = latest('regime', r => r.regime);
  const kelly = latest('kelly', r => r.kelly);
  const cash = latest('cash', r => r.cash);
  if (!regime) missing.push('regime');
  if (!kelly) missing.push('kelly');

  if (missing.length || !regime || !kelly) {
    // 开放模式下按分诊动态选席位，可能故意未拉入 cost_analyst 等量化席位：优雅按参会席位立场归纳方向，不发 missing_factors 报错
    const seatedIds = new Set<string>((s.seats ?? []).map(x => x.id));
    const missingDueToDynamicSeats = s.mode === 'open_inquiry'
      && Boolean(s.seats?.length)
      && missing.some(k => SOURCE[k] && !seatedIds.has(SOURCE[k]));
    if (missingDueToDynamicSeats) {
      const latestBySeat = new Map<SeatId, SeatUtterance<SeatId>>();
      for (const u of passed) latestBySeat.set(u.seat, u);
      const nonVeto = [...latestBySeat.values()].filter(u => !dutyOf(u.seat).veto || u.stance === 'oppose');
      const supports = nonVeto.filter(u => u.stance === 'support').length;
      const opposes = nonVeto.filter(u => u.stance === 'oppose').length;
      s.verdict = opposes > supports ? 'graveyard' : supports > 0 && opposes === 0 ? 'go' : 'pilot';
      s.quant = null;
      s.notes.push('开放式议题按动态精简席位讨论，跳过固定财务量化打分');
      return summarize(c);
    }
    // M1_SEAT_REPLY §5：数据不足观望，不用 0 分判 graveyard
    s.verdict = 'watch'; s.quant = null;
    s.notes.push(`缺少因子：${missing.join('、')}，裁决降为 watch，仓位 0%`);
    c.emit({ type: 'error', code: 'missing_factors', message: formatMissingFactors(missing, s.locale) });
    return summarize(c);
  }
  const wv = REGIME_WEIGHTS[REGIME_KEY[regime.v as Regime]].weights;
  const w = Object.fromEntries(FACTOR_KEYS.map((k, i) => [k, wv[i]]));
  const score = quantScore(factors, w, s.seq);
  const verdict = toVerdict(score, false);
  const sharpe = cash
    ? strategicSharpe([
      { label: 'optimistic', monthlyNetAfterTax: cash.v.optimistic },
      { label: 'base', monthlyNetAfterTax: cash.v.base },
      { label: 'pessimistic', monthlyNetAfterTax: cash.v.pessimistic },
    ])
    : null;
  if (!cash) s.notes.push('cost_analyst 未给出三态现金，strategicSharpe 记为 null');
  s.verdict = verdict;
  s.quant = {
    regime: regime.v, score, factors, strategicSharpe: sharpe,
    kelly: { ...kelly.v, fraction: quarterKelly(kelly.v.pLow, kelly.v.pHigh, kelly.v.b, verdict) },
    disclaimer: 'not_investment_advice',
  };
  summarize(c);
}

function summarize(c: Ctx) {
  const s = c.s;
  c.go('summarizing');
  const prior = s.utterances.map(({ id, seat, stance, claim, flipCondition }) => ({ id, seat, stance, claim, flipCondition }));
  const verdictLabel = verdictDisplayName(s.verdict!, s.locale);
  c.call('steward', 0, {
    anonId: s.anonId!, proposal: s.proposal, subQuestions: s.subQuestions, prior, round: s.round,
    extra: [
      `结论倾向：${verdictLabel}${s.quant ? `，综合得分 ${s.quant.score.toFixed(1)}/100` : ''}`,
      ...(s.premiseGaps?.length ? [`前提缺口（请在结论中明示尚未补齐的前提）：${s.premiseGaps.join('、')}`] : []),
      ...(s.humanNotes?.length ? [`用户中途插话：${s.humanNotes.map(n => `${n.author}：${n.text}`).join('；')}`] : []),
      '对外不要提评分机制、内部流程或角色代号的名字。',
      `可引用的发言 id：${s.utterances.map(u => u.id).join(', ')}`,
    ].join('\n'),
  });
}

/** 过滤 steward 结论、兜底、出审计单与裁决令，state → issued */
function finish(c: Ctx, stewardText: string | null, redactMap: Record<string, string> = {}) {
  const s = c.s;
  const ids = new Set(s.utterances.map(u => u.id));
  const parsed = stewardText === null ? undefined : extractJson(stewardText) as { conclusion?: unknown } | undefined;
  let conclusion: AuditReport['conclusion'] = [];
  if (parsed && Array.isArray(parsed.conclusion)) {
    for (const x of parsed.conclusion as { sentence?: unknown; utteranceIds?: unknown }[]) {
      if (!x || typeof x.sentence !== 'string' || !x.sentence.trim() || !Array.isArray(x.utteranceIds)) continue;
      const refs = x.utteranceIds as unknown[];
      if (refs.length === 0 || !refs.every(id => typeof id === 'string' && ids.has(id))) continue;
      conclusion.push({ sentence: restore(x.sentence, redactMap), utteranceIds: [...refs as string[]] });
    }
  }
  if (conclusion.length === 0) {
    const bySeat = new Map<SeatId, SeatUtterance<SeatId>>();
    for (const u of s.utterances) bySeat.set(u.seat, u);
    const sep = s.locale === 'en-US' ? ': ' : '：';
    conclusion = [...bySeat.values()].map(u => ({ sentence: `${seatDisplayName(u.seat, s.locale, s.edition, s.seats)}${sep}${u.claim}`, utteranceIds: [u.id] }));
  }

  const verdict = s.verdict!;
  const passed = s.utterances.filter(u => u.gate.passed);
  const positive = verdict === 'go' || verdict === 'pilot';
  // 每席只看最后一轮发言；否决专席的 support 是“未触碰红线”的放行，不算异议；列席顾问反对/保留意见进入不同意见
  const latest = new Map<SeatId, SeatUtterance<SeatId>>();
  for (const u of passed) latest.set(u.seat, u);
  const dissents = [...latest.values()]
    .filter(u => {
      if (isGuestSeat(u.seat)) return u.stance === 'oppose' || u.stance === 'conditional';
      return positive ? u.stance === 'oppose' : u.stance === 'support' && !dutyOf(u.seat).veto;
    })
    .map(u => ({ seat: u.seat, claim: u.claim, utteranceId: u.id }));
  s.predictions = [
    ...passed.flatMap(u => (s.replies[u.id]?.predictions ?? []).map((p, i): Prediction<SeatId> => ({
      id: `${s.sessionId}:${u.id}:${i}`, sessionId: s.sessionId, seat: u.seat, statement: p.statement, prob: p.prob,
      lockedAt: c.now, dueAt: c.now + p.dueDays * DAY,
    }))),
    ...(s.audiencePredictions ?? []).map(p => ({ ...p, sessionId: s.sessionId })),
  ];

  let cashflow: CashflowProjection | null = null;
  for (let i = passed.length - 1; i >= 0; i--) {
    const u = passed[i];
    const cash = u.seat === SOURCE.cash ? s.replies[u.id]?.cash : undefined;
    if (cash) {
      cashflow = {
        optimistic: [...cash.optimistic],
        base: [...cash.base],
        pessimistic: [...cash.pessimistic],
        stopLossCny: s.stopLossCny,
        sourceUtteranceId: restore(u.id, redactMap),
      };
      break;
    }
  }

  const groundedRefs = s.groundingBrief ? toGroundedEvidenceRefs(s.groundingBrief) : [];
  const mergedEvidence = [...(s.audienceEvidence ?? []), ...groundedRefs];

  c.go('issued');
  const audit: AuditReport<SeatId> = {
    sessionId: s.sessionId, path: [...s.path], rounds: s.round, ...s.counters,
    vetoes: passed.filter((u): u is SeatUtterance<CoreSeat> => Boolean(u.veto) && isCoreSeat(u.seat) && dutyOf(u.seat).veto)
      .map(u => ({ seat: u.seat, ...u.veto!, utteranceId: u.id })),
    flipThresholds: passed.map(u => ({ seat: u.seat, condition: u.flipCondition, utteranceId: u.id })),
    dissents, conclusion, channels: s.channels,
    stopLossCny: s.stopLossCny,
    cashflow,
    ...(mergedEvidence.length ? { evidence: mergedEvidence } : {}),
    ...(s.premiseGaps?.length ? { premiseGaps: [...s.premiseGaps] } : {}),
  };
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const hashPayload = {
    verdict, quant: s.quant, cashflow, utterances: s.utterances, predictions: s.predictions,
    ...(s.audience ? { audience: s.audience } : {}),
  };
  const decisionMap = buildDecisionMap({
    idea: s.idea,
    subQuestions: s.subQuestions,
    utterances: s.utterances,
    audience: s.audience,
    seats: s.seats,
    locale: s.locale,
    edition: s.edition,
  });
  const order: VerdictOrder<SeatId> = {
    sessionId: s.sessionId, verdict, quant: s.quant, stopLossCny: s.stopLossCny, owner: s.owner,
    reviewDates: { t30: iso(c.now + 30 * DAY), t90: iso(c.now + 90 * DAY) },
    dissents, predictions: s.predictions,
    snapshotHash: createHash('sha256').update(canon(hashPayload)).digest('hex'),
    cashflow,
    ...(s.audience ? { audience: s.audience } : {}),
    decisionMap,
    ...(s.premiseGaps?.length ? { premiseGaps: [...s.premiseGaps] } : {}),
  };
  s.audit = audit; s.order = order;
  c.emit({ type: 'verdict', order, audit });
}

const FACTOR_LABELS: Record<Locale, Record<string, string>> = {
  'zh-CN': {
    demand: '真实需求',
    odds: '赔率',
    cash_safety: '现金安全垫',
    moat: '护城河',
    org_fit: '团队余量',
    regime: '经营打法',
    kelly: '仓位建议',
  },
  'zh-TW': {
    demand: '真實需求',
    odds: '賠率',
    cash_safety: '現金安全墊',
    moat: '護城河',
    org_fit: '團隊餘量',
    regime: '經營打法',
    kelly: '部位建議',
  },
  'en-US': {
    demand: 'real demand',
    odds: 'upside/downside odds',
    cash_safety: 'cash safety buffer',
    moat: 'defensibility',
    org_fit: 'team bandwidth',
    regime: 'operating playbook',
    kelly: 'position sizing',
  },
};

function formatMissingFactors(missing: readonly string[], locale: Locale): string {
  const dict = FACTOR_LABELS[locale] ?? FACTOR_LABELS['zh-CN'];
  const labels = missing.map(k => dict[k] ?? k);
  if (locale === 'en-US') return `Still missing: ${labels.join(', ')}. Holding as watch for now with no money committed.`;
  if (locale === 'zh-TW') return `這幾項還沒拿到：${labels.join('、')}。先按觀望處理，不投錢`;
  return `这几项还没拿到：${labels.join('、')}。先按观望处理，不投钱`;
}

/** 规范化 JSON：键排序，丢弃 undefined */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter(k => o[k] !== undefined).map(k => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}
