import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditFiveHardGates,
  buildCuaGuidance,
  compileDualTrackExecutionPlan,
  compileWhiteboardToTaxPnL,
  detectEchoChamber,
  enforcePlainSpoken,
  evaluateProblemCharter,
  maskFounderProposal,
  scoreStrategicIdea,
  validateRsiCandidatePatch,
} from './index.js';

test('Blind proposal masking strips founder bias and assigns ANON-PROP ID', () => {
  const res = maskFounderProposal('老板非常看好并决定全员押注的 AI 硬件项目');
  assert.match(res.anonymousMaskId, /^ANON-PROP-[0-9A-F]{6}$/);
  assert.ok(!res.neutralizedProposal.includes('老板非常看好'));
});

test('Plain-spoken de-slop gateway strips corporate jargon cleanly across zh-CN, zh-TW, and en-US', () => {
  const res = enforcePlainSpoken('总而言之，我们要以私域为抓手赋能生态闭环，这是一把双刃剑');
  assert.ok(res.rewriteCount >= 4);
  assert.ok(!res.cleanedText.includes('赋能'));
  assert.ok(!res.cleanedText.includes('抓手'));
  assert.ok(!res.cleanedText.includes('生态闭环'));

  const resTw = enforcePlainSpoken('綜上所述，我們要賦能生態閉環，這是一把雙刃劍');
  assert.ok(resTw.rewriteCount >= 3);
  assert.ok(!resTw.cleanedText.includes('賦能'));

  const resEn = enforcePlainSpoken('We leverage a holistic paradigm shift to move the needle.');
  assert.ok(resEn.rewriteCount >= 3);
  assert.ok(!/leverage|holistic|paradigm shift/i.test(resEn.cleanedText));
});

test('Echo-chamber gate rejects >60% Jaccard similarity rubber-stamping', () => {
  const echo = detectEchoChamber([
    {
      seatId: 'ceo',
      hat: 'yellow',
      modelSignature: 'opus',
      plainVerdict: '这个方向毛利极高建议马上投入一百万启动全国推广',
      hardEvidence: ['doc1'],
      lethalFlaw: '前期冷启动需要渠道预热两周',
      flipThreshold: '转化率低于3%',
    },
    {
      seatId: 'cmo',
      hat: 'yellow',
      modelSignature: 'opus',
      plainVerdict: '这个方向毛利极高建议马上投入一百万启动全国推广',
      hardEvidence: ['doc2'],
      lethalFlaw: '前期冷启动需要渠道预热两周',
      flipThreshold: '转化率低于3%',
    },
  ]);
  assert.equal(echo.rejected, true);
  assert.ok(echo.maxSimilarity >= 0.6);
});

test('Stage 0 Heavyweight Grill Me blocks part-time boss owner variants and <85% clarity in all locales', () => {
  const emptyPrompt = { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } };
  const blocked = evaluateProblemCharter(
    'New SaaS',
    [
      { id: 'q1', layer: 1, weight: 50, prompt: emptyPrompt, answer: '因为真实客户已经催着付定金了，不做会丢掉核心阵地' },
      { id: 'q2', layer: 2, weight: 50, prompt: emptyPrompt, answer: '已核查进销项专票链条与边际推理成本上限' },
    ],
    150000,
    'founder (part-time)',
    'en-US'
  );
  assert.equal(blocked.unlocked, false);
  assert.ok(blocked.redlineAssumptions.every((s) => !/[\u4e00-\u9fff]/.test(s)));

  const blockedSpaced = evaluateProblemCharter(
    'New SaaS',
    [
      { id: 'q1', layer: 1, weight: 50, prompt: emptyPrompt, answer: '因为真实客户已经催着付定金了，不做会丢掉核心阵地' },
      { id: 'q2', layer: 2, weight: 50, prompt: emptyPrompt, answer: '已核查进销项专票链条与边际推理成本上限' },
    ],
    150000,
    '老板 兼管',
    'zh-CN'
  );
  assert.equal(blockedSpaced.unlocked, false);

  const unlocked = evaluateProblemCharter(
    'New SaaS',
    [
      { id: 'q1', layer: 1, weight: 50, prompt: emptyPrompt, answer: '因为真实客户已经催着付定金了，不做会丢掉核心阵地' },
      { id: 'q2', layer: 2, weight: 50, prompt: emptyPrompt, answer: '已核查进销项专票链条与边际推理成本上限' },
    ],
    150000,
    '李总监（全职脱产一号位）'
  );
  assert.equal(unlocked.unlocked, true);
  assert.ok(unlocked.clarityScore >= 85);
});

test('Multi-regime quant scorer enforces Verdict-Position 0% invariant on fallback HARD_VETO_GRAVEYARD & NaN inputs', () => {
  const baseFactors = {
    pmfPainScore: 86,
    asymmetricOddsRatio: 8.0,
    cashPaybackSafety: 72,
    antiCrushMoat: 78,
    orgBandwidthFit: 74,
    maxCashDrawdownPct: 8,
    hardProfessionalVeto: false,
  };
  const cashCow = scoreStrategicIdea(baseFactors, 'cashcow');
  const powerLaw = scoreStrategicIdea(baseFactors, 'powerlaw');
  assert.equal(cashCow.verdict, 'CALL_OPTION_MVP');
  assert.equal(powerLaw.verdict, 'CORE_CONVICTION');

  const maxConviction = scoreStrategicIdea(
    { ...baseFactors, pmfPainScore: 98, antiCrushMoat: 98, orgBandwidthFit: 96 },
    'powerlaw'
  );
  assert.equal(maxConviction.winProbability, 0.85);

  // Regression test for Final Review Committee counterexample (low composite score falling into fallback HARD_VETO_GRAVEYARD)
  const lowScoreGraveyard = scoreStrategicIdea(
    {
      pmfPainScore: 70,
      asymmetricOddsRatio: 5,
      cashPaybackSafety: 40,
      antiCrushMoat: 70,
      orgBandwidthFit: 70,
      maxCashDrawdownPct: 10,
      hardProfessionalVeto: false,
    },
    'cashcow',
    'en-US'
  );
  assert.equal(lowScoreGraveyard.verdict, 'HARD_VETO_GRAVEYARD');
  assert.equal(lowScoreGraveyard.quarterKellyPositionPct, 0);
  assert.ok(lowScoreGraveyard.vetoReasons.length >= 1);
  assert.ok(lowScoreGraveyard.vetoReasons.every((r) => !/[\u4e00-\u9fff]/.test(r)));

  // Watchlist limit-order also holds 0% active capital until triggered
  const watchOnly = scoreStrategicIdea(
    {
      pmfPainScore: 76,
      asymmetricOddsRatio: 4,
      cashPaybackSafety: 45,
      antiCrushMoat: 55,
      orgBandwidthFit: 55,
      maxCashDrawdownPct: 12,
      hardProfessionalVeto: false,
    },
    'cashcow'
  );
  assert.equal(watchOnly.verdict, 'LIMIT_ORDER_WATCH');
  assert.equal(watchOnly.quarterKellyPositionPct, 0);

  // NaN input safety guard
  const nanSafe = scoreStrategicIdea(
    {
      pmfPainScore: Number.NaN,
      asymmetricOddsRatio: Number.NaN,
      cashPaybackSafety: Number.NaN,
      antiCrushMoat: Number.NaN,
      orgBandwidthFit: Number.NaN,
      maxCashDrawdownPct: Number.NaN,
      hardProfessionalVeto: false,
    },
    'powerlaw'
  );
  assert.ok(Number.isFinite(nanSafe.compositeScore));
  assert.equal(nanSafe.verdict, 'HARD_VETO_GRAVEYARD');
  assert.equal(nanSafe.quarterKellyPositionPct, 0);
});

test('Whiteboard funnel detects M1 breakeven, guards NaN lag, and Hard Gates + WBS enforce full zh-CN / zh-TW / en-US parity', () => {
  const fastPnl = compileWhiteboardToTaxPnL(
    [{ id: 'n1', label: 'High-ticket B2B pre-sale', conversionPct: 20, unitPrice: 2000, unitVariableCost: 200 }],
    10000,
    5000,
    10,
    0,
    200000,
    500
  );
  assert.equal(fastPnl.breakevenMonth, 1);
  assert.equal(fastPnl.monthlyNetCashCurve.baseline.length, 12);

  const nanLagPnl = compileWhiteboardToTaxPnL(
    [{ id: 'n1', label: 'NaN lag test', conversionPct: 10, unitPrice: 500, unitVariableCost: 50 }],
    10000,
    2000,
    10,
    Number.NaN,
    100000,
    500
  );
  assert.ok(nanLagPnl.monthlyNetCashCurve.baseline.every((v) => Number.isFinite(v)));

  const sparkCuaEn = buildCuaGuidance('spark', 'en-US');
  assert.equal(sparkCuaEn.mode, 'spark_socratic_anti_ghostwriting');
  assert.ok(!/[\u4e00-\u9fff]/.test(sparkCuaEn.coachPrompt));

  const gatesCn = auditFiveHardGates({
    edition: 'executive',
    locale: 'zh-CN',
    hasMissingInputInvoices: true,
    crossBorderDataOrTrade: true,
    involvesMinorsDataWithoutConsent: false,
    unrealisticTwoWeekAiBuild: false,
  });
  const gatesTw = auditFiveHardGates({
    edition: 'executive',
    locale: 'zh-TW',
    hasMissingInputInvoices: true,
    crossBorderDataOrTrade: true,
    involvesMinorsDataWithoutConsent: false,
    unrealisticTwoWeekAiBuild: false,
  });
  const gatesEn = auditFiveHardGates({
    edition: 'executive',
    locale: 'en-US',
    hasMissingInputInvoices: true,
    crossBorderDataOrTrade: true,
    involvesMinorsDataWithoutConsent: false,
    unrealisticTwoWeekAiBuild: false,
  });

  assert.equal(gatesCn.find((g) => g.vetoDomain === 'cpa_tax')?.vetoTriggered, true);
  assert.notEqual(gatesCn[0].plainVerdict, gatesTw[0].plainVerdict);
  assert.notEqual(gatesCn[1].flipThreshold, gatesTw[1].flipThreshold);
  for (const g of gatesEn) {
    assert.ok(!/[\u4e00-\u9fff]/.test(g.plainVerdict), `CJK leaked in en-US plainVerdict: ${g.plainVerdict}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(g.lethalFlaw), `CJK leaked in en-US lethalFlaw: ${g.lethalFlaw}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(g.flipThreshold), `CJK leaked in en-US flipThreshold: ${g.flipThreshold}`);
  }

  const verdict = scoreStrategicIdea(
    {
      pmfPainScore: 86,
      asymmetricOddsRatio: 8,
      cashPaybackSafety: 76,
      antiCrushMoat: 80,
      orgBandwidthFit: 78,
      maxCashDrawdownPct: 8,
      hardProfessionalVeto: false,
    },
    'powerlaw',
    'en-US'
  );
  const planEn = compileDualTrackExecutionPlan('AI Builder Camp', verdict, 'executive', 'en-US');
  const planTw = compileDualTrackExecutionPlan('AI 實訓營', verdict, 'executive', 'zh-TW');
  assert.ok(planEn.some((p) => p.executorType === 'orca_local_agent'));
  assert.ok(planEn.some((p) => p.executorType === 'human_teammate'));
  for (const item of planEn) {
    assert.ok(!/[\u4e00-\u9fff]/.test(item.title), `CJK leaked in en-US WBS title: ${item.title}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(item.dodMetric), `CJK leaked in en-US WBS dodMetric: ${item.dodMetric}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(item.killGateThreshold), `CJK leaked in en-US WBS killGate: ${item.killGateThreshold}`);
  }
  assert.notEqual(planTw[0].dodMetric, compileDualTrackExecutionPlan('AI 实训营', verdict, 'executive', 'zh-CN')[0].dodMetric);

  const rsiEn = validateRsiCandidatePatch(
    {
      antiSycophancyScore: 92,
      plainSpokenScore: 95,
      baselineAntiSycophancy: 90,
      baselinePlainSpoken: 94,
      historicalBrierImprovement: 0.08,
    },
    'en-US'
  );
  assert.equal(rsiEn.approvedForMerge, true);
  assert.ok(!/[\u4e00-\u9fff]/.test(rsiEn.reason));
});
