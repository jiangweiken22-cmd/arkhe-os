import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Locale, PurchaseIntent } from '@arkhe/shared-contracts';
import { SSR_INTENT_ORDER, type SsrEmbedder } from './ssr.js';
import {
  guardIntent,
  guardIntentByLocale,
  prepareBank,
  summarizeSsrGuard,
  type BankEntry,
} from './ssrGuard.js';

interface CorpusCase {
  id: string;
  locale: Locale;
  expectedPeakBucket: PurchaseIntent;
  freeResponse: string;
}

const calibrationPath = fileURLToPath(
  new URL('../../../fixtures/ssr/ssr-calibration-cases.json', import.meta.url),
);
const holdoutPath = fileURLToPath(
  new URL('../../../fixtures/ssr/ssr-holdout-cases.json', import.meta.url),
);

// 假向量：按关键词落到 3 个方向，足够验证分支逻辑，不需要真实模型
const fakeEmbed: SsrEmbedder = async (texts) =>
  texts.map((t) => {
    const v = [
      /以后|再说|回头|成熟|以後|再說/.test(t) ? 1 : 0,
      /马上|现在|付款|今天|馬上|現在/.test(t) ? 1 : 0,
      0.1,
    ];
    const n = Math.hypot(...v);
    return v.map((x) => x / n);
  });

const seedBank: BankEntry[] = [
  { text: '等你们成熟了以后再说', intent: 'unlikely' },
  { text: '回头有空再看看', intent: 'unlikely' },
  { text: '以后再说吧', intent: 'maybe' },
  { text: '现在就付款', intent: 'certain' },
  { text: '今天马上办', intent: 'certain' },
  { text: '马上给我开', intent: 'probable' },
];

test('guardIntent：覆盖客套降档、真买家保持、低意向跳过近邻与标注库不足 4 条核心分支', async () => {
  const bank = await prepareBank(seedBank, fakeEmbed);
  assert.equal(bank.length, 6);
  for (const entry of bank) {
    assert.ok(Array.isArray(entry.vec) && entry.vec.length === 3);
  }

  // 1) 客套话被词法判 probable -> 近邻多为 unlikely/maybe，单向降档到 maybe 并返回 3 条近邻
  const polite = await guardIntent('想法挺好，回头等成熟了再说', 'probable', bank, fakeEmbed);
  assert.equal(polite.intent, 'maybe');
  assert.equal(polite.guarded, true);
  assert.equal(polite.neighbors.length, 3);

  // 2) 真买家被词法判 certain -> 近邻投票为高意向，保持 certain 不降档
  const buyer = await guardIntent('今天就付款，马上办', 'certain', bank, fakeEmbed);
  assert.equal(buyer.intent, 'certain');
  assert.equal(buyer.guarded, false);
  assert.equal(buyer.neighbors.length, 3);

  // 3) 词法已判 unlikely（maybe 及以下）时不查近邻，也不调用 embedder
  let embedCalls = 0;
  const countingEmbed: SsrEmbedder = async (texts) => {
    embedCalls += 1;
    return fakeEmbed(texts);
  };
  const lowIntent = await guardIntent('回头再说', 'unlikely', bank, countingEmbed);
  assert.equal(lowIntent.intent, 'unlikely');
  assert.equal(lowIntent.guarded, false);
  assert.equal(lowIntent.neighbors.length, 0, '词法版已判 maybe 或更低时不查近邻');
  assert.equal(embedCalls, 0);

  // 4) 标注库少于 k 条时不降档，也不调用 embedder
  const smallBank = await guardIntent('回头再说', 'certain', bank.slice(0, 2), countingEmbed);
  assert.equal(smallBank.intent, 'certain');
  assert.equal(smallBank.guarded, false, '标注库少于 k 条时不降档');
  assert.equal(smallBank.neighbors.length, 0);
  assert.equal(embedCalls, 0);
});

test('guardIntentByLocale：en-US 与未注入 embed（离线无模型）均透传不降档，中文正常保护', async () => {
  const bank = await prepareBank(seedBank, fakeEmbed);
  let embedCalls = 0;
  const countingEmbed: SsrEmbedder = async (texts) => {
    embedCalls += 1;
    return fakeEmbed(texts);
  };

  // en-US 暂不启用中文近邻降档
  const enResult = await guardIntentByLocale(
    'en-US',
    '回头等成熟了再说',
    'probable',
    bank,
    countingEmbed,
  );
  assert.equal(enResult.intent, 'probable');
  assert.equal(enResult.guarded, false);
  assert.equal(enResult.neighbors.length, 0);
  assert.equal(embedCalls, 0);

  // 未注入 embed（离线未下载真模型）不降档、不报错
  const offlineZhCn = await guardIntentByLocale(
    'zh-CN',
    '想法挺好，回头等成熟了再说',
    'probable',
    bank,
    undefined,
  );
  assert.equal(offlineZhCn.intent, 'probable');
  assert.equal(offlineZhCn.guarded, false);
  assert.equal(offlineZhCn.neighbors.length, 0);

  // zh-CN 与 zh-TW 注入 embed 时正常执行降档保护
  const zhCnResult = await guardIntentByLocale(
    'zh-CN',
    '想法挺好，回头等成熟了再说',
    'probable',
    bank,
    countingEmbed,
  );
  assert.equal(zhCnResult.intent, 'maybe');
  assert.equal(zhCnResult.guarded, true);
  assert.equal(zhCnResult.neighbors.length, 3);

  const zhTwResult = await guardIntentByLocale(
    'zh-TW',
    '很有質感，以後再說看看',
    'certain',
    bank,
    countingEmbed,
  );
  assert.equal(zhTwResult.intent, 'maybe');
  assert.equal(zhTwResult.guarded, true);
  assert.equal(zhTwResult.neighbors.length, 3);
  assert.equal(embedCalls, 2);
});

test('summarizeSsrGuard：空集合归零，降档率 > 30% 预警、<= 30% 不预警', () => {
  const empty = summarizeSsrGuard([]);
  assert.deepEqual(empty, {
    totalCount: 0,
    guardedCount: 0,
    guardRate: 0,
    overThreshold: false,
  });

  // 3/10 = 30% -> 不超过阈值
  const atThreshold = summarizeSsrGuard([
    { guarded: true },
    { guarded: true },
    { guarded: true },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
  ]);
  assert.equal(atThreshold.totalCount, 10);
  assert.equal(atThreshold.guardedCount, 3);
  assert.equal(atThreshold.guardRate, 0.3);
  assert.equal(atThreshold.overThreshold, false);

  // 4/10 = 40% -> 超过 30% 预警
  const over = summarizeSsrGuard([
    { guarded: true },
    { guarded: true },
    { guarded: true },
    { guarded: true },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
    { guarded: false },
  ]);
  assert.equal(over.totalCount, 10);
  assert.equal(over.guardedCount, 4);
  assert.equal(over.guardRate, 0.4);
  assert.equal(over.overThreshold, true);
});

test('fixtures/ssr/ssr-holdout-cases.json：20 条独立留出样本结构完整且与校准标注库零重叠', () => {
  const holdout: { version: string; description: string; cases: CorpusCase[] } = JSON.parse(
    readFileSync(holdoutPath, 'utf8'),
  );
  const calibration: { version: string; cases: CorpusCase[] } = JSON.parse(
    readFileSync(calibrationPath, 'utf8'),
  );

  assert.equal(holdout.version, '1.0.0');
  assert.ok(typeof holdout.description === 'string' && holdout.description.length > 0);
  assert.equal(holdout.cases.length, 20);

  const zhCalibrationCount = calibration.cases.filter(
    (c) => c.locale === 'zh-CN' || c.locale === 'zh-TW',
  ).length;
  assert.equal(zhCalibrationCount, 28, '校准标注库中中文样本应保持 28 条');

  const calibrationTexts = new Set(calibration.cases.map((c) => c.freeResponse.trim()));
  const holdoutIds = new Set<string>();
  const holdoutTexts = new Set<string>();
  const validLocales = new Set<Locale>(['zh-CN', 'zh-TW', 'en-US']);
  const validBuckets = new Set<PurchaseIntent>(SSR_INTENT_ORDER);

  for (const item of holdout.cases) {
    assert.ok(item.id && !holdoutIds.has(item.id), `重复或缺失 id: ${item.id}`);
    holdoutIds.add(item.id);
    assert.ok(validLocales.has(item.locale), `非法 locale: ${item.locale}`);
    assert.ok(validBuckets.has(item.expectedPeakBucket), `非法档位: ${item.expectedPeakBucket}`);
    const text = item.freeResponse.trim();
    assert.ok(text.length > 0, `空文本: ${item.id}`);
    assert.ok(!holdoutTexts.has(text), `留出测试集内部重复文本: ${item.id}`);
    holdoutTexts.add(text);
    assert.ok(
      !calibrationTexts.has(text),
      `留出测试集与 ssr-calibration-cases.json 存在文本重叠: ${item.id}`,
    );
  }
});
