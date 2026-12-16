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

test('修复 2：首轮只返回 diagnosis（缺 preliminaryTake）与非“对吗”结尾返回 preliminaryTake，均保证 turn.preliminaryTake 非空', () => {
  const nonQuestionIdea = '三人合伙开咖啡烘焙工作室，我出 80% 的钱，他们要求平分';

  // 场景 1：真模型首轮把初步看法写进了 diagnosis 而省略了 preliminaryTake
  const diagOnly = parseGuideReply(
    JSON.stringify({
      kind: 'equity',
      restated: '你真正要决定的是：三人合伙开咖啡烘焙工作室时，出资80%与人力投入该如何折算股权。',
      diagnosis: '你出资占绝对大头却按人头平分，后期一旦亏损或有人撤出极易扯皮，建议把资金股和干股拆开算并设成熟期。',
      blindSpots: [
        '三人平分股权会导致出资80%的一方承担绝大部分现金亏损，却没有一票决策权。',
        '若没有约定4年成熟期与退出回购价，另两位合伙人半年退出也能永久带走三分之二股权。',
      ],
      assumptions: ['另外两位合伙人准备全职投入运营与烘焙生产', '工作室首期启动资金全部来自你的个人出资', '三方尚未签署书面股东协议'],
      missing: ['三人各自的出资额与全职分工', '亏损时的追加出资义务', '退出与股权回购机制'],
      nextQuestion: {
        question: '关于你提到的咖啡烘焙工作室三人合伙，另外两位合伙人是全职投入且不拿底薪吗？',
        whyItMatters: '决定他们拿的是劳务干股还是需要现金折价入股',
        quickOptions: ['全职且零底薪', '全职但要拿市场底薪', '目前都是兼职参与'],
      },
      seats: ['ceo', 'hrd', 'cpa', 'legal_ip'],
      guests: ['运营合伙人代表（从出力的两位合伙人立场评估公平感）', '餐饮股权律师（把关同股不同权与退出回购条款）'],
    }),
    nonQuestionIdea,
    1,
    {
      modelUsed: 'claude-opus-5-5',
      channelUsed: 'claude-cli',
      liveModel: true,
      now: 6000,
    },
  ).turn;

  assert.ok(diagOnly.preliminaryTake && diagOnly.preliminaryTake.includes('资金股和干股拆开算'), '首轮缺 preliminaryTake 时必须自动回填 diagnosis');
  assert.equal(diagOnly.preliminaryTake, diagOnly.diagnosis);

  // 场景 2：问题不以“对吗”或问号结尾，但真模型输出了 preliminaryTake（且未输出 diagnosis）
  const takeOnly = parseGuideReply(
    JSON.stringify({
      kind: 'equity',
      restated: '你真正要决定的是：出资 80% 的咖啡烘焙工作室是否接受三人平分股权。',
      preliminaryTake: '直接平分股权风险过高，出资与出力应分开计价，资金股按实缴比例确认，出力部分按里程碑成熟。',
      blindSpots: [
        '平分股权形成 33.3% 僵局结构，重大经营分歧时无人能拍板。',
        '若另两位拿底薪又平分股权，相当于出资方单方面承担双重成本。',
      ],
      assumptions: ['咖啡烘焙设备与装修主要靠你的 80% 资金投入'],
      missing: ['工作室启动总预算', '退出回购定价规则'],
      nextQuestion: {
        question: '在咖啡烘焙工作室合伙方案里，你出的 80% 资金大概是多少金额，另外两位各自出多少钱？',
        whyItMatters: '决定资金风险敞口与合理资金股比例',
        quickOptions: ['总投入30万以内', '总投入50-100万', '超过100万'],
      },
      selectedSeats: ['steward', 'ceo', 'hrd', 'cpa', 'legal_ip'],
      recommendedGuests: ['咖啡烘焙合伙人代表（看重长期回报与话语权）'],
    }),
    nonQuestionIdea,
    1,
    {
      modelUsed: 'claude-opus-5-5',
      channelUsed: 'claude-cli',
      liveModel: true,
      now: 6100,
    },
  ).turn;

  assert.ok(takeOnly.preliminaryTake && takeOnly.preliminaryTake.includes('直接平分股权风险过高'), '非“对吗”结尾也必须无条件保留 preliminaryTake');
  assert.ok(takeOnly.diagnosis && takeOnly.diagnosis.includes('直接平分股权风险过高'), 'preliminaryTake 存在而 diagnosis 为空时应回填 diagnosis');
});

test('修复 3：体检画布严格独占归槽零重复（严禁广播 preliminaryTake），信息不足或仅命中 missing 须诚实标 blindspot', () => {
  const coffeeIdea = '三人合伙开咖啡烘焙工作室，我出 80% 的钱，他们要求平分';
  const t1 = parseGuideReply(
    JSON.stringify({
      kind: 'equity',
      restated: '你真正要决定的是：三人合伙开咖啡烘焙工作室的股权与分红如何绑定长期目标。',
      preliminaryTake: '三人合伙人团队在股权方案和核心目标上存在巨大筹码分歧，必须先算清现金预算与法务红线再决定是否平分股份。',
      blindSpots: [
        '公司章程未写明回购和成熟期条款，合伙人中途退出会触发严重法务隐患。',
        '前期设备与租金现金成本主要由80%出资方承担，亏损预算底线不清。',
      ],
      assumptions: [
        '另外两位合伙人愿意接受分红与表决权分离的激励方案',
      ],
      missing: ['90天低成本试跑验证里程碑'],
      nextQuestion: {
        question: '三人合伙开咖啡烘焙工作室，他们是否拿市场底薪？',
        whyItMatters: '决定出力折股比例',
        quickOptions: ['零底薪', '拿市场底薪'],
      },
      seats: ['ceo', 'hrd', 'cpa', 'legal_ip'],
      guests: [],
    }),
    coffeeIdea,
    1,
    {
      modelUsed: 'claude-opus-5-5',
      channelUsed: 'claude-cli',
      liveModel: true,
      now: 7000,
    },
  ).turn;

  const canvas = buildCanvasDiagnosis({
    idea: coffeeIdea,
    guideTurns: [t1],
  });

  assert.equal(canvas.template, 'decision_6');
  assert.equal(canvas.cells.length, 6);

  // 1) 严禁把 preliminaryTake 广播复制到多个格子
  const cellsWithTake = canvas.cells.filter((c) => c.points.some((p) => p.includes('巨大筹码分歧')) || c.summary.includes('巨大筹码分歧'));
  assert.equal(cellsWithTake.length, 0, '不得把 preliminaryTake 广播塞入多个格子');

  // 2) 任意两格的 points 与 summary 文本交集为空（零重复），且每格最多 2 条
  for (let i = 0; i < canvas.cells.length; i++) {
    assert.ok(canvas.cells[i].points.length <= 2, `格子 ${canvas.cells[i].id} 最多 2 条精炼内容`);
    for (let j = i + 1; j < canvas.cells.length; j++) {
      const a = canvas.cells[i];
      const b = canvas.cells[j];
      const setA = new Set(a.points);
      const overlap = b.points.filter((pt) => setA.has(pt));
      assert.deepEqual(overlap, [], `格子 ${a.id} 与 ${b.id} 不应有重复条目：${overlap.join('; ')}`);
      assert.notEqual(a.summary, b.summary, `格子 ${a.id} 与 ${b.id} 不应有重复摘要：${a.summary}`);
    }
  }

  // 3) 仅命中 missing（「90天低成本试跑验证里程碑」→ validation_exit）或未命中任何具体内容的格子必须诚实标为 blindspot
  const validationCell = canvas.cells.find((c) => c.id === 'validation_exit')!;
  assert.equal(validationCell.status, 'blindspot', '仅命中 missing 缺失要素的格子必须诚实标为 blindspot');
  assert.ok(canvas.blindSpotCount >= 1, '信息不足时必须至少存在 1 个 blindspot 格子');
  assert.ok(canvas.cells.some((c) => c.status === 'blindspot'), '必须存在 status=blindspot 的格子');
});
