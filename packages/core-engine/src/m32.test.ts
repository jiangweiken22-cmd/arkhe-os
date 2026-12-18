import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADVISOR_TAGLINES,
  BUSINESS_TEMPLATES,
  buildSeatsForBusinessTemplate,
  canDeliverCoachNote,
  COACH_SYSTEM_PROMPT,
  detectBusinessTemplate,
  evaluateCoachTriggers,
  filterCoachNotesForViewer,
  generatePrivateCoachNote,
  getAdvisorTagline,
  validateCoachReply,
} from './index.js';
import type { CoachNote } from '@arkhe/shared-contracts';

test('M3.2 + M3.5 7 大白话生意顾问团模板：覆盖全部 7 套人话名（含独立主理人与跨区业务）与席位人话名', () => {
  assert.equal(BUSINESS_TEMPLATES.length, 7);
  const labels = BUSINESS_TEMPLATES.map((t) => t.label);
  assert.deepEqual(labels, [
    '做软件 / AI 产品',
    '卖给企业',
    '网上卖货',
    '开店做餐饮',
    '做教育培训',
    '做硬件 / 卖到国外',
    '独立主理人与跨区业务',
  ]);

  // 自动识别 7 套模板
  assert.equal(detectBusinessTemplate('给现有 SaaS 加一个 AI 付费包').id, 'software_ai');
  assert.equal(detectBusinessTemplate('卖给企业客户的招投标定制合同系统').id, 'tob_enterprise');
  assert.equal(detectBusinessTemplate('在抖音和小红书直播带货卖零食').id, 'ecommerce_consumer');
  assert.equal(detectBusinessTemplate('在社区开一家 24 小时咖啡自习室门店').id, 'offline_store');
  assert.equal(detectBusinessTemplate('做考证培训训练营和知识付费课程').id, 'education_training');
  assert.equal(detectBusinessTemplate('做智能硬件开模量产并出口欧美亚马逊').id, 'hardware_overseas');
  assert.equal(detectBusinessTemplate('我一个人做独立工作室，接海外客户远程交付并收美元').id, 'solo_crossborder');

  // 验证 ToB 自动配「跑单子的人」，实体/电商自动配「管货和交付的人」，以及「拉客户的人」「做产品的人」「挑剔的买家」「你的头号对手」「管钱的人」
  const tobSeats = buildSeatsForBusinessTemplate('tob_enterprise');
  assert.ok(tobSeats.some((s) => s.name === '跑单子的人'));
  assert.ok(tobSeats.some((s) => s.name === '管钱的人'));
  assert.ok(tobSeats.some((s) => s.name === '挑剔的买家'));

  const storeSeats = buildSeatsForBusinessTemplate('offline_store');
  assert.ok(storeSeats.some((s) => s.name === '拉客户的人'));
  assert.ok(storeSeats.some((s) => s.name === '管货和交付的人'));
  assert.ok(storeSeats.some((s) => s.name === '挑剔的买家'));

  const aiSeats = buildSeatsForBusinessTemplate('software_ai');
  assert.ok(aiSeats.some((s) => s.name === '做产品的人'));
  assert.ok(aiSeats.some((s) => s.name === '你的头号对手'));
  assert.ok(aiSeats.some((s) => s.name === '做技术的人'));

  // 全部顾问均有白话一行自我介绍
  assert.ok(ADVISOR_TAGLINES.ceo.includes('三年后'));
  assert.ok(getAdvisorTagline('guest:cmo').includes('一个客户要花多少钱'));
  assert.ok(getAdvisorTagline('guest:rival').includes('三个月把你抄走'));
});

test('M3.2 私密心智教练：Opus §五 5 项触发判据全部精确命中与无信号零打扰', () => {
  assert.ok(COACH_SYSTEM_PROMPT.includes('你是源策的私密顾问，只跟发起人一个人说话'));
  assert.ok(COACH_SYSTEM_PROMPT.includes('第一句：把事和人分开'));
  assert.ok(COACH_SYSTEM_PROMPT.includes('第二句：给 1–2 条保住初心的变通路径'));
  assert.ok(COACH_SYSTEM_PROMPT.includes('第三句：分开"管不了的"和"能动手的"'));

  // 无任何触发信号时绝不出现
  const calm = evaluateCoachTriggers({
    verdict: 'go',
    opposeCount: 0,
    userTexts: ['我想试着卖一款小工具，先投 5000 元看看'],
    recentSetbackCount7d: 0,
    localHour: 14,
    isIrreversible: false,
  });
  assert.equal(calm.triggered, false);

  // 1) 方案被否（graveyard / blocked / pilot + ≥2 反对）
  assert.ok(evaluateCoachTriggers({ verdict: 'blocked', userTexts: [], localHour: 14 }).reasons.includes('verdict_rejected'));
  assert.ok(evaluateCoachTriggers({ verdict: 'pilot', opposeCount: 2, userTexts: [], localHour: 14 }).reasons.includes('verdict_rejected'));

  // 2) 沉没成本（关键词 + 金额）
  assert.ok(
    evaluateCoachTriggers({
      userTexts: ['我已经投了 35 万进去，实在舍不得停手'],
      localHour: 15,
      isIrreversible: false,
    }).reasons.includes('sunk_cost'),
  );
  // 只有情绪词没有金额不触发沉没成本
  assert.equal(
    evaluateCoachTriggers({
      userTexts: ['我有点舍不得'],
      localHour: 15,
      isIrreversible: false,
    }).reasons.includes('sunk_cost'),
    false,
  );

  // 3) 抢跑焦虑
  assert.ok(
    evaluateCoachTriggers({
      userTexts: ['别人都在做了，再不做就晚了，窗口期马上没了'],
      localHour: 15,
      isIrreversible: false,
    }).reasons.includes('fomo_rush'),
  );

  // 4) 近 7 天连续受挫 ≥2 次
  assert.ok(
    evaluateCoachTriggers({
      userTexts: ['再试一个方案'],
      recentSetbackCount7d: 2,
      localHour: 15,
      isIrreversible: false,
    }).reasons.includes('repeated_setback'),
  );

  // 5) 深夜 23:00–05:00 + 不可逆大决定
  assert.ok(
    evaluateCoachTriggers({
      userTexts: ['准备明天签三年长约付 20 万押金'],
      localHour: 1,
      isIrreversible: true,
    }).reasons.includes('late_night_irreversible'),
  );
});

test('M3.2 私密心智教练：频控、模型故障静默跳过（零生硬兜底）与发起人身份严格过滤', async () => {
  // 1) 正常触发 + 合法回复 → 成功产出
  const validReply =
    '被卡住的是「先垫 6 个月货款」这一条，不是你看中的这个客户群——那部分顾问团也认了。\n\n同一批客户，先只卖最贵那个型号、收全款，两周就能见分晓。\n\n对方回款节奏你现在管不了，先放着。48 小时内能动的只有一件：给那三个老客户打电话问收全款能不能接。';
  const okCheck = validateCoachReply(validReply);
  assert.equal(okCheck.ok, true);

  const delivered = await generatePrivateCoachNote(
    {
      sessionId: 's-coach-1',
      initiatorId: 'founder-alice',
      idea: '扩建仓库垫资做大客户',
      verdict: 'blocked',
      userTexts: ['我已经投了 50 万，不甘心停'],
      existingNotes: [],
      currentRound: 1,
      localHour: 16,
    },
    async () => ({ text: validReply, model: 'claude-opus-5-5', channel: 'claude-cli' }),
  );
  assert.ok(delivered);
  assert.equal(delivered.initiatorId, 'founder-alice');

  // 2) 频控：同轮次（间隔 <1 轮）不允许再发；最多 2 次；已关闭不再发
  assert.equal(canDeliverCoachNote({ existingNotes: [delivered], currentRound: 1 }), false);
  assert.equal(canDeliverCoachNote({ existingNotes: [delivered], currentRound: 2 }), true);
  assert.equal(canDeliverCoachNote({ existingNotes: [delivered, { ...delivered, id: 'n2', round: 2 }], currentRound: 3 }), false);
  assert.equal(canDeliverCoachNote({ existingNotes: [{ ...delivered, dismissed: true }], currentRound: 2 }), false);
  assert.equal(canDeliverCoachNote({ existingNotes: [], currentRound: 1, preference: { enabled: false, dismissCount: 2 } }), false);

  // 3) 模型故障 → 静默跳过返回 null（绝不输出生硬兜底安慰）
  const failed = await generatePrivateCoachNote(
    {
      sessionId: 's-coach-2',
      initiatorId: 'founder-alice',
      idea: '开店',
      verdict: 'graveyard',
      userTexts: ['已经投了 20 万'],
      existingNotes: [],
      currentRound: 1,
      localHour: 14,
    },
    async () => {
      throw new Error('channel timeout');
    },
  );
  assert.equal(failed, null);

  // 4) 模型输出违禁鸡汤（"我理解你的感受""加油"）→ 校验拦截并静默跳过
  const clicheRejected = await generatePrivateCoachNote(
    {
      sessionId: 's-coach-3',
      initiatorId: 'founder-alice',
      idea: '开店',
      verdict: 'graveyard',
      userTexts: ['已经投了 20 万'],
      existingNotes: [],
      currentRound: 1,
      localHour: 14,
    },
    async () => ({ text: '我理解你的感受，别灰心，加油！失败是成功之母。', model: 'm', channel: 'dsh' }),
  );
  assert.equal(clicheRejected, null);

  // 5) 服务端按发起人身份过滤：其他参会人（colleague-bob / null）返回 undefined，彻底不存在
  const notes: CoachNote[] = [delivered];
  assert.equal(filterCoachNotesForViewer(notes, 'founder-alice', 'founder-alice')?.length, 1);
  assert.equal(filterCoachNotesForViewer(notes, 'founder-alice', 'colleague-bob'), undefined);
  assert.equal(filterCoachNotesForViewer(notes, 'founder-alice', null), undefined);
});
