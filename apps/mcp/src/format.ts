import type {
  AuditReport,
  Edition,
  Locale,
  SeatRole,
  ServerEvent,
  SessionSource,
  SessionState,
  Verdict,
  VerdictOrder,
} from '@arkhe/shared-contracts';

export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

export interface SessionSnapshot {
  id: string;
  edition: Edition;
  locale: Locale;
  idea: string;
  questions: string[];
  answers: string[];
  stopLossCny: number;
  owner: string;
  state: SessionState;
  source: SessionSource;
  grill: {
    clarity: number;
    nextQuestion: string | null;
    blockers: string[];
    blockerCodes: BlockerCode[];
  };
}

export interface EventRecord {
  id: number;
  ev: ServerEvent;
}

const SEAT_NAMES: Record<SeatRole, string> = {
  steward: '大内总管',
  ceo: 'CEO 战略官',
  hrd: '人力与采购',
  cost_analyst: '成本分析师',
  cpa: '财税合规官',
  legal_ip: '法务与知识产权',
  industry_compliance: '行业合规官',
  intl_trade_legal: '跨境法务官',
  cto: 'CTO 首席技术官',
};

const PHASE_NAMES: Record<SessionState, string> = {
  draft: '草稿',
  grilling: '需求拷问中',
  anonymizing: '隐去敏感信息',
  decomposing: '拆解问题',
  deliberating: '讨论中',
  veto_review: '检查否决',
  scoring: '打分中',
  summarizing: '总管在写结论',
  issued: '已出结论',
  suspended: '已暂停',
};

const VERDICT_NAMES: Record<Verdict, string> = {
  go: '可以做',
  pilot: '先小规模试',
  watch: '先观望',
  graveyard: '不建议做',
  blocked: '被一票否决',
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

export function formatProgress(snap: SessionSnapshot, records: readonly EventRecord[], baseUrl: string): string {
  const link = sessionLink(baseUrl, snap.id);
  if (snap.state === 'grilling') {
    return [
      `状态：需求拷问中（已完成 ${snap.answers.length}/5 问，清晰度 ${Math.round(snap.grill.clarity * 100)}%）`,
      snap.grill.nextQuestion ? `当前问题：${snap.grill.nextQuestion}` : '请通过 answer 工具完成止损线与负责人确认。',
      `完整页面：${link}`,
    ].join('\n');
  }

  let state: SessionState = snap.state;
  let rounds: 1 | 2 = 1;
  let downReason = '';
  const seatStatus = new Map<string, { seat: SeatRole; round: number; status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent' }>();
  const lastSeat = new Map<SeatRole, { seat: SeatRole; round: number; status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent' }>();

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
      downReason = ev.reason;
    } else if (ev.type === 'seat.done') {
      const row = lastSeat.get(ev.utterance.seat);
      if (row) row.status = 'done';
    } else if (ev.type === 'error' && ev.code === 'seat_failed') {
      const seat = ev.message.split(' ')[0] as SeatRole;
      const row = lastSeat.get(seat);
      if (row) row.status = 'absent';
    }
  }

  const rows = [...seatStatus.values()];
  const seatsDone = rows.filter((r) => r.round === rounds && r.status === 'done').length;
  const busy = rows.filter((r) => r.status === 'running' || r.status === 'rewriting');

  if (state === 'suspended') {
    return [
      `状态：已暂停（已完成 ${seatsDone}/${SEAT_TOTAL} 位）`,
      downReason ? `原因：${downReason}` : '所有模型通道暂不可用，待通道恢复后可在网页端点击“继续推演”。',
      `完整页面：${link}`,
    ].join('\n');
  }

  const stepLabel = busy.length
    ? busy.length === 1
      ? `${SEAT_NAMES[busy[0].seat]}正在发言`
      : `${SEAT_NAMES[busy[0].seat]}等 ${busy.length} 位正在发言`
    : PHASE_NAMES[state];

  return [
    `推演中：${stepLabel} · 第 ${rounds} 轮 · ${seatsDone}/${SEAT_TOTAL} 位`,
    '请稍后再次调用 get_result 查询最新进度或最终裁决卡。',
    `完整过程：${link}`,
  ].join('\n');
}

export function formatVerdictMarkdown(
  snap: SessionSnapshot,
  order: VerdictOrder,
  audit: AuditReport,
  baseUrl: string,
): string {
  const verdictName = VERDICT_NAMES[order.verdict];
  const veto = order.verdict === 'blocked' ? audit.vetoes[0] ?? null : null;
  const headline =
    order.verdict === 'blocked' && veto
      ? `${SEAT_NAMES[veto.seat]}否决：${veto.reason}`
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
    lines.push('> 问答经由 MCP 宿主转述');
    lines.push('');
  }
  lines.push(`**点子**：${snap.idea}`);
  if (headline) lines.push(`**结论**：${headline}`);
  if (veto) {
    lines.push(`**否决席位**：${SEAT_NAMES[veto.seat]}（${veto.reason}）`);
  }

  if (reasons.length > 0) {
    lines.push('');
    lines.push('## 核心理由');
    for (const r of reasons) {
      lines.push(`- ${r.sentence}`);
    }
    if (moreCount > 0) {
      lines.push(`- （完整结论还有 ${moreCount} 句，见网页端审计单）`);
    }
  }

  lines.push('');
  lines.push('## 关键数字');
  if (order.verdict === 'blocked') {
    lines.push('- 综合分：被否决的方案不打分');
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
      lines.push(`- **${SEAT_NAMES[d.seat]}**：${d.claim}`);
    }
  }

  lines.push('');
  lines.push('## 什么情况下结论会变');
  if (audit.flipThresholds.length === 0) {
    lines.push('- 暂无');
  } else {
    for (const f of audit.flipThresholds) {
      lines.push(`- **${SEAT_NAMES[f.seat]}**：${f.condition}`);
    }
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
