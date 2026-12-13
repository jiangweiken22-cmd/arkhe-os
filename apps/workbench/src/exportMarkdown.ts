import type { SeatId, SeatSpec } from '@arkhe/shared-contracts';
import type { VerdictItem } from './thread';
import { copy, regimeName, seatName } from './shellCopy';
import { formatCny, formatMonthDay, formatMonthDayOf, formatSeconds } from './format';

function refSeats(utteranceIds: readonly string[], seats?: readonly SeatSpec[]): string {
  return [...new Set(utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats)))].join('、');
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * 导出裁决卡与完整审计为 Markdown（design.md §4.6）。
 * 完整审计段落保留原始审计数据，不做任何白话改写或删减。
 */
export function buildVerdictMarkdown(item: VerdictItem, idea: string, seats?: readonly SeatSpec[]): string {
  const { order, audit } = item;
  const q = order.quant;
  const lines: string[] = [];

  lines.push(`# ${copy.brand}推演报告`);
  lines.push('');
  lines.push(`> 议题：${idea.replace(/\r?\n/g, ' / ')}`);
  lines.push('');

  // 一、裁决卡摘要
  lines.push(`## 裁决结论：${copy.verdict.names[item.verdict]}`);
  lines.push('');
  if (item.verdict === 'blocked' && item.veto) {
    lines.push(`- **一票否决**：${seatName(item.veto.seat, seats)} — ${item.veto.reason}`);
    if (item.veto.ruleIds.length > 0) {
      lines.push(`- **依据规则**：${item.veto.ruleIds.join('、')}`);
    }
  } else if (item.headline) {
    lines.push(item.headline);
  }
  lines.push('');

  lines.push('### 核心指标');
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
  lines.push(`- **负责人**：${item.owner}`);
  lines.push(
    `- **复盘时间**：${formatMonthDay(item.reviewDates.t30)}（${item.reviewDates.t30}）、${formatMonthDay(item.reviewDates.t90)}（${item.reviewDates.t90}）`,
  );
  lines.push('');

  lines.push(`### ${copy.verdict.dissents}`);
  lines.push('');
  if (item.dissents.length === 0) {
    lines.push(copy.verdict.noDissents);
  } else {
    for (const d of item.dissents) {
      lines.push(`- **${seatName(d.seat, seats)}**：${d.claim}`);
    }
  }
  lines.push('');

  lines.push(`### 什么情况下结论会变（${item.flips.length} 条）`);
  lines.push('');
  if (item.flips.length === 0) {
    lines.push('无');
  } else {
    for (const f of item.flips) {
      lines.push(`- **${seatName(f.seat, seats)}**：${f.condition}`);
    }
  }
  lines.push('');

  // 二、完整审计（保留原始审计数据）
  lines.push(`## ${copy.drawer.auditTitle}`);
  lines.push('');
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
