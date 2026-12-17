import type { SeatId, SeatSpec } from '@arkhe/shared-contracts';
import type { Thread, VerdictItem } from './thread.js';
import type {
  ExtendedSessionSnapshot,
  GroundingBrief,
  HumanOpinion,
  MatchedFramework,
  ReferenceCase,
} from './m18Types.js';
import { buildBmcMarkdownSection, buildBmcNineGrid, deriveSessionKnowledge } from './bmcCanvas.js';
import { buildClientDecisionMap, buildMermaidMindmap, derive48hAction } from './decisionMap.js';
import { copy, regimeName, seatName } from './shellCopy.js';
import { formatCny, formatMonthDay, formatMonthDayOf, formatSeconds } from './format.js';

function refSeats(utteranceIds: readonly string[], seats?: readonly SeatSpec[]): string {
  return [...new Set(utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats)))].join('、');
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

const HUMAN_STANCE_LABEL = {
  support: '支持',
  conditional: '有条件',
  oppose: '反对',
  watch: '先观望',
} as const;

export interface ExportMarkdownOptions {
  thread?: Thread | null;
  snapshot?: ExtendedSessionSnapshot | null;
  humanOpinions?: readonly HumanOpinion[];
  thinkingNote?: string;
  localKnowledge?: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
}

/**
 * 导出《思考辅助决策报告》Markdown（M1.8 升级版）：
 * 内嵌 Mermaid mindmap 决策脑图、核心交锋分歧表、48 小时最小验证行动卡、复盘思考留白区，
 * 并在文末完整保留原始审计附录（不做任何改写或删减）。
 */
export function buildVerdictMarkdown(
  item: VerdictItem,
  idea: string,
  seats?: readonly SeatSpec[],
  opts: ExportMarkdownOptions = {},
): string {
  const { order, audit } = item;
  const q = order.quant;
  const lines: string[] = [];

  const decisionMap = buildClientDecisionMap({
    idea,
    thread: opts.thread ?? null,
    snapshot: opts.snapshot ?? null,
    seats,
    humanOpinions: opts.humanOpinions ?? [],
  });
  const action48h = derive48hAction(item, opts.thread?.audience ?? order.audience ?? null, seats);
  const bmc = buildBmcNineGrid({
    idea,
    snapshot: opts.snapshot ?? null,
    thread: opts.thread ?? null,
    audience: opts.thread?.audience ?? order.audience ?? null,
    cashflow: order.cashflow ?? null,
  });
  const knowledge = deriveSessionKnowledge({
    idea,
    snapshot: opts.snapshot ?? null,
    localOverride: opts.localKnowledge ?? null,
  });

  lines.push(`# ${copy.brand}推演报告 · 思考辅助决策包`);
  lines.push('');
  lines.push(`> 议题：${idea.replace(/\r?\n/g, ' / ')}`);
  lines.push('');

  // 一、裁决结论与思考框架
  lines.push(`## 裁决结论：${copy.verdict.names[item.verdict]}`);
  lines.push('');
  if (item.verdict === 'blocked' && item.veto) {
    lines.push(`- **一票叫停**：${seatName(item.veto.seat, seats)} — ${item.veto.reason}`);
    if (item.veto.ruleIds.length > 0) {
      lines.push(`- **依据规则**：${item.veto.ruleIds.join('、')}`);
    }
  } else if (item.headline) {
    lines.push(item.headline);
  }
  lines.push('');
  lines.push(`- **负责人**：${item.owner}`);
  lines.push(`- **止损上限**：${formatCny(item.stopLossCny)}`);
  lines.push(
    `- **复盘时间**：${formatMonthDay(item.reviewDates.t30)}（${item.reviewDates.t30}）、${formatMonthDay(item.reviewDates.t90)}（${item.reviewDates.t90}）`,
  );
  lines.push('');

  // 一点五、白话融合商业模式九宫格 + 跨格冲突清单 + 经管理论与外部证据出处
  lines.push(buildBmcMarkdownSection(bmc, knowledge));
  lines.push('');

  // 二、核心交锋分歧表
  lines.push('## 核心交锋与最大分歧');
  lines.push('');
  lines.push('| 思考维度 | 主张推进的理由 | 反对 / 泼冷水核心顾虑 | 关键反转条件 | 三方分歧 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const branch of decisionMap.branches) {
    if (branch.nodes.length === 0 && !branch.audienceNote && branch.humanNotes.length === 0) continue;
    const pros = branch.nodes
      .filter((n) => n.stance === 'support' && !n.veto)
      .map((n) => `${n.seatLabel}：${n.claim}`)
      .join('；') || '—';
    const cons = branch.nodes
      .filter((n) => n.stance !== 'support' || n.veto)
      .map((n) => `${n.seatLabel}（${n.veto ? '一票叫停' : n.stance === 'oppose' ? '反对' : '有条件'}）：${n.claim}`)
      .join('；') || '—';
    const flips = branch.nodes
      .map((n) => (n.flipCondition ? `${n.seatLabel}：${n.flipCondition}` : ''))
      .filter(Boolean)
      .join('；') || '—';
    const conflictText = branch.conflict ? `⚡ ${branch.conflictSummary ?? '存在分歧'}` : '相对一致';
    lines.push(
      `| ${escapeCell(branch.title)} | ${escapeCell(pros)} | ${escapeCell(cons)} | ${escapeCell(flips)} | ${escapeCell(conflictText)} |`,
    );
  }
  lines.push('');

  if (opts.humanOpinions && opts.humanOpinions.length > 0) {
    lines.push('### 团队真人盲投对照');
    lines.push('');
    for (const op of opts.humanOpinions) {
      lines.push(`- **${op.author}**（${HUMAN_STANCE_LABEL[op.stance]}）：${op.note}`);
    }
    lines.push('');
  }

  // 三、接下来 48 小时最小验证行动卡
  lines.push('## 接下来 48 小时最该先验证的一件事');
  lines.push('');
  lines.push(`- **要验证的核心假设**：${action48h.hypothesis}`);
  lines.push(`- **最低成本怎么测**：${action48h.minimalTest}`);
  lines.push(`- **看到什么结果才算过关**：${action48h.passSignal}`);
  lines.push('');

  // 四、交互决策脑图（Mermaid）
  lines.push('## 决策地图（Mermaid 脑图）');
  lines.push('');
  lines.push(buildMermaidMindmap(decisionMap));
  lines.push('');

  // 五、什么情况下结论会反转
  lines.push(`## 什么情况下结论会反转（${item.flips.length} 条）`);
  lines.push('');
  if (item.flips.length === 0) {
    lines.push('无');
  } else {
    for (const f of item.flips) {
      lines.push(`- **${seatName(f.seat, seats)}**：${f.condition}`);
    }
  }
  lines.push('');

  // 六、复盘思考笔记（个人摘录 + 留白区）
  lines.push('## 复盘思考笔记（留白区）');
  lines.push('');
  if (opts.thinkingNote?.trim()) {
    lines.push('### 我的思考笔记与摘录');
    lines.push('');
    lines.push(opts.thinkingNote.trim());
    lines.push('');
  }
  lines.push('- [ ] **48 小时小测试结果**：_（写下实际接触了几位客户、真实成交或拒绝原话）_');
  lines.push('- [ ] **最意外的一条反面证据**：_（有没有哪位顾问的泼冷水真的应验了？）_');
  lines.push(`- [ ] **${formatMonthDay(item.reviewDates.t30)} 30 天复盘**：_（是否触及止损线 ${formatCny(item.stopLossCny)}？继续放大还是果断收口？）_`);
  lines.push(`- [ ] **${formatMonthDay(item.reviewDates.t90)} 90 天复盘**：_（当时最重要的假设对了几个、错了几个？）_`);
  lines.push('');

  // 七、完整审计附录（严格保留服务端原始数据）
  lines.push(`## ${copy.drawer.auditTitle}`);
  lines.push('');
  if (item.verdict === 'blocked') {
    lines.push(`- **${copy.verdict.score}**：${copy.verdict.noScoreBlocked}`);
  } else if (item.score !== null && item.investPct !== null && item.investCny !== null) {
    lines.push(`- **${copy.verdict.score}**：${item.score} / 100`);
    lines.push(`- **${copy.verdict.stopLoss}**：${formatCny(item.stopLossCny)}`);
    lines.push(`- **${copy.verdict.allocation}**：${item.investPct}%（${copy.verdict.allocationAmount(formatCny(item.investCny))}）`);
  } else {
    lines.push(`- **${copy.verdict.score}**：${copy.verdict.noScore}`);
    lines.push(`- **${copy.verdict.stopLoss}**：${formatCny(item.stopLossCny)}`);
  }
  lines.push(`- **状态路径**：${audit.path.map((s) => copy.process.phases[s]).join(' → ')}（\`${audit.path.join(' -> ')}\`）`);
  lines.push(`- **${copy.drawer.labelRounds}**：${copy.drawer.rounds(audit.rounds)}`);
  lines.push(`- **${copy.drawer.labelRewrites}**：${copy.drawer.rewrites(audit.rewrites)}`);
  lines.push(`- **${copy.drawer.labelVetoes}**：${copy.drawer.vetoes(audit.vetoes.length)}`);
  if (q) {
    lines.push(`- **${copy.drawer.regime}**：${regimeName(q.regime)}`);
    lines.push(`- **量化分**：${q.score.toFixed(1)}`);
    lines.push(
      `- **${copy.drawer.sharpe}（${copy.drawer.sharpePlain}）**：${q.strategicSharpe === null ? '—' : q.strategicSharpe.toFixed(2)}`,
    );
    lines.push(
      `- **${copy.drawer.kelly}（${copy.drawer.kellyPlain}）**：${Math.round(q.kelly.fraction * 100)}% · ${copy.drawer.kellyDetail(q.kelly.pLow, q.kelly.pHigh, q.kelly.b)}`,
    );
  }
  lines.push(`- **快照哈希**：\`${order.snapshotHash}\``);
  lines.push('');

  if (audit.vetoes.length > 0) {
    lines.push('### 否决记录');
    lines.push('');
    for (const v of audit.vetoes) {
      lines.push(`- **${seatName(v.seat, seats)}**（规则：${v.ruleIds.join('、') || '—'}）：${v.reason}`);
    }
    lines.push('');
  }

  lines.push(`### ${copy.drawer.seatTable}`);
  lines.push('');
  lines.push('| 席位 | 模型 | 通道 | 耗时 | Tokens | 降级说明 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const c of audit.channels) {
    const degraded = c.degradedFrom ? copy.drawer.degradedNote(String(c.degradedFrom), c.channel) : '—';
    const tokens = c.tokens !== undefined ? String(c.tokens) : '—';
    lines.push(
      `| ${escapeCell(seatName(c.seat, seats))} | ${escapeCell(c.model)} | ${escapeCell(c.channel)} | ${escapeCell(formatSeconds(c.latencyMs))} | ${escapeCell(tokens)} | ${escapeCell(degraded)} |`,
    );
  }
  lines.push('');

  lines.push(`### ${copy.drawer.allConclusion}`);
  lines.push('');
  audit.conclusion.forEach((c, idx) => {
    const seatLabels = refSeats(c.utteranceIds, seats);
    const refs = c.utteranceIds.join(', ');
    lines.push(`${idx + 1}. ${c.sentence}${seatLabels ? `（${copy.verdict.refFrom(seatLabels)}；\`${refs}\`）` : ''}`);
  });
  lines.push('');

  lines.push(`### ${copy.drawer.allPredictions}`);
  lines.push('');
  if (order.predictions.length === 0) {
    lines.push('无');
  } else {
    for (const p of order.predictions) {
      const seat = p.seat ? seatName(p.seat, seats) : '—';
      lines.push(`- ${p.statement}（${copy.drawer.predictionMeta(seat, p.prob, formatMonthDayOf(p.dueAt))}）`);
    }
  }
  lines.push('');

  return lines.join('\n');
}
