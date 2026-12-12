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

test('Plain-spoken de-slop gateway strips corporate jargon cleanly', () => {
  const res = enforcePlainSpoken('总而言之，我们要以私域为抓手赋能生态闭环，这是一把双刃剑');
  assert.ok(res.rewriteCount >= 4);
  assert.ok(!res.cleanedText.includes('赋能'));
  assert.ok(!res.cleanedText.includes('抓手'));
  assert.ok(!res.cleanedText.includes('生态闭环'));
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

test('Stage 0 Heavyweight Grill Me blocks part-time boss owner and <85% clarity', () => {
  const blocked = evaluateProblemCharter(
    'New SaaS',
    [
      { id: 'q1', layer: 1, weight: 50, prompt: { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } }, answer: '因为真实客户已经催着付定金了，不做会丢掉核心阵地' },
      { id: 'q2', layer: 2, weight: 50, prompt: { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } }, answer: '已核查进销项专票链条与边际推理成本上限' },
    ],
    150000,
    '老板兼管'
  );
  assert.equal(blocked.unlocked, false);

  const unlocked = evaluateProblemCharter(
    'New SaaS',
    [
      { id: 'q1', layer: 1, weight: 50, prompt: { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } }, answer: '因为真实客户已经催着付定金了，不做会丢掉核心阵地' },
      { id: 'q2', layer: 2, weight: 50, prompt: { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } }, answer: '已核查进销项专票链条与边际推理成本上限' },
    ],
    150000,
    '李总监（全职脱产一号位）'
  );
  assert.equal(unlocked.unlocked, true);
  assert.ok(unlocked.clarityScore >= 85);
});

test('Multi-regime quant scorer flips verdict between Cash-Cow and Power-Law and enforces Hard Veto', () => {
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

  const vetoed = scoreStrategicIdea({ ...baseFactors, maxCashDrawdownPct: 32 }, 'powerlaw');
  assert.equal(vetoed.verdict, 'HARD_VETO_GRAVEYARD');
  assert.equal(vetoed.quarterKellyPositionPct, 0);
});

test('Whiteboard funnel compiles to post-tax P&L and Youth CUA enforces anti-ghostwriting', () => {
  const pnl = compileWhiteboardToTaxPnL(
    [
      { id: 'n1', label: '短视频触达转体验', conversionPct: 5, unitPrice: 99, unitVariableCost: 15 },
      { id: 'n2', label: '体验转年度正价', conversionPct: 18, unitPrice: 2980, unitVariableCost: 420 },
    ],
    120000,
    65000,
    12,
    30,
    600000
  );
  assert.equal(pnl.monthlyNetCashCurve.baseline.length, 12);

  const sparkCua = buildCuaGuidance('spark', 'zh-CN');
  assert.equal(sparkCua.mode, 'spark_socratic_anti_ghostwriting');
  assert.ok(sparkCua.spotlightRegion);

  const gates = auditFiveHardGates({
    edition: 'executive',
    locale: 'zh-CN',
    hasMissingInputInvoices: true,
    crossBorderDataOrTrade: true,
    involvesMinorsDataWithoutConsent: false,
    unrealisticTwoWeekAiBuild: false,
  });
  assert.equal(gates.find((g) => g.vetoDomain === 'cpa_tax')?.vetoTriggered, true);

  const plan = compileDualTrackExecutionPlan('AI 实训营', scoreStrategicIdea({
    pmfPainScore: 86,
    asymmetricOddsRatio: 8,
    cashPaybackSafety: 76,
    antiCrushMoat: 80,
    orgBandwidthFit: 78,
    maxCashDrawdownPct: 8,
    hardProfessionalVeto: false,
  }, 'powerlaw'), 'executive', 'zh-CN');
  assert.ok(plan.some((p) => p.executorType === 'orca_local_agent'));
  assert.ok(plan.some((p) => p.executorType === 'human_teammate'));

  const rsi = validateRsiCandidatePatch({
    antiSycophancyScore: 92,
    plainSpokenScore: 95,
    baselineAntiSycophancy: 90,
    baselinePlainSpoken: 94,
    historicalBrierImprovement: 0.08,
  });
  assert.equal(rsi.approvedForMerge, true);
});
