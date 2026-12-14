// M1.7 目标人群模拟 · 边界与契约测试（DeepSeek Flash 批量补齐，2026-12-14）
// 标注 [P0契约·待实现] 的两条为 Neon P0 修复的验收断言：当前 main 上为红，修复落地即绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudiencePanelSpec, AudienceSegment } from '@arkhe/shared-contracts';
import {
  AUDIENCE_BATCH_SIZE,
  calibrateK,
  detectInconsistency,
  formatAudienceBrief,
  quotaSample,
  simulateAudience,
  vanWestendorp,
  willingness,
} from './audience.js';

const CONTRACT = process.env.AUDIENCE_CONTRACT === '1';
const CONTRACT_SKIP = CONTRACT ? false : '待 Neon 实现：设 AUDIENCE_CONTRACT=1 运行（实现后去掉 skip）';

const SEGMENTS: AudienceSegment[] = [
  {
    id: 'core', label: '高频写字楼白领', share: 0.35, inMarket: true,
    ageGroup: '25-35', cityTier: '一线城市', incomeBand: '月入 1.5-3 万',
    currentAlternative: '连锁咖啡店', priceSensitivity: 'medium',
  },
  {
    id: 'budget', label: '价格敏感上班族', share: 0.4, inMarket: true,
    ageGroup: '22-30', cityTier: '一线城市', incomeBand: '月入 8k-1.5 万',
    currentAlternative: '便利店咖啡', priceSensitivity: 'high',
  },
  {
    id: 'out', label: '不喝咖啡人群', share: 0.25, inMarket: false,
    ageGroup: '20-50', cityTier: '一线城市', incomeBand: '各收入层',
    currentAlternative: '只喝茶水', priceSensitivity: 'high',
  },
];

/** 生成互不雷同的理由（纯字母 token，避开 shingles 的数字剔除）。 */
function distinctReason(i: number): string {
  const letters = (n: number) => 'w' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);
  return `${letters(i)} ${letters(i + 60)} ${letters(i + 120)} 觉得还不错`;
}

const INTENTS = ['certain', 'probable', 'maybe', 'unlikely', 'never'] as const;

function makeSpec(sampleSize: number, seed: number): AudiencePanelSpec {
  return {
    sessionId: `sess-boundary-${sampleSize}`,
    proposal: '写字楼自助咖啡机月卡（测试用匿名提案）',
    locale: 'zh-CN',
    edition: 'executive',
    sampleSize,
    seed,
    segments: SEGMENTS,
  };
}

/* ───────────────────────── 现有行为边界（main 上应为绿） ───────────────────────── */

test('quotaSample 边界：N=0 空集、单分段全占、零份额分段被忽略、双通道人数 23/22', () => {
  assert.deepEqual(quotaSample({ sampleSize: 0, seed: 1, segments: SEGMENTS }), []);
  assert.deepEqual(quotaSample({ sampleSize: 10, seed: 1, segments: [] }), []);

  const single = quotaSample({
    sampleSize: 7, seed: 3,
    segments: [{ ...SEGMENTS[0], share: 1, id: 'only' }],
  });
  assert.equal(single.length, 7);
  assert.ok(single.every((s) => s.segmentId === 'only'));

  const withZero = quotaSample({
    sampleSize: 10, seed: 3,
    segments: [...SEGMENTS.slice(0, 2), { ...SEGMENTS[2], id: 'zero', share: 0 }],
  });
  assert.equal(withZero.length, 10);
  assert.equal(withZero.filter((s) => s.segmentId === 'zero').length, 0);

  // 60 人：in-market 45 人，按交替分配 dsh 23 / claude-cli 22；非目标人群无通道且恒 never
  const s60 = quotaSample({ sampleSize: 60, seed: 20261214, segments: SEGMENTS });
  assert.equal(s60.length, 60);
  assert.equal(s60.filter((s) => s.inMarket).length, 45);
  assert.equal(s60.filter((s) => s.channel === 'dsh').length, 23);
  assert.equal(s60.filter((s) => s.channel === 'claude-cli').length, 22);
  for (const s of s60.filter((x) => !x.inMarket)) {
    assert.equal(s.intent, 'never');
    assert.equal(s.channel, undefined);
  }
  // 换 seed 抽样结果不同（确有随机化）
  assert.notDeepEqual(
    quotaSample({ sampleSize: 60, seed: 1, segments: SEGMENTS }),
    quotaSample({ sampleSize: 60, seed: 2, segments: SEGMENTS }),
  );
});

test('vanWestendorp 边界：空输入/全非法返回 null；单点价格收敛；乱序回答被规整；区间不变量恒成立', () => {
  assert.equal(vanWestendorp([]), null);
  assert.equal(vanWestendorp([{ tooCheap: 0, bargain: NaN, expensive: -1, tooExpensive: Infinity }]), null);

  const one = vanWestendorp([{ tooCheap: 20, bargain: 20, expensive: 20, tooExpensive: 20 }]);
  assert.deepEqual(one, { pmc: 20, pme: 20, opp: 20 });

  // 模型把四问答乱序（tooCheap 最大、tooExpensive 只有 20）→ 规整后仍出结果，不崩
  const messy = vanWestendorp([{ tooCheap: 30, bargain: 10, expensive: 100, tooExpensive: 20 }]);
  assert.ok(messy);
  assert.ok(messy.pmc <= messy.opp && messy.opp <= messy.pme);

  // 无效行被剔除后，只用有效行计算
  const mixed = vanWestendorp([
    { tooCheap: 10, bargain: 18, expensive: 30, tooExpensive: 42 },
    { tooCheap: 0, bargain: 0, expensive: 0, tooExpensive: 0 },
    { tooCheap: 12, bargain: 20, expensive: 34, tooExpensive: 46 },
  ]);
  assert.ok(mixed && mixed.pmc <= mixed.opp && mixed.opp <= mixed.pme && mixed.pme <= 46);
});

test('willingness / calibrateK 边界：空分布归零、k 越界钳制、n=0 不更新', () => {
  const zero = willingness({ certain: 0, probable: 0, maybe: 0, unlikely: 0, never: 0, total: 0 }, 0.5);
  assert.deepEqual(zero, { lower: 0, upper: 0, k: 0.5 });

  // 全部 never → 意愿 0
  const none = willingness({ certain: 0, probable: 0, maybe: 0, unlikely: 0, never: 10, total: 10 }, 0.5);
  assert.equal(none.upper, 0);
  assert.equal(none.lower, 0);

  // k 越大下界越高，但永不超过上界
  const d = { certain: 60, probable: 20, maybe: 10, unlikely: 5, never: 5, total: 100 };
  const lo = willingness(d, 0.2);
  const hi = willingness(d, 0.9);
  assert.ok(lo.lower <= hi.lower && hi.lower <= hi.upper && hi.upper <= 1);

  // 贝叶斯校准边界
  assert.equal(calibrateK(0.5, 0.3, 0), 0.5);            // n=0 不更新
  assert.equal(calibrateK(Number.NaN, 0.3, 10), (20 * 0.5 + 10 * 0.3) / 30); // kOld 非法回退 0.5
  assert.equal(calibrateK(0.5, 1.5, 10), (20 * 0.5 + 10 * 1) / 30);          // kObs 钳制到 1
  assert.equal(calibrateK(0.5, -1, 10), (20 * 0.5 + 0) / 30);                 // kObs 钳制到 0
});

test('detectInconsistency 边界：均匀分化样本零黄牌；单通道不产出 channelComparison', () => {
  const mk = (id: string, i: number, channel: 'dsh' | 'claude-cli') => ({
    id, segmentId: 'core', inMarket: true, ageGroup: '25-35', cityTier: '一线城市',
    incomeBand: '中高', currentAlternative: '瑞幸', priceSensitivity: 'medium' as const,
    channel, intent: INTENTS[i % 5], reason: distinctReason(i),
  });
  const diverse = [
    ...Array.from({ length: 10 }, (_, i) => mk(`d-${i}`, i, 'dsh')),
    ...Array.from({ length: 10 }, (_, i) => mk(`c-${i}`, i, 'claude-cli')),
  ];
  const r = detectInconsistency(diverse);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.channelComparison && r.channelComparison.diffPctPoints === 0);

  // 只有单通道 → 无法比较，不产出 channelComparison、不报分歧黄牌
  const single = Array.from({ length: 10 }, (_, i) => mk(`s-${i}`, i, 'dsh'));
  const r1 = detectInconsistency(single);
  assert.equal(r1.channelComparison, undefined);
  assert.ok(!r1.warnings.some((w) => w.code === 'channel_divergence'));
});

test('simulateAudience 60 人结构边界：批次数=Σceil(各通道/5)、单批≤5、两通道 23/22、非目标恒 never、无黄牌不重抽', async () => {
  const spec = makeSpec(60, 20261214);
  const calls: number[] = [];
  const result = await simulateAudience(spec, {
    now: () => 1_700_000_000_000,
    callBatch: async ({ prompt }) => {
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      calls.push(ids.length);
      return JSON.stringify(ids.map((id, i) => ({
        id,
        intent: INTENTS[i % 5],
        reason: distinctReason(i),
        trustBlocker: `顾虑${i % 3 === 0 ? '价格' : i % 3 === 1 ? '质量' : '便利'}`,
        switchingCost: '换一家试试不麻烦',
        vw: { tooCheap: 8 + i, bargain: 15 + i, expensive: 26 + i, tooExpensive: 38 + i },
      })));
    },
  });
  // 45 位 in-market：dsh 23 → 5 批，claude-cli 22 → 5 批；无黄牌 → 只跑一轮
  assert.equal(calls.length, 10, `应恰好 10 批，实际 ${calls.length}`);
  assert.ok(calls.every((n) => n > 0 && n <= AUDIENCE_BATCH_SIZE));
  assert.equal(result.summary.resampled, false);
  assert.equal(result.samples.length, 60);
  assert.equal(result.summary.sampleSize, 60);
  assert.equal(result.summary.inMarketCount, 45);
  assert.equal(result.samples.filter((s) => s.channel === 'dsh').length, 23);
  assert.equal(result.samples.filter((s) => s.channel === 'claude-cli').length, 22);
  for (const s of result.samples.filter((x) => !x.inMarket)) assert.equal(s.intent, 'never');
  for (const s of result.samples.filter((x) => x.inMarket)) {
    assert.ok(s.intent && INTENTS.includes(s.intent));
    assert.ok((s.reason ?? '').length > 0);
  }
  // 48h 预测锁定与 prob=下界
  assert.equal(result.predictions.length, 1);
  assert.equal(result.predictions[0].dueAt - result.predictions[0].lockedAt, 48 * 3_600_000);
  assert.equal(result.predictions[0].prob, result.summary.willingness.lower);
  assert.ok(result.summary.warnings.length === 0);
});

test('formatAudienceBrief 边界：带黄牌时仍 ≤300 字且保留「模拟，非实证」与黄牌计数', () => {
  const brief = formatAudienceBrief({
    mode: 'simulate', simulated: true, label: '模拟，非实证', sampleSize: 60, inMarketCount: 45,
    intentDist: { certain: 10, probable: 10, maybe: 10, unlikely: 10, never: 20, total: 60 },
    willingness: { lower: 0.1, upper: 0.3, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
    priceRange: { pmc: 10, pme: 30, opp: 20, currency: 'CNY' },
    topAlternatives: ['连锁咖啡'],
    topTrustBlockers: ['担心豆子不新鲜', '价格偏高'],
    warnings: [
      { code: 'single_bucket_high', message: '意向过度集中' },
      { code: 'low_entropy', message: '分化度过低' },
    ],
    resampled: true, deepDives: [], sources: [],
  });
  assert.ok([...brief].length <= 300, `brief 长度 ${[...brief].length}`);
  assert.match(brief, /模拟，非实证/);
  assert.match(brief, /黄牌/);
});

/* ───────────────────── P0 契约（Neon 修复落地后应变绿） ───────────────────── */

test('[P0契约·待实现] 单批永久失败不击穿全盘：simulateAudience 仍 resolve、健康批回答保留、出降级黄牌', { skip: CONTRACT_SKIP }, async () => {
  const spec = makeSpec(20, 42);
  let failedIds: Set<string> | null = null;
  const result = await simulateAudience(spec, {
    now: () => 1_700_000_000_000,
    callBatch: async ({ prompt }) => {
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      if (!failedIds) failedIds = new Set(ids); // 第一批永久失败（含重试/切通道）
      if (ids.some((id) => failedIds!.has(id))) throw new Error('channel down');
      return JSON.stringify(ids.map((id, i) => ({
        id,
        intent: INTENTS[i % 5],
        reason: distinctReason(i),
        vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 45 + i },
      })));
    },
  });
  // 不抛错、样本结构完整
  assert.equal(result.samples.length, 20);
  assert.equal(result.summary.sampleSize, 20);
  // 健康批的作答保留
  const healthy = result.samples.filter((s) => s.inMarket && !failedIds!.has(s.id));
  assert.ok(healthy.length > 0, '至少应有一批健康作答');
  for (const s of healthy) assert.ok(s.intent && INTENTS.includes(s.intent), `${s.id} 应保留作答`);
  // 失败可见：至少一条和黄牌/降级有关的告警
  assert.ok(
    result.summary.warnings.some((w) => /batch|coverage|partial|fail|retry|degrad/i.test(`${w.code} ${w.message}`)),
    `应产出批次失败/覆盖不足的告警，实际：${JSON.stringify(result.summary.warnings)}`,
  );
  assert.ok(Number.isFinite(result.summary.willingness.lower));
});

test('[P0契约·待实现] 黄牌后只定向补抽 ≤20 人（第二波 ≤4 批），不再全量重跑 60 人', { skip: CONTRACT_SKIP }, async () => {
  const spec = makeSpec(60, 100);
  let calls = 0;
  const result = await simulateAudience(spec, {
    now: () => 1_700_000_000_000,
    callBatch: async ({ prompt }) => {
      calls++;
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      // 故意全员雷同 → 稳定命中黄牌
      return JSON.stringify(ids.map((id) => ({
        id, intent: 'certain', reason: '楼下买咖啡很便宜每天上班都顺路来一杯',
        trustBlocker: '担心豆子不新鲜', switchingCost: '习惯了楼下门店',
        vw: { tooCheap: 8, bargain: 15, expensive: 25, tooExpensive: 35 },
      })));
    },
  });
  assert.equal(result.summary.resampled, true);
  // 第一波：45 in-market → 23 dsh + 22 claude → 5+5 = 10 批
  const FIRST_PASS = 10;
  const secondPass = calls - FIRST_PASS;
  assert.ok(secondPass > 0, '命中黄牌后应触发第二波');
  assert.ok(secondPass <= 4, `第二波应 ≤4 批（≤20 人），实际 ${secondPass} 批（总 ${calls} 批）`);
  assert.ok(result.summary.warnings.length > 0);
  assert.ok(result.summary.willingness.upper <= 1 && result.summary.willingness.lower <= result.summary.willingness.upper);
});
