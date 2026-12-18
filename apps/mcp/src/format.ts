import {
  CORE_SEATS,
  seatDisplayName,
  verdictDisplayName,
  type AuditReport,
  type ChatRoomReplyRecord,
  type Edition,
  type GuideTurn,
  type Locale,
  type OrcadRuntimeStatus,
  type OrcadSessionLink,
  type SeatId,
  type SeatSpec,
  type ServerEvent,
  type SessionMode,
  type SessionSource,
  type SessionState,
  type Stance,
  type VerdictOrder,
} from '@arkhe/shared-contracts';

export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

export interface MatchedFrameworkView {
  id: string;
  name: string;
  academicOrigin: string;
  quantitativeRule: string;
  diagnosticAngle: string;
  relevanceScore?: number;
}

export interface ReferenceCaseView {
  id: string;
  kind?: string;
  title: string;
  polarity: 'positive' | 'negative';
  industry: string;
  benchmarkMetrics: string;
  failureOrSuccessMechanism: string;
  sourceCitation: string;
  relevanceScore?: number;
}

export type McpGuideTurn = GuideTurn & {
  matchedFrameworks?: MatchedFrameworkView[];
  referenceCases?: ReferenceCaseView[];
};

export interface GroundedEvidenceView {
  id: string;
  sourceType: 'live_web' | 'curated_corpus';
  provider: string;
  title: string;
  snippet: string;
  urlOrCitation: string;
  retrievedAt: number;
}

export interface GroundingBriefView {
  sessionId?: string;
  kind: string;
  gaps: Array<{ id: string; category: string; label: string; reason: string; suggestedQuery: string }>;
  queries: string[];
  evidences: GroundedEvidenceView[];
  liveWebCount: number;
  curatedCount: number;
  networkAttempted: boolean;
  canFetchLiveWeb: boolean;
  degradedSources: string[];
  generatedAt: number;
}

export interface RsiPatchView {
  id: string;
  category: string;
  title: string;
  rationale: string;
  promotedAt?: number;
}

export interface RsiIterationReportView {
  runId: string;
  createdAt: number;
  evaluatedSessionCount: number;
  avgSessionScore: number | null;
  baseline: {
    holdoutTotal: number;
    passedCount: number;
    passRate: number;
    avgScore: number;
    invariants: { passed: boolean; checks: Array<{ id: string; passed: boolean; detail: string }> };
  };
  candidateCount: number;
  promotedPatches: RsiPatchView[];
  rejectedPatches: Array<{ id: string; title: string; reason: string; regressions: number; netGain: number }>;
}

export interface RsiStatusView {
  baselineScore: number;
  holdoutTotal: number;
  holdoutPassedCount?: number;
  holdoutPassRate: number;
  invariantsPassed: boolean;
  promotedPatches: RsiPatchView[];
  runs: RsiIterationReportView[];
  evaluatedSessionCount: number;
  updatedAt: number;
}

export interface SessionSnapshot {
  id: string;
  edition: Edition;
  locale: Locale;
  idea: string;
  mode?: SessionMode;
  guide?: McpGuideTurn[];
  groundingBrief?: GroundingBriefView;
  questions: string[];
  answers: string[];
  stopLossCny: number;
  owner: string;
  state: SessionState;
  source: SessionSource;
  seats?: SeatSpec[];
  chatReplies?: ChatRoomReplyRecord<SeatId>[];
  orcadLink?: OrcadSessionLink | null;
  grill: {
    clarity: number;
    nextQuestion: string | null;
    blockers: string[];
    blockerCodes: BlockerCode[];
  };
}

export interface EventRecord {
  id: number;
  ev: ServerEvent<SeatId> | { type: 'session.grounded'; groundingBrief: GroundingBriefView };
}

const PHASE_NAMES: Record<SessionState, string> = {
  draft: '准备中',
  grilling: '了解情况中',
  anonymizing: '隐去敏感信息',
  decomposing: '拆解问题',
  deliberating: '讨论中',
  veto_review: '最后确认',
  scoring: '综合评估中',
  summarizing: '总管在写结论',
  issued: '已出结论',
  suspended: '已暂停',
};

const SEAT_TOTAL = 9;

// 止损金额抽取（与 thread-spec §4 保持一致，避免跨包引用 workbench 源码）
const CN_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1e3, 万: 1e4, 亿: 1e8 };
const MUL: Record<string, number> = { 万: 1e4, w: 1e4, W: 1e4, 千: 1e3, k: 1e3, K: 1e3, 亿: 1e8 };
const AMOUNT_RE = /([¥￥]\s*)?(?:(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)|([零〇一二两三四五六七八九十百千万亿]+))\s*(万|w|W|千|k|K|亿)?(?:(\d)(?![\d.]))?\s*(元|块|rmb|RMB|cny|CNY)?/g;
const NOT_MONEY_RE = /^\s*(?:张|个|人|位|次|台|座|天|周|月|年|小时|份|倍|平|米|公里|km|%|％|美元|美金|刀|\$)/;
const STRONG_RE = /止损|亏损|最多(?:能)?(?:亏|赔)|亏到|亏完|赔/;
const WEAK_RE = /预算|投入|成本|上限|花/;

function cnToNumber(s: string): number | null {
  let total = 0;
  let section = 0;
  let num = 0;
  let after = 0;
  let lastAfter = 0;
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      num = CN_DIGITS[ch];
      lastAfter = after;
      after = 0;
      continue;
    }
    const u = CN_UNITS[ch];
    if (u === undefined) return null;
    if (u < 1e4) section += (num || 1) * u;
    else {
      total = ((total + section + num) || 1) * u;
      section = 0;
    }
    num = 0;
    after = u;
    lastAfter = 0;
  }
  if (num) section += lastAfter >= 100 ? (num * lastAfter) / 10 : num;
  return total + section;
}

export function extractStopLoss(text: string): { amount: number; source: string } | null {
  const clauses = text.split(/[。；;！!？?\n，]|,(?!\d{3})/).filter((c) => c.trim());
  const found: Array<{ amount: number; clause: number; text: string }> = [];
  clauses.forEach((c, ci) => {
    for (const m of c.matchAll(AMOUNT_RE)) {
      const [all, yen, arabic, cn, unit, tail, cur] = m;
      const idx = m.index ?? 0;
      if (NOT_MONEY_RE.test(c.slice(idx + all.length))) continue;
      let v: number | null;
      if (arabic) {
        v = Number(arabic.replace(/,/g, '')) * (unit ? MUL[unit] : 1);
        if (tail && (unit === '万' || unit === 'w' || unit === 'W')) v += Number(tail) * 1e3;
        else if (tail) continue;
        if (!yen && !unit && !cur && text.trim() !== all.trim() && !(STRONG_RE.test(c) && v >= 100)) continue;
      } else if (cn) {
        if (tail) continue;
        if (!/[零〇一二两三四五六七八九十]/.test(cn) || /[几数多]$/.test(c.slice(0, idx))) continue;
        v = cnToNumber(cn);
        if (v === null) continue;
        v *= unit ? MUL[unit] : 1;
        if (!unit && !cur && !/[百千万亿]/.test(cn)) continue;
      } else {
        continue;
      }
      v = Math.round(v);
      if (Number.isFinite(v) && v > 0) found.push({ amount: v, clause: ci, text: all.trim() });
    }
  });
  if (!found.length) return null;
  const pick = (re: RegExp) => found.filter((f) => re.test(clauses[f.clause]));
  const strong = pick(STRONG_RE);
  const weak = strong.length ? strong : pick(WEAK_RE);
  const pool = weak.length ? weak : found;
  const first = pool[0].clause;
  const best = pool.filter((f) => f.clause === first).reduce((a, b) => (b.amount > a.amount ? b : a));
  return { amount: best.amount, source: best.text };
}

export function formatCny(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('en-US')}`;
}

export function sessionLink(baseUrl: string, id: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/#s=${encodeURIComponent(id)}`;
}

function appendNextQuestionLines(lines: string[], turn: GuideTurn | undefined): void {
  const nq = turn?.nextQuestion;
  if (!nq) return;
  lines.push(`当前追问：${nq.question}`);
  if (nq.whyItMatters?.trim()) {
    lines.push(`为什么问这题：${nq.whyItMatters.trim()}`);
  }
  if (nq.quickOptions?.length) {
    lines.push(`快捷选项：${nq.quickOptions.map((opt, idx) => `${idx + 1}. ${opt}`).join(' ｜ ')}`);
  }
}

function appendKnowledgeAndGroundingHints(
  lines: string[],
  turn: McpGuideTurn | undefined,
  grounding: GroundingBriefView | undefined,
): void {
  if (turn?.matchedFrameworks?.length) {
    lines.push('参考经管框架：');
    for (const fw of turn.matchedFrameworks.slice(0, 2)) {
      lines.push(`- ${fw.name}（${fw.academicOrigin}）：${fw.quantitativeRule}`);
    }
  }
  if (turn?.referenceCases?.length) {
    lines.push('正反商业案例：');
    for (const cs of turn.referenceCases.slice(0, 2)) {
      const badge = cs.polarity === 'negative' ? '反例' : '正例';
      lines.push(`- [${badge}] ${cs.title}（${cs.benchmarkMetrics}）`);
    }
  }
  if (grounding) {
    if (grounding.liveWebCount > 0) {
      lines.push(`外部补数状态：已汇总实时全网 ${grounding.liveWebCount} 条 + 经管权威语料 ${grounding.curatedCount} 条。`);
    } else if (grounding.gaps.length > 0 && grounding.canFetchLiveWeb) {
      lines.push(
        `外部补数提示：已识别 ${grounding.gaps.length} 类外部信息缺口（${grounding.gaps.slice(0, 2).map((g) => g.label).join('、')}），如需联网核查基准与开源项目可调用 ground_decision(id)。`,
      );
    }
  }
}

export function formatOpenInquiryStart(snap: SessionSnapshot, baseUrl: string): string {
  const turn = snap.guide?.at(-1);
  const lines: string[] = [`会话已创建：${snap.id}`];

  if (turn?.restated?.trim()) {
    lines.push(`复述：${turn.restated.trim()}`);
  }
  const take = turn?.preliminaryTake?.trim() || turn?.diagnosis?.trim();
  if (take) {
    lines.push(`初步看法：${take}`);
  }
  if (turn?.blindSpots?.length) {
    lines.push('关键盲点：');
    for (const spot of turn.blindSpots) {
      lines.push(`- ${spot}`);
    }
  }
  appendKnowledgeAndGroundingHints(lines, turn, snap.groundingBrief);
  if (turn?.missing?.length) {
    lines.push(`还差要素（轻提示）：${turn.missing.join('；')}`);
  }
  appendNextQuestionLines(lines, turn);
  lines.push(
    '（宿主：把上面的看法与追问原样转给用户，拿到用户原话后再调用 answer(id, text)，不得代答或改写；若用户表示“直接开始”或“立即开跑”，直接传给 answer(id, text) 即可立即开跑。）',
  );
  lines.push(`网页页面：${sessionLink(baseUrl, snap.id)}`);
  return lines.join('\n');
}

export function formatOpenInquiryFollowUp(
  snap: SessionSnapshot,
  turn: McpGuideTurn | undefined,
  baseUrl: string,
): string {
  const lines: string[] = [];
  if (turn?.diagnosis?.trim()) {
    lines.push(`总管诊断：${turn.diagnosis.trim()}`);
  }
  appendKnowledgeAndGroundingHints(lines, turn, snap.groundingBrief);
  if (turn?.missing?.length) {
    lines.push(`还差要素（轻提示）：${turn.missing.join('；')}`);
  }
  appendNextQuestionLines(lines, turn);
  if (!turn?.nextQuestion) {
    lines.push('可继续补充背景，或回复“直接开始”立即启动动态席位推演。');
  }
  lines.push(
    '（宿主：把上面的追问原样转给用户，拿到用户原话后再调用 answer(id, text)，不得代答或改写；若用户表示“直接开始”或“立即开跑”，直接传给 answer(id, text) 即可立即开跑。）',
  );
  lines.push(`网页页面：${sessionLink(baseUrl, snap.id)}`);
  return lines.join('\n');
}

export function formatGroundingReport(
  sessionId: string,
  brief: GroundingBriefView,
  baseUrl: string,
): string {
  const lines: string[] = [
    `# 源策外部补数与经管证据摘要（会话 ${sessionId}）`,
    `补数统计：实时全网 ${brief.liveWebCount} 条 ｜ 经管权威语料 ${brief.curatedCount} 条 ｜ 识别缺口 ${brief.gaps.length} 类`,
  ];
  if (brief.gaps.length > 0) {
    lines.push('');
    lines.push('## 已识别信息缺口');
    for (const gap of brief.gaps) {
      lines.push(`- **${gap.label}**：${gap.reason}（检索词：\`${gap.suggestedQuery}\`）`);
    }
  }
  if (brief.evidences.length > 0) {
    lines.push('');
    lines.push('## 可核验依据');
    for (const ev of brief.evidences.slice(0, 8)) {
      const tag = ev.sourceType === 'live_web' ? `实时全网·${ev.provider}` : `经管权威语料·${ev.provider}`;
      lines.push(`- [${tag}] **${ev.title}**：${ev.snippet}（出处：${ev.urlOrCitation}）`);
    }
  } else {
    lines.push('');
    lines.push('当前未命中高相关外部条目（严格宁缺毋滥，不伪造来源）。');
  }
  if (brief.degradedSources.length > 0) {
    lines.push('');
    lines.push(`降级说明：${brief.degradedSources.join('；')}`);
  }
  lines.push('');
  lines.push(`网页页面：${sessionLink(baseUrl, sessionId)}`);
  return lines.join('\n');
}

export function formatRsiStatusReport(
  status: RsiStatusView,
  latestRun?: RsiIterationReportView,
): string {
  const passPct = (status.holdoutPassRate * 100).toFixed(1);
  const lines: string[] = [
    '# 源策 RSI 防过拟合自迭代状态',
    `- 独立留出集基线评分：${status.baselineScore} / 100（共 ${status.holdoutTotal} 条，通过率 ${passPct}%）`,
    `- 硬不变量门禁（反滑跪 / 防死锁）：${status.invariantsPassed ? '全部通过' : '存在异常'}`,
    `- 已晋升补丁数：${status.promotedPatches.length} 条 ｜ 历史迭代轮次：${status.runs.length} 次 ｜ 本地会话样本：${status.evaluatedSessionCount} 条`,
  ];
  if (latestRun) {
    lines.push('');
    lines.push(`## 本轮迭代摘要（${latestRun.runId}）`);
    lines.push(`- 评估会话：${latestRun.evaluatedSessionCount} 条${latestRun.avgSessionScore !== null ? `（均分 ${latestRun.avgSessionScore}）` : ''}`);
    lines.push(`- 候选补丁：${latestRun.candidateCount} 条 → 晋升 ${latestRun.promotedPatches.length} 条，拒绝 ${latestRun.rejectedPatches.length} 条`);
  }
  if (status.promotedPatches.length > 0) {
    lines.push('');
    lines.push('## 已晋升补丁');
    for (const p of status.promotedPatches.slice(0, 6)) {
      lines.push(`- [${p.category}] **${p.title}**（\`${p.id}\`）`);
    }
  }
  if (latestRun && latestRun.rejectedPatches.length > 0) {
    lines.push('');
    lines.push('## 被留出集拦截的补丁');
    for (const r of latestRun.rejectedPatches.slice(0, 5)) {
      lines.push(`- **${r.title}**：${r.reason}`);
    }
  }
  return lines.join('\n');
}

export function formatProgress(snap: SessionSnapshot, records: readonly EventRecord[], baseUrl: string): string {
  const link = sessionLink(baseUrl, snap.id);
  if (snap.state === 'grilling') {
    if (snap.mode === 'open_inquiry') {
      const latest = snap.guide?.at(-1);
      return [
        `状态：开放提问动态引导中（第 ${snap.guide?.length ?? 0} 轮）`,
        latest?.nextQuestion
          ? `当前追问：${latest.nextQuestion.question}`
          : '可补充说明或回复“直接开始”立即启动动态席位推演。',
        `完整页面：${link}`,
      ].join('\n');
    }
    return [
      `状态：了解情况中（已回答 ${snap.answers.length}/5 问，信息完整度 ${Math.round(snap.grill.clarity * 100)}%）`,
      snap.grill.nextQuestion ? `当前问题：${snap.grill.nextQuestion}` : '请继续确认最多能亏多少钱以及由谁来负责。',
      `完整页面：${link}`,
    ].join('\n');
  }

  let state: SessionState = snap.state;
  let rounds: 1 | 2 = 1;
  let downReason = '';
  const seatTotalBase = snap.mode === 'business_pitch'
    ? new Set<string>([...CORE_SEATS, ...(snap.seats ?? []).map((s) => s.id)]).size
    : (snap.seats?.length ?? SEAT_TOTAL);
  const seatStatus = new Map<string, { seat: SeatId; round: number; status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent' }>();
  const lastSeat = new Map<SeatId, { seat: SeatId; round: number; status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent' }>();

  for (const { ev } of records) {
    if (ev.type === 'state') {
      state = ev.to;
      if (ev.from === 'veto_review' && ev.to === 'deliberating') rounds = 2;
    } else if (ev.type === 'seat.start') {
      const key = `${ev.seat}@${ev.round}`;
      let row = seatStatus.get(key);
      if (!row) {
        row = { seat: ev.seat, round: ev.round, status: 'running' };
        seatStatus.set(key, row);
      }
      row.status = 'running';
      lastSeat.set(ev.seat, row);
    } else if (ev.type === 'gate.reject') {
      const row = lastSeat.get(ev.seat);
      if (row) row.status = 'rewriting';
    } else if (ev.type === 'channel.degraded' && !ev.to) {
      const row = lastSeat.get(ev.seat);
      if (row) row.status = 'waiting';
      downReason = ev.userReason ?? ev.reason;
    } else if (ev.type === 'seat.done') {
      const row = lastSeat.get(ev.utterance.seat);
      if (row) row.status = 'done';
    } else if (ev.type === 'error' && ev.code === 'seat_failed') {
      const seat = ev.message.split(' ')[0] as SeatId;
      const row = lastSeat.get(seat);
      if (row) row.status = 'absent';
    }
  }

  const rows = [...seatStatus.values()];
  const seatsDone = rows.filter((r) => r.round === rounds && r.status === 'done').length;
  const roundSeatsSeen = new Set(rows.filter((r) => r.round === rounds).map((r) => r.seat)).size;
  const seatTotal = Math.max(seatTotalBase, seatsDone, roundSeatsSeen);
  const busy = rows.filter((r) => r.status === 'running' || r.status === 'rewriting');

  const seatName = (seat: string) => seatDisplayName(seat, snap.locale, snap.edition, snap.seats);

  if (state === 'suspended') {
    return [
      `状态：已暂停（已完成 ${seatsDone}/${seatTotal} 位）`,
      downReason ? `原因：${downReason}` : '本机模型通道暂时连不上，恢复后可以在完整页面里接着跑。',
      `完整页面：${link}`,
    ].join('\n');
  }

  const stepLabel = busy.length
    ? busy.length === 1
      ? `${seatName(busy[0].seat)}正在发言`
      : `${seatName(busy[0].seat)}等 ${busy.length} 位正在发言`
    : PHASE_NAMES[state];

  return [
    `推演中：${stepLabel} · 第 ${rounds} 轮 · ${seatsDone}/${seatTotal} 位`,
    '还在讨论中，过一会儿再看最新进度或最终结论。',
    `完整过程：${link}`,
  ].join('\n');
}

export function formatVerdictMarkdown(
  snap: SessionSnapshot,
  order: VerdictOrder<SeatId>,
  audit: AuditReport<SeatId>,
  baseUrl: string,
): string {
  const seatName = (seat: string) => seatDisplayName(seat, snap.locale, snap.edition, snap.seats);
  const verdictName = verdictDisplayName(order.verdict, snap.locale);
  const veto = order.verdict === 'blocked' ? audit.vetoes[0] ?? null : null;
  const headline =
    order.verdict === 'blocked' && veto
      ? `${seatName(veto.seat)}叫停：${veto.reason}`
      : (audit.conclusion[0]?.sentence ?? '');
  const reasons = audit.conclusion.slice(1, 4);
  const moreCount = Math.max(0, audit.conclusion.length - 4);
  const q = order.quant;
  const score = q ? Math.round(q.score) : null;
  const investPct = q ? Math.round(q.kelly.fraction * 100) : null;
  const investCny = q ? Math.round(order.stopLossCny * q.kelly.fraction) : null;
  const link = sessionLink(baseUrl, snap.id);

  const lines: string[] = [];
  lines.push(`# 源策裁决卡 · ${verdictName}`);
  lines.push('');
  if (snap.source === 'mcp') {
    lines.push('> 本卡由对话助手整理，你的原话记录在完整页面里');
    lines.push('');
  }
  lines.push(`**点子**：${snap.idea}`);
  if (headline) lines.push(`**结论**：${headline}`);
  if (veto) {
    lines.push(`**叫停的席位**：${seatName(veto.seat)}（${veto.reason}）`);
  }

  if (reasons.length > 0) {
    lines.push('');
    lines.push('## 核心理由');
    for (const r of reasons) {
      lines.push(`- ${r.sentence}`);
    }
    if (moreCount > 0) {
      lines.push(`- （完整结论还有 ${moreCount} 句，见完整页面记录）`);
    }
  }

  lines.push('');
  lines.push('## 关键数字');
  if (order.verdict === 'blocked') {
    lines.push('- 综合分：被叫停的方案不打分');
    lines.push(`- 止损线：${formatCny(order.stopLossCny)}`);
  } else if (score === null || investPct === null || investCny === null) {
    lines.push('- 综合分：数据不够，没有算分');
    lines.push(`- 止损线：${formatCny(order.stopLossCny)}`);
  } else {
    lines.push(`- 综合分：${score} / 100`);
    lines.push(`- 止损线：${formatCny(order.stopLossCny)}`);
    lines.push(`- 建议最多投入止损线的：${investPct}%（约 ${formatCny(investCny)}，非投资建议）`);
  }

  lines.push('');
  lines.push('## 不同意见');
  if (order.dissents.length === 0) {
    lines.push('- 没有人反对');
  } else {
    for (const d of order.dissents.slice(0, 2)) {
      lines.push(`- **${seatName(d.seat)}**：${d.claim}`);
    }
  }

  lines.push('');
  lines.push('## 什么情况下结论会变');
  if (audit.flipThresholds.length === 0) {
    lines.push('- 暂无');
  } else {
    for (const f of audit.flipThresholds) {
      lines.push(`- **${seatName(f.seat)}**：${f.condition}`);
    }
  }

  if (order.audience) {
    const a = order.audience;
    const lowPct = Math.round(a.willingness.lower * 100);
    const highPct = Math.round(a.willingness.upper * 100);
    lines.push('');
    lines.push('## 人群模拟（模拟，非实证）');
    lines.push(`- 购买意愿区间：${lowPct}%–${highPct}%（样本 ${a.sampleSize} 人，${a.willingness.calibratedLabel}）`);
    if (a.priceRange) {
      lines.push(`- 可接受价格区间：${a.priceRange.pmc}–${a.priceRange.pme} ${a.priceRange.currency}（最优价 ${a.priceRange.opp} ${a.priceRange.currency}）`);
    }
    if (a.warnings.length > 0) {
      for (const w of a.warnings) {
        lines.push(`- 黄牌提示：${w.message}`);
      }
    }
  }

  if (order.decisionMap) {
    const dm = order.decisionMap;
    lines.push('');
    lines.push('## 决策分歧地图');
    lines.push(`- 一致性分布：共识 ${dm.summary.consensusCount} 项｜分歧 ${dm.summary.splitCount} 项｜人机分歧 ${dm.summary.humanAiDivergentCount} 项`);
    lines.push(`- 核心分歧：${dm.summary.topDivergence}`);
    lines.push('');
    lines.push('<details><summary>展开决策分歧地图（Mermaid）</summary>');
    lines.push('');
    lines.push('```mermaid');
    lines.push(dm.mermaid);
    lines.push('```');
    lines.push('</details>');
  }

  lines.push('');
  lines.push('## 复盘与存证');
  lines.push(`- 负责人：${order.owner}`);
  lines.push(`- 复盘日期：${order.reviewDates.t30}、${order.reviewDates.t90}`);
  lines.push(`- 锁定预测：${order.predictions.length} 条`);
  lines.push(`- 快照哈希：\`${order.snapshotHash.slice(0, 12)}\``);
  lines.push('');
  lines.push(`完整过程与审计记录：${link}`);

  return lines.join('\n');
}

const STANCE_LABELS: Record<Stance, string> = {
  support: '支持',
  oppose: '反对',
  conditional: '有条件推进',
};

export function formatOrcadStatusReport(status: OrcadRuntimeStatus): string {
  const stateLabel = status.state === 'ready'
    ? '已连接（orcad 在线）'
    : status.state === 'replay'
      ? '离线回放态（Cassette Replay）'
      : '未连接（离线降级）';

  const lines: string[] = [
    '# 源策 orcad 运行时与多模型通道状态',
    `- 运行状态：${stateLabel}（reachable=${status.reachable}）`,
    `- 运行时实例：${status.runtimeId ?? '未分配'} ｜ 应用版本：${status.appVersion ?? '未知'}`,
    `- Arkhe MCP 注册：${status.arkheMcpRegistered ? '已注册' : '未注册'} ｜ 活跃 Worker：${status.activeWorkersCount}`,
  ];

  lines.push('');
  lines.push('## 已注册模型通道');
  if (status.channels.length === 0) {
    lines.push('- 暂无已注册通道');
  } else {
    for (const ch of status.channels) {
      lines.push(`- **${ch.id}**：模型 \`${ch.model}\` ｜ 熔断状态 \`${ch.state}\`${ch.isReplay ? '（离线回放）' : '（实时通道）'}`);
    }
  }

  if (status.agents.length > 0) {
    lines.push('');
    lines.push('## 本机已安装 Orca Agents');
    for (const a of status.agents) {
      lines.push(`- ${a.name}（\`${a.id}\`${a.default ? '，默认' : ''}）`);
    }
  }

  if (status.bots.length > 0) {
    lines.push('');
    lines.push('## Orca Bot 席位');
    for (const b of status.bots) {
      lines.push(`- **${b.name}**（\`${b.agent}\`${b.paused ? '，已暂停' : ''}）：${b.roleSummary || '暂无职责简介'}`);
    }
  }

  if (status.mcpServers.length > 0) {
    lines.push('');
    lines.push(`## 已挂载 MCP 服务（${status.mcpServers.length}）`);
    lines.push(`- ${status.mcpServers.join('、')}`);
  }

  return lines.join('\n');
}

export function formatAdvisorMentionReplies(
  sessionId: string,
  replies: readonly ChatRoomReplyRecord<SeatId>[],
  baseUrl: string,
): string {
  const lines: string[] = [
    `# 源策专家群聊实时回复（会话 ${sessionId}）`,
  ];

  for (const r of replies) {
    const sycTag = r.blockedSycophancy ? ' ｜ ⚠️ 反阿谀门禁已拦截无证据改口，维持原立场' : '';
    lines.push('');
    lines.push(`## ${r.seatName}（\`${r.seatId}\`）· ${STANCE_LABELS[r.stance] ?? r.stance}${sycTag}`);
    lines.push(`- **核心判断**：${r.claim}`);
    if (r.evidence.length > 0) {
      lines.push(`- **依据**：${r.evidence.join('；')}`);
    }
    lines.push(`- **改判条件**：${r.flipCondition}`);
    lines.push(`- **通道与模型**：\`${r.channel}\` / \`${r.model}\``);
  }

  lines.push('');
  lines.push(`网页页面：${sessionLink(baseUrl, sessionId)}`);
  return lines.join('\n');
}
