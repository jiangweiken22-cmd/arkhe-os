import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAllThinkingTools,
  createInitialLedgerState,
  extractLedgerPrefillFromFiles,
  getThinkingTools,
  loadSessionLedger,
  pickPrimaryToolId,
  saveSessionLedger,
  THINKING_TOOLS,
} from './thinkingTools.js';
import { buildVerdictMarkdown } from './exportMarkdown.js';
import { formatAxisMoney, formatMoney } from './format.js';
import {
  buildRedactedBriefPayload,
  decodeRedactedBrief,
  encodeRedactedBrief,
  maskAmountsInText,
} from './redactedShare.js';
import type { VerdictItem } from './thread.js';

test('M3.2 12 个跨工具实时联动小工具：名称全人话、中英文双语、首屏渐进披露选出唯一主工具', () => {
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

  const enTools = getThinkingTools('en-US');
  assert.equal(enTools.length, 12);
  assert.ok(enTools.every((t) => /^[A-Za-z0-9\s\-–—,:().?!/'&+]+$/.test(t.title)));

  assert.equal(pickPrimaryToolId('怎么给技术合伙人分股才不伤和气', 'equity'), 'slicing_pie');
  assert.equal(pickPrimaryToolId('大客户账期 90 天，垫钱会不会断流', 'venture'), 'ccc_cash');
  assert.equal(pickPrimaryToolId('下周跟房东谈判砍房租条件', 'other'), 'negotiation');
  assert.equal(pickPrimaryToolId('这个功能要不要先砍掉', 'pricing'), 'kano');
});

test('M3.5 单一账本：文件数字与跨项目校准余量自动预填 + 本机持久化 + 去掉写死模板', () => {
  const sampleFile = {
    id: 'f-1',
    sessionId: 'sess-ledger-1',
    fileName: 'q1-budget.csv',
    fileType: 'csv' as const,
    byteSize: 1024,
    uploadedAt: 1700000000000,
    uploadedBy: 'host',
    summary: 'Q1 预算表',
    extractedMetrics: [
      '客单价：480',
      '单件成本：160',
      '月固定开销：32000',
      '回款账期：45',
      '预算：15万',
    ],
    redactedExcerpt: '',
    rawTextPreview: '',
  };
  const prefill = extractLedgerPrefillFromFiles([sampleFile]);
  assert.equal(prefill.patch.unitPriceCny, 480);
  assert.equal(prefill.patch.unitCostCny, 160);
  assert.equal(prefill.patch.monthlyFixedCostCny, 32_000);
  assert.equal(prefill.patch.receivableDays, 45);
  assert.equal(prefill.patch.initialInvestCny, 150_000);

  const ledger = createInitialLedgerState({
    idea: '做一款面向海外小团队的轻量客户管理系统',
    stopLossCny: 90_000,
    calibrationSafetyMarginPct: 20,
    files: [sampleFile],
  });
  assert.equal(ledger.unitPriceCny, 480);
  assert.equal(ledger.monthlyFixedCostCny, 32_000);
  assert.equal(ledger.optimismMarginPct, 20);
  assert.ok(
    ledger.features.every((f) => !f.name.includes('炫酷后台大屏')),
    '不应再写死「炫酷后台大屏」旧模板',
  );

  // localStorage 持久化读写
  const g = globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } };
  const prev = g.localStorage;
  const mem = new Map<string, string>();
  g.localStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
  };
  try {
    saveSessionLedger('sess-ledger-1', ledger);
    const loaded = loadSessionLedger('sess-ledger-1');
    assert.ok(loaded);
    assert.equal(loaded.unitPriceCny, 480);
    assert.equal(loaded.optimismMarginPct, 20);
  } finally {
    g.localStorage = prev;
  }
});

test('M3.2 单一账本实时联动：改一处价格/账期/砍功能/步子，12 个工具与 12 月现金流毫秒同步重算', () => {
  const baseLedger = createInitialLedgerState({ stopLossCny: 80_000, calibrationK: 0.75 });
  const before = computeAllThinkingTools(baseLedger);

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

  const totalShare = after.partnerSplit.reduce((sum, p) => sum + p.sharePct, 0);
  assert.ok(Math.abs(totalShare - 100) <= 0.2, `分股总和应接近 100%，实际 ${totalShare}`);
});

test('M3.5 多币种格式化与只读隐去隐私简报链接（强制不含私密提示且可选隐藏金额）', () => {
  assert.equal(formatMoney(120_000, 'CNY', 'zh-CN'), '¥120,000');
  assert.equal(formatMoney(120_000, 'USD', 'en-US'), '$120,000');
  assert.equal(formatMoney(2500, 'EUR', 'en-US'), '€2,500');
  assert.equal(formatMoney(1500, 'GBP', 'en-US'), '£1,500');
  assert.equal(formatMoney(500, 'SGD', 'en-US'), 'S$500');
  assert.equal(formatAxisMoney(120_000, 'CNY', 'zh-CN'), '12万');
  assert.equal(formatAxisMoney(120_000, 'USD', 'en-US'), '$120k');

  assert.ok(maskAmountsInText('准备投入 20 万，每单 ¥299', 'zh-CN').includes('[已隐藏金额]'));
  assert.ok(maskAmountsInText('Budget $50,000 at €299/mo', 'en-US').includes('[Amount hidden]'));

  const verdict: VerdictItem = {
    kind: 'verdict',
    id: 'verdict',
    verdict: 'blocked',
    headline: '准备投入 20 万元但垫资周期过长，建议先别重投',
    reasons: [{ sentence: '垫资 6 个月需要 80,000 元周转金', utteranceIds: ['cost_analyst@1'] }],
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
      conclusion: [{ sentence: '垫资 6 个月需要 80,000 元周转金', utteranceIds: ['cost_analyst@1'] }],
      channels: [{ seat: 'steward', channel: 'claude-cli', model: 'claude-opus-5-5', latencyMs: 120 }],
    },
  };

  const payload = buildRedactedBriefPayload({
    idea: '扩建仓库做大客户（预算 20 万）',
    verdict,
    hideAmounts: true,
    locale: 'zh-CN',
    currency: 'CNY',
  });
  assert.equal(payload.stopLossText, '[已隐藏金额]');
  assert.equal(payload.hideAmounts, true);
  assert.equal(payload.idea.includes('20 万'), false);
  const encoded = encodeRedactedBrief(payload);
  const decoded = decodeRedactedBrief(encoded);
  assert.ok(decoded);
  assert.equal(decoded.stopLossText, '[已隐藏金额]');
  assert.equal('coachNotes' in decoded, false);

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

  const mdEn = buildVerdictMarkdown(verdict, 'Expand warehouse for enterprise orders', undefined, {
    locale: 'en-US',
    currency: 'USD',
  });
  assert.ok(mdEn.includes('## Takeaway:'));
  assert.ok(mdEn.includes('$80,000'));
});
