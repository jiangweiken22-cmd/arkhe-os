import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type {
  AudiencePanelSummary,
  DecisionMapNode,
  HumanOpinion,
  SeatId,
  SeatRebuttalRecord,
  SeatUtterance,
  ServerEvent,
} from '@arkhe/shared-contracts';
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

const e2eDir = fileURLToPath(new URL('../../../fixtures/recordings/', import.meta.url));

function loadRealRecording(name: 'real-01' | 'fault-01'): { idea: string; utterances: SeatUtterance<SeatId>[] } {
  const grill = JSON.parse(readFileSync(`${e2eDir}${name}.grill.json`, 'utf8')) as { idea: string };
  const events = readFileSync(`${e2eDir}${name}.events.ndjson`, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as ServerEvent<SeatId> & { id?: number });
  const utterances = events
    .filter((ev): ev is Extract<ServerEvent<SeatId>, { type: 'seat.done' }> => ev.type === 'seat.done')
    .map((ev) => ev.utterance);
  return { idea: grill.idea, utterances };
}

function makeAudience(lower: number, upper: number, blocker = '真实复购稳定性'): AudiencePanelSummary {
  return {
    ...positiveAudience,
    willingness: { lower, upper, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
    topTrustBlockers: [blocker],
  };
}

function findNode(root: DecisionMapNode, pred: (n: DecisionMapNode) => boolean): DecisionMapNode | undefined {
  if (pred(root)) return root;
  for (const ch of root.children) {
    const hit = findNode(ch, pred);
    if (hit) return hit;
  }
  return undefined;
}

function collectNodes(root: DecisionMapNode, pred: (n: DecisionMapNode) => boolean): DecisionMapNode[] {
  const out: DecisionMapNode[] = [];
  const walk = (n: DecisionMapNode) => {
    if (pred(n)) out.push(n);
    for (const ch of n.children) walk(ch);
  };
  walk(root);
  return out;
}

test('buildDecisionMap：real-01 与 fault-01 双录制 × 8 种三方组合矩阵一致且无漏标/回退', () => {
  const coldAudience = makeAudience(0.05, 0.1, '价格偏贵');
  const neutralAudience = makeAudience(0.12, 0.24, '高峰期工位紧张');
  const hotAudience = makeAudience(0.2, 0.4, '座位噪音控制');

  const humanSupport: HumanOpinion = {
    id: 'h-sup',
    authorName: '林舟',
    roleTitle: '店长',
    stance: 'support',
    claim: '熟客已经连续两个月按次付费，直接推月卡就能放量',
    createdAt: 1001,
  };
  const humanOppose: HumanOpinion = {
    id: 'h-opp',
    authorName: '周宁',
    roleTitle: '财务',
    stance: 'oppose',
    claim: '白天工位翻台低且拉低晚间学习氛围，建议放弃',
    createdAt: 1002,
  };
  const humanConditional: HumanOpinion = {
    id: 'h-cond',
    authorName: '陈默',
    roleTitle: '运营',
    stance: 'conditional',
    claim: '先锁 10 位预付费种子客户并做好隔音分区再开放月卡',
    createdAt: 1003,
  };

  type MatrixRow = {
    scenario: string;
    rootAlignment: string | undefined;
    audienceAlignment: string | undefined;
    humanAlignment: string | undefined;
    humanAiDivergentCount: number;
    splitCount: number;
    consensusCount: number;
  };

  const resultsByRecording: Record<'real-01' | 'fault-01', MatrixRow[]> = {
    'real-01': [],
    'fault-01': [],
  };

  for (const name of ['real-01', 'fault-01'] as const) {
    const { idea, utterances } = loadRealRecording(name);
    const passed = utterances.filter((u) => u.gate.passed);
    assert.equal(passed.length, 8, `${name} 应含 8 条门禁通过的席位发言`);
    assert.equal(
      passed.filter((u) => u.stance === 'conditional').length,
      7,
      `${name} 应含 7 个 conditional 席位`,
    );
    assert.equal(
      passed.filter((u) => u.stance === 'support' && u.seat === 'intl_trade_legal').length,
      1,
      `${name} 唯一 support 应来自否决专席 intl_trade_legal`,
    );

    const record = (scenario: string, map: ReturnType<typeof buildDecisionMap>) => {
      const audNode = findNode(map.root, (n) => n.kind === 'audience');
      const humNode = findNode(map.root, (n) => n.kind === 'human_opinion');
      resultsByRecording[name].push({
        scenario,
        rootAlignment: map.root.alignment,
        audienceAlignment: audNode?.alignment,
        humanAlignment: humNode?.alignment,
        humanAiDivergentCount: map.summary.humanAiDivergentCount,
        splitCount: map.summary.splitCount,
        consensusCount: map.summary.consensusCount,
      });
      return { audNode, humNode };
    };

    // 1. 只有 AI -> 显示一致（无分歧节点）
    const m1 = buildDecisionMap({ idea, utterances });
    record('1-ai-only', m1);
    assert.equal(m1.root.alignment, 'consensus', `${name} #1 只有 AI 应一致`);
    assert.equal(m1.summary.humanAiDivergentCount, 0, `${name} #1 无分歧`);
    assert.equal(m1.summary.splitCount, 0, `${name} #1 无分裂`);
    assert.equal(m1.summary.consensusCount, 8, `${name} #1 8 个席位均一致`);
    for (const c of collectNodes(m1.root, (n) => n.kind === 'claim')) {
      assert.equal(c.alignment, 'consensus', `${name} #1 单条发言 ${c.seatId} 应为一致`);
    }

    // 2. AI + 队友支持 -> 标分歧（补上现行代码漏标）
    const m2 = buildDecisionMap({ idea, utterances, humanOpinions: [humanSupport] });
    const r2 = record('2-ai+human-support', m2);
    assert.equal(m2.root.alignment, 'human_ai_divergent', `${name} #2 AI+队友支持 应标分歧`);
    assert.equal(r2.humNode?.alignment, 'human_ai_divergent', `${name} #2 队友节点应标人机分歧`);
    assert.equal(m2.summary.humanAiDivergentCount, 1, `${name} #2 分歧计数应为 1`);
    assert.equal(m2.summary.splitCount, 0, `${name} #2 单条发言着色保持不变`);
    assert.match(m2.summary.topDivergence, /人机分歧/);

    // 3. AI + 队友反对 -> 标分歧（不回退）
    const m3 = buildDecisionMap({ idea, utterances, humanOpinions: [humanOppose] });
    const r3 = record('3-ai+human-oppose', m3);
    assert.equal(m3.root.alignment, 'human_ai_divergent', `${name} #3 AI+队友反对 应标分歧`);
    assert.equal(r3.humNode?.alignment, 'human_ai_divergent', `${name} #3 队友节点应标人机分歧`);
    assert.ok(m3.summary.humanAiDivergentCount >= 1, `${name} #3 分歧计数 >= 1`);
    // 单条发言层着色保持现有行为：intl_trade_legal 的 support 与队友 oppose 相反
    const intl3 = findNode(m3.root, (n) => n.kind === 'claim' && n.seatId === 'intl_trade_legal');
    assert.equal(intl3?.alignment, 'human_ai_divergent', `${name} #3 单条发言层着色保持不变`);
    assert.match(m3.summary.topDivergence, /人机分歧/);

    // 4. AI + 队友有条件 -> 显示一致
    const m4 = buildDecisionMap({ idea, utterances, humanOpinions: [humanConditional] });
    const r4 = record('4-ai+human-conditional', m4);
    assert.equal(m4.root.alignment, 'consensus', `${name} #4 AI+队友有条件 应一致`);
    assert.equal(r4.humNode?.alignment, 'consensus', `${name} #4 队友节点应一致`);
    assert.equal(m4.summary.humanAiDivergentCount, 0);
    assert.equal(m4.summary.splitCount, 0);
    assert.equal(m4.summary.consensusCount, 9);

    // 5. AI + 人群偏冷（上界 10%） -> 标分歧（不回退）
    const m5 = buildDecisionMap({ idea, utterances, audience: coldAudience });
    const r5 = record('5-ai+audience-cold', m5);
    assert.equal(m5.root.alignment, 'split', `${name} #5 AI+人群偏冷 应标分歧`);
    assert.equal(r5.audNode?.alignment, 'split', `${name} #5 人群节点应标分歧`);
    assert.equal(m5.summary.humanAiDivergentCount, 0);
    assert.ok(m5.summary.splitCount >= 1);
    assert.match(m5.summary.topDivergence, /核心分歧点/);

    // 6. AI + 人群偏热（上界 40%） -> 标分歧（补上现行代码漏标）
    const m6 = buildDecisionMap({ idea, utterances, audience: hotAudience });
    const r6 = record('6-ai+audience-hot', m6);
    assert.equal(m6.root.alignment, 'split', `${name} #6 AI+人群偏热 应标分歧`);
    assert.equal(r6.audNode?.alignment, 'split', `${name} #6 人群节点应标分歧`);
    assert.equal(m6.summary.humanAiDivergentCount, 0);
    assert.equal(m6.summary.splitCount, 1);
    assert.match(m6.summary.topDivergence, /核心分歧点/);

    // 7. AI + 人群居中（上界 24%） -> 显示一致
    const m7 = buildDecisionMap({ idea, utterances, audience: neutralAudience });
    const r7 = record('7-ai+audience-neutral', m7);
    assert.equal(m7.root.alignment, 'consensus', `${name} #7 AI+人群居中 应一致`);
    assert.equal(r7.audNode?.alignment, 'consensus', `${name} #7 人群节点应一致`);
    assert.equal(m7.summary.humanAiDivergentCount, 0);
    assert.equal(m7.summary.splitCount, 0);
    assert.equal(m7.summary.consensusCount, 9);

    // 8. AI + 人群偏冷 + 队友支持 -> 三方两两分歧（AI=0、人群=-1、队友=+1）
    const m8 = buildDecisionMap({ idea, utterances, audience: coldAudience, humanOpinions: [humanSupport] });
    const r8 = record('8-ai+audience-cold+human-support', m8);
    assert.equal(m8.root.alignment, 'human_ai_divergent', `${name} #8 三方两两分歧根节点应高亮分歧`);
    assert.equal(r8.audNode?.alignment, 'human_ai_divergent', `${name} #8 人群节点与队友/AI 存在分歧`);
    assert.equal(r8.humNode?.alignment, 'human_ai_divergent', `${name} #8 队友节点与 AI/人群存在分歧`);
    assert.ok(m8.summary.humanAiDivergentCount >= 2, `${name} #8 至少人群与队友两个外方节点标分歧`);
    assert.ok(m8.summary.splitCount >= 1, `${name} #8 单条发言层 intl_trade_legal 与偏冷人群分裂保持不变`);
    assert.match(m8.summary.topDivergence, /人机分歧/);
  }

  assert.deepEqual(
    resultsByRecording['real-01'],
    resultsByRecording['fault-01'],
    'real-01 与 fault-01 在 8 种场景下的汇总与分歧判定结果应完全一致',
  );
});

test('buildDecisionMap：否决专席 oppose/veto 正常记 -1 且多队友均分按差值 >= 1 判定', () => {
  // 否决专席 cpa 投 oppose（-1），其余 1 席 ceo 投 conditional（0）-> AI 均分 -0.5
  const utterances = [
    mkUtterance('ceo', 'conditional', '需先跑通两周留存验证', 1),
    mkUtterance('cpa', 'oppose', '税务开票主体存在明确违规风险', 2),
  ];
  const mWithSupport = buildDecisionMap({
    idea: '跨境代理测试',
    utterances,
    humanOpinions: [{ id: 'h1', authorName: '王总', stance: 'support', claim: '立刻上线', createdAt: 10 }],
  });
  // |-0.5 - (+1)| = 1.5 >= 1 -> 分歧
  assert.equal(mWithSupport.root.alignment, 'human_ai_divergent');

  const mWithConditional = buildDecisionMap({
    idea: '跨境代理测试',
    utterances,
    humanOpinions: [{ id: 'h2', authorName: '赵经理', stance: 'conditional', claim: '先补齐资质再试', createdAt: 11 }],
  });
  // |-0.5 - 0| = 0.5 < 1 -> 队友节点不触发三方分歧
  const hum2 = findNode(mWithConditional.root, (n) => n.kind === 'human_opinion');
  assert.equal(hum2?.alignment, 'consensus');

  // 否决专席触发 veto 时 AI 整体按 -1 计，与有条件队友（0）差值 = 1 >= 1 标分歧
  const vetoUtterances = [
    mkUtterance('ceo', 'support', '市场空间可观', 1),
    mkUtterance('legal_ip', 'oppose', '核心专利侵权红线', 2, {
      veto: { ruleIds: ['IP-01'], reason: '专利侵权红线' },
    }),
  ];
  const mVeto = buildDecisionMap({
    idea: '专利红线测试',
    utterances: vetoUtterances,
    humanOpinions: [{ id: 'h3', authorName: '陈产品', stance: 'conditional', claim: '先灰度观察', createdAt: 12 }],
  });
  const hum3 = findNode(mVeto.root, (n) => n.kind === 'human_opinion');
  assert.equal(hum3?.alignment, 'human_ai_divergent');
  assert.equal(mVeto.root.alignment, 'human_ai_divergent');
});
