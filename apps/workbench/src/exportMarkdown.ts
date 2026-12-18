import type { SeatId, SeatSpec } from '@arkhe/shared-contracts';
import type { CurrencyCode, UiLocale } from '@arkhe/i18n-locales';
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
import { seatName, regimeName, shellCopy } from './shellCopy.js';
import { formatMoney, formatMonthDay, formatMonthDayOf, formatSeconds } from './format.js';

function refSeats(utteranceIds: readonly string[], seats?: readonly SeatSpec[], locale: UiLocale = 'zh-CN'): string {
  const sep = locale === 'en-US' ? ', ' : '、';
  return [...new Set(utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats, locale)))].join(sep);
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

const HUMAN_STANCE_LABEL: Record<UiLocale, Record<HumanOpinion['stance'], string>> = {
  'zh-CN': {
    support: '支持',
    conditional: '有条件',
    oppose: '反对',
    watch: '先观望',
  },
  'en-US': {
    support: 'Support',
    conditional: 'Conditional',
    oppose: 'Against',
    watch: 'Wait & watch',
  },
};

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
  locale?: UiLocale;
  currency?: CurrencyCode;
}

/**
 * 导出《思考辅助决策报告》Markdown（支持中英文双语与多币种）：
 * 严格排除私密心智锦囊（coachNotes），任何情况下绝不写入导出文件。
 */
export function buildVerdictMarkdown(
  item: VerdictItem,
  idea: string,
  seats?: readonly SeatSpec[],
  opts: ExportMarkdownOptions = {},
): string {
  const locale: UiLocale = opts.locale ?? 'zh-CN';
  const currency: CurrencyCode = opts.currency ?? 'CNY';
  const isEn = locale === 'en-US';
  const c = shellCopy(locale);
  const fmt = (n: number) => formatMoney(n, currency, locale);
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

  lines.push(isEn ? `# ${c.brand} Decision Brief` : `# ${c.brand}思考决策包`);
  lines.push('');
  lines.push(isEn ? `> Topic: ${idea.replace(/\r?\n/g, ' / ')}` : `> 议题：${idea.replace(/\r?\n/g, ' / ')}`);
  lines.push('');

  lines.push(isEn ? `## Takeaway: ${c.verdict.names[item.verdict]}` : `## 结论建议：${c.verdict.names[item.verdict]}`);
  lines.push('');
  if (item.verdict === 'blocked' && item.veto) {
    lines.push(
      isEn
        ? `- **Stop Flag**: ${seatName(item.veto.seat, seats, locale)} — ${item.veto.reason}`
        : `- **一票叫停**：${seatName(item.veto.seat, seats, locale)} — ${item.veto.reason}`,
    );
    if (item.veto.ruleIds.length > 0) {
      lines.push(
        isEn
          ? `- **Rules checked**: ${item.veto.ruleIds.join(', ')}`
          : `- **依据规则**：${item.veto.ruleIds.join('、')}`,
      );
    }
  } else if (item.headline) {
    lines.push(item.headline);
  }
  lines.push('');
  lines.push(isEn ? `- **Owner**: ${item.owner}` : `- **负责人**：${item.owner}`);
  lines.push(isEn ? `- **Stop-loss cap**: ${fmt(item.stopLossCny)}` : `- **止损上限**：${fmt(item.stopLossCny)}`);
  lines.push(
    isEn
      ? `- **Check-in dates**: ${formatMonthDay(item.reviewDates.t30, locale)} (${item.reviewDates.t30}), ${formatMonthDay(item.reviewDates.t90, locale)} (${item.reviewDates.t90})`
      : `- **复盘时间**：${formatMonthDay(item.reviewDates.t30, locale)}（${item.reviewDates.t30}）、${formatMonthDay(item.reviewDates.t90, locale)}（${item.reviewDates.t90}）`,
  );
  lines.push('');

  lines.push(buildBmcMarkdownSection(bmc, knowledge));
  lines.push('');

  lines.push(isEn ? '## Main Debate & Pushback' : '## 核心交锋与最大分歧');
  lines.push('');
  lines.push(
    isEn
      ? '| Area | Reasons to move forward | Pushback & concerns | What flips the call | Divergence |'
      : '| 思考维度 | 主张推进的理由 | 反对 / 泼冷水核心顾虑 | 关键反转条件 | 三方分歧 |',
  );
  lines.push('| --- | --- | --- | --- | --- |');
  for (const branch of decisionMap.branches) {
    if (branch.nodes.length === 0 && !branch.audienceNote && branch.humanNotes.length === 0) continue;
    const pros = branch.nodes
      .filter((n) => n.stance === 'support' && !n.veto)
      .map((n) => `${n.seatLabel}: ${n.claim}`)
      .join(isEn ? '; ' : '；') || '—';
    const cons = branch.nodes
      .filter((n) => n.stance !== 'support' || n.veto)
      .map((n) => {
        const tag = n.veto
          ? (isEn ? 'Stop' : '一票叫停')
          : n.stance === 'oppose'
            ? (isEn ? 'Against' : '反对')
            : (isEn ? 'Conditional' : '有条件');
        return `${n.seatLabel} (${tag}): ${n.claim}`;
      })
      .join(isEn ? '; ' : '；') || '—';
    const flips = branch.nodes
      .map((n) => (n.flipCondition ? `${n.seatLabel}: ${n.flipCondition}` : ''))
      .filter(Boolean)
      .join(isEn ? '; ' : '；') || '—';
    const conflictText = branch.conflict
      ? `⚡ ${branch.conflictSummary ?? (isEn ? 'Split views' : '存在分歧')}`
      : (isEn ? 'Mostly aligned' : '相对一致');
    lines.push(
      `| ${escapeCell(branch.title)} | ${escapeCell(pros)} | ${escapeCell(cons)} | ${escapeCell(flips)} | ${escapeCell(conflictText)} |`,
    );
  }
  lines.push('');

  if (opts.humanOpinions && opts.humanOpinions.length > 0) {
    lines.push(isEn ? '### Team Blind Votes' : '### 团队真人盲投对照');
    lines.push('');
    for (const op of opts.humanOpinions) {
      lines.push(`- **${op.author}** (${HUMAN_STANCE_LABEL[locale][op.stance]}): ${op.note}`);
    }
    lines.push('');
  }

  lines.push(isEn ? '## Next 48-Hour Small Test' : '## 接下来 48 小时最该先验证的一件事');
  lines.push('');
  lines.push(isEn ? `- **Key question to test**: ${action48h.hypothesis}` : `- **要验证的核心假设**：${action48h.hypothesis}`);
  lines.push(isEn ? `- **Lowest-cost test**: ${action48h.minimalTest}` : `- **最低成本怎么测**：${action48h.minimalTest}`);
  lines.push(isEn ? `- **Pass signal**: ${action48h.passSignal}` : `- **看到什么结果才算过关**：${action48h.passSignal}`);
  lines.push('');

  lines.push(isEn ? '## Decision Map (Mermaid)' : '## 决策地图（Mermaid 脑图）');
  lines.push('');
  lines.push(buildMermaidMindmap(decisionMap));
  lines.push('');

  lines.push(isEn ? `## What Would Change This Call (${item.flips.length})` : `## 什么情况下结论会反转（${item.flips.length} 条）`);
  lines.push('');
  if (item.flips.length === 0) {
    lines.push(isEn ? 'None' : '无');
  } else {
    for (const f of item.flips) {
      lines.push(`- **${seatName(f.seat, seats, locale)}**: ${f.condition}`);
    }
  }
  lines.push('');

  lines.push(isEn ? '## Follow-Up Notes' : '## 复盘思考笔记（留白区）');
  lines.push('');
  if (opts.thinkingNote?.trim()) {
    lines.push(isEn ? '### My Notes & Excerpts' : '### 我的思考笔记与摘录');
    lines.push('');
    lines.push(opts.thinkingNote.trim());
    lines.push('');
  }
  lines.push(
    isEn
      ? '- [ ] **48h test results**: _(Write down how many real buyers you spoke to and what happened)_'
      : '- [ ] **48 小时小测试结果**：_（写下实际接触了几位客户、真实成交或拒绝原话）_',
  );
  lines.push(
    isEn
      ? '- [ ] **Biggest surprise**: _(Did any advisor warning actually come true?)_'
      : '- [ ] **最意外的一条反面证据**：_（有没有哪位顾问的泼冷水真的应验了？）_',
  );
  lines.push(
    isEn
      ? `- [ ] **${formatMonthDay(item.reviewDates.t30, locale)} 30-day check**: _(Did we stay within stop-loss ${fmt(item.stopLossCny)}? Scale up or stop?)_`
      : `- [ ] **${formatMonthDay(item.reviewDates.t30, locale)} 30 天复盘**：_（是否触及止损线 ${fmt(item.stopLossCny)}？继续放大还是果断收口？）_`,
  );
  lines.push(
    isEn
      ? `- [ ] **${formatMonthDay(item.reviewDates.t90, locale)} 90-day check**: _(Which assumptions held up and which broke?)_`
      : `- [ ] **${formatMonthDay(item.reviewDates.t90, locale)} 90 天复盘**：_（当时最重要的假设对了几个、错了几个？）_`,
  );
  lines.push('');

  lines.push(`## ${c.drawer.auditTitle}`);
  lines.push('');
  if (item.verdict === 'blocked') {
    lines.push(`- **${c.verdict.score}**: ${c.verdict.noScoreBlocked}`);
  } else if (item.score !== null && item.investPct !== null && item.investCny !== null) {
    lines.push(`- **${c.verdict.score}**: ${item.score} / 100`);
    lines.push(`- **${c.verdict.stopLoss}**: ${fmt(item.stopLossCny)}`);
    lines.push(`- **${c.verdict.allocation}**: ${item.investPct}% (${c.verdict.allocationAmount(fmt(item.investCny))})`);
  } else {
    lines.push(`- **${c.verdict.score}**: ${c.verdict.noScore}`);
    lines.push(`- **${c.verdict.stopLoss}**: ${fmt(item.stopLossCny)}`);
  }
  lines.push(`- **${isEn ? 'Flow path' : '状态路径'}**: ${audit.path.map((s) => c.process.phases[s]).join(' → ')} (\`${audit.path.join(' -> ')}\`)`);
  lines.push(`- **${c.drawer.labelRounds}**: ${c.drawer.rounds(audit.rounds)}`);
  lines.push(`- **${c.drawer.labelRewrites}**: ${c.drawer.rewrites(audit.rewrites)}`);
  lines.push(`- **${c.drawer.labelVetoes}**: ${c.drawer.vetoes(audit.vetoes.length)}`);
  if (q) {
    lines.push(`- **${c.drawer.regime}**: ${regimeName(q.regime, locale)}`);
    lines.push(`- **${isEn ? 'Score' : '参考分'}**: ${q.score.toFixed(1)}`);
    lines.push(
      `- **${c.drawer.sharpe} (${c.drawer.sharpePlain})**: ${q.strategicSharpe === null ? '—' : q.strategicSharpe.toFixed(2)}`,
    );
    lines.push(
      `- **${c.drawer.kelly} (${c.drawer.kellyPlain})**: ${Math.round(q.kelly.fraction * 100)}% · ${c.drawer.kellyDetail(q.kelly.pLow, q.kelly.pHigh, q.kelly.b)}`,
    );
  }
  lines.push(`- **${isEn ? 'Record hash' : '快照哈希'}**: \`${order.snapshotHash}\``);
  lines.push('');

  if (audit.vetoes.length > 0) {
    lines.push(isEn ? '### Stop Flags' : '### 叫停记录');
    lines.push('');
    for (const v of audit.vetoes) {
      lines.push(`- **${seatName(v.seat, seats, locale)}** (${v.ruleIds.join(', ') || '—'}): ${v.reason}`);
    }
    lines.push('');
  }

  lines.push(`### ${c.drawer.seatTable}`);
  lines.push('');
  lines.push(isEn ? '| Advisor | Model | Channel | Time | Tokens | Backup note |' : '| 顾问 | 模型 | 通道 | 耗时 | Tokens | 备用说明 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const ch of audit.channels) {
    const degraded = ch.degradedFrom ? c.drawer.degradedNote(String(ch.degradedFrom), ch.channel) : '—';
    const tokens = ch.tokens !== undefined ? String(ch.tokens) : '—';
    lines.push(
      `| ${escapeCell(seatName(ch.seat, seats, locale))} | ${escapeCell(ch.model)} | ${escapeCell(ch.channel)} | ${escapeCell(formatSeconds(ch.latencyMs, locale))} | ${escapeCell(tokens)} | ${escapeCell(degraded)} |`,
    );
  }
  lines.push('');

  lines.push(`### ${c.drawer.allConclusion}`);
  lines.push('');
  audit.conclusion.forEach((con, idx) => {
    const seatLabels = refSeats(con.utteranceIds, seats, locale);
    const refs = con.utteranceIds.join(', ');
    lines.push(`${idx + 1}. ${con.sentence}${seatLabels ? ` (${c.verdict.refFrom(seatLabels)}; \`${refs}\`)` : ''}`);
  });
  lines.push('');

  lines.push(`### ${c.drawer.allPredictions}`);
  lines.push('');
  if (order.predictions.length === 0) {
    lines.push(isEn ? 'None' : '无');
  } else {
    for (const p of order.predictions) {
      const seat = p.seat ? seatName(p.seat, seats, locale) : '—';
      lines.push(`- ${p.statement} (${c.drawer.predictionMeta(seat, p.prob, formatMonthDayOf(p.dueAt, locale))})`);
    }
  }
  lines.push('');

  return lines.join('\n');
}
