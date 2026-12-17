import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAllThinkingTools,
  createInitialLedgerState,
  pickPrimaryToolId,
  simulateNegotiationReply,
  THINKING_TOOLS,
} from './thinkingTools.js';
import { buildVerdictMarkdown } from './exportMarkdown.js';
import type { VerdictItem } from './thread.js';

test('M3.2 12 个跨工具实时联动小工具：名称全人话、首屏渐进披露选出唯一主工具', () => {
  assert.equal(THINKING_TOOLS.length, 12);
  const titles = THINKING_TOOLS.map((t) => t.title);
  assert.deepEqual(titles, [
    '走哪条路更划算',
    '一个角度一个角度看（不吵架）',
    '垫钱和回款会不会断流',
    '合伙人怎么分股不伤和气',
    '假设一年后做砸了，会死在哪',
    '先砍掉哪些没用功能',
    '别人三个月能不能抄走',
    '步子是不是迈太大了',
    '生意九宫格体检',
    '提前跟对方分身练一次谈判',
    '对比：如果不做这事',
    '你过去估得准不准',
  ]);

  assert.equal(pickPrimaryToolId('怎么给技术合伙人分股才不伤和气', 'equity'), 'slicing_pie');
  assert.equal(pickPrimaryToolId('大客户账期 90 天，垫钱会不会断流', 'venture'), 'ccc_cash');
  assert.equal(pickPrimaryToolId('下周跟房东谈判砍房租条件', 'other'), 'negotiation');
  assert.equal(pickPrimaryToolId('这个功能要不要先砍掉', 'pricing'), 'kano');
});

test('M3.2 单一账本实时联动：改一处价格/账期/砍功能/步子，12 个工具与 12 月现金流毫秒同步重算', () => {
  const baseLedger = createInitialLedgerState({ stopLossCny: 80_000, calibrationK: 0.75 });
  const before = computeAllThinkingTools(baseLedger);

  // 1) 涨价 + 砍掉更多功能 + 拉长账期 → 所有关联指标立刻同步变化
  const nextLedger = {
    ...baseLedger,
    unitPriceCny: baseLedger.unitPriceCny + 100,
    receivableDays: 90,
    jumpFlags: { newCustomer: true, newProduct: true, newRegion: true },
  };
  const after = computeAllThinkingTools(nextLedger);

  assert.notEqual(after.evTree.expectedValueCny, before.evTree.expectedValueCny);
  assert.ok(after.cashCycle.cycleDays > before.cashCycle.cycleDays, '拉长回款账期应直接拉长垫钱周期');
  assert.ok(after.cashCycle.workingCapitalGapCny > before.cashCycle.workingCapitalGapCny);
  assert.equal(after.jumpSummary.changedCount, 3);
  assert.ok(after.evTree.adjustedProbPct < before.evTree.adjustedProbPct, '同时换三样应自动压低保守胜率');
  assert.equal(after.sevenSteps.length, 7);
  assert.equal(after.preMortemQuadrants.length, 4);

  // 合伙人分股总和恒为 100%
  const totalShare = after.partnerSplit.reduce((sum, p) => sum + p.sharePct, 0);
  assert.ok(Math.abs(totalShare - 100) <= 0.2, `分股总和应接近 100%，实际 ${totalShare}`);

  // 谈判练手可回应且引用底线
  const neg = simulateNegotiationReply('如果我给你打折降价你今天能签吗', baseLedger);
  assert.ok(neg.counterLine.length > 5);
  assert.ok(neg.riskHint.includes('保本底价'));
});

test('M3.2 导出 Markdown 隐私红线：即使快照带私密心智锦囊，导出文件也绝不含锦囊任何内容', () => {
  const verdict: VerdictItem = {
    kind: 'verdict',
    id: 'verdict',
    verdict: 'blocked',
    headline: '现金垫资周期过长，建议先别重投',
    reasons: [{ sentence: '垫资 6 个月风险过高', utteranceIds: ['cost_analyst@1'] }],
    moreCount: 0,
    score: null,
    dissents: [{ seat: 'cost_analyst', claim: '垫资周期太长', utteranceId: 'cost_analyst@1' }],
    flips: [{ seat: 'cost_analyst', condition: '客户预付 50% 定金', utteranceId: 'cost_analyst@1' }],
    veto: { seat: 'cpa', ruleIds: ['TAX-1'], reason: '票据和垫资未闭合', utteranceId: 'cpa@1' },
    owner: '张三',
    stopLossCny: 80_000,
    investPct: null,
    investCny: null,
    predictionCount: 0,
    snapshotHash: 'abcdef123456',
    reviewDates: { t30: '2027-01-16', t90: '2027-03-17' },
    order: {
      sessionId: 's-priv-1',
      verdict: 'blocked',
      quant: null,
      stopLossCny: 80_000,
      owner: '张三',
      reviewDates: { t30: '2027-01-16', t90: '2027-03-17' },
      dissents: [{ seat: 'cost_analyst', claim: '垫资周期太长', utteranceId: 'cost_analyst@1' }],
      predictions: [],
      snapshotHash: 'abcdef123456',
      cashflow: null,
    },
    audit: {
      sessionId: 's-priv-1',
      path: ['grilling', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [{ seat: 'cpa', ruleIds: ['TAX-1'], reason: '票据和垫资未闭合', utteranceId: 'cpa@1' }],
      flipThresholds: [{ seat: 'cost_analyst', condition: '客户预付 50% 定金', utteranceId: 'cost_analyst@1' }],
      dissents: [{ seat: 'cost_analyst', claim: '垫资周期太长', utteranceId: 'cost_analyst@1' }],
      conclusion: [{ sentence: '垫资 6 个月风险过高', utteranceIds: ['cost_analyst@1'] }],
      channels: [{ seat: 'steward', channel: 'claude-cli', model: 'claude-opus-5-5', latencyMs: 120 }],
    },
  };

  const secretBody = '这是只给发起人自己看的绝密心智锦囊内容_SECRET_COACH_TOKEN_999';
  const md = buildVerdictMarkdown(verdict, '扩建仓库做大客户', undefined, {
    snapshot: {
      id: 's-priv-1',
      edition: 'executive',
      locale: 'zh-CN',
      idea: '扩建仓库做大客户',
      questions: [],
      answers: [],
      stopLossCny: 80_000,
      owner: '张三',
      state: 'issued',
      grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] },
      coachNotes: [
        {
          id: 'cn-1',
          sessionId: 's-priv-1',
          initiatorId: 'initiator-local',
          triggers: ['verdict_rejected'],
          body: secretBody,
          model: 'claude-opus-5-5',
          channel: 'claude-cli',
          round: 1,
          createdAt: Date.now(),
        },
      ],
    },
  });

  assert.equal(md.includes('SECRET_COACH_TOKEN_999'), false, '导出 Markdown 绝不得包含私密心智锦囊');
  assert.equal(md.includes('只给你自己看'), false, '导出 Markdown 绝不得包含私密心智锦囊标题');
});
