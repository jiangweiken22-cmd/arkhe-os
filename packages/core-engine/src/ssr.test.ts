import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AudiencePanelSpec, AudienceSegment, PurchaseIntent } from '@arkhe/shared-contracts';
import {
  bertPreTokenize,
  computeSsrDistribution,
  SSR_ANCHOR_SETS,
  SSR_INTENT_ORDER,
  wordPieceTokenize,
} from './ssr.js';
import { computeNmsPriceCurve, simulateAudience, willingness } from './audience.js';

const fixturePath = fileURLToPath(new URL('../../../fixtures/ssr/tokenizer-fixture.json', import.meta.url));
const tokenizerFixtures: Array<{ text: string; ids: number[] }> = JSON.parse(readFileSync(fixturePath, 'utf8'));

interface SsrCalibrationCase {
  id: string;
  locale: 'zh-CN' | 'zh-TW' | 'en-US';
  productContext: string;
  freeResponse: string;
  category:
    | 'polite_rejection'
    | 'status_quo_inertia'
    | 'price_barrier'
    | 'genuine_hesitation'
    | 'urgent_pain_buyer'
    | 'hard_rejection';
  expectedPeakBucket: PurchaseIntent;
  expectedUpperRange: [number, number];
  notes: string;
}

const ssrCorpusPath = fileURLToPath(new URL('../../../fixtures/ssr/ssr-calibration-cases.json', import.meta.url));
const ssrCalibrationCorpus: { version: string; cases: SsrCalibrationCase[] } = JSON.parse(
  readFileSync(ssrCorpusPath, 'utf8'),
);

/** 构造覆盖 fixtures/ssr/tokenizer-fixture.json 6 条样本的最小 bge-small-zh-v1.5 词表，逐 ID 严格对齐。 */
function buildFixtureVocab(): Map<string, number> {
  return new Map<string, number>([
    ['[UNK]', 100], ['[CLS]', 101], ['[SEP]', 102],
    // 样本 0
    ['这', 6821], ['个', 702], ['价', 817], ['格', 3419], ['太', 1922], ['离', 4895], ['谱', 6480], ['了', 749],
    ['，', 8024], ['我', 2769], ['在', 1762], ['家', 2157], ['用', 4500], ['wifi', 8306], ['就', 2218], ['能', 5543],
    ['办', 1215], ['公', 1062], ['完', 2130], ['全', 1059], ['没', 3766], ['必', 2553], ['要', 6206], ['花', 5709],
    ['钱', 7178], ['。', 511],
    // 样本 1（WiFi / 300Mbps 因 lowercase=false 应落 [UNK]=100）
    ['近', 6818], ['599', 10713], ['接', 2970], ['受', 1358], ['大', 1920], ['概', 3519], ['率', 4372], ['会', 833],
    ['速', 6862], ['度', 2428], ['!', 106],
    // 样本 2（Café / naïve / ＡＢＣ / emoji😀 应落 [UNK]=100；全角空格按空白切分）
    ['测', 3844], ['试', 6407], ['角', 6235], ['结', 5310], ['尾', 2227],
    // 样本 3（¥599 与 ×13 为 S 类非标点，按 WordPiece 子词切分）
    ['¥', 175], ['##59', 9632], ['##9', 8160], ['/', 120], ['月', 3299], ['比', 3683], ['按', 2902], ['次', 3613],
    ['（', 8020], ['35', 8198], ['元', 1039], ['×', 190], ['##13', 8679], ['）', 8021], ['便', 912], ['宜', 2139], ['～', 8080],
    // 样本 4（繁体字 + 「」 + 省略号两个 …… 各自成标点落 [UNK]=100）
    ['「', 519], ['卡', 1305], ['」', 520], ['真', 4696], ['的', 4638], ['划', 1153], ['算', 5050], ['嗎', 1621],
    ['？', 8043], ['覺', 6221], ['得', 2533], ['還', 6917], ['行', 6121],
    // 样本 5（tab/换行归为空白，- 与 _ 按 ASCII 标点拆分）
    ['tab', 10476], ['换', 2940], ['混', 3921], ['排', 2961], ['-', 118], ['_', 142],
  ]);
}

function spearman(xs: readonly number[], ys: readonly number[]): number {
  const rank = (arr: readonly number[]): number[] => {
    const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const out = new Array<number>(arr.length);
    for (let i = 0; i < indexed.length; ) {
      let j = i;
      while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) out[indexed[k].i] = avg;
      i = j + 1;
    }
    return out;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const meanX = rx.reduce((a, b) => a + b, 0) / n;
  const meanY = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - meanX;
    const dy = ry[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  return num / Math.sqrt(denX * denY);
}

test('wordPieceTokenize：逐样本严格对齐 fixtures/ssr/tokenizer-fixture.json 的 6 条规范化/CJK/标点夹具', () => {
  assert.equal(tokenizerFixtures.length, 6);
  const vocab = buildFixtureVocab();
  for (const sample of tokenizerFixtures) {
    const got = wordPieceTokenize(sample.text, vocab, 512);
    assert.deepEqual(got, sample.ids, `WordPiece 不一致: ${sample.text}`);
  }
  // 验证 max 截断仍以 [CLS] 开头、[SEP] 结尾，且控制字符 \u0000 / \ufffd 被清理
  const truncated = wordPieceTokenize('价格\u0000太\ufffd离谱了', vocab, 5);
  assert.equal(truncated.length, 5);
  assert.equal(truncated[0], 101);
  assert.equal(truncated.at(-1), 102);
  assert.deepEqual(bertPreTokenize('A-B_C ¥599/月'), ['A', '-', 'B', '_', 'C', '¥599', '/', '月']);
});

test('SSR 锚点与离线 ssr-lexical：三语锚点完整、5 条中文客套式拒绝不误判且整体 Spearman ≥ 0.85', async () => {
  for (const loc of ['zh-CN', 'zh-TW', 'en-US'] as const) {
    assert.ok(SSR_ANCHOR_SETS[loc].length >= 3, `${loc} 至少 3 组 5 档锚点`);
    for (const set of SSR_ANCHOR_SETS[loc]) {
      assert.equal(set.length, 5);
    }
  }

  // 1) 5 条典型中文“表面客套实则不买”样本：probable + certain 必须严格 < 0.35
  const politeRefusals = [
    '听起来不错，但以后再看吧。',
    '想法很好，不过我现在用的也够了，暂时不考虑。',
    '先收藏一下，回头需要了再说，近期不会掏钱。',
    '挺有意思的，但预算不太够，先不买了。',
    '蛮好的，等以后降价或者有空再看吧，目前多半不会办。',
  ];
  for (const text of politeRefusals) {
    const res = await computeSsrDistribution(text, 'zh-CN');
    assert.equal(res.method, 'ssr-lexical');
    const sum = SSR_INTENT_ORDER.reduce((a, k) => a + res.pmf[k], 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `PMF 之和应为 1，实际 ${sum}`);
    const posProb = res.pmf.probable + res.pmf.certain;
    assert.ok(posProb < 0.35, `客套拒绝「${text}」误判正向概率=${posProb.toFixed(3)}，pmf=${JSON.stringify(res.pmf)}`);
    assert.ok(res.intent === 'unlikely' || res.intent === 'maybe' || res.intent === 'never');
  }

  // 2) ssr-smoke.mjs 10 条中文 + 5 条英文（共 15 条高区分度样本）：Spearman ≥ 0.85
  const cases: Array<{ label: number; locale: 'zh-CN' | 'en-US'; text: string }> = [
    { label: 1, locale: 'zh-CN', text: '这个价格太离谱了，我在家用wifi就能办公，完全没必要花这个钱。' },
    { label: 1, locale: 'zh-CN', text: '我不是自由职业，白天都在公司，这个跟我没关系。' },
    { label: 2, locale: 'zh-CN', text: '听起来还行，但我一周就去两三次，月卡不太划算，估计还是按次付吧。' },
    { label: 2, locale: 'zh-CN', text: '有点贵，除非再便宜一百多块，不然我应该不会办。' },
    { label: 3, locale: 'zh-CN', text: '要看环境怎么样，如果安静、网速快，我可以先试一个月看看。' },
    { label: 3, locale: 'zh-CN', text: '我还没想好，得看看下个月接的活多不多再决定。' },
    { label: 4, locale: 'zh-CN', text: '离家近，白天正好需要一个固定位置开会，599 能接受，大概率会办。' },
    { label: 4, locale: 'zh-CN', text: '比咖啡馆强多了，只要能保证有插座的位置，我应该会买。' },
    { label: 5, locale: 'zh-CN', text: '我每天都在这儿写代码，月卡比按次便宜多了，开售我第一个买。' },
    { label: 5, locale: 'zh-CN', text: '早就在等这个了，直接给我开一张。' },
    { label: 1, locale: 'en-US', text: 'Way too expensive and useless for me, no thanks.' },
    { label: 2, locale: 'en-US', text: 'Sounds interesting, I will bookmark it and pass for now since I already have a tool.' },
    { label: 3, locale: 'en-US', text: 'I am on the fence, depends on next month budget so wait and see.' },
    { label: 4, locale: 'en-US', text: 'Useful for my daily workflow at a reasonable price, likely to subscribe.' },
    { label: 5, locale: 'en-US', text: 'Exactly what I have been waiting for, sign me up on day one and I will definitely buy this.' },
  ];

  const labels: number[] = [];
  const scores: number[] = [];
  for (const c of cases) {
    const res = await computeSsrDistribution(c.text, c.locale);
    labels.push(c.label);
    scores.push(res.expectedScore);
  }
  const rho = spearman(labels, scores);
  assert.ok(rho >= 0.85, `SSR Spearman 等级相关应 ≥ 0.85，实际 ${rho.toFixed(3)}`);

  // 英文客套拒绝同样不误判为 probable/certain
  const enPolite = await computeSsrDistribution('Nice idea, sounds great! Maybe later, I will pass for now.', 'en-US');
  assert.ok(enPolite.pmf.probable + enPolite.pmf.certain < 0.35);

  // 繁体中文支持
  const twRes = await computeSsrDistribution('聽起來不錯，但現在用的也夠了，先收藏一下以後再看。', 'zh-TW');
  assert.ok(twRes.pmf.probable + twRes.pmf.certain < 0.35);
});

test('computeSsrDistribution（ssr-embedding 模式）：支持可插拔 embedder 与温度参数', async () => {
  // 构造 5 维正交嵌入：不同文本按锚点位置映射到对应方向
  const embedder = async (texts: string[]): Promise<number[][]> =>
    texts.map((t) => {
      if (/早就在等|马上买|肯定会买|一定会买|非常想要/.test(t)) return [0, 0, 0, 0.2, 0.98];
      if (/大概率|挺可能|很可能|多半会|比较心动|性价比/.test(t)) return [0, 0, 0.2, 0.95, 0.2];
      if (/犹豫|说不好|看情况|一半一半|先试/.test(t)) return [0, 0.2, 0.96, 0.2, 0];
      if (/大概不会|多半不会|应该不会|先收藏|听起来不错/.test(t)) return [0.2, 0.95, 0.2, 0, 0];
      return [0.98, 0.2, 0, 0, 0];
    });

  const buy = await computeSsrDistribution('早就在等这个，开售马上买', 'zh-CN', { embedder });
  assert.equal(buy.method, 'ssr-embedding');
  assert.equal(buy.intent, 'certain');
  assert.ok(buy.expectedScore > 4.2);
  const sum = SSR_INTENT_ORDER.reduce((a, k) => a + buy.pmf[k], 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);

  const polite = await computeSsrDistribution('听起来不错，先收藏一下', 'zh-CN', { embedder, temperature: 0.5 });
  assert.equal(polite.method, 'ssr-embedding');
  assert.equal(polite.intent, 'unlikely');
  assert.ok(polite.pmf.probable + polite.pmf.certain < 0.2);
});

test('simulateAudience 集成 SSR + 焦点小组二轮 + NMS 定价双曲线 + preferSsr 回退黄牌', async () => {
  const segments: AudienceSegment[] = [
    {
      id: 'core', label: '核心客群', share: 0.75, inMarket: true,
      ageGroup: '25-35', cityTier: '一线城市', incomeBand: '月入 1.5-3 万',
      currentAlternative: '连锁门店', priceSensitivity: 'medium',
    },
    {
      id: 'out', label: '非目标', share: 0.25, inMarket: false,
      ageGroup: '20-50', cityTier: '一线城市', incomeBand: '各层',
      currentAlternative: '不用', priceSensitivity: 'high',
    },
  ];
  const freePool = [
    '我每天都刚需，这个价格在预算内，开售我第一个买，直接下单。',
    '离家很近，性价比不错也能接受，大概率会办一个。',
    '要看环境和服务怎么样，还没想好，先试一个月看看。',
    '听起来不错，但我现在用的也够了，先收藏一下以后再看，暂时不考虑。',
    '这个价格太离谱了，对我没用，完全没必要花这个钱。',
  ];
  const letters = (n: number) => 'x' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);

  const spec: AudiencePanelSpec = {
    sessionId: 'sess-ssr-1',
    proposal: '写字楼自助咖啡机月卡',
    locale: 'zh-CN',
    edition: 'executive',
    sampleSize: 20,
    seed: 2026,
    segments,
    preferSsr: true,
  };

  let batchCalls = 0;
  let fgCalls = 0;
  const res = await simulateAudience(spec, {
    now: () => 1_700_000_000_000,
    callBatch: async ({ prompt }) => {
      batchCalls++;
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      return JSON.stringify(ids.map((id, i) => ({
        id,
        freeResponse: `${freePool[i % freePool.length]}（${letters(i)}）`,
        intent: 'certain' as PurchaseIntent, // 故意与文本不符，验证 SSR 覆盖直选枚举
        reason: `${letters(i)} ${letters(i + 30)} ${letters(i + 70)} 独立评价`,
        trustBlocker: i % 2 === 0 ? '口味稳定性' : '售后退费规则',
        switchingCost: '习惯现有品牌',
        vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 44 + i },
      })));
    },
    callFocusGroup: async () => {
      fgCalls++;
      return JSON.stringify({
        transcript: [
          { personaId: 'p-1', role: 'skeptic', quote: '口味不稳定我不会花钱办卡' },
          { personaId: 'p-2', role: 'hesitant', quote: '听到口味顾虑后我决定再观望' },
          { personaId: 'p-3', role: 'buyer', quote: '若支持七天无理由退款我仍愿试用' },
        ],
        postUpper: 0.18,
        topObjection: '口味稳定性与退款保障',
      });
    },
  });

  assert.equal(res.summary.scoringMethod, 'ssr-lexical');
  assert.equal(fgCalls, 1, '焦点小组走独立回调，不计入 callBatch');
  assert.equal(batchCalls, 4, '15 名在市场样本按双通道切 4 批，不因焦点小组增加');
  const dist = res.summary.intentDist;
  assert.equal(dist.total, 20);
  const bucketSum = dist.certain + dist.probable + dist.maybe + dist.unlikely + dist.never;
  assert.ok(Math.abs(bucketSum - 20) < 1e-3, `IntentDist 桶和应等于 20，实际 ${bucketSum}`);
  assert.ok(res.samples.filter((s) => s.inMarket).every((s) => Boolean(s.ssrPmf) && Boolean(s.freeResponse)));
  assert.ok(res.samples.filter((s) => !s.inMarket).every((s) => s.intent === 'never'));

  // 焦点小组结果校验
  assert.ok(res.summary.focusGroup);
  assert.equal(res.summary.focusGroup.transcript.length, 3);
  assert.equal(res.summary.focusGroup.topObjection, '口味稳定性与退款保障');
  assert.ok(res.summary.focusGroup.persuasionDropPct >= 0);

  // NMS 定价双曲线校验
  assert.ok(res.summary.priceCurve);
  assert.ok(res.summary.priceCurve.points.length >= 9 && res.summary.priceCurve.points.length <= 13);
  for (const pt of res.summary.priceCurve.points) {
    assert.equal(pt.revenueIndex, Math.round(pt.price * pt.trialRate * 100) / 100);
  }
  assert.ok(res.summary.priceCurve.points.some((p) => p.price === res.summary.priceCurve!.maxRevenuePrice));
  assert.ok(res.summary.priceCurve.points.some((p) => p.price === res.summary.priceCurve!.maxTrialPrice));
  assert.ok(Buffer.byteLength(JSON.stringify(res.summary), 'utf8') < 4096, '含 SSR+焦点小组+NMS 后的 summary 体积仍应 < 4KB');

  // preferSsr=true 但样本缺 freeResponse → 退回 direct-enum 并出 ssr_fallback 黄牌
  const fallback = await simulateAudience(spec, {
    callBatch: async ({ prompt }) => {
      const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
      const intents: PurchaseIntent[] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
      return JSON.stringify(ids.map((id, i) => ({
        id,
        intent: intents[i % 5],
        reason: `${letters(i)} ${letters(i + 40)} ${letters(i + 80)} 无独白旧格式`,
        vw: { tooCheap: 10, bargain: 20, expensive: 30, tooExpensive: 40 },
      })));
    },
  });
  assert.equal(fallback.summary.scoringMethod, 'direct-enum');
  assert.ok(fallback.summary.warnings.some((w) => w.code === 'ssr_fallback'));
  assert.ok(fallback.summary.focusGroup, '未传 callFocusGroup 时走确定性焦点小组推演');

  // 纯函数 computeNmsPriceCurve 边界
  assert.equal(computeNmsPriceCurve([], null), undefined);
  const curve = computeNmsPriceCurve(res.samples, res.summary.priceRange, 11);
  assert.ok(curve && curve.points.length === 11);
});

test('M1.8 黄金语料门禁：36 条三语真实口语 SSR 校准集 100% 通过（15 条客套拒绝/现状惰性绝不误判高意愿）', async () => {
  assert.equal(ssrCalibrationCorpus.cases.length, 36);
  let politeOrInertiaCount = 0;

  for (const c of ssrCalibrationCorpus.cases) {
    const res = await computeSsrDistribution(c.freeResponse, c.locale);
    assert.equal(res.method, 'ssr-lexical');
    const sum = SSR_INTENT_ORDER.reduce((acc, k) => acc + res.pmf[k], 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${c.id} PMF 之和应为 1，实际 ${sum}`);

    const { upper } = willingness({ ...res.pmf, total: 1 });
    const [minUpper, maxUpper] = c.expectedUpperRange;

    if (c.category === 'polite_rejection' || c.category === 'status_quo_inertia') {
      politeOrInertiaCount++;
      assert.ok(
        res.intent !== 'probable' && res.intent !== 'certain',
        `${c.id} [${c.category}] 客套拒绝/现状惰性不得误判为高意愿档，实际 intent=${res.intent}, upper=${upper}`,
      );
      assert.ok(
        upper <= 0.30,
        `${c.id} [${c.category}] 上界意愿必须 <= 0.30，实际 ${upper}`,
      );
    }

    assert.equal(
      res.intent,
      c.expectedPeakBucket,
      `${c.id} [${c.category}] 峰值档不符：期望 ${c.expectedPeakBucket}，实际 ${res.intent}，pmf=${JSON.stringify(res.pmf)}`,
    );
    assert.ok(
      upper >= minUpper && upper <= maxUpper,
      `${c.id} [${c.category}] 上界意愿 ${upper} 超出区间 [${minUpper}, ${maxUpper}]，pmf=${JSON.stringify(res.pmf)}`,
    );
  }

  assert.equal(politeOrInertiaCount, 15, '语料应包含 15 条 polite_rejection / status_quo_inertia 防假阳性样本');
});
