import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudiencePanelSpec, AudienceSegment, PersonaSample } from '@arkhe/shared-contracts';
import {
  AUDIENCE_BATCH_SIZE,
  calibrateK,
  detectInconsistency,
  formatAudienceBrief,
  formatAudienceOpponentsBrief,
  mulberry32,
  pickDeepDive,
  quotaSample,
  simulateAudience,
  vanWestendorp,
  vwQuestionOrder,
  willingness,
} from './audience.js';
import { deriveAudienceDraft } from './audienceDraft.js';

const SEGMENTS: AudienceSegment[] = [
  {
    id: 'core',
    label: '高频写字楼白领',
    share: 0.35,
    inMarket: true,
    ageGroup: '25-35',
    cityTier: '一线城市',
    incomeBand: '月入 1.5-3 万',
    currentAlternative: '连锁咖啡店',
    priceSensitivity: 'medium',
  },
  {
    id: 'budget',
    label: '价格敏感上班族',
    share: 0.4,
    inMarket: true,
    ageGroup: '22-30',
    cityTier: '一线城市',
    incomeBand: '月入 8k-1.5 万',
    currentAlternative: '便利店咖啡',
    priceSensitivity: 'high',
  },
  {
    id: 'out',
    label: '不喝咖啡人群',
    share: 0.25,
    inMarket: false,
    ageGroup: '20-50',
    cityTier: '一线城市',
    incomeBand: '各收入层',
    currentAlternative: '只喝茶水',
    priceSensitivity: 'high',
  },
];

test('deriveAudienceDraft：从 Grill 第 1 问派生估算草稿且全部标 estimated', () => {
  const draft = deriveAudienceDraft({
    idea: '写字楼自助现磨咖啡月卡',
    answer1: '上海和北京一线城市写字楼 25-40 岁白领每天买咖啡',
    locale: 'zh-CN',
    edition: 'executive',
  });
  assert.equal(draft.estimated, true);
  assert.ok(draft.segments.length >= 2);
  assert.ok(draft.segments.every((s) => s.estimated === true));
  assert.ok(draft.segments.some((s) => s.inMarket === false));
  const sum = draft.segments.reduce((acc, s) => acc + s.share, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
});

test('quotaSample：同一 seed 两次完全一致、最大余数法 Σquota=N、非目标人群强制 never', () => {
  const rng1 = mulberry32(42);
  const rng2 = mulberry32(42);
  assert.deepEqual([rng1(), rng1(), rng1()], [rng2(), rng2(), rng2()]);

  const a = quotaSample({ sampleSize: 60, seed: 20261213, segments: SEGMENTS });
  const b = quotaSample({ sampleSize: 60, seed: 20261213, segments: SEGMENTS });
  assert.deepEqual(a, b);
  assert.equal(a.length, 60);
  assert.equal(a.filter((x) => x.segmentId === 'core').length, 21);
  assert.equal(a.filter((x) => x.segmentId === 'budget').length, 24);
  assert.equal(a.filter((x) => x.segmentId === 'out').length, 15);
  for (const s of a.filter((x) => !x.inMarket)) {
    assert.equal(s.intent, 'never');
  }

  // 非整除 N=61 同样严格满足 Σquota = N
  const odd = quotaSample({ sampleSize: 61, seed: 7, segments: SEGMENTS });
  assert.equal(odd.length, 61);
});

test('vanWestendorp：线性插值交点落在价格区间内，且四问顺序按 seed 确定性打乱', () => {
  const rows = [
    { tooCheap: 10, bargain: 18, expensive: 30, tooExpensive: 42 },
    { tooCheap: 12, bargain: 20, expensive: 34, tooExpensive: 46 },
    { tooCheap: 14, bargain: 22, expensive: 36, tooExpensive: 50 },
    { tooCheap: 15, bargain: 24, expensive: 38, tooExpensive: 55 },
    { tooCheap: 16, bargain: 26, expensive: 40, tooExpensive: 60 },
  ];
  const res = vanWestendorp(rows);
  assert.ok(res);
  assert.ok(res.pmc >= 10 && res.pme <= 60);
  assert.ok(res.pmc <= res.opp && res.opp <= res.pme, JSON.stringify(res));

  const o1 = vwQuestionOrder(123, 0);
  const o2 = vwQuestionOrder(123, 0);
  assert.deepEqual(o1, o2);
  assert.equal(o1.length, 4);
  assert.deepEqual([...o1].sort(), ['bargain', 'expensive', 'tooCheap', 'tooExpensive']);
});

test('willingness 双重折算与 calibrateK 贝叶斯更新精度', () => {
  const w = willingness({ certain: 20, probable: 20, maybe: 10, unlikely: 5, never: 5, total: 60 }, 0.5);
  // upper = (20*0.75 + 20*0.25)/60 = 20/60 = 0.3333
  assert.ok(Math.abs(w.upper - 20 / 60) < 1e-4);
  assert.ok(Math.abs(w.lower - (20 / 60) * 0.5) < 1e-4);

  // calibrateK(0.5, 0.3, 20) = (20*0.5 + 20*0.3) / 40 = 0.4
  assert.ok(Math.abs(calibrateK(0.5, 0.3, 20) - 0.4) < 1e-12);
  // calibrateK(0.4, 0.8, 10) = (20*0.4 + 10*0.8) / 30 = 16/30
  assert.ok(Math.abs(calibrateK(0.4, 0.8, 10) - 16 / 30) < 1e-12);
});

test('detectInconsistency：三项黄牌分别精确触发（单档/熵、理由雷同、双通道分歧）', () => {
  const baseSample = (id: string, over: Partial<PersonaSample>): PersonaSample => ({
    id,
    segmentId: 'core',
    inMarket: true,
    ageGroup: '25-35',
    cityTier: '一线城市',
    incomeBand: '中高',
    currentAlternative: '瑞幸',
    priceSensitivity: 'medium',
    ...over,
  });

  // 1) 单档 > 60% & 低熵
  const singleBucket = Array.from({ length: 10 }, (_, i) =>
    baseSample(`p-${i}`, { intent: i < 8 ? 'certain' : 'probable', reason: `独特理由编号${i}，看重品质${i * 7}和距离${i * 3}` }),
  );
  const w1 = detectInconsistency(singleBucket).warnings;
  assert.ok(w1.some((w) => w.code === 'single_bucket_high'));
  assert.ok(w1.some((w) => w.code === 'low_entropy'));

  // 2) 理由雷同 > 30%（Jaccard > 0.6）
  const intents: PersonaSample['intent'][] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
  const echoed = Array.from({ length: 10 }, (_, i) =>
    baseSample(`p-${i}`, {
      intent: intents[i % 5],
      reason: '这个产品价格合适而且每天上班顺路就能买到非常方便值得尝试',
    }),
  );
  const w2 = detectInconsistency(echoed).warnings;
  assert.ok(w2.some((w) => w.code === 'reason_echo'));

  // 3) 双通道购买率差 > 20 个百分点
  const split = [
    ...Array.from({ length: 10 }, (_, i) => baseSample(`d-${i}`, { channel: 'dsh', intent: i < 9 ? 'certain' : 'maybe', reason: `DSH独立观点${i}不同维度` })),
    ...Array.from({ length: 10 }, (_, i) => baseSample(`c-${i}`, { channel: 'claude-cli', intent: i < 2 ? 'probable' : 'unlikely', reason: `Claude独立看法${i}另一角度` })),
  ];
  const r3 = detectInconsistency(split);
  assert.ok(r3.warnings.some((w) => w.code === 'channel_divergence'));
  assert.ok(r3.channelComparison && r3.channelComparison.diffPctPoints > 20);
});

test('simulateAudience：每批 ≤5 人、黄牌最多重抽一次并外扩区间 20%、输出 9 条深访与 48h Prediction', async () => {
  const spec: AudiencePanelSpec = {
    sessionId: 'sess-aud-1',
    proposal: '写字楼自助咖啡机月卡',
    locale: 'zh-CN',
    edition: 'executive',
    sampleSize: 20,
    seed: 100,
    segments: SEGMENTS,
  };

  let callCount = 0;
  let maxBatchSize = 0;
  const result = await simulateAudience(spec, {
    now: () => 1_700_000_000_000,
    callBatch: async ({ prompt }) => {
      callCount++;
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      maxBatchSize = Math.max(maxBatchSize, ids.length);
      // 故意让所有受访者都报 certain 且理由雷同，稳定触发黄牌并验证最多重抽一次
      return JSON.stringify(
        ids.map((id) => ({
          id,
          intent: 'certain',
          reason: '写字楼下买咖啡非常方便每天都要喝一杯',
          trustBlocker: '担心豆子不新鲜',
          switchingCost: '习惯了楼下门店',
          vw: { tooCheap: 8, bargain: 15, expensive: 25, tooExpensive: 35 },
        })),
      );
    },
  });

  // 20 人里 15 人 inMarket，按双通道分组（8 人 dsh → 2 批，7 人 claude-cli → 2 批），每轮 4 批，重抽 1 次共 8 批
  assert.ok(maxBatchSize <= AUDIENCE_BATCH_SIZE);
  assert.equal(result.summary.resampled, true);
  assert.equal(callCount, 8, '命中黄牌后最多重抽一次，绝不无限重试');
  assert.ok(result.summary.warnings.length > 0);
  assert.equal(result.summary.simulated, true);
  assert.equal(result.summary.label, '模拟，非实证');
  assert.ok(result.summary.priceRange && result.summary.priceRange.pmc <= result.summary.priceRange.opp && result.summary.priceRange.opp <= result.summary.priceRange.pme);
  assert.ok(pickDeepDive(result.samples).length <= 9);
  assert.equal(result.predictions.length, 1);
  assert.equal(result.predictions[0].dueAt - result.predictions[0].lockedAt, 48 * 3_600_000);
  assert.equal(result.predictions[0].prob, result.summary.willingness.lower);
  assert.ok(Buffer.byteLength(JSON.stringify(result.summary), 'utf8') < 4096, 'summary 体积应 < 4KB');

  // 简报 ≤ 300 字且标明“模拟，非实证”
  const brief = formatAudienceBrief(result.summary);
  assert.ok([...brief].length <= 300);
  assert.match(brief, /模拟，非实证/);
});

test('simulateAudience：importedSamples 回灌对照、偏差 >20pp 触发 real_sim_divergence、无 intent 不编造购买率', async () => {
  const mkCallBatch = () => async ({ prompt }: { prompt: string }) => {
    const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
    const intents: PersonaSample['intent'][] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
    const letters = (n: number) => 'z' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);
    return JSON.stringify(ids.map((id, i) => ({
      id,
      intent: intents[i % 5],
      reason: `${letters(i)} ${letters(i + 40)} ${letters(i + 80)} 独立评价`,
      trustBlocker: '配送准时率',
      switchingCost: '习惯现有品牌',
      vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 42 + i },
    })));
  };

  // 1) 带 intent 的真实导入样本（0% 购买 vs 合成 ~40% → 差 >20pp 触发 real_sim_divergence）
  const withIntent = await simulateAudience(
    {
      sessionId: 'sess-imp-1',
      proposal: '写字楼自助咖啡机月卡',
      locale: 'zh-CN',
      edition: 'executive',
      sampleSize: 20,
      seed: 12,
      segments: SEGMENTS,
      importedSamples: [
        {
          id: 'imp-1', segmentId: 'imported', inMarket: true, ageGroup: '25-35', cityTier: '一线',
          incomeBand: '中高', currentAlternative: '手冲', priceSensitivity: 'high',
          intent: 'unlikely', reason: '售后响应慢', trustBlocker: '售后响应慢',
        },
        {
          id: 'imp-2', segmentId: 'imported', inMarket: true, ageGroup: '30-40', cityTier: '一线',
          incomeBand: '高', currentAlternative: '星巴克', priceSensitivity: 'medium',
          intent: 'never', reason: '机器维护卫生堪忧', trustBlocker: '机器卫生顾虑',
        },
      ],
    },
    { callBatch: mkCallBatch() },
  );
  assert.ok(withIntent.summary.realSampleComparison);
  assert.equal(withIntent.summary.realSampleComparison.count, 2);
  assert.equal(withIntent.summary.realSampleComparison.realBuyRate, 0);
  assert.ok(withIntent.summary.realSampleComparison.diffPctPoints > 20);
  assert.match(withIntent.summary.realSampleComparison.note, /真实导入样本 vs 合成模拟对照/);
  assert.ok(withIntent.summary.warnings.some((w) => w.code === 'real_sim_divergence'));
  assert.ok(withIntent.summary.topTrustBlockers.includes('售后响应慢'));
  assert.ok(withIntent.evidence.some((e) => e.kind === 'audience_simulation' && /真实导入样本 2 条/.test(e.summary)));
  assert.ok(withIntent.evidence.some((e) => e.kind === 'user_import' && e.simulated === false));

  // 2) 无 intent 字段的真实导入样本：记录样本数与顾虑，不编造购买率、不报 real_sim_divergence
  const withoutIntent = await simulateAudience(
    {
      sessionId: 'sess-imp-2',
      proposal: '写字楼自助咖啡机月卡',
      locale: 'zh-CN',
      edition: 'executive',
      sampleSize: 20,
      seed: 12,
      segments: SEGMENTS,
      importedSamples: [
        {
          id: 'imp-1', segmentId: 'imported', inMarket: true, ageGroup: '25-35', cityTier: '一线',
          incomeBand: '中高', currentAlternative: '手冲', priceSensitivity: 'high',
          reason: '担心高峰期排队太久',
        },
      ],
    },
    { callBatch: mkCallBatch() },
  );
  assert.equal(withoutIntent.summary.realSampleComparison, undefined);
  assert.ok(!withoutIntent.summary.warnings.some((w) => w.code === 'real_sim_divergence'));
  assert.ok(withoutIntent.summary.topTrustBlockers.includes('担心高峰期排队太久'));
  assert.ok(withoutIntent.evidence.some((e) => e.kind === 'audience_simulation' && /真实导入样本 1 条/.test(e.summary)));
});

test('simulateAudience：单批失败自动切另一通道重试 1 次、进度回调 onProgress、双通道全失败才抛错', async () => {
  const spec: AudiencePanelSpec = {
    sessionId: 'sess-failover',
    proposal: '智能记账助手',
    locale: 'zh-CN',
    edition: 'executive',
    sampleSize: 20,
    seed: 9,
    segments: SEGMENTS,
  };
  let dshFailedOnce = false;
  const usedChannels: string[] = [];
  const progressEvents: Array<{ completed: number; total: number; failedBatches: number }> = [];
  const letters = (n: number) => 'q' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);
  const intents: PersonaSample['intent'][] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];

  const res = await simulateAudience(spec, {
    availableChannels: ['dsh', 'claude-cli'],
    onProgress: (p) => progressEvents.push(p),
    callBatch: async ({ channel, prompt }) => {
      usedChannels.push(channel);
      if (channel === 'dsh' && !dshFailedOnce) {
        dshFailedOnce = true;
        throw new Error('dsh transient 502');
      }
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      return JSON.stringify(ids.map((id, i) => ({
        id,
        intent: intents[i % 5],
        reason: `${letters(i)} ${letters(i + 50)} ${letters(i + 100)} 正常理由`,
        trustBlocker: '数据隐私',
        vw: { tooCheap: 10 + i, bargain: 20 + i, expensive: 30 + i, tooExpensive: 40 + i },
      })));
    },
  });

  assert.equal(dshFailedOnce, true);
  assert.ok(usedChannels.filter((c) => c === 'claude-cli').length >= 3, 'dsh 失败的批次应自动切换到 claude-cli 重试成功');
  assert.ok(!res.summary.warnings.some((w) => w.code === 'partial_batch_failed'));
  assert.ok(progressEvents.length >= 4);
  assert.equal(progressEvents.at(-1)!.failedBatches, 0);
  assert.equal(progressEvents.at(-1)!.completed, progressEvents.at(-1)!.total);

  // 全批失败必须抛出错误以触发上层整场降级
  await assert.rejects(
    simulateAudience(spec, {
      callBatch: async () => { throw new Error('all down'); },
    }),
    /all down/,
  );
});

test('simulateAudience：VW 全局问序不撞车、乱序脏样本剔除计入 invalidVwCount、zh-TW 统一 CNY、脱敏占位符还原与反对者摘要', async () => {
  const ordersByChannel: Record<string, string[]> = { dsh: [], 'claude-cli': [] };
  const promptsSeen: string[] = [];
  const letters = (n: number) => 'm' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);
  const intents: PersonaSample['intent'][] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];

  const twRes = await simulateAudience(
    {
      sessionId: 'sess-tw-red',
      proposal: '王总计划投入 50万元 做企业 SaaS 工具',
      locale: 'zh-TW',
      edition: 'executive',
      sampleSize: 20,
      seed: 77,
      segments: SEGMENTS,
    },
    {
      availableChannels: ['dsh', 'claude-cli'],
      callBatch: async ({ channel, prompt }) => {
        promptsSeen.push(prompt);
        assert.ok(!prompt.includes('王总'), '发出前人名必须脱敏');
        assert.ok(!prompt.includes('50万元'), '发出前金额必须脱敏');
        const personPh = /\[PERSON_\d+\]/.exec(prompt)?.[0] ?? '';
        const amountPh = /\[AMOUNT_\d+\]/.exec(prompt)?.[0] ?? '';
        for (const m of prompt.matchAll(/价格四问顺序:\[([^\]]+)\]/g)) {
          ordersByChannel[channel].push(m[1]);
        }
        const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        return JSON.stringify(ids.map((id, i) => ({
          id,
          intent: intents[i % 5],
          reason: `${letters(i)} ${letters(i + 30)} ${letters(i + 70)} 对 ${personPh} 的方案预算 ${amountPh} 存疑`,
          trustBlocker: `${personPh} 团队交付经验不足`,
          switchingCost: `前期要花 ${amountPh} 迁移旧系统`,
          // 每批第 0 人故意给乱序 VW（tooCheap > bargain），验证被剔除并计入 invalidVwCount
          vw: i === 0
            ? { tooCheap: 90, bargain: 10, expensive: 20, tooExpensive: 30 }
            : { tooCheap: 10 + i, bargain: 20 + i, expensive: 30 + i, tooExpensive: 40 + i },
        })));
      },
    },
  );

  // 双通道首批问序不得完全撞车
  assert.ok(ordersByChannel.dsh.length > 0 && ordersByChannel['claude-cli'].length > 0);
  assert.notDeepEqual(ordersByChannel.dsh.slice(0, 5), ordersByChannel['claude-cli'].slice(0, 5));
  // 乱序脏样本被剔除并统计（4 批每批第 0 人 → invalidVwCount === 4）
  assert.equal(twRes.summary.invalidVwCount, 4);
  assert.ok(twRes.summary.priceRange);
  // zh-TW 统一使用 CNY
  assert.equal(twRes.summary.priceRange.currency, 'CNY');
  // 脱敏占位符在 reason / trustBlocker / switchingCost 中全部还原
  const responded = twRes.samples.filter((s) => s.inMarket);
  assert.ok(responded.every((s) => (s.reason ?? '').includes('王总') && (s.reason ?? '').includes('50万元')));
  assert.ok(responded.every((s) => (s.trustBlocker ?? '').includes('王总')));
  assert.ok(responded.every((s) => (s.switchingCost ?? '').includes('50万元')));

  // 反对者摘要 ≤ 250 字且含“模拟，非实证”与顾虑
  const oppBrief = formatAudienceOpponentsBrief(twRes.summary);
  assert.ok([...oppBrief].length <= 250);
  assert.match(oppBrief, /模拟，非实证/);
  assert.match(oppBrief, /核心顾虑/);

  // en-US 使用 USD
  const enRes = await simulateAudience(
    {
      sessionId: 'sess-en',
      proposal: 'Team scheduling tool',
      locale: 'en-US',
      edition: 'executive',
      sampleSize: 10,
      seed: 5,
      segments: SEGMENTS,
    },
    {
      callBatch: async ({ prompt }) => {
        const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        return JSON.stringify(ids.map((id, i) => ({
          id,
          intent: intents[i % 5],
          reason: `${letters(i)} ${letters(i + 30)} ${letters(i + 70)} clear value`,
          vw: { tooCheap: 10, bargain: 20, expensive: 30, tooExpensive: 40 },
        })));
      },
    },
  );
  assert.equal(enRes.summary.priceRange?.currency, 'USD');
});

test('simulateAudience：黄牌定向补抽切换异构通道并在 prompt 强调反方与真实预算硬约束', async () => {
  const promptsByPass: Array<{ channel: string; prompt: string }> = [];
  const res = await simulateAudience(
    {
      sessionId: 'sess-supp-prompt',
      proposal: '智能健身镜月费会员',
      locale: 'zh-CN',
      edition: 'executive',
      sampleSize: 60,
      seed: 88,
      segments: SEGMENTS,
    },
    {
      availableChannels: ['dsh', 'claude-cli'],
      callBatch: async ({ channel, prompt }) => {
        promptsByPass.push({ channel, prompt });
        const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        return JSON.stringify(ids.map((id) => ({
          id,
          intent: 'certain',
          reason: '每天在家跟着练非常方便愿意马上买单',
          trustBlocker: '占用客厅空间',
          vw: { tooCheap: 50, bargain: 100, expensive: 180, tooExpensive: 260 },
        })));
      },
    },
  );
  assert.equal(res.summary.resampled, true);
  assert.equal(res.summary.sampleSize, 60);
  const suppCalls = promptsByPass.slice(10);
  assert.ok(suppCalls.length >= 1 && suppCalls.length <= 4);
  assert.ok(suppCalls.every((c) => c.prompt.includes('独立反方视角') && c.prompt.includes('真实预算硬约束')));
});
