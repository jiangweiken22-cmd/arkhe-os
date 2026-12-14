// 确定性决策地图构建器：纯函数、零 LLM 调用、零编造，支持三方一致性着色（AI 席位 × 模拟人群 × 真人盲投）与 Mermaid 渲染。
import {
  dutyOf,
  isGuestSeat,
  seatDisplayName,
  type AudiencePanelSummary,
  type DecisionMap,
  type DecisionMapAlignment,
  type DecisionMapNode,
  type Edition,
  type HumanOpinion,
  type Locale,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatSpec,
  type SeatUtterance,
  type Stance,
} from '@arkhe/shared-contracts';

export interface BuildDecisionMapInput {
  idea: string;
  subQuestions?: readonly string[];
  utterances: readonly SeatUtterance<SeatId>[];
  audience?: AudiencePanelSummary | null;
  humanOpinions?: readonly HumanOpinion[];
  seats?: readonly SeatSpec[];
  rebuttals?: readonly SeatRebuttalRecord<SeatId>[];
  locale?: Locale;
  edition?: Edition;
}

type Polarity = 'positive' | 'negative' | 'neutral';

function truncate(s: string, max: number): string {
  const chars = [...s.trim().replace(/\s+/g, ' ')];
  return chars.length <= max ? chars.join('') : chars.slice(0, max - 1).join('') + '…';
}

function stanceToPolarity(stance: Stance, hasVeto = false): Polarity {
  if (hasVeto || stance === 'oppose') return 'negative';
  if (stance === 'support') return 'positive';
  return 'neutral';
}

function humanStanceToPolarity(stance: HumanOpinion['stance']): Polarity {
  if (stance === 'support') return 'positive';
  if (stance === 'oppose') return 'negative';
  return 'neutral';
}

function humanStanceToStance(stance: HumanOpinion['stance']): Stance {
  return stance === 'caution' ? 'conditional' : stance;
}

function isOpposite(a: Polarity | null, b: Polarity | null): boolean {
  return (a === 'positive' && b === 'negative') || (a === 'negative' && b === 'positive');
}

function audiencePolarity(audience: AudiencePanelSummary | null | undefined): Polarity | null {
  if (!audience || audience.sampleSize <= 0) return null;
  const upper = audience.willingness.upper;
  if (upper >= 0.35) return 'positive';
  if (upper < 0.15) return 'negative';
  return 'neutral';
}

const SCORE_DIVERGE_THRESHOLD = 1 - 1e-9;

function polarityToScore(p: Polarity): number {
  if (p === 'positive') return 1;
  if (p === 'negative') return -1;
  return 0;
}

function scoreToPolarity(score: number | null): Polarity | null {
  if (score === null) return null;
  if (score > 1e-9) return 'positive';
  if (score < -1e-9) return 'negative';
  return 'neutral';
}

function meanScore(scores: readonly number[]): number | null {
  if (scores.length === 0) return null;
  let sum = 0;
  for (const s of scores) sum += s;
  return sum / scores.length;
}

function scoresDiverge(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && Math.abs(a - b) >= SCORE_DIVERGE_THRESHOLD;
}

function seatAggregateScore(sv: EffectiveSeatView): number {
  if (sv.hasVeto || sv.stance === 'oppose') return -1;
  // 与 orchestrator.ts 的 dutyOf(seat).veto 定义一致：否决专席投出的 support 仅表示未触碰红线，不计入支持分
  if (sv.stance === 'support') return dutyOf(sv.utterance.seat).veto ? 0 : 1;
  return 0;
}

function aggregatePolarity(polarities: readonly Polarity[]): Polarity | null {
  return scoreToPolarity(meanScore(polarities.map(polarityToScore)));
}

interface EffectiveSeatView {
  utterance: SeatUtterance<SeatId>;
  stance: Stance;
  hasVeto: boolean;
  claim: string;
  evidence: string[];
  flipCondition: string;
}

function resolveEffectiveSeats(
  utterances: readonly SeatUtterance<SeatId>[],
  rebuttals: readonly SeatRebuttalRecord<SeatId>[] = [],
): EffectiveSeatView[] {
  const passed = utterances.filter((u) => u.gate.passed);
  const pool = passed.length ? passed : utterances;
  const latestBySeat = new Map<SeatId, SeatUtterance<SeatId>>();
  for (const u of pool) latestBySeat.set(u.seat, u);

  const latestRebuttalBySeat = new Map<SeatId, SeatRebuttalRecord<SeatId>>();
  for (const r of rebuttals) latestRebuttalBySeat.set(r.seatId, r);

  return [...latestBySeat.values()].map((u) => {
    const reb = latestRebuttalBySeat.get(u.seat);
    if (!reb) {
      return {
        utterance: u,
        stance: u.stance,
        hasVeto: Boolean(u.veto),
        claim: u.claim,
        evidence: u.evidence,
        flipCondition: u.flipCondition,
      };
    }
    return {
      utterance: u,
      stance: reb.finalStance,
      hasVeto: reb.finalVeto,
      claim: reb.claim,
      evidence: reb.evidence,
      flipCondition: reb.flipCondition,
    };
  });
}

function charBigrams(s: string): Set<string> {
  const clean = s.toLowerCase().replace(/[\p{P}\s]+/gu, '');
  const chars = [...clean];
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
  return out;
}

function assignSeatsToSubQuestions(
  seats: readonly EffectiveSeatView[],
  subQuestions: readonly string[],
): Map<number, EffectiveSeatView[]> {
  const buckets = new Map<number, EffectiveSeatView[]>();
  for (let i = 0; i < subQuestions.length; i++) buckets.set(i, []);
  const qGrams = subQuestions.map(charBigrams);

  seats.forEach((sv, idx) => {
    const text = `${sv.claim} ${sv.evidence.join(' ')} ${sv.flipCondition}`;
    const sGrams = charBigrams(text);
    let bestIdx = idx % subQuestions.length;
    let bestScore = -1;
    for (let qi = 0; qi < qGrams.length; qi++) {
      let overlap = 0;
      for (const g of qGrams[qi]) if (sGrams.has(g)) overlap++;
      if (overlap > bestScore) {
        bestScore = overlap;
        bestIdx = qi;
      }
    }
    buckets.get(bestIdx)!.push(sv);
  });
  return buckets;
}

const DEFAULT_GROUPS: ReadonlyArray<{ id: string; label: string; seats: readonly string[] }> = [
  { id: 'dim-demand', label: '需求与定位', seats: ['ceo', 'steward'] },
  { id: 'dim-cash', label: '成本与现金', seats: ['cost_analyst', 'hrd'] },
  { id: 'dim-risk', label: '风险与红线', seats: ['cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'] },
  { id: 'dim-external', label: '外部与人群视角', seats: [] },
];

export function buildDecisionMap(input: BuildDecisionMapInput): DecisionMap {
  const locale = input.locale ?? 'zh-CN';
  const edition = input.edition ?? 'executive';
  const seatViews = resolveEffectiveSeats(input.utterances, input.rebuttals);
  const humanOpinions = input.humanOpinions ?? [];
  const subQuestions = (input.subQuestions ?? []).map((q) => q.trim()).filter(Boolean);

  // 计算三方均分极性得分（区间 [-1, +1]）：AI 席位、模拟人群、团队真人盲投
  const aiPolarities = seatViews.map((sv) => stanceToPolarity(sv.stance, sv.hasVeto));
  const aiSeatScores = seatViews.map(seatAggregateScore);
  const hasVeto = seatViews.some((sv) => sv.hasVeto);
  const aiScore: number | null = seatViews.length === 0
    ? null
    : (hasVeto ? -1 : meanScore(aiSeatScores));
  const aiPolarity: Polarity = scoreToPolarity(aiScore) ?? 'neutral';
  const aiHasSplit = aiSeatScores.some((s) => s > 0) && aiSeatScores.some((s) => s < 0);

  const audPol = audiencePolarity(input.audience);
  const audScore = audPol === null ? null : polarityToScore(audPol);

  const humanScores = humanOpinions.map((h) => polarityToScore(humanStanceToPolarity(h.stance)));
  const humanScore = meanScore(humanScores);
  const humanPol = scoreToPolarity(humanScore);

  const aiHumanDivergent = scoresDiverge(aiScore, humanScore);
  const audHumanDivergent = scoresDiverge(audScore, humanScore);
  const aiAudDivergent = scoresDiverge(aiScore, audScore);

  const classifyClaim = (sv: EffectiveSeatView): DecisionMapAlignment => {
    const p = stanceToPolarity(sv.stance, sv.hasVeto);
    if (isOpposite(humanPol, p)) return 'human_ai_divergent';
    if (isOpposite(p, aiPolarity) || isOpposite(p, audPol)) return 'split';
    if (sv.hasVeto && aiPolarities.includes('positive')) return 'split';
    return 'consensus';
  };

  const classifyDimension = (claims: readonly DecisionMapNode[]): DecisionMapAlignment => {
    if (claims.some((c) => c.alignment === 'human_ai_divergent')) return 'human_ai_divergent';
    const pols = claims
      .filter((c) => c.stance)
      .map((c) => stanceToPolarity(c.stance!));
    if (pols.includes('positive') && pols.includes('negative')) return 'split';
    if (claims.some((c) => c.alignment === 'split')) return 'split';
    const dimPol = aggregatePolarity(pols);
    if (isOpposite(humanPol, dimPol)) return 'human_ai_divergent';
    if (isOpposite(audPol, dimPol)) return 'split';
    return 'consensus';
  };

  const makeClaimNode = (sv: EffectiveSeatView, idx: number): DecisionMapNode => {
    const name = seatDisplayName(sv.utterance.seat, locale, edition, input.seats);
    const claimId = `claim-${sv.utterance.seat.replace(/[^a-z0-9_-]/gi, '_')}-${idx}`;
    const children: DecisionMapNode[] = [];
    sv.evidence.slice(0, 2).forEach((ev, ei) => {
      children.push({
        id: `${claimId}-ev-${ei}`,
        kind: 'evidence',
        label: truncate(ev, 64),
        seatId: sv.utterance.seat,
        utteranceIds: [sv.utterance.id],
        children: [],
      });
    });
    if (sv.flipCondition.trim()) {
      children.push({
        id: `${claimId}-flip`,
        kind: 'flip_condition',
        label: `改判条件：${truncate(sv.flipCondition, 56)}`,
        seatId: sv.utterance.seat,
        utteranceIds: [sv.utterance.id],
        children: [],
      });
    }
    return {
      id: claimId,
      kind: 'claim',
      label: `${name}：${truncate(sv.claim, 64)}`,
      seatId: sv.utterance.seat,
      stance: sv.stance,
      alignment: classifyClaim(sv),
      utteranceIds: [sv.utterance.id],
      children,
    };
  };

  const dimensionNodes: DecisionMapNode[] = [];
  if (subQuestions.length > 0) {
    const assigned = assignSeatsToSubQuestions(seatViews, subQuestions);
    subQuestions.forEach((q, qi) => {
      const members = assigned.get(qi) ?? [];
      const claimNodes = members.map((sv, idx) => makeClaimNode(sv, idx));
      dimensionNodes.push({
        id: `dim-sq-${qi + 1}`,
        kind: 'dimension',
        label: truncate(q, 56),
        alignment: classifyDimension(claimNodes),
        utteranceIds: [...new Set(claimNodes.flatMap((c) => c.utteranceIds))],
        children: claimNodes,
      });
    });
  } else {
    for (const grp of DEFAULT_GROUPS) {
      const members = grp.id === 'dim-external'
        ? seatViews.filter((sv) => isGuestSeat(sv.utterance.seat))
        : seatViews.filter((sv) => grp.seats.includes(sv.utterance.seat));
      const claimNodes = members.map((sv, idx) => makeClaimNode(sv, idx));
      if (claimNodes.length === 0 && grp.id !== 'dim-external') continue;
      if (claimNodes.length === 0 && grp.id === 'dim-external' && !input.audience && humanOpinions.length === 0) continue;
      dimensionNodes.push({
        id: grp.id,
        kind: 'dimension',
        label: grp.label,
        alignment: classifyDimension(claimNodes),
        utteranceIds: [...new Set(claimNodes.flatMap((c) => c.utteranceIds))],
        children: claimNodes,
      });
    }
  }

  // 挂入模拟人群节点
  let audienceNode: DecisionMapNode | null = null;
  if (input.audience && input.audience.sampleSize > 0) {
    const lowPct = Math.round(input.audience.willingness.lower * 100);
    const highPct = Math.round(input.audience.willingness.upper * 100);
    const blocker = input.audience.topTrustBlockers[0];
    let audAlign: DecisionMapAlignment = 'consensus';
    if (audHumanDivergent) audAlign = 'human_ai_divergent';
    else if (aiAudDivergent) audAlign = 'split';
    else if (audPol === 'neutral' && aiHasSplit) audAlign = 'split';
    audienceNode = {
      id: 'audience-panel',
      kind: 'audience',
      label: `模拟人群(N=${input.audience.sampleSize})：意愿 ${lowPct}%–${highPct}%${blocker ? `｜顾虑：${truncate(blocker, 20)}` : ''}`,
      alignment: audAlign,
      utteranceIds: [],
      children: [],
    };
  }

  // 挂入团队真人盲投节点
  const humanNodes: DecisionMapNode[] = humanOpinions.map((h, idx) => {
    const hScore = polarityToScore(humanStanceToPolarity(h.stance));
    let align: DecisionMapAlignment = 'consensus';
    if (aiHumanDivergent || audHumanDivergent) {
      align = 'human_ai_divergent';
    } else if (aiHasSplit || (humanOpinions.length > 1 && scoresDiverge(hScore, humanScore))) {
      align = 'split';
    }
    const roleSuffix = h.roleTitle ? `（${h.roleTitle}）` : '';
    const children: DecisionMapNode[] = h.flipCondition?.trim()
      ? [{
        id: `human-${idx + 1}-flip`,
        kind: 'flip_condition',
        label: `改判条件：${truncate(h.flipCondition, 56)}`,
        utteranceIds: [],
        children: [],
      }]
      : [];
    return {
      id: `human-${idx + 1}`,
      kind: 'human_opinion',
      label: `真人盲投·${h.authorName}${roleSuffix}：${truncate(h.claim, 56)}`,
      stance: humanStanceToStance(h.stance),
      alignment: align,
      utteranceIds: [],
      children,
    };
  });

  // 把 audience 与 human_opinion 挂到外部维度（存在时）或直接挂入根节点下的对应维度
  const externalDim = dimensionNodes.find((d) => d.id === 'dim-external');
  if (externalDim) {
    if (audienceNode) externalDim.children.push(audienceNode);
    for (const hn of humanNodes) externalDim.children.push(hn);
    externalDim.alignment = classifyExternalDim(externalDim.children);
  } else {
    if (audienceNode) dimensionNodes.push(audienceNode);
    for (const hn of humanNodes) dimensionNodes.push(hn);
  }

  let rootAlignment: DecisionMapAlignment = 'consensus';
  if (
    aiHumanDivergent
    || audHumanDivergent
    || humanNodes.some((n) => n.alignment === 'human_ai_divergent')
  ) {
    rootAlignment = 'human_ai_divergent';
  } else if (aiHasSplit || aiAudDivergent || dimensionNodes.some((d) => d.alignment === 'split')) {
    rootAlignment = 'split';
  }

  const root: DecisionMapNode = {
    id: 'problem',
    kind: 'problem',
    label: truncate(input.idea || '核心议题', 64),
    alignment: rootAlignment,
    utteranceIds: [...new Set(seatViews.map((sv) => sv.utterance.id))],
    children: dimensionNodes,
  };

  // 汇总统计（遍历决策节点：dimension / claim / audience / human_opinion）
  let consensusCount = 0;
  let splitCount = 0;
  let humanAiDivergentCount = 0;
  const divergentLabels: string[] = [];
  const splitLabels: string[] = [];

  const visit = (node: DecisionMapNode) => {
    if (node.kind === 'claim' || node.kind === 'audience' || node.kind === 'human_opinion') {
      if (node.alignment === 'human_ai_divergent') {
        humanAiDivergentCount++;
        divergentLabels.push(node.label);
      } else if (node.alignment === 'split') {
        splitCount++;
        splitLabels.push(node.label);
      } else if (node.alignment === 'consensus') {
        consensusCount++;
      }
    }
    for (const ch of node.children) visit(ch);
  };
  visit(root);

  const topDivergence = divergentLabels.length > 0
    ? `人机分歧高亮：${truncate(divergentLabels[0], 60)}`
    : splitLabels.length > 0
      ? `核心分歧点：${truncate(splitLabels[0], 60)}`
      : '各方核心判断基本一致，暂无显著分歧';

  const map: DecisionMap = {
    root,
    summary: {
      consensusCount,
      splitCount,
      humanAiDivergentCount,
      topDivergence,
    },
    mermaid: '',
  };
  map.mermaid = renderDecisionMapMermaid(map);
  return map;
}

function classifyExternalDim(children: readonly DecisionMapNode[]): DecisionMapAlignment {
  if (children.some((c) => c.alignment === 'human_ai_divergent')) return 'human_ai_divergent';
  if (children.some((c) => c.alignment === 'split')) return 'split';
  return 'consensus';
}

function mermaidSafeId(raw: string, seen: Set<string>): string {
  const base = raw.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, 'n_$1') || 'node';
  let id = base;
  for (let n = 2; seen.has(id); n++) id = `${base}_${n}`;
  seen.add(id);
  return id;
}

function mermaidSafeLabel(raw: string): string {
  return truncate(
    raw
      .replace(/["'`]/g, '')
      .replace(/[\[\](){}<>]/g, ' ')
      .replace(/\|/g, '｜')
      .replace(/\r?\n/g, ' '),
    42,
  );
}

/** 将 DecisionMap 确定性渲染为转义安全的 Mermaid flowchart TD（含三方一致性样式类）。 */
export function renderDecisionMapMermaid(map: DecisionMap): string {
  const lines: string[] = ['flowchart TD'];
  const seen = new Set<string>();
  const classLines: string[] = [];

  const emitNode = (node: DecisionMapNode, parentId?: string) => {
    const mid = mermaidSafeId(node.id, seen);
    const label = mermaidSafeLabel(node.label);
    lines.push(`  ${mid}["${label}"]`);
    if (node.alignment) {
      classLines.push(`  class ${mid} ${node.alignment}`);
    }
    if (parentId) {
      lines.push(`  ${parentId} --> ${mid}`);
    }
    // Mermaid 主图保留核心层级（problem → dimension → claim / audience / human_opinion，避免叶子过多膨胀）
    for (const ch of node.children) {
      if (ch.kind === 'evidence' || ch.kind === 'flip_condition') continue;
      emitNode(ch, mid);
    }
  };

  emitNode(map.root);
  lines.push('  classDef consensus fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20');
  lines.push('  classDef split fill:#fff8e1,stroke:#f57f17,color:#e65100');
  lines.push('  classDef human_ai_divergent fill:#ffebee,stroke:#c62828,color:#b71c1c,stroke-width:2px');
  lines.push(...classLines);
  return lines.join('\n');
}
