import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudiencePanelSpec, AudienceSegment, PersonaSample } from '@arkhe/shared-contracts';
import {
  AUDIENCE_BATCH_SIZE,
  calibrateK,
  detectInconsistency,
  formatAudienceBrief,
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
