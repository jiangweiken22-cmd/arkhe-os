import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SeatId, SeatUtterance } from '@arkhe/shared-contracts';
import {
  buildCanvasDiagnosis,
  buildFallbackGuideTurn,
  buildGuideDecisionMap,
  buildGuidePrompt,
  buildSeatsFromGuideTurn,
  checkQuestionTermGate,
  classifyInquiryTopic,
  isSkipOrIrrelevant,
  parseGuideReply,
  TRIAGE_SYSTEM_PROMPT,
} from './openInquiry.js';

const SCREENSHOT_IDEA = '我想做一个AI少年黑客松+俱乐部，我在思考要制定怎样的激励制度才能绑定住我的技术合伙人团队。他们想要20%利润+课时费+低底薪+偏高股份，我想用中高底薪+绩效+股份与分红权分离，这样对吗？';
const triageFixturePath = fileURLToPath(new URL('../../../fixtures/m19/equity-triage-out.json', import.meta.url));
const triageOutRaw = readFileSync(triageFixturePath, 'utf8');

test('7 类分诊覆盖 venture / equity / hire / pricing / strategy / personal / other', () => {
  assert.equal(classifyInquiryTopic(SCREENSHOT_IDEA).kind, 'equity');
  assert.equal(classifyInquiryTopic('开一家社区 24h 自助自习室，预算 18 万').kind, 'venture');
  assert.equal(classifyInquiryTopic('要不要招聘两名全职销售并重组团队汇报线？').kind, 'hire');
  assert.equal(classifyInquiryTopic('给现有 SaaS 加 AI 付费包，定价 99/月还是 199/月？').kind, 'pricing');
  assert.equal(classifyInquiryTopic('要不要砍掉连续亏 4 个月的线下渠道彻底转型？').kind, 'strategy');
  assert.equal(classifyInquiryTopic('要不要辞职离开大厂去读博或做副业？').kind, 'personal');
  assert.equal(classifyInquiryTopic('帮我梳理下个月的读书会主题安排').kind, 'other');
});

test('Opus 5.5 真模型分诊夹具 out.txt 解析、原话词门禁与动态选席位', () => {
  const { system, prompt } = buildGuidePrompt(SCREENSHOT_IDEA, []);
  assert.equal(system, TRIAGE_SYSTEM_PROMPT);
  assert.ok(prompt.includes('AI少年黑客松'));

  const parsed = parseGuideReply(triageOutRaw, SCREENSHOT_IDEA, 1, {
    modelUsed: 'claude-opus-5-5',
    channelUsed: 'offline-replay',
    liveModel: false,
    now: 1_700_000_000_000,
  });

  const t = parsed.turn;
  assert.equal(t.kind, 'equity');
  assert.ok(t.restated.startsWith('你真正要决定的是'));
  assert.ok(t.preliminaryTake && t.preliminaryTake.length >= 80, '首轮应包含初步看法');
  assert.equal(t.blindSpots.length, 2);
  assert.ok(t.blindSpots.some((b) => b.includes('利润分成')), '盲点应包含利润分成机制分析');
  assert.ok(t.blindSpots.some((b) => b.includes('股份与分红权分开') && b.includes('公司章程')), '盲点应包含股份与分红权分开与章程约定');
  assert.equal(t.assumptions.length, 3);
  assert.ok(t.missing.length >= 3);

  // 单题规则 + 原话词门禁
  assert.ok(t.nextQuestion !== null);
  assert.ok(t.nextQuestion.question.includes('全职') && t.nextQuestion.question.includes('兼职'));
  assert.equal(t.nextQuestion.quickOptions.length, 3);
  assert.equal(parsed.termGatePassed, true, '真模型首问必须通过原话词门禁');
  const gateCheck = checkQuestionTermGate(SCREENSHOT_IDEA, t.nextQuestion.question);
  assert.equal(gateCheck.passed, true);
  assert.ok(gateCheck.sharedTerms.length >= 2, `至少共享 2 个双字词，实际：${gateCheck.sharedTerms.join('、')}`);

  // 固定卖货废话问题必须被原话词门禁拦截
  const badGate = checkQuestionTermGate(SCREENSHOT_IDEA, '东西怎么送到客户手里？每单成本多少？');
  assert.equal(badGate.passed, false, '与原话无关的卖货问题必须被原话词门禁拦截');

  // 动态席位：含 cpa 与 legal_ip + 2 位列席，不含 intl_trade_legal
  assert.ok(t.selectedSeats.includes('cpa'));
  assert.ok(t.selectedSeats.includes('legal_ip'));
  assert.ok(!t.selectedSeats.includes('intl_trade_legal'), 'equity 议题绝不能拉入跨境法务');
  assert.equal(t.suggestedGuests?.length, 2);
  assert.ok(t.suggestedGuests![0].name.includes('技术合伙人代表'));
  assert.ok(t.suggestedGuests![1].name.includes('早期投资人'));

  const builtSeats = buildSeatsFromGuideTurn(t);
  assert.ok(builtSeats.some((s) => s.id === 'cpa'));
  assert.ok(builtSeats.some((s) => s.id === 'legal_ip'));
  assert.ok(!builtSeats.some((s) => s.id === 'intl_trade_legal'));
  assert.ok(builtSeats.some((s) => s.id.startsWith('guest:')));
});

test('连续 2 次“无关”立即停止追问并自动开跑，绝不出现“回答太短”', () => {
  assert.equal(isSkipOrIrrelevant('你的问题和我的问题无关'), true);
  const t1 = parseGuideReply(triageOutRaw, SCREENSHOT_IDEA, 1, {
    modelUsed: 'claude-opus-5-5',
    channelUsed: 'offline-replay',
    liveModel: false,
    now: 1000,
  }).turn;

  // 第 1 次说无关
  const t2 = parseGuideReply(
    JSON.stringify({
      kind: 'equity',
      restated: t1.restated,
      diagnosis: '明白，这个问题不适用。我换个角度问，看看你们目前的现金流底线。',
      assumptions: t1.assumptions,
      blindSpots: t1.blindSpots,
      missing: t1.missing.slice(1),
      nextQuestion: {
        question: '针对这套技术合伙人激励制度，你账上现金流能撑几个月的中高底薪？',
        whyItMatters: '决定能不能承受固定薪酬压力',
        quickOptions: ['6个月以上', '3个月以内'],
      },
      seats: ['ceo', 'hrd', 'cpa', 'legal_ip'],
    }),
    SCREENSHOT_IDEA,
    2,
    {
      modelUsed: 'claude-opus-5-5',
      channelUsed: 'offline-replay',
      liveModel: false,
      now: 2000,
      userInput: '你的问题和我的问题无关',
      history: [t1],
    },
  ).turn;
  assert.equal(t2.skipStreak, 1);
  assert.equal(Boolean(t2.autoStart), false);
  assert.ok(t2.diagnosis.includes('明白，这个问题不适用'));
  assert.ok(!t2.diagnosis.includes('回答太短'));

  // 第 2 次说无关 → 立即停止追问、autoStart=true、写入 premiseGaps
  const t3 = parseGuideReply('{}', SCREENSHOT_IDEA, 3, {
    modelUsed: 'claude-opus-5-5',
    channelUsed: 'offline-replay',
    liveModel: false,
    now: 3000,
    userInput: '你的问题和我的问题无关',
    history: [t1, t2],
  }).turn;
  assert.equal(t3.skipStreak, 2);
  assert.equal(t3.autoStart, true);
  assert.equal(t3.nextQuestion, null);
  assert.ok((t3.premiseGaps?.length ?? 0) > 0, '提前开跑应把缺失要素记入 premiseGaps');
  assert.ok(!t3.diagnosis.includes('回答太短'));
});

test('离线兜底诚实标注“离线示例，非 AI 分析”且 liveModel=false', () => {
  const fb = buildFallbackGuideTurn(SCREENSHOT_IDEA, 1, {
    modelUsed: 'claude-opus-5-5',
    channelUsed: 'offline-fallback',
    liveModel: false,
    now: 5000,
  });
  assert.equal(fb.liveModel, false);
  assert.ok(fb.diagnosis.includes('离线示例，非 AI 分析'));
  assert.ok(fb.preliminaryTake?.includes('离线示例，非 AI 分析'));
  assert.ok(fb.nextQuestion !== null);
  assert.equal(checkQuestionTermGate(SCREENSHOT_IDEA, fb.nextQuestion.question).passed, true);
});

test('追问期实时决策地图（buildGuideDecisionMap）与体检画布（6维/9格 + 冲突 + 盲区）', () => {
  const t1 = parseGuideReply(triageOutRaw, SCREENSHOT_IDEA, 1, {
    modelUsed: 'claude-opus-5-5',
    channelUsed: 'offline-replay',
    liveModel: false,
    now: 1000,
  }).turn;

  const preMap = buildGuideDecisionMap(SCREENSHOT_IDEA, [t1]);
  assert.equal(preMap.root.kind, 'problem');
  assert.ok(preMap.root.children.length >= 3, '追问阶段即应生成隐含前提/盲点/要素进度分支');
  assert.ok(preMap.mermaid.startsWith('flowchart TD'));

  // equity 自动选用 6 维决策体检画布
  const mockUtterance: SeatUtterance<SeatId> = {
    id: 'legal_ip@1',
    sessionId: 's1',
    seq: 1,
    round: 1,
    seat: 'legal_ip',
    attempt: 0,
    stance: 'oppose',
    claim: '股份与分红权分离必须写进公司章程并设四年成熟期回购条款，否则存在严重治理风险。',
    evidence: ['口头分红约定无法对抗公司法默认出资比例分红'],
    flipCondition: '完成公司章程修订与回购协议签署后转为支持',
    confidence: 0.88,
    gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'claude-cli',
    model: 'claude-opus-5-5',
    createdAt: 1200,
  };
  const canvas6 = buildCanvasDiagnosis({
    idea: SCREENSHOT_IDEA,
    guideTurns: [t1],
    utterances: [mockUtterance],
  });
  assert.equal(canvas6.template, 'decision_6');
  assert.equal(canvas6.cells.length, 6);
  const riskCell = canvas6.cells.find((c) => c.id === 'risks_redlines')!;
  assert.equal(riskCell.status, 'red');
  assert.ok(riskCell.utteranceIds.includes('legal_ip@1'));

  // venture 自动选用 9 格商业模式体检画布，未覆盖格子诚实标为 blindspot
  const canvas9 = buildCanvasDiagnosis({
    idea: '开一家社区 24h 自助自习室，投 18 万',
  });
  assert.equal(canvas9.template, 'business_model_9');
  assert.equal(canvas9.cells.length, 9);
  assert.equal(canvas9.blindSpotCount, 9);
});
