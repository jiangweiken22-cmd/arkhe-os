import test from 'node:test';
import assert from 'node:assert/strict';
import type { CashflowProjection, SeatUtterance } from '@arkhe/shared-contracts';
import {
  M34_COMPARE_COLUMNS,
  M34_UNCOMPUTED_LABEL,
} from '@arkhe/shared-contracts';
import {
  buildFiveColumnCompareTable,
  computeCrossProjectCalibration,
  extractLedgerNumbers,
  MIN_CALIBRATION_SAMPLES,
  type M34BranchSessionInput,
} from './index.js';

function makeUtterance(
  seat: 'ceo' | 'cost_analyst' | 'legal_ip',
  stance: 'support' | 'oppose' | 'conditional',
  claim: string,
  veto?: { ruleIds: string[]; reason: string },
): SeatUtterance<'ceo' | 'cost_analyst' | 'legal_ip'> {
  return {
    id: `${seat}@1`,
    sessionId: 's-1',
    seq: 1,
    round: 1,
    seat,
    attempt: 0,
    stance,
    claim,
    evidence: ['一手凭证'],
    flipCondition: '拿到 10 份预付定金',
    confidence: 0.75,
    ...(veto ? { veto } : {}),
    gate: { schemaOk: true, echo: { max: 0.1 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'claude-cli',
    model: 'claude-opus-5-5',
    createdAt: 1000,
  };
}

function makeBaseSession(over: Partial<M34BranchSessionInput> = {}): M34BranchSessionInput {
  return {
    id: 'root-1',
    idea: '开一家社区 24 小时自习室',
    edition: 'executive',
    locale: 'zh-CN',
    parentId: null,
    premise: null,
    state: 'grilling',
    stopLossCny: 0,
    owner: '',
    seats: [],
    utterances: [],
    order: null,
    audit: null,
    updatedAt: 1000,
    ...over,
  };
}

test('M3.4 五列并排对照表：数字取不到时绝不编造，一律返回 null 并显示「这项还没算出来」', () => {
  const uncomputedRoot = makeBaseSession({ id: 's-empty', state: 'grilling', stopLossCny: 0, order: null, audit: null });
  const issuedNoCashflow = makeBaseSession({
    id: 's-no-cf',
    parentId: 's-empty',
    premise: { kind: 'assumption', text: '先收定金，不提前装修' },
    state: 'issued',
    stopLossCny: 0,
    utterances: [makeUtterance('ceo', 'support', '周边白领有夜读需求')],
    order: {
      sessionId: 's-no-cf',
      verdict: 'pilot',
      quant: null,
      stopLossCny: 0,
      owner: '林舟',
      reviewDates: { t30: '2027-01-18', t90: '2027-03-19' },
      dissents: [],
      predictions: [],
      snapshotHash: 'hash1',
      cashflow: null,
    },
    audit: {
      sessionId: 's-no-cf',
      path: ['grilling', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [],
      flipThresholds: [],
      dissents: [],
      conclusion: [{ sentence: '可以先小步试水', utteranceIds: ['ceo@1'] }],
      channels: [],
    },
    updatedAt: 2000,
  });

  const table = buildFiveColumnCompareTable({
    rootSessionId: 's-empty',
    currentSessionId: 's-empty',
    sessions: [uncomputedRoot, issuedNoCashflow],
    now: 5000,
  });

  assert.deepEqual([...table.columns], ['投多少钱', '最坏亏多少', '多久回本', '谁反对', '48 小时第一步']);
  assert.equal(table.columns, M34_COMPARE_COLUMNS);
  // M3.5：第 0 行默认为「守好老本行（不做这事）」对照基准，随后是根会话与分支
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[0].isHoldBaseline, true);
  assert.equal(table.rows[0].investCny, 0);
  assert.equal(table.rows[0].worstLossCny, 0);

  // 未开聊的根会话：五列全部诚实返回「这项还没算出来」，绝不编造任何假数
  const r0 = table.rows[1];
  assert.equal(r0.investCny, null);
  assert.equal(r0.investDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r0.worstLossCny, null);
  assert.equal(r0.worstLossDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r0.paybackMonths, null);
  assert.equal(r0.paybackStatus, 'uncomputed');
  assert.equal(r0.paybackDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r0.opponentsDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r0.firstStep48h, null);
  assert.equal(r0.firstStep48hDisplay, M34_UNCOMPUTED_LABEL);

  // 已出结论但没有现金流和止损线的分支：投入/最坏亏多少/多久回本依然严格为 null + 「这项还没算出来」
  const r1 = table.rows[2];
  assert.equal(r1.investCny, null);
  assert.equal(r1.investDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r1.worstLossCny, null);
  assert.equal(r1.worstLossDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r1.paybackMonths, null);
  assert.equal(r1.paybackDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(r1.opponentsDisplay, '暂无反对意见');
  assert.ok(r1.firstStep48h && r1.firstStep48h.length > 0);
});

test('M3.4 五列并排对照表：从真实账本精确算投入/最坏亏损/回本月数/反对者与 48h 第一步', () => {
  const cf: CashflowProjection = {
    optimistic: [-40_000, 15_000, 20_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000],
    // 基准累计：M1=-50k, M2=-60k (峰值缺口 6万), M3=-40k, M4=-15k, M5=+10k (第5个月回本)
    base: [-50_000, -10_000, 20_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000],
    // 悲观累计最低点：-50k - 20k - 15k = -85k
    pessimistic: [-50_000, -20_000, -15_000, 5_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000],
    stopLossCny: 60_000,
    sourceUtteranceId: 'cost_analyst@1',
  };

  const ledger = extractLedgerNumbers(cf, 60_000);
  assert.equal(ledger.investCny, 60_000);
  assert.equal(ledger.worstLossCny, 85_000);
  assert.equal(ledger.paybackMonths, 5);
  assert.equal(ledger.paybackStatus, 'computed');

  const s = makeBaseSession({
    id: 'root-real',
    state: 'issued',
    stopLossCny: 60_000,
    owner: '林舟',
    utterances: [
      makeUtterance('ceo', 'support', '需求真实'),
      makeUtterance('legal_ip', 'oppose', '消防备案未完成', { ruleIds: ['FIRE-01'], reason: '未取得物业消防书面备案' }),
    ],
    order: {
      sessionId: 'root-real',
      verdict: 'blocked',
      quant: null,
      stopLossCny: 60_000,
      owner: '林舟',
      reviewDates: { t30: '2027-01-18', t90: '2027-03-19' },
      dissents: [{ seat: 'legal_ip', claim: '消防备案未完成', utteranceId: 'legal_ip@1' }],
      predictions: [],
      snapshotHash: 'hash2',
      cashflow: cf,
    },
    audit: {
      sessionId: 'root-real',
      path: ['grilling', 'deliberating', 'veto_review', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [{ seat: 'legal_ip', ruleIds: ['FIRE-01'], reason: '未取得物业消防书面备案', utteranceId: 'legal_ip@1' }],
      flipThresholds: [{ seat: 'legal_ip', condition: '补齐物业消防书面备案', utteranceId: 'legal_ip@1' }],
      dissents: [{ seat: 'legal_ip', claim: '消防备案未完成', utteranceId: 'legal_ip@1' }],
      conclusion: [{ sentence: '先解决消防备案再启动', utteranceIds: ['legal_ip@1'] }],
      channels: [],
    },
  });

  const table = buildFiveColumnCompareTable({
    rootSessionId: 'root-real',
    currentSessionId: 'root-real',
    sessions: [s],
  });
  assert.equal(table.rows[0].isHoldBaseline, true);
  const row = table.rows[1];
  assert.equal(row.investCny, 60_000);
  assert.equal(row.investDisplay, '¥6万');
  assert.equal(row.worstLossCny, 85_000);
  assert.equal(row.worstLossDisplay, '¥8.5万');
  assert.equal(row.paybackMonths, 5);
  assert.equal(row.paybackDisplay, '第 5 个月回本');
  assert.ok(row.opponentsDisplay.includes('看合同的人'));
  assert.ok(row.opponentsDisplay.includes('叫停'));
  assert.ok(row.firstStep48hDisplay.includes('未取得物业消防书面备案'));
});

test('M3.4 跨项目历史准头校准：样本不足（< 5 条）时必须明说样本太少，绝不吹出准确率', () => {
  for (const count of [0, 1, 2, 3, 4]) {
    const preds = Array.from({ length: count }, (_, i) => ({
      id: `p-${i}`,
      sessionId: `sess-${i}`,
      sessionIdea: `项目 ${i}`,
      seat: 'ceo' as const,
      statement: `预测 ${i}`,
      prob: 0.8,
      lockedAt: 1000 + i,
      dueAt: 2000 + i,
      outcome: 1 as const,
      resolvedAt: 3000 + i,
    }));
    const report = computeCrossProjectCalibration({ predictions: preds, now: 4000 });
    assert.equal(report.minSampleSize, MIN_CALIBRATION_SAMPLES);
    assert.equal(report.sufficient, false, `${count} 条样本不应判为充足`);
    assert.equal(report.accuracyPct, null, `${count} 条样本不得输出准确率百分比`);
    assert.equal(report.brierScore, null);
    assert.equal(report.recommendedSafetyMarginPct, null);
    assert.ok(report.plainHint.includes('样本太少'), `提示必须明说样本太少，实际：${report.plainHint}`);
  }
});

test('M3.4 跨项目历史准头校准：达到样本门槛后准确计算命中率、乐观偏差与安全余量', () => {
  // 6 条跨项目预测：全估 80%，实际只发生 3 次（命中 3/6 = 50%，平均高估 30%）
  const preds = [
    { id: 'p1', sessionId: 's1', sessionIdea: '项目 A', seat: 'ceo' as const, statement: 'A1', prob: 0.8, lockedAt: 100, dueAt: 200, outcome: 1 as const, resolvedAt: 300 },
    { id: 'p2', sessionId: 's1', sessionIdea: '项目 A', seat: 'ceo' as const, statement: 'A2', prob: 0.8, lockedAt: 101, dueAt: 201, outcome: 0 as const, resolvedAt: 301 },
    { id: 'p3', sessionId: 's2', sessionIdea: '项目 B', seat: 'ceo' as const, statement: 'B1', prob: 0.8, lockedAt: 102, dueAt: 202, outcome: 1 as const, resolvedAt: 302 },
    { id: 'p4', sessionId: 's2', sessionIdea: '项目 B', seat: 'cost_analyst' as const, statement: 'B2', prob: 0.8, lockedAt: 103, dueAt: 203, outcome: 0 as const, resolvedAt: 303 },
    { id: 'p5', sessionId: 's3', sessionIdea: '项目 C', seat: 'cost_analyst' as const, statement: 'C1', prob: 0.8, lockedAt: 104, dueAt: 204, outcome: 1 as const, resolvedAt: 304 },
    { id: 'p6', sessionId: 's3', sessionIdea: '项目 C', seat: 'cost_analyst' as const, statement: 'C2', prob: 0.8, lockedAt: 105, dueAt: 205, outcome: 0 as const, resolvedAt: 305 },
    // 1 条尚未核对且已到期
    { id: 'p7', sessionId: 's4', sessionIdea: '项目 D', seat: 'cpa' as const, statement: 'D1', prob: 0.7, lockedAt: 106, dueAt: 500 },
  ];

  const report = computeCrossProjectCalibration({ predictions: preds, now: 1000 });
  assert.equal(report.sufficient, true);
  assert.equal(report.resolvedCount, 6);
  assert.equal(report.pendingCount, 1);
  assert.equal(report.overdueCount, 1);
  assert.equal(report.hitCount, 3);
  assert.equal(report.accuracyPct, 50);
  assert.equal(report.optimismBiasPct, 30);
  assert.ok((report.recommendedSafetyMarginPct ?? 0) > 0 && (report.recommendedSafetyMarginPct ?? 0) <= 35);
  assert.ok(report.plainHint.includes('50%'));
  assert.equal(report.seatStats.length, 2);
  assert.equal(report.seatStats[0].sufficient, true);
});
