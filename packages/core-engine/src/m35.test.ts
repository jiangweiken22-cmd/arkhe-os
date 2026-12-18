import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNED_COACH_CLICHES_EN,
  buildBlindVoteView,
  buildFallbackGuideTurn,
  buildFallbackNegotiationReply,
  buildFiveColumnCompareTable,
  buildGuidePrompt,
  buildNegotiationTurnPrompt,
  buildSeatsForBusinessTemplate,
  buildTeamDivergenceCard,
  COACH_SYSTEM_PROMPT_EN,
  computeCrossProjectCalibration,
  deriveDefaultHoldBaseline,
  detectBusinessTemplate,
  detectMaturityStage,
  distillPartnerTwinProfile,
  distillPartnerTwinWithLlm,
  estimatePartnerMaterialCoveragePct,
  evaluateCoachTriggers,
  extractLedgerInitialValuesFromFeeds,
  formatDataFeedsForPrompt,
  generatePrivateCoachNote,
  getAdvisorTagline,
  getLocalizedBusinessTemplate,
  getPartnerMobileSurveyQuestions,
  getPartnerQuestionnaire3Min,
  isAsyncBlindVoteRound,
  isBlindVoteExpired,
  maxTurnsForMaturityStage,
  mergeMobileSurveyIntoPartner,
  parseGuideReply,
  parseLocalDataFeed,
  seatPrompt,
  summarizeBlindVoteRound,
  systemPrompt,
  TRIAGE_SYSTEM_PROMPT_EN,
  validateCoachReply,
} from './index.js';
import { M34_COMPARE_COLUMNS_EN, M34_UNCOMPUTED_LABEL_EN } from '@arkhe/shared-contracts';

test('M3.5 三阶段自适应追问深度引擎：spark_0_to_01 / validate_01_to_1 / scale_1_to_10 自动判定与阶段防护', () => {
  const sparkStage = detectMaturityStage('我有个模糊想法，想试试周末做一款面向学生的小工具，还没想好怎么赚钱', []);
  assert.equal(sparkStage, 'spark_0_to_01');
  assert.equal(maxTurnsForMaturityStage(sparkStage), 2);

  // spark 少年启蒙版天然归入萌芽阶段
  assert.equal(detectMaturityStage('我想投入 5 万做一个校园活动', [], 'spark'), 'spark_0_to_01');

  const validateStage = detectMaturityStage('打算先用 2 万块试水一款独立付费工具，验证首批 20 个付费用户和毛利', []);
  assert.equal(validateStage, 'validate_01_to_1');
  assert.equal(maxTurnsForMaturityStage(validateStage), 3);

  const scaleStage = detectMaturityStage('准备砸 150 万全国扩店并签 3 年保底租约，同时招 12 人全职团队', []);
  assert.equal(scaleStage, 'scale_1_to_10');
  assert.equal(maxTurnsForMaturityStage(scaleStage), 4);

  // spark_0_to_01 禁止追问账期/发票/止损金额/全职负责人
  const sparkReplyWithForbidden = JSON.stringify({
    kind: 'business',
    preliminaryTake: '想法挺有意思，可以先找同学聊聊看。',
    nextQuestion: {
      question: '你打算定多少止损金额、全职负责人是谁、发票和账期怎么结算？',
      why: '先摸清财务边界',
    },
    readyToDiscuss: false,
    recommendedSeats: [{ id: 'ceo', name: '看大局的人', focus: '看方向' }],
    recommendedRoleSummary: '核心席位 3 位 + 对口席位 2 位',
  });
  const parsedSparkRes = parseGuideReply(
    sparkReplyWithForbidden,
    '周末做一个帮大家整理英语单词的小程序，看看有没有人愿意用',
    1,
    {
      channelUsed: 'claude-cli',
      modelUsed: 'claude-opus-5-5',
      liveModel: true,
      now: 1000,
      history: [],
      locale: 'zh-CN',
      edition: 'spark',
    },
  );
  const parsedSpark = parsedSparkRes.turn;
  assert.equal(parsedSpark.maturityStage, 'spark_0_to_01');
  assert.ok(parsedSpark.nextQuestion, '第 1 轮可保留 1 个轻量追问');
  assert.ok(!/止损金额|全职负责人|账期|发票/.test(parsedSpark.nextQuestion!.question), '萌芽阶段必须过滤掉重资产财务追问');
  assert.ok(!parsedSpark.recommendedRoleSummary.includes('核心席位'), '严禁残留「核心席位」黑话');
  assert.ok(!parsedSpark.recommendedRoleSummary.includes('对口席位'), '严禁残留「对口席位」黑话');
  assert.match(parsedSpark.recommendedRoleSummary, /^已挑 \d+ 位对口顾问：/);
  assert.ok(parsedSpark.holdBaseline?.summary.length, '必须附带守好老本行对照基准');

  // spark_0_to_01 第 2 轮直接放行开聊（最多追问 1 轮）
  const parsedSparkTurn2 = parseGuideReply(
    sparkReplyWithForbidden,
    '周末做一个帮大家整理英语单词的小程序',
    2,
    {
      channelUsed: 'claude-cli',
      modelUsed: 'claude-opus-5-5',
      liveModel: true,
      now: 2000,
      userInput: '就是想给同桌试试',
      history: [parsedSpark],
      locale: 'zh-CN',
      edition: 'spark',
    },
  ).turn;
  assert.equal(parsedSparkTurn2.autoStart, true);
  assert.equal(parsedSparkTurn2.nextQuestion, null);

  // skipStreak >= 2 自动放行（在 validate/scale 阶段同样保留）
  const firstFallback = buildFallbackGuideTurn('准备投入 100 万扩大产能建厂', 1, {
    channelUsed: 'offline',
    modelUsed: 'fallback',
    liveModel: false,
    now: 1000,
    userInput: '不知道',
    history: [],
  });
  const skipped = buildFallbackGuideTurn('准备投入 100 万扩大产能建厂', 2, {
    channelUsed: 'offline',
    modelUsed: 'fallback',
    liveModel: false,
    now: 2000,
    userInput: '随便吧不清楚',
    history: [firstFallback],
  });
  assert.equal(skipped.autoStart, true);
  assert.equal(skipped.nextQuestion, null);
  assert.ok(!skipped.recommendedRoleSummary.includes('核心席位'));
});

test('M3.5 第 7 套业态模板 solo_crossborder + 中英文与成人/少年双轨表达', () => {
  const tpl = detectBusinessTemplate('我一个人做独立工作室，帮海外客户做品牌设计与远程交付，收美元');
  assert.equal(tpl.id, 'solo_crossborder');
  const enTpl = getLocalizedBusinessTemplate(tpl, 'en-US');
  assert.equal(enTpl.label, 'Solo & Cross-Border Business');

  const zhSeats = buildSeatsForBusinessTemplate('solo_crossborder', 'zh-CN', 'executive');
  assert.ok(zhSeats.some((s) => s.id === 'cost_analyst' && s.focus?.includes('工时')), '应包含单人每周工时上限折算视角');
  assert.ok(zhSeats.some((s) => s.id === 'intl_trade_legal'), '应包含跨境收款与税务合规视角');
  assert.ok(zhSeats.some((s) => s.id === 'guest:cmo'), '应配齐拉客户视角');
  assert.ok(zhSeats.some((s) => s.id === 'guest:picky-buyer'), '应配齐本地化买家视角');

  const enSeats = buildSeatsForBusinessTemplate('solo_crossborder', 'en-US', 'executive');
  assert.ok(enSeats.some((s) => s.name === 'Customer Finder'));
  assert.ok(enSeats.some((s) => s.name === 'Skeptical Buyer'));
  assert.ok(getAdvisorTagline('ceo', 'en-US').includes('three years'));
  assert.ok(getAdvisorTagline('guest:rival', 'en-US').includes('90 days'));

  const sparkEnSeats = buildSeatsForBusinessTemplate('solo_crossborder', 'en-US', 'spark');
  assert.ok(sparkEnSeats.some((s) => s.name === 'Customer Helper'));
});

test('M3.5 合伙人真 LLM 蒸馏（先脱敏 + 离线降级）+ 诚实覆盖度拆分 + 房主立场基线', async () => {
  const rawTranscript = [
    '2026-12-01 09:00:00 老周',
    '先别急着垫资，咱们最多拿 10 万试水，找 13900001111 核对报价。',
    '2026-12-01 09:05:00 老周',
    '口头承诺不算数，必须先收 30% 定金。',
    '2026-12-01 09:08:00 老周',
    '老客户都还没回款呢，别同时开三条线。',
    '2026-12-01 09:10:00 老周',
    '把最小试点两周数据跑出来再谈扩人。',
    '2026-12-01 09:12:00 老周',
    '邮箱 zhou@example.com 发我合同底稿。',
    '2026-12-01 09:15:00 老周',
    '宁可慢两周，不能把现金流搞断。',
  ].join('\n');

  // 诚实拆分：仅贴 6 句话时素材覆盖度 <= 40%，绝不能虚标 92%，且 verifiedFidelityPct 为 null
  const coverageOnly6 = estimatePartnerMaterialCoveragePct({ quoteCount: 6, mobileSurveyCount: 0, rehearsalRounds: 0 });
  assert.ok(coverageOnly6 <= 40, `6 句话素材覆盖度应诚实 <= 40%，实际 ${coverageOnly6}`);

  const regexDistilled = distillPartnerTwinProfile({
    name: '老周',
    roleTitle: '合伙人',
    chatTranscript: rawTranscript,
    targetSpeaker: '老周',
  });
  assert.equal(regexDistilled.negotiationProfile.verifiedFidelityPct, null);
  assert.equal(regexDistilled.negotiationProfile.materialCoveragePct, coverageOnly6);
  assert.equal(regexDistilled.negotiationProfile.distilledByLlm, false);

  // 真 LLM 蒸馏：验证发给 LLM 的 prompt 已先经过本地 redact() 脱敏，不含手机号和邮箱
  let seenPrompt = '';
  const llmDistilled = await distillPartnerTwinWithLlm(
    {
      name: '老周',
      roleTitle: '联合创始人',
      chatTranscript: rawTranscript,
      targetSpeaker: '老周',
      locale: 'zh-CN',
    },
    async ({ prompt }) => {
      seenPrompt = prompt;
      return {
        text: JSON.stringify({
          mentalModel: '以现金流安全为第一性原理，坚持先收定金后投入',
          heuristics: '小步两周试点，先拿真实复购再谈扩编',
          redLines: '严禁无预付款垫资和多线同时开火',
          tone: '直截了当，反复拉回现金账本',
          blindSpots: '面对爆发性窗口可能偏保守',
          catchphrases: ['口头承诺不算数', '先收 30% 定金'],
          riskAppetite: '现金流保守派',
          conflictStyle: '直接摊牌对数字',
          bottomLine: '绝不无预付垫资',
          negotiationPosture: '条件置换型',
          concessionTrigger: '首笔 30% 定金到账',
          openingStyle: '先问底线与账期',
        }),
        model: 'deepseek-v3',
        channel: 'dsh',
      };
    },
  );
  assert.ok(!seenPrompt.includes('13900001111'), '发往 LLM 前必须先脱敏手机号');
  assert.ok(!seenPrompt.includes('zhou@example.com'), '发往 LLM 前必须先脱敏邮箱');
  assert.equal(llmDistilled.negotiationProfile.distilledByLlm, true);
  assert.equal(llmDistilled.negotiationProfile.verifiedFidelityPct, null);
  assert.ok(llmDistilled.card.heuristics.includes('试点') || llmDistilled.card.tone.includes('口头承诺不算数'));

  // 离线/报错时自动降级回正则兜底，不抛错
  const fallbackDistilled = await distillPartnerTwinWithLlm(
    {
      name: '老周',
      chatTranscript: rawTranscript,
      targetSpeaker: '老周',
    },
    async () => {
      throw new Error('simulated network timeout');
    },
  );
  assert.equal(fallbackDistilled.negotiationProfile.distilledByLlm, false);
  assert.ok(fallbackDistilled.card.mentalModel.length > 0);

  // 房主立场基线 hostChoices：不再写死全选 A(0)，生成真实的「你 vs 合伙人」分歧卡
  const hostChoices: Record<string, 0 | 1> = {
    'ms-1': 1,
    'ms-2': 1,
    'ms-3': 1,
    'ms-4': 0,
    'ms-5': 1,
    'ms-6': 0,
  };
  const partnerAnswers = getPartnerMobileSurveyQuestions('zh-CN').map((q) => ({
    questionId: q.id,
    choice: hostChoices[q.id] as 0 | 1, // 全部与房主一致
  }));
  const mergedSame = mergeMobileSurveyIntoPartner({
    partnerName: '老周',
    card: llmDistilled.card,
    profile: llmDistilled.negotiationProfile,
    answers: partnerAnswers,
    hostChoices,
    now: 8000,
  });
  assert.equal(mergedSame.divergenceCard.hasHostBaseline, true);
  assert.equal(mergedSame.divergenceCard.alignedCount, 6);
  assert.equal(mergedSame.divergenceCard.divergentCount, 0);
  assert.equal(mergedSame.divergenceCard.alignmentPct, 100);

  const divCard = buildTeamDivergenceCard({
    partnerName: 'Alex',
    answers: getPartnerMobileSurveyQuestions('en-US').map((q, i) => ({
      questionId: q.id,
      choice: (i === 0 ? 1 : 0) as 0 | 1,
    })),
    hostChoices: { 'ms-1': 0 },
    locale: 'en-US',
    now: 9000,
  });
  assert.equal(divCard.hasHostBaseline, true);
  assert.equal(divCard.divergentCount, 1);
  assert.ok(divCard.headline.includes('Alex'));
});

test('M3.5 全链路 en-US 英文支持：引导 / 心智教练 / 辩论提示词 / 问卷与谈判 / 五列对照与校准', async () => {
  // 1) 英文开放引导
  const guideEn = buildGuidePrompt(
    'Launch a paid Notion template pack for solo designers in the US',
    [],
    'en-US',
    undefined,
    undefined,
    {
      edition: 'executive',
      dataFeedBlock: 'Uploaded CSV: Monthly revenue $4,200, gross margin 82%.',
    },
  );
  assert.equal(guideEn.system, TRIAGE_SYSTEM_PROMPT_EN);
  assert.ok(guideEn.prompt.includes('Monthly revenue $4,200'), '本地数据摘要应注入首轮引导 prompt');
  assert.ok(guideEn.prompt.includes('holdBaseline') || guideEn.prompt.includes('status quo'), '应包含守好老本行对照基准引导');

  // 2) 英文心智教练 + 英文鸡汤拦截
  assert.ok(COACH_SYSTEM_PROMPT_EN.includes('motivational fluff'));
  const evalEn = evaluateCoachTriggers({
    userTexts: ['We already sunk $40k into this, too late to walk away now, must sign the lease tonight!'],
    localHour: 1,
    isIrreversible: true,
  });
  assert.equal(evalEn.triggered, true);
  assert.ok(evalEn.reasons.includes('sunk_cost'));
  assert.ok(evalEn.reasons.includes('late_night_irreversible'));

  const clicheCheck = validateCoachReply('Believe in yourself! Follow your passion and you got this!', 'en-US');
  assert.equal(clicheCheck.ok, false);
  assert.ok(BANNED_COACH_CLICHES_EN.some((c) => clicheCheck.reasons.some((r) => r.includes(c))));

  const coachNoteEn = await generatePrivateCoachNote(
    {
      sessionId: 's-en',
      initiatorId: 'founder-en',
      currentRound: 1,
      idea: 'Sign a 3-year US warehouse lease at 1am',
      locale: 'en-US',
      userTexts: ['Already sunk $40k, signing tonight'],
      localHour: 1,
      isIrreversible: true,
      existingNotes: [],
    },
    async () => ({
      text: 'The advisor pushback is on locking a 3-year lease before 30 paid orders, not on your product.\n\nWait until morning and test a 30-day shared warehouse first.\n\nNext 48 hours: email 3 existing buyers for a paid pre-order before signing anything.',
      model: 'claude-opus-5-5',
      channel: 'claude-cli',
    }),
  );
  assert.ok(coachNoteEn && coachNoteEn.body.includes('48 hours'));

  // 3) 英文多顾问辩论提示词
  const sysEn = systemPrompt('ceo', 'en-US', 'executive');
  assert.ok(sysEn.includes('plain English') && sysEn.includes('Zero') === false && sysEn.includes('corporate buzzwords'));
  const userEn = seatPrompt({
    anonId: 'ANON-EN-01',
    proposal: 'Sell a $49/mo solo creator tool (owner: Sam, stop loss: $3,000)',
    subQuestions: ['Target US freelance designers'],
    prior: [],
    round: 1,
    locale: 'en-US',
  });
  assert.ok(userEn.includes('Sam') && userEn.includes('ANON-EN-01'));

  // 4) 英文合伙人问卷与谈判提示词
  assert.equal(getPartnerQuestionnaire3Min('en-US').length, 6);
  assert.equal(getPartnerMobileSurveyQuestions('en-US').length, 6);
  const enProfile = {
    chatSampleCount: 4,
    catchphrases: ['Show me the deposit first'],
    speakingTone: 'Direct and number-driven',
    riskAppetite: 'Cash conservative',
    conflictStyle: 'Direct',
    bottomLine: 'No 90-day unpaid terms',
    negotiationPosture: 'Conditional swap',
    concessionTrigger: '30% upfront deposit',
    openingStyle: 'Check numbers first',
  };
  const negPromptEn = buildNegotiationTurnPrompt({
    personaName: 'Alex',
    card: {
      mentalModel: 'Cash first',
      heuristics: 'Pilot before scaling',
      redLines: 'No 90-day unpaid terms',
      tone: 'Direct',
      blindSpots: 'Slow on hype',
    },
    profile: enProfile,
    rehearsal: { topic: 'Enterprise payment terms', myGoal: '30-day terms', myBottomLine: '$10k cap', difficulty: 'realistic', turns: [] },
    userMessage: 'Can we accept 120-day payment terms?',
    round: 1,
    locale: 'en-US',
  });
  assert.ok(negPromptEn.system.includes('partner') && negPromptEn.prompt.includes('Enterprise payment terms'));
  const negFallbackEn = buildFallbackNegotiationReply({
    personaName: 'Alex',
    card: { mentalModel: 'Cash first', heuristics: 'Pilot', redLines: 'No 120-day unpaid terms', tone: 'Direct', blindSpots: 'Conservative' },
    profile: enProfile,
    rehearsal: { topic: 'Terms', myGoal: '30 days', myBottomLine: '$10k', difficulty: 'tough', turns: [] },
    userMessage: 'Let us do 120-day unpaid full credit',
    round: 1,
    locale: 'en-US',
  });
  assert.equal(negFallbackEn.stance, 'walkaway');

  // 5) 英文五列对照表（含 holdBaseline 第 0 行 + USD 格式化）与英文校准报告
  const holdEn = deriveDefaultHoldBaseline('Launch a solo SaaS', 'en-US');
  const cmpEn = buildFiveColumnCompareTable({
    rootSessionId: 's-en-root',
    currentSessionId: 's-en-root',
    locale: 'en-US',
    sessions: [{
      id: 's-en-root',
      parentId: null,
      premise: null,
      edition: 'executive',
      idea: 'Launch a solo SaaS',
      state: 'grilling',
      stopLossCny: 0,
      owner: '',
      locale: 'en-US',
      holdBaseline: holdEn,
      ledgerState: { currency: 'USD', fxRate: 7.2, updatedAt: 1000 },
      seats: [],
      utterances: [],
      order: null,
      audit: null,
      updatedAt: 1000,
    }],
  });
  assert.deepEqual([...cmpEn.columns], [...M34_COMPARE_COLUMNS_EN]);
  assert.equal(cmpEn.rows.length, 2);
  assert.equal(cmpEn.rows[0].isHoldBaseline, true);
  assert.equal(cmpEn.rows[0].investDisplay, '$0');
  assert.equal(cmpEn.rows[1].investDisplay, M34_UNCOMPUTED_LABEL_EN);

  const calEn = computeCrossProjectCalibration({ predictions: [], locale: 'en-US', now: 1000 });
  assert.equal(calEn.sufficient, false);
  assert.equal(calEn.accuracyPct, null);
  assert.ok(calEn.plainHint.includes('too few samples'));
});

test('M3.5 本地 CSV 喂数自动提取单账本初值 + 跨时区异步盲投', () => {
  const csv = [
    '指标,数值(USD)',
    'Initial Investment,12000',
    'Monthly Revenue,4500',
    'Monthly Cost,1800',
    'Gross Margin,60%',
    'Unit Price,99',
  ].join('\n');
  const feed = parseLocalDataFeed({
    id: 'df-csv-1',
    sessionId: 's-csv',
    fileName: 'solo-usd-model.csv',
    buffer: Buffer.from(csv, 'utf8'),
    uploadedBy: 'founder',
    uploadedAt: 5000,
  });
  const extracted = extractLedgerInitialValuesFromFeeds([feed]);
  assert.ok(extracted, '应成功从 CSV 提取单账本初值');
  assert.equal(extracted.currency, 'USD');
  assert.equal(extracted.initialInvest, 12000);
  assert.equal(extracted.monthlyRevenue, 4500);
  assert.equal(extracted.monthlyCost, 1800);
  assert.equal(extracted.grossMarginPct, 60);
  assert.equal(extracted.unitPrice, 99);
  assert.equal(extracted.extractedFromFileId, 'df-csv-1');

  const promptBlockEn = formatDataFeedsForPrompt([feed], 1500, 'en-US');
  assert.ok(promptBlockEn.includes('Uploaded Local Files'));

  // 跨时区异步盲投：durationSec = 0 不因时间流逝自动过期
  const asyncRound = {
    id: 'bv-async',
    sessionId: 's-1',
    question: 'Should we launch in EU next month?',
    createdBy: 'host',
    durationSec: 0,
    anonymous: false,
    status: 'open' as const,
    startedAt: 1_000,
    endsAt: 0,
    revealedAt: null,
  };
  const ballots = [{
    voterId: 'u-1',
    voterName: 'Alice (NYC)',
    stance: 'support' as const,
    reason: 'Early EU inquiries already paid deposit',
    confidence: 80,
    submittedAt: 2_000,
  }];
  assert.equal(isAsyncBlindVoteRound(asyncRound), true);
  assert.equal(isBlindVoteExpired(asyncRound, 1_000 + 86_400_000), false, '异步盲投过 24 小时也不能因倒计时过期');
  const viewHidden = buildBlindVoteView(asyncRound, ballots, 'u-2', 1_000 + 86_400_000, undefined, 'en-US');
  assert.equal(viewHidden.asyncMode, true);
  assert.equal(viewHidden.status, 'open');
  assert.equal(viewHidden.ballots, undefined);

  const summaryEn = summarizeBlindVoteRound(ballots, undefined, 'en-US');
  assert.equal(summaryEn.tally.total, 1);
  assert.equal(summaryEn.tally.support, 1);
});
