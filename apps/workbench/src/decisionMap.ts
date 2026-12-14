import {
  seatDisplayName,
  type AudiencePanelSummary,
  type DecisionMap as SharedDecisionMap,
  type HumanOpinion as SharedHumanOpinion,
  type SeatId,
  type SeatSpec,
  type SeatUtterance,
  type Stance,
} from '@arkhe/shared-contracts';
import type { ProcessItem, Thread, VerdictItem } from './thread.js';
import type {
  Action48hCard,
  DecisionDimensionId,
  DecisionMapBranch,
  DecisionMapData,
  DecisionMapNode,
  ExtendedSessionSnapshot,
  HumanOpinion,
  HumanStance,
} from './m18Types.js';

export function normalizeHumanOpinion(raw: HumanOpinion | SharedHumanOpinion): HumanOpinion {
  if ('author' in raw && 'note' in raw) return raw;
  const s = raw as SharedHumanOpinion;
  const stance: HumanStance =
    s.stance === 'support' ? 'support' : s.stance === 'oppose' ? 'oppose' : s.stance === 'conditional' ? 'conditional' : 'watch';
  return {
    id: s.id,
    author: s.authorName,
    stance,
    note: s.claim,
    dimension: s.dimension ?? 'overall',
    createdAt: s.createdAt,
  };
}

const DIMENSION_META: readonly { id: DecisionDimensionId; title: string; subtitle: string }[] = [
  { id: 'demand', title: '需求与客户', subtitle: '谁真的会掏钱、为什么换掉现在用的方案' },
  { id: 'finance', title: '算账与定价', subtitle: '现金回流、毛利空间与止损安全垫' },
  { id: 'risk', title: '风险与合规', subtitle: '财税法务底线、技术落地与一票叫停项' },
  { id: 'execution', title: '团队与执行', subtitle: '人手带宽、交付节奏与组织落地' },
];

const DIMENSION_KEYWORDS: Record<DecisionDimensionId, readonly string[]> = {
  demand: ['客户', '需求', '市场', '用户', '复购', '转化', '客群', '客流', '客单价', '付费', '买单', '痛点', '竞品', '销售', '订单'],
  finance: ['定价', '价格', '成本', '毛利', '回本', '现金流', '预算', '利润', '亏损', '止损', '账期', '融资', '估值', '补贴', '投入', '费用', '营收', '收入'],
  risk: ['法务', '合规', '风险', '安全', '隐私', '政策', '牌照', '税务', '消防', '责任', '监管', '合同', '诉讼'],
  execution: ['团队', '人手', '执行', '交付', '招聘', '排期', '产能', '流程', '管理', '外包', '工期', '培训'],
};

/**
 * 记一笔队友看法时不让用户选维度：按关键词命中数自动推断归属维度。
 * 一个关键词都没命中就返回 'overall'，由调用方归入默认维度。
 */
export function inferDimensionFromText(text: string): DecisionDimensionId | 'overall' {
  const clean = text.trim();
  if (!clean) return 'overall';
  let best: DecisionDimensionId | null = null;
  let bestHits = 0;
  for (const meta of DIMENSION_META) {
    let hits = 0;
    for (const kw of DIMENSION_KEYWORDS[meta.id]) {
      if (clean.includes(kw)) hits += 1;
    }
    if (hits > bestHits) {
      best = meta.id;
      bestHits = hits;
    }
  }
  return best ?? 'overall';
}

export function classifySeatDimension(seat: SeatId, spec?: SeatSpec): DecisionDimensionId {
  switch (seat) {
    case 'ceo':
      return 'demand';
    case 'cost_analyst':
    case 'cpa':
      return 'finance';
    case 'legal_ip':
    case 'industry_compliance':
    case 'intl_trade_legal':
    case 'cto':
      return 'risk';
    case 'hrd':
    case 'steward':
      return 'execution';
    default: {
      const hint = `${spec?.name ?? ''} ${spec?.focus ?? ''} ${spec?.persona?.mentalModel ?? ''}`;
      if (/定价|财务|成本|投资|估值|毛利|现金|止损|重组/.test(hint)) return 'finance';
      if (/法务|合规|风控|安全|技术|架构|隐私/.test(hint)) return 'risk';
      if (/客户|需求|市场|增长|品牌|销售|运营|消费/.test(hint)) return 'demand';
      return 'execution';
    }
  }
}

function stanceToPolarity(stance: Stance | 'watch', veto?: boolean): HumanStance {
  if (veto || stance === 'oppose') return 'oppose';
  if (stance === 'support') return 'support';
  return 'watch';
}

function aggregateAiStance(nodes: readonly DecisionMapNode[]): HumanStance | null {
  if (nodes.length === 0) return null;
  if (nodes.some((n) => n.veto)) return 'oppose';
  let support = 0;
  let oppose = 0;
  let watch = 0;
  for (const n of nodes) {
    const p = stanceToPolarity(n.stance, n.veto);
    if (p === 'support') support++;
    else if (p === 'oppose') oppose++;
    else watch++;
  }
  if (oppose > 0 && support === 0) return 'oppose';
  if (oppose >= support && oppose > 0) return 'oppose';
  if (support > oppose && support >= watch) return 'support';
  return 'watch';
}

function audienceStance(panel: AudiencePanelSummary): { stance: HumanStance; summary: string } {
  const low = Math.round(panel.willingness.lower * 100);
  const high = Math.round(panel.willingness.upper * 100);
  const stance: HumanStance = high >= 35 ? 'support' : high < 18 ? 'oppose' : 'watch';
  const priceText = panel.priceRange ? ` · 划算价带约 ¥${panel.priceRange.pmc}–¥${panel.priceRange.pme}` : '';
  return {
    stance,
    summary: `模拟客户意愿 ${low}%–${high}%（${panel.inMarketCount}/${panel.sampleSize} 位目标客户）${priceText}`,
  };
}

const STANCE_ZH: Record<HumanStance, string> = {
  support: '支持',
  oppose: '反对',
  conditional: '有条件',
  watch: '先观望',
};

export function evaluateBranchConflict(
  aiStance: HumanStance | null,
  audienceNote: DecisionMapBranch['audienceNote'],
  humanNotes: readonly HumanOpinion[],
): { conflict: boolean; summary: string | null } {
  const parties: Array<{ label: string; stance: HumanStance }> = [];
  if (aiStance) parties.push({ label: 'AI 顾问', stance: aiStance });
  if (audienceNote) parties.push({ label: '模拟客户', stance: audienceNote.stance });

  if (humanNotes.length > 0) {
    const humanStances = new Set(humanNotes.map((h) => h.stance));
    if (humanStances.has('support') && humanStances.has('oppose')) {
      return {
        conflict: true,
        summary: '团队真人内部在支持与反对间存在直接分歧',
      };
    }
    const primaryHuman = humanNotes[humanNotes.length - 1];
    parties.push({ label: `队友「${primaryHuman.author}」`, stance: primaryHuman.stance });
  }

  const distinct = new Set(parties.map((p) => p.stance));
  const hasDirectOpposite = distinct.has('support') && distinct.has('oppose');
  const hasAllThree = distinct.size >= 3;
  const aiVsHumanMismatch =
    aiStance !== null &&
    humanNotes.length > 0 &&
    humanNotes.some((h) => h.stance !== aiStance && (h.stance === 'oppose' || aiStance === 'oppose'));

  if (hasDirectOpposite || hasAllThree || aiVsHumanMismatch) {
    const desc = parties.map((p) => `${p.label}倾向${STANCE_ZH[p.stance]}`).join('，但');
    return { conflict: true, summary: desc };
  }
  return { conflict: false, summary: null };
}

function collectLatestUtterances(thread: Thread | null): SeatUtterance<SeatId>[] {
  if (!thread) return [];
  const proc = thread.items.find((i): i is ProcessItem => i.kind === 'process');
  if (!proc) return [];
  const bySeat = new Map<SeatId, SeatUtterance<SeatId>>();
  for (const entry of proc.entries) {
    if (entry.type === 'seat' && entry.utterance) {
      bySeat.set(entry.seat, entry.utterance);
    }
  }
  return [...bySeat.values()];
}

export function buildClientDecisionMap(params: {
  idea: string;
  thread: Thread | null;
  snapshot?: ExtendedSessionSnapshot | null;
  seats?: readonly SeatSpec[];
  humanOpinions?: readonly HumanOpinion[];
}): DecisionMapData {
  const { idea, thread, snapshot, seats = [], humanOpinions = [] } = params;
  const verdictItem = thread?.items.find((i): i is VerdictItem => i.kind === 'verdict') ?? null;
  const audience = thread?.audience ?? verdictItem?.order.audience ?? null;

  const mergedOpinions: HumanOpinion[] = [];
  const seenOpIds = new Set<string>();
  for (const rawOp of [...(snapshot?.humanOpinions ?? []), ...humanOpinions]) {
    const op = normalizeHumanOpinion(rawOp);
    if (seenOpIds.has(op.id)) continue;
    seenOpIds.add(op.id);
    mergedOpinions.push(op);
  }

  const rawMap = snapshot?.decisionMap ?? null;
  const clientMap =
    rawMap && 'branches' in rawMap && Array.isArray(rawMap.branches) && rawMap.branches.length > 0
      ? rawMap
      : null;
  const serverMap: SharedDecisionMap | null =
    rawMap && 'root' in rawMap && rawMap.root ? rawMap : null;

  // 如果已有客户端四维度 decisionMap，在其基础上叠加实时真人盲投分歧标注
  if (clientMap) {
    const branches = clientMap.branches.map((b) => {
      const matchedHumans = mergedOpinions.filter(
        (op) => op.dimension === b.id || ((!op.dimension || op.dimension === 'overall') && b.id === 'demand'),
      );
      const aiStance = b.aiStance ?? aggregateAiStance(b.nodes);
      const conflictInfo = evaluateBranchConflict(aiStance, b.audienceNote, matchedHumans);
      return {
        ...b,
        aiStance,
        humanNotes: matchedHumans,
        conflict: b.conflict || conflictInfo.conflict,
        conflictSummary: conflictInfo.summary ?? b.conflictSummary,
      };
    });
    return {
      ...clientMap,
      branches,
      conflictCount: branches.filter((b) => b.conflict).length,
    };
  }

  const utterances = collectLatestUtterances(thread);
  const specById = new Map<SeatId, SeatSpec>();
  for (const s of seats) specById.set(s.id, s);

  const buckets = new Map<DecisionDimensionId, DecisionMapNode[]>();
  for (const meta of DIMENSION_META) buckets.set(meta.id, []);

  for (const u of utterances) {
    if (u.seat === 'steward') continue; // 总管汇总不重复占分枝节点
    const dim = classifySeatDimension(u.seat, specById.get(u.seat));
    buckets.get(dim)!.push({
      id: `node:${u.id}`,
      utteranceId: u.id,
      seat: u.seat,
      seatLabel: seatDisplayName(u.seat, 'zh-CN', 'executive', seats),
      stance: u.stance,
      veto: Boolean(u.veto),
      claim: u.claim,
      topEvidence: u.evidence[0],
      evidenceCount: u.evidence.length,
      flipCondition: u.flipCondition,
    });
  }

  // 若仅有裁决卡 dissents / flips（无完整 utterances），也确保脑图有内容
  if (utterances.length === 0 && verdictItem) {
    for (const d of verdictItem.dissents) {
      const dim = classifySeatDimension(d.seat, specById.get(d.seat));
      buckets.get(dim)!.push({
        id: `dissent:${d.utteranceId}`,
        utteranceId: d.utteranceId,
        seat: d.seat,
        seatLabel: seatDisplayName(d.seat, 'zh-CN', 'executive', seats),
        stance: 'oppose',
        claim: d.claim,
        evidenceCount: 0,
      });
    }
  }

  const audNote = audience ? audienceStance(audience) : undefined;

  const branches: DecisionMapBranch[] = DIMENSION_META.map((meta) => {
    const nodes = buckets.get(meta.id) ?? [];
    const aiStance = aggregateAiStance(nodes);
    const branchAudience = meta.id === 'demand' ? audNote : undefined;
    const matchedHumans = mergedOpinions.filter((op) => {
      if (op.dimension && op.dimension !== 'overall') return op.dimension === meta.id;
      return meta.id === 'demand';
    });
    const { conflict, summary } = evaluateBranchConflict(aiStance, branchAudience, matchedHumans);
    // 也检查同维度内 AI 顾问之间是否有强烈正反交锋（支持 vs 反对/否决）
    const internalClash =
      !conflict &&
      nodes.some((n) => n.stance === 'support' && !n.veto) &&
      nodes.some((n) => n.stance === 'oppose' || n.veto);

    return {
      id: meta.id,
      title: meta.title,
      subtitle: meta.subtitle,
      nodes,
      audienceNote: branchAudience,
      humanNotes: matchedHumans,
      aiStance,
      conflict: conflict || internalClash,
      conflictSummary: summary ?? (internalClash ? '该维度下顾问团内部存在明显正反交锋' : null),
    };
  });

  return {
    rootTitle: idea.trim().slice(0, 60) || '当前决策议题',
    verdict: verdictItem?.verdict ?? null,
    branches,
    conflictCount: branches.filter((b) => b.conflict).length,
    ...(serverMap ? { serverSummary: serverMap.summary, serverMermaid: serverMap.mermaid } : {}),
  };
}

function cleanMermaidLabel(text: string, maxLen = 36): string {
  const cleaned = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[()[\]{}"`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned || '未命名节点';
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

export function buildMermaidMindmap(map: DecisionMapData): string {
  const lines: string[] = ['```mermaid', 'mindmap', `  root((${cleanMermaidLabel(map.rootTitle, 28)}))`];
  for (const branch of map.branches) {
    if (branch.nodes.length === 0 && !branch.audienceNote && branch.humanNotes.length === 0) continue;
    const flag = branch.conflict ? ' [分歧焦点]' : '';
    lines.push(`    ${cleanMermaidLabel(`${branch.title}${flag}`, 24)}`);
    for (const node of branch.nodes) {
      const tag = node.veto ? '一票叫停' : node.stance === 'support' ? '支持' : node.stance === 'oppose' ? '反对' : '有条件';
      lines.push(`      ${cleanMermaidLabel(`${node.seatLabel}·${tag}：${node.claim}`, 38)}`);
      if (node.flipCondition) {
        lines.push(`        ${cleanMermaidLabel(`改口条件：${node.flipCondition}`, 34)}`);
      }
    }
    if (branch.audienceNote) {
      lines.push(`      ${cleanMermaidLabel(`模拟客户：${branch.audienceNote.summary}`, 38)}`);
    }
    for (const h of branch.humanNotes) {
      lines.push(`      ${cleanMermaidLabel(`团队真人 ${h.author}·${STANCE_ZH[h.stance]}：${h.note}`, 38)}`);
    }
  }
  lines.push('```');
  return lines.join('\n');
}

/** 从裁决结果、人群调研与翻转条件确定性提炼「接下来 48 小时最该先验证的一件事」。 */
export function derive48hAction(
  verdict: VerdictItem,
  audience?: AudiencePanelSummary | null,
  seats?: readonly SeatSpec[],
): Action48hCard {
  const panel = audience ?? verdict.order.audience ?? null;
  if (panel?.test48h) {
    return {
      hypothesis: panel.topTrustBlockers[0]
        ? `验证客户是否真的会因为「${panel.topTrustBlockers[0]}」而放弃付款`
        : '验证真实目标客户是否愿意按预期价格立即付定金',
      minimalTest: panel.test48h.action,
      passSignal: panel.test48h.metric,
    };
  }

  const veto = verdict.veto;
  if (verdict.verdict === 'blocked' && veto) {
    const label = seatDisplayName(veto.seat, 'zh-CN', 'executive', seats);
    const matchedFlip = verdict.flips.find((f) => f.seat === veto.seat);
    return {
      hypothesis: `${label}指出的致命阻塞项是否能在低成本下先扫清`,
      minimalTest: `暂不花钱启动，先针对「${veto.reason.slice(0, 48)}」找 1 位相关专业人士或一线渠道做 30 分钟核实`,
      passSignal: matchedFlip ? matchedFlip.condition : '拿到可落地的书面合规/可行性确认，否则直接止损放弃',
      sourceSeat: veto.seat,
      sourceUtteranceId: veto.utteranceId,
    };
  }

  const topDissent = verdict.dissents[0];
  const topFlip = verdict.flips.find((f) => (topDissent ? f.seat === topDissent.seat : true)) ?? verdict.flips[0];
  const earliestPred = verdict.order.predictions[0];

  const hypothesis = topDissent
    ? `检验「${seatDisplayName(topDissent.seat, 'zh-CN', 'executive', seats)}」最担心的风险：${topDissent.claim.slice(0, 56)}`
    : earliestPred
      ? earliestPred.statement
      : '验证目标客户是否真的愿意为这个方案掏钱，而不是嘴上说好';

  const minimalTest = topFlip
    ? `用不超过止损线 10% 的极小成本，直接围绕该前提找 5–10 位真实潜在客户做收定金/预约测试`
    : '先不投入重资产开发或采购，用一页说明或最小样板直接向 10 位真实客户收意向金';

  const passSignal = topFlip
    ? topFlip.condition
    : earliestPred
      ? `达到预期信号：${earliestPred.statement}`
      : '48 小时内至少拿到 3 位真实客户的明确付费/预约承诺，否则暂缓推进';

  return {
    hypothesis,
    minimalTest,
    passSignal,
    sourceSeat: topDissent?.seat ?? topFlip?.seat,
    sourceUtteranceId: topDissent?.utteranceId ?? topFlip?.utteranceId,
  };
}
