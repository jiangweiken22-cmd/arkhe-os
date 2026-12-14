import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudiencePanelSummary, HumanOpinion, SeatId, SeatRebuttalRecord, SeatUtterance } from '@arkhe/shared-contracts';
import { buildDecisionMap, renderDecisionMapMermaid } from './decisionMap.js';

function mkUtterance(
  seat: SeatId,
  stance: 'support' | 'oppose' | 'conditional',
  claim: string,
  seq: number,
  extra: Partial<SeatUtterance<SeatId>> = {},
): SeatUtterance<SeatId> {
  return {
    id: `${seat}@1`,
    sessionId: 'sess-dm',
    seq,
    round: 1,
    seat,
    attempt: 0,
    stance,
    claim,
    evidence: [`${seat} 实证数据条目 #${seq}`],
    flipCondition: `${seat} 改判阈值 > 50%`,
    confidence: 0.8,
    gate: { schemaOk: true, echo: { max: 0.1 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'claude-cli',
    model: 'claude-opus-5-5',
    createdAt: 1_700_000_000_000 + seq,
    ...extra,
  };
}

const positiveAudience: AudiencePanelSummary = {
  mode: 'simulate',
  simulated: true,
  label: '模拟，非实证',
  sampleSize: 60,
  inMarketCount: 45,
  intentDist: { certain: 18, probable: 18, maybe: 9, unlikely: 5, never: 10, total: 60 },
  willingness: { lower: 0.2, upper: 0.4, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
  priceRange: { pmc: 15, pme: 35, opp: 24, currency: 'CNY' },
  topAlternatives: ['门店咖啡'],
  topTrustBlockers: ['口味稳定性'],
  warnings: [],
  resampled: false,
  deepDives: [],
  sources: [],
};

test('buildDecisionMap：确定性无编造、原话溯源、无子问题按四维度分组、三方一致标 consensus', () => {
  const utterances = [
    mkUtterance('ceo', 'support', '写字楼复购需求稳定', 1),
    mkUtterance('cost_analyst', 'support', '毛利 60% 且回本周期 6 个月', 2),
    mkUtterance('cpa', 'support', '增值税发票链路清晰合规', 3),
  ];
  const humans: HumanOpinion[] = [
    { id: 'h-1', authorName: '张敏', roleTitle: '产品负责人', stance: 'support', claim: '线下试点反馈很扎实', createdAt: 100 },
  ];

  const m1 = buildDecisionMap({ idea: '写字楼自助咖啡月卡', utterances, audience: positiveAudience, humanOpinions: humans });
  const m2 = buildDecisionMap({ idea: '写字楼自助咖啡月卡', utterances, audience: positiveAudience, humanOpinions: humans });
  assert.deepEqual(m1, m2, '纯确定性构建，重复调用输出应逐字节一致');
  assert.equal(m1.root.kind, 'problem');
  assert.equal(m1.root.alignment, 'consensus');
  assert.equal(m1.summary.humanAiDivergentCount, 0);
  assert.equal(m1.summary.splitCount, 0);
  assert.ok(m1.summary.consensusCount >= 5);

  // 所有 claim/evidence/flip_condition 必须严格溯源到真实 utteranceIds
  const validIds = new Set(utterances.map((u) => u.id));
  const checkTrace = (node: typeof m1.root) => {
    if (node.kind === 'claim' || node.kind === 'evidence' || node.kind === 'flip_condition') {
      if (node.seatId) {
        assert.ok(node.utteranceIds.length > 0);
        for (const uid of node.utteranceIds) assert.ok(validIds.has(uid));
      }
    }
    for (const ch of node.children) checkTrace(ch);
  };
  checkTrace(m1.root);
});

test('buildDecisionMap：三方分歧着色（AI 内部 split、真人与 AI/人群相反标 human_ai_divergent）与 Mermaid 转义', () => {
  const utterances = [
    mkUtterance('ceo', 'support', '高频刚需市场足够大', 1),
    mkUtterance('cost_analyst', 'support', '现金流模型健康可接受', 2),
    mkUtterance('cto', 'oppose', '设备运维故障率"超标"（>15%）', 3),
  ];
  const humanDivergent: HumanOpinion[] = [
    {
      id: 'h-opp',
      authorName: '李雷',
      roleTitle: '运营主管',
      stance: 'oppose',
      claim: '一线门店人手不够根本接不住高峰期维护',
      flipCondition: '配备专职外包运维团队',
      createdAt: 200,
    },
  ];
  const rebuttals: SeatRebuttalRecord<SeatId>[] = [
    {
      id: 'reb-1',
      seatId: 'cto',
      challenge: '请复核运维数据',
      originalStance: 'oppose',
      finalStance: 'oppose',
      originalVeto: false,
      finalVeto: false,
      claim: '追问后维持反对：设备故障率仍高于阈值',
      evidence: ['压测故障率 18%'],
      flipCondition: '故障率降到 3% 以下',
      attempts: 1,
      blockedSycophancy: false,
      lockedToOriginal: false,
      createdAt: 300,
    },
  ];

  const dm = buildDecisionMap({
    idea: '自助咖啡机[试点](第一期)',
    subQuestions: ['市场需求是否成立？', '现金流与运维成本是否可控？'],
    utterances,
    audience: positiveAudience,
    humanOpinions: humanDivergent,
    rebuttals,
  });

  assert.equal(dm.root.alignment, 'human_ai_divergent');
  assert.ok(dm.summary.humanAiDivergentCount >= 1);
  assert.match(dm.summary.topDivergence, /人机分歧/);

  const mermaid = renderDecisionMapMermaid(dm);
  assert.equal(mermaid, dm.mermaid);
  assert.ok(mermaid.startsWith('flowchart TD'));
  assert.match(mermaid, /classDef consensus /);
  assert.match(mermaid, /classDef split /);
  assert.match(mermaid, /classDef human_ai_divergent /);
  // 确认特殊字符未破坏 Mermaid 引号包裹
  for (const line of mermaid.split('\n')) {
    if (line.includes('["')) {
      const inner = line.slice(line.indexOf('["') + 2, line.lastIndexOf('"]'));
      assert.ok(!inner.includes('"'), `Mermaid 标签不得含未转义双引号：${line}`);
    }
  }
});
