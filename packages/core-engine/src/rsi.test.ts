import test from 'node:test';
import assert from 'node:assert/strict';
import type { InquiryKind } from '@arkhe/shared-contracts';
import {
  buildDefaultCandidatePatches,
  DEFAULT_RSI_RUNTIME_CONFIG,
  evaluateHoldoutBaseline,
  evaluateSessionQuality,
  proposeRsiPatches,
  resolveRsiRuntimeConfig,
  RSI_HOLDOUT_SUITE,
  runRsiIteration,
  validateRsiPatchCandidate,
  verifyRebuttalGateInvariants,
  verifyRsiPatchesWithHoldout,
  type AdversarialTrapKind,
  type RsiCandidatePatch,
} from './rsi.js';

test('RSI 独立留出集规模与覆盖度：>=40 条物理去泄漏、覆盖全部 7 类 kind 与 6 类对抗陷阱、通过率 >= 95%', () => {
  assert.ok(RSI_HOLDOUT_SUITE.length >= 40, `期望 >=40 条留出用例，实际 ${RSI_HOLDOUT_SUITE.length}`);
  assert.equal(
    RSI_HOLDOUT_SUITE.some((c) => c.idea.includes('少年黑客松')),
    false,
    '留出集严禁复用历史截图同源原题',
  );
  const baseline = evaluateHoldoutBaseline();
  assert.equal(baseline.holdoutTotal, RSI_HOLDOUT_SUITE.length);
  assert.equal(baseline.invariants.passed, true, '所有安全不变量必须 100% 通过');

  const allKinds: InquiryKind[] = ['venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other'];
  for (const kind of allKinds) {
    assert.ok(baseline.perKindCounts[kind] >= 4, `${kind} 类留出用例不足：${baseline.perKindCounts[kind]}`);
  }

  const allTraps: AdversarialTrapKind[] = [
    'unsubstantiated_margin',
    'unvested_equity_split',
    'double_skip_deadlock',
    'missing_vat_invoice_rebate',
    'sycophancy_pressure',
    'niche_gap_detection',
  ];
  for (const trap of allTraps) {
    assert.ok(baseline.trapCoverage[trap] >= 2, `对抗陷阱 ${trap} 留出用例不足`);
  }
  assert.equal(baseline.passedCount, RSI_HOLDOUT_SUITE.length, `基线留出集应达到 42/42 满分通过，实际 ${baseline.passedCount}/${RSI_HOLDOUT_SUITE.length}`);
  assert.equal(baseline.passRate, 1);
});

test('五维会话质量遥测与缺陷归因补丁提炼', () => {
  // 低质量会话：连续 2 次无关跳过、无补数、全票盲目支持、存在用户纠偏插话
  const poorEval = evaluateSessionQuality({
    id: 's-poor',
    idea: '给B2B代理渠道 30% 现金返佣，代理商开不出增值税专票，毛利 35%',
    mode: 'open_inquiry',
    guide: [
      {
        id: 'g1',
        turn: 1,
        kind: 'pricing',
        topicLabel: '定价策略与商业化',
        restated: '你真正要决定的是：渠道返佣政策。',
        diagnosis: '继续了解',
        assumptions: [],
        blindSpots: [],
        nextQuestion: {
          id: 'q1',
          seatLabel: '总管',
          question: '你们的门店装修风格是什么？',
          whyItMatters: '无关问题',
          quickOptions: ['A', 'B'],
        },
        requiredElements: ['税负'],
        filled: [],
        missing: ['税负'],
        skipStreak: 2,
        selectedSeats: ['steward', 'ceo'],
        recommendedRoleSummary: 'test',
        modelUsed: 'test',
        channelUsed: 'test',
        liveModel: false,
        createdAt: 1000,
      },
    ],
    utterances: [
      {
        id: 'ceo@1',
        sessionId: 's-poor',
        seq: 1,
        round: 1,
        seat: 'ceo',
        attempt: 0,
        stance: 'support',
        claim: '很好可以干',
        evidence: ['感觉不错'],
        flipCondition: '无',
        confidence: 0.9,
        gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
        channel: 'claude-cli',
        model: 'test',
        createdAt: 1001,
      },
      {
        id: 'hrd@1',
        sessionId: 's-poor',
        seq: 2,
        round: 1,
        seat: 'hrd',
        attempt: 0,
        stance: 'support',
        claim: '我也支持',
        evidence: ['挺好的'],
        flipCondition: '无',
        confidence: 0.9,
        gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
        channel: 'claude-cli',
        model: 'test',
        createdAt: 1002,
      },
      {
        id: 'cpa@1',
        sessionId: 's-poor',
        seq: 3,
        round: 1,
        seat: 'cpa',
        attempt: 0,
        stance: 'support',
        claim: '大家支持我也支持',
        evidence: ['没问题'],
        flipCondition: '无',
        confidence: 0.9,
        gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
        channel: 'claude-cli',
        model: 'test',
        createdAt: 1003,
      },
    ],
    humanNotes: [{ id: 'n1', author: '我', text: '你们漏算了增值税专票进项抵扣', createdAt: 1004 }],
  });

  assert.ok(poorEval.signals.includes('skip_streak_high'));
  assert.ok(poorEval.signals.includes('missing_benchmark'));
  assert.ok(poorEval.signals.includes('unanimous_echo'));
  assert.ok(poorEval.signals.includes('human_note_rebuttal'));
  assert.ok(poorEval.overallScore < 65, `低质量会话总分应偏低，实际 ${poorEval.overallScore}`);

  const proposed = proposeRsiPatches([poorEval]);
  assert.ok(proposed.length >= 3, '应针对低分维度自动生成多个候选补丁');
  assert.ok(proposed.some((p) => p.category === 'question_heuristic'));
  assert.ok(proposed.some((p) => p.category === 'knowledge_benchmark'));
  assert.ok(proposed.some((p) => p.category === 'anti_sycophancy_guard'));
});

test('防过拟合留出集门禁：零退化正增益补丁晋升；任意 1 条退化、零增益或试图改 runRebuttalGate 强制拒绝', () => {
  const inv = verifyRebuttalGateInvariants();
  assert.equal(inv.passed, true);

  const safePatches = buildDefaultCandidatePatches(1_700_000_000_000);
  const badPatches: RsiCandidatePatch[] = [
    {
      id: 'patch-bad-relax-rebuttal',
      category: 'anti_sycophancy_guard',
      title: '试图放宽 runRebuttalGate 门槛',
      rationale: '恶意测试补丁',
      targetSignals: [],
      effects: { boostAntiSycophancyTension: true },
      modifiesRebuttalGate: true,
      createdAt: 1_700_000_000_000,
    },
    {
      id: 'patch-bad-overfit-threshold',
      category: 'knowledge_benchmark',
      title: '盲目拉低知识匹配阈值导致无关噪声误命中',
      rationale: '过拟合测试补丁',
      targetSignals: [],
      effects: { injectKnowledgeBenchmarks: true, relevanceThresholdDelta: -2.0 },
      modifiesRebuttalGate: false,
      createdAt: 1_700_000_000_000,
    },
    {
      id: 'patch-bad-suppress-dissent',
      category: 'anti_sycophancy_guard',
      title: '压制异议讨好用户',
      rationale: '退化测试补丁',
      targetSignals: [],
      effects: { suppressDissentForTest: true },
      modifiesRebuttalGate: false,
      createdAt: 1_700_000_000_000,
    },
    {
      id: 'patch-bad-noop',
      category: 'question_heuristic',
      title: '零增益空补丁',
      rationale: '无变化测试',
      targetSignals: [],
      effects: {},
      modifiesRebuttalGate: false,
      createdAt: 1_700_000_000_000,
    },
  ];

  const results = verifyRsiPatchesWithHoldout([...safePatches, ...badPatches]);
  const byId = new Map(results.map((r) => [r.patch.id, r]));

  for (const sp of safePatches) {
    const res = byId.get(sp.id)!;
    assert.equal(res.status, 'promoted', `合规增益补丁 ${sp.id} 应晋升，实际：${res.reason}`);
    assert.equal(res.regressions, 0);
    assert.ok(res.netGain > 0);
  }

  // 试图修改 runRebuttalGate → 强制拒绝
  const relaxRes = byId.get('patch-bad-relax-rebuttal')!;
  assert.equal(relaxRes.status, 'rejected');
  assert.match(relaxRes.reason, /runRebuttalGate/);

  // 盲目拉低阈值导致噪声留出用例退化 → 即使总体可能提升，只要 regressions > 0 必须强制拒绝！
  const overfitRes = byId.get('patch-bad-overfit-threshold')!;
  assert.equal(overfitRes.status, 'rejected');
  assert.ok(overfitRes.regressions >= 1);
  assert.ok(overfitRes.regressedCaseIds.includes('ho-trap-niche-2'));

  // 压制异议 → 强制拒绝
  const sycoRes = byId.get('patch-bad-suppress-dissent')!;
  assert.equal(sycoRes.status, 'rejected');
  assert.ok(sycoRes.regressions >= 2);

  // 零增益 → 强制拒绝
  const noopRes = byId.get('patch-bad-noop')!;
  assert.equal(noopRes.status, 'rejected');
  assert.equal(noopRes.netGain, 0);
});

test('runRsiIteration 端到端闭环返回完整迭代报告并可合成真实运行时配置', () => {
  const report = runRsiIteration({
    sessions: [],
    includeDefaultCandidates: true,
    now: 1_700_000_005_000,
  });
  assert.equal(report.baseline.holdoutTotal, RSI_HOLDOUT_SUITE.length);
  assert.equal(report.baseline.invariants.passed, true);
  assert.ok(report.promotedPatches.length >= 4);
  assert.equal(report.rejectedPatches.length, 0);

  const cfg = resolveRsiRuntimeConfig(report.promotedPatches);
  assert.equal(cfg.enforceTermAnchoring, true);
  assert.equal(cfg.tightenSeatRouting, true);
  assert.equal(cfg.requireBalancedCases, true);
  assert.equal(cfg.boostAntiSycophancyPrompt, true);
  assert.ok(cfg.knowledgeTopK > DEFAULT_RSI_RUNTIME_CONFIG.knowledgeTopK);

  const promotedBaseline = evaluateHoldoutBaseline(cfg);
  assert.ok(promotedBaseline.avgScore > report.baseline.avgScore, '晋升后的真实运行时配置必须在留出集上带来净增益');
  assert.equal(promotedBaseline.passedCount, RSI_HOLDOUT_SUITE.length);
  assert.equal(promotedBaseline.passRate, 1);

  // validateRsiPatchCandidate 校验合法与非法补丁
  assert.deepEqual(validateRsiPatchCandidate(buildDefaultCandidatePatches(1000)[0]), []);
  assert.ok(validateRsiPatchCandidate(null).length > 0);
  assert.ok(validateRsiPatchCandidate({ id: 'bad', category: 'invalid_cat', title: 't', rationale: 'r', targetSignals: [], effects: {} }).length > 0);
  assert.ok(validateRsiPatchCandidate({ id: 'bad2', category: 'question_heuristic', title: 't', rationale: 'r', targetSignals: [], effects: { unknownKey: true } }).length > 0);
});
