import type {
  AudienceDeepDive,
  AudiencePanelSpec,
  AudiencePanelSummary,
  AudienceSimulationResult,
  AudienceWarning,
  EvidenceRef,
  FermiStep,
  IntentDist,
  Locale,
  PersonaSample,
  Prediction,
  PurchaseIntent,
  SeatId,
} from '@arkhe/shared-contracts';
import { extractJson } from './gates.js';
import { ECHO_MAX, jaccard, shingles } from './kernel.js';
import { redact, restore } from './redact.js';
import { computeSsrDistribution, type SsrEmbedder } from './ssr.js';

export const AUDIENCE_BATCH_SIZE = 5;
export const DEFAULT_CALIBRATION_K = 0.5;
const HOUR = 3_600_000;
const INTENTS: readonly PurchaseIntent[] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
const VW_KEYS = ['tooCheap', 'bargain', 'expensive', 'tooExpensive'] as const;
export type VwKey = (typeof VW_KEYS)[number];

/** 确定性 32 位伪随机数生成器（Mulberry32）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * 最大余数法配额抽样：严格保证 Σquota = sampleSize，同一 seed 结果完全确定。
 * `inMarket: false` 的非目标人群强制意向 `never`，绝不交由模型生成分布。
 */
export function quotaSample(
  spec: Pick<AudiencePanelSpec, 'sampleSize' | 'seed' | 'segments'>,
  channels: readonly ('dsh' | 'claude-cli')[] = ['dsh', 'claude-cli'],
): PersonaSample[] {
  const n = Math.max(0, Math.floor(spec.sampleSize));
  if (n === 0 || spec.segments.length === 0) return [];

  const totalShare = spec.segments.reduce((s, seg) => s + Math.max(0, seg.share), 0);
  const weights = spec.segments.map((seg) => (totalShare > 0 ? Math.max(0, seg.share) / totalShare : 1 / spec.segments.length));

  const raw = weights.map((w, i) => {
    const exact = w * n;
    const base = Math.floor(exact);
    return { i, base, rem: exact - base };
  });
  let assigned = raw.reduce((s, x) => s + x.base, 0);
  const order = [...raw].sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.i - b.i));
  for (let k = 0; assigned < n; k++) {
    order[k % order.length].base++;
    assigned++;
  }

  const samples: PersonaSample[] = [];
  for (const { i, base } of raw) {
    const seg = spec.segments[i];
    for (let j = 0; j < base; j++) {
      samples.push({
        id: '',
        segmentId: seg.id,
        inMarket: seg.inMarket,
        ageGroup: seg.ageGroup,
        cityTier: seg.cityTier,
        incomeBand: seg.incomeBand,
        currentAlternative: seg.currentAlternative,
        priceSensitivity: seg.priceSensitivity,
        ...(seg.inMarket ? {} : { intent: 'never' as const, reason: '非目标消费人群，当前无此类需求' }),
      });
    }
  }

  // 按 seed 确定性洗牌并均衡分配通道（双通道时 dsh 与 claude-cli 各占一半）
  const rng = mulberry32(spec.seed);
  for (let i = samples.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [samples[i], samples[j]] = [samples[j], samples[i]];
  }
  const activeCh = channels.length ? channels : (['dsh'] as const);
  let inMarketIdx = 0;
  return samples.map((s, idx) => ({
    ...s,
    id: `p-${idx + 1}`,
    ...(s.inMarket ? { channel: activeCh[inMarketIdx++ % activeCh.length] } : {}),
  }));
}

/** 按受访者 seed 确定性随机打乱 Van Westendorp 四问顺序，防问序偏差。 */
export function vwQuestionOrder(seed: number, sampleIndex: number): VwKey[] {
  const keys: VwKey[] = [...VW_KEYS];
  const rng = mulberry32((seed ^ Math.imul(sampleIndex + 1, 2654435761)) >>> 0);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  return keys;
}

export interface VwRow {
  tooCheap: number;
  bargain: number;
  expensive: number;
  tooExpensive: number;
}

/** 校验 Van Westendorp 四价满足有限正数且单调递增：tooCheap <= bargain <= expensive <= tooExpensive。 */
export function isValidVwRow(r: VwRow): boolean {
  return [r.tooCheap, r.bargain, r.expensive, r.tooExpensive].every((x) => Number.isFinite(x) && x > 0)
    && r.tooCheap <= r.bargain
    && r.bargain <= r.expensive
    && r.expensive <= r.tooExpensive;
}

/**
 * 代码线性插值计算 Van Westendorp 可接受价格区间 [pmc, pme] 与最优价格点 opp。
 * - pmc：太便宜(递减) 与 有点贵(递增) 交点
 * - pme：划算(递减) 与 太贵(递增) 交点
 * - opp：太便宜(递减) 与 太贵(递增) 交点
 * 对直接调用本函数的乱序输入保留规整兜底；模型批量回包在 simulateAudience 中先经 isValidVwRow 过滤并计入 invalidVwCount。
 */
export function vanWestendorp(rows: readonly VwRow[]): { pmc: number; pme: number; opp: number } | null {
  const valid = rows
    .filter((r) => [r.tooCheap, r.bargain, r.expensive, r.tooExpensive].every((x) => Number.isFinite(x) && x > 0))
    .map((r) => {
      const sorted = [r.tooCheap, r.bargain, r.expensive, r.tooExpensive].sort((a, b) => a - b);
      return { tooCheap: sorted[0], bargain: sorted[1], expensive: sorted[2], tooExpensive: sorted[3] };
    });
  if (valid.length === 0) return null;

  const grid = [...new Set(valid.flatMap((r) => [r.tooCheap, r.bargain, r.expensive, r.tooExpensive]))].sort((a, b) => a - b);
  if (grid.length === 1) return { pmc: round2(grid[0]), pme: round2(grid[0]), opp: round2(grid[0]) };

  const n = valid.length;
  const fTooCheap = (p: number) => valid.filter((r) => r.tooCheap >= p).length / n;
  const fCheap = (p: number) => valid.filter((r) => r.bargain >= p).length / n;
  const fExpensive = (p: number) => valid.filter((r) => r.expensive <= p).length / n;
  const fTooExpensive = (p: number) => valid.filter((r) => r.tooExpensive <= p).length / n;

  const cross = (dec: (p: number) => number, inc: (p: number) => number): number => {
    const diffs = grid.map((p) => dec(p) - inc(p));
    for (let i = 0; i < grid.length; i++) {
      if (diffs[i] === 0) return grid[i];
      if (i > 0 && diffs[i - 1] > 0 && diffs[i] < 0) {
        const t = diffs[i - 1] / (diffs[i - 1] - diffs[i]);
        return grid[i - 1] + t * (grid[i] - grid[i - 1]);
      }
    }
    let bestIdx = 0;
    for (let i = 1; i < grid.length; i++) {
      if (Math.abs(diffs[i]) < Math.abs(diffs[bestIdx])) bestIdx = i;
    }
    return grid[bestIdx];
  };

  const rawPmc = cross(fTooCheap, fExpensive);
  const rawPme = cross(fCheap, fTooExpensive);
  const rawOpp = cross(fTooCheap, fTooExpensive);
  const pmc = round2(Math.min(rawPmc, rawPme));
  const pme = round2(Math.max(rawPmc, rawPme));
  const opp = round2(Math.min(pme, Math.max(pmc, rawOpp)));
  return { pmc, pme, opp };
}

/**
 * 购买意愿双重折算：
 * - 上界：certain * 0.75 + probable * 0.25（说了 ≠ 会买）
 * - 下界：upper * k（模型比真人乐观折算系数，初值 k = 0.5）
 */
export function willingness(dist: IntentDist, k = DEFAULT_CALIBRATION_K): { lower: number; upper: number; k: number } {
  const total = dist.total || (dist.certain + dist.probable + dist.maybe + dist.unlikely + dist.never);
  if (total <= 0) return { lower: 0, upper: 0, k };
  const upper = clamp01((dist.certain * 0.75 + dist.probable * 0.25) / total);
  const lower = clamp01(upper * k);
  return { lower: round4(lower), upper: round4(upper), k };
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** 贝叶斯校准：k_new = (20 * k_old + n * k_obs) / (20 + n) */
export function calibrateK(kOld: number, kObs: number, n: number): number {
  const safeOld = Number.isFinite(kOld) && kOld > 0 ? kOld : DEFAULT_CALIBRATION_K;
  const safeObs = clamp01(kObs);
  const safeN = Math.max(0, Number.isFinite(n) ? n : 0);
  if (safeN === 0) return safeOld;
  return (20 * safeOld + safeN * safeObs) / (20 + safeN);
}

export function computeIntentDist(samples: readonly PersonaSample[]): IntentDist {
  const dist: IntentDist = { certain: 0, probable: 0, maybe: 0, unlikely: 0, never: 0, total: 0 };
  let hasSsr = false;
  for (const s of samples) {
    if (!s.inMarket) {
      dist.never++;
      dist.total++;
      continue;
    }
    if (s.ssrPmf) {
      hasSsr = true;
      for (const k of INTENTS) dist[k] += s.ssrPmf[k] ?? 0;
      dist.total++;
      continue;
    }
    if (!s.intent) continue;
    dist[s.intent]++;
    dist.total++;
  }
  if (hasSsr && dist.total > 0) {
    // 保留 4 位小数并修正最大桶残差，保证 Σbucket === total
    let best: PurchaseIntent = 'never';
    for (const k of INTENTS) {
      dist[k] = round4(dist[k]);
      if (dist[k] > dist[best]) best = k;
    }
    let others = 0;
    for (const k of INTENTS) if (k !== best) others += dist[k];
    dist[best] = round4(Math.max(0, dist.total - others));
  }
  return dist;
}

/**
 * Newton-Miller-Smith（NMS）定价双曲线纯函数：
 * 在 [pmc * 0.7, pme * 1.3] 间生成 9–13 个离散价格点，结合个体 VW 四价点与购买意愿权重计算
 * 试用转化率 trialRate 与营收指数 revenueIndex = round2(price * trialRate)，求出最优营收价与最高试用价。
 */
export function computeNmsPriceCurve(
  samples: readonly PersonaSample[],
  vwRange: { pmc: number; pme: number; opp: number } | null,
  numPoints = 11,
): AudiencePanelSummary['priceCurve'] {
  if (!vwRange || !(vwRange.pmc > 0) || !(vwRange.pme > 0)) return undefined;
  const valid = samples.filter((s) => s.inMarket && s.vw && isValidVwRow(s.vw));
  if (valid.length === 0) return undefined;

  const count = Math.min(13, Math.max(9, Math.round(numPoints)));
  const minP = Math.max(0.01, vwRange.pmc * 0.7);
  const maxP = Math.max(minP + 0.01, vwRange.pme * 1.3);
  const step = (maxP - minP) / (count - 1);

  const inMarketCount = samples.filter((s) => s.inMarket).length;
  const inMarketRatio = samples.length > 0 ? inMarketCount / samples.length : 1;

  const intentWeight = (s: PersonaSample): number => {
    if (s.ssrPmf) {
      return (
        0.75 * (s.ssrPmf.certain ?? 0)
        + 0.35 * (s.ssrPmf.probable ?? 0)
        + 0.15 * (s.ssrPmf.maybe ?? 0)
        + 0.03 * (s.ssrPmf.unlikely ?? 0)
      );
    }
    switch (s.intent) {
      case 'certain': return 0.75;
      case 'probable': return 0.35;
      case 'maybe': return 0.15;
      case 'unlikely': return 0.03;
      case 'never': return 0;
      default: return 0.15;
    }
  };

  const priceAccept = (p: number, vw: VwRow): number => {
    if (p >= vw.tooExpensive) return 0;
    if (p <= vw.tooCheap) {
      const ratio = vw.tooCheap > 0 ? Math.max(0, p / vw.tooCheap) : 0;
      return 0.35 * ratio;
    }
    if (p <= vw.bargain) {
      const span = vw.bargain - vw.tooCheap;
      return span > 0 ? 0.35 + 0.65 * ((p - vw.tooCheap) / span) : 1;
    }
    if (p <= vw.expensive) {
      const span = vw.expensive - vw.bargain;
      return span > 0 ? 1 - 0.45 * ((p - vw.bargain) / span) : 0.55;
    }
    const span = vw.tooExpensive - vw.expensive;
    return span > 0 ? 0.55 - 0.5 * ((p - vw.expensive) / span) : 0.05;
  };

  const points: Array<{ price: number; trialRate: number; revenueIndex: number }> = [];
  for (let i = 0; i < count; i++) {
    const price = round2(minP + step * i);
    let sumProb = 0;
    for (const s of valid) {
      sumProb += intentWeight(s) * priceAccept(price, s.vw!);
    }
    const trialRate = round4(clamp01((sumProb / valid.length) * inMarketRatio));
    const revenueIndex = round2(price * trialRate);
    points.push({ price, trialRate, revenueIndex });
  }

  let bestRev = points[0];
  let bestTrial = points[0];
  for (const pt of points) {
    if (pt.revenueIndex > bestRev.revenueIndex) bestRev = pt;
    if (pt.trialRate > bestTrial.trialRate) bestTrial = pt;
  }
  return {
    points,
    maxRevenuePrice: bestRev.price,
    maxTrialPrice: bestTrial.price,
  };
}

/**
 * 一致性黄牌三项检测：
 * 1) 五档单档 > 60% 或归一化熵 < 0.5
 * 2) 理由对相似度 > ECHO_MAX（0.6）占比 > 30%
 * 3) 双通道（dsh vs claude-cli）购买率差 > 20 个百分点
 */
export function detectInconsistency(samples: readonly PersonaSample[]): {
  warnings: AudienceWarning[];
  channelComparison?: { dshRate: number; claudeRate: number; diffPctPoints: number };
} {
  const warnings: AudienceWarning[] = [];
  const pool = samples.filter((s) => s.inMarket && s.intent);
  const target = pool.length ? pool : samples.filter((s) => s.intent);

  if (target.length > 0) {
    const dist = computeIntentDist(target);
    const shares = INTENTS.map((k) => dist[k] / dist.total);
    const maxShare = Math.max(...shares);
    if (maxShare > 0.6) {
      warnings.push({
        code: 'single_bucket_high',
        message: `受访者意向过度集中（单档占比 ${Math.round(maxShare * 100)}% > 60%），结论已放宽区间`,
        metric: round4(maxShare),
      });
    }
    const entropy = -shares.reduce((acc, p) => (p > 0 ? acc + p * Math.log(p) : acc), 0);
    const normEntropy = entropy / Math.log(INTENTS.length);
    if (normEntropy < 0.5) {
      warnings.push({
        code: 'low_entropy',
        message: `受访者回答分化度过低（归一化熵 ${normEntropy.toFixed(2)} < 0.50），可能存在模拟趋同`,
        metric: round4(normEntropy),
      });
    }

    // 理由对相似度 > ECHO_MAX 占比 > 30%
    const reasons = target.map((s) => (s.reason ?? '').trim()).filter(Boolean);
    if (reasons.length >= 2) {
      const sets = reasons.map((r) => shingles(r));
      let totalPairs = 0;
      let echoPairs = 0;
      for (let i = 0; i < sets.length; i++) {
        for (let j = i + 1; j < sets.length; j++) {
          totalPairs++;
          if (jaccard(sets[i], sets[j]) > ECHO_MAX) echoPairs++;
        }
      }
      const echoRatio = totalPairs > 0 ? echoPairs / totalPairs : 0;
      if (echoRatio > 0.3) {
        warnings.push({
          code: 'reason_echo',
          message: `受访者理由雷同度偏高（${Math.round(echoRatio * 100)}% 样本对相似度超 ${ECHO_MAX}）`,
          metric: round4(echoRatio),
        });
      }
    }
  }

  // 双通道购买率差 > 20 个百分点
  const dshSamples = pool.filter((s) => s.channel === 'dsh');
  const claudeSamples = pool.filter((s) => s.channel === 'claude-cli');
  let channelComparison: { dshRate: number; claudeRate: number; diffPctPoints: number } | undefined;
  if (dshSamples.length > 0 && claudeSamples.length > 0) {
    const buyRate = (xs: readonly PersonaSample[]) =>
      xs.filter((s) => s.intent === 'certain' || s.intent === 'probable').length / xs.length;
    const dshRate = round4(buyRate(dshSamples));
    const claudeRate = round4(buyRate(claudeSamples));
    const diffPctPoints = round2(Math.abs(dshRate - claudeRate) * 100);
    channelComparison = { dshRate, claudeRate, diffPctPoints };
    if (diffPctPoints > 20) {
      warnings.push({
        code: 'channel_divergence',
        message: `双模型样本购买率分歧较大（DSH ${Math.round(dshRate * 100)}% vs Claude ${Math.round(claudeRate * 100)}%，相差 ${diffPctPoints} 个百分点）`,
        metric: diffPctPoints,
      });
    }
  }

  return { warnings, ...(channelComparison ? { channelComparison } : {}) };
}

/** 挑选最反对、犹豫、秒买各最多 3 人做深访摘要。 */
export function pickDeepDive(samples: readonly PersonaSample[]): AudienceDeepDive[] {
  const toProfile = (s: PersonaSample) => `${s.cityTier}·${s.ageGroup}·${s.incomeBand}（现用：${s.currentAlternative}）`;
  const mk = (group: AudienceDeepDive['group'], s: PersonaSample): AudienceDeepDive => ({
    group,
    sampleId: s.id,
    profile: toProfile(s),
    intent: s.intent ?? 'never',
    reason: (s.reason ?? '').slice(0, 120),
    ...(s.trustBlocker ? { trustBlocker: s.trustBlocker.slice(0, 80) } : {}),
  });

  const inMarket = samples.filter((s) => s.inMarket);
  const oppose = [...inMarket.filter((s) => s.intent === 'never' || s.intent === 'unlikely'), ...samples.filter((s) => !s.inMarket)].slice(0, 3);
  const hesitant = inMarket.filter((s) => s.intent === 'maybe').slice(0, 3);
  const instant = [...inMarket.filter((s) => s.intent === 'certain'), ...inMarket.filter((s) => s.intent === 'probable')].slice(0, 3);
  return [
    ...oppose.map((s) => mk('oppose', s)),
    ...hesitant.map((s) => mk('hesitant', s)),
    ...instant.map((s) => mk('instant_buy', s)),
  ];
}

function fermiProduct(steps: readonly FermiStep[] | undefined): { low: number; high: number; estimated: boolean } | undefined {
  if (!steps?.length) return undefined;
  let low = 1;
  let high = 1;
  let estimated = false;
  for (const st of steps) {
    low *= Math.max(0, st.low);
    high *= Math.max(0, st.high);
    if (st.estimated || !st.source) estimated = true;
  }
  return { low: Math.round(low), high: Math.round(high), estimated };
}

function topCounts(values: readonly (string | undefined)[], limit = 3): string[] {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const v = raw?.trim();
    if (!v) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
}

function sampleGlobalIndex(sample: PersonaSample, fallbackIdx: number): number {
  const m = /^p-(\d+)$/.exec(sample.id);
  if (m) return Math.max(0, Number(m[1]) - 1);
  return fallbackIdx;
}

function buildBatchPrompt(
  proposal: string,
  batch: readonly PersonaSample[],
  seed: number,
  locale: Locale,
  extraInstruction?: string,
): { system: string; prompt: string; redactMap: Record<string, string> } {
  const lang = locale === 'en-US' ? 'English' : locale === 'zh-TW' ? '繁體中文' : '简体中文';
  const vwLabels: Record<VwKey, string> = {
    tooCheap: 'tooCheap(低到怀疑质量的价)',
    bargain: 'bargain(觉得很划算的价)',
    expensive: 'expensive(有点贵但会考虑的价)',
    tooExpensive: 'tooExpensive(太贵直接放弃的价)',
  };
  const systemLines = [
    `你负责按给定画像独立扮演 ${batch.length} 位真实消费者受访者（不要替产品说话，按各自预算和替代品真实作答）。`,
    `所有字符串值用${lang}书写。不要假定拟定价，按每人各自的四问顺序给出 Van Westendorp 价格数字。`,
    '请为每位受访者先写一段 30–100 字的第一人称真实购买反应独白（freeResponse，包含生活场景、现有替代品对比与真实顾虑，允许表面客套但要说出真实决定）。',
    '只输出一个 JSON 数组，长度与受访者数量一致，每项格式：',
    '{"id":"p-1","freeResponse":"第一人称真实购买反应独白(30-100字)","intent":"certain|probable|maybe|unlikely|never","reason":"具体理由(30-80字)","trustBlocker":"最大顾虑","switchingCost":"切换成本","vw":{"tooCheap":10,"bargain":20,"expensive":40,"tooExpensive":60}}',
  ];
  if (extraInstruction) systemLines.push(extraInstruction);
  const system = systemLines.join('\n');

  const redacted = redact(proposal);
  const profiles = batch.map((s, idx) => {
    const order = vwQuestionOrder(seed, sampleGlobalIndex(s, idx)).map((k) => vwLabels[k]).join(' → ');
    return `- ${s.id}: ${s.cityTier} / ${s.ageGroup} / ${s.incomeBand} / 现用替代品:${s.currentAlternative} / 价格敏感度:${s.priceSensitivity} / 价格四问顺序:[${order}]`;
  });
  const prompt = [
    `待评估产品描述（无拟定价）：${redacted.text}`,
    ...(extraInstruction ? [extraInstruction] : []),
    '请逐位扮演以下受访者：',
    ...profiles,
  ].join('\n');
  return { system, prompt, redactMap: redacted.map };
}

function parseBatchReplies(
  text: string,
  batch: readonly PersonaSample[],
  redactMap: Record<string, string> = {},
): Map<string, Partial<PersonaSample>> {
  const out = new Map<string, Partial<PersonaSample>>();
  const parsed = extractJson(text);
  const arr = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as any).samples) ? (parsed as any).samples : []);
  const unredact = (v: unknown): string | undefined => (typeof v === 'string' ? restore(v.trim(), redactMap) : undefined);
  for (let i = 0; i < batch.length; i++) {
    const item = arr.find((x: any) => x && x.id === batch[i].id) ?? arr[i];
    if (!item || typeof item !== 'object') continue;
    const intent = INTENTS.includes(item.intent) ? (item.intent as PurchaseIntent) : 'maybe';
    const vwRaw = item.vw;
    const vw = vwRaw && typeof vwRaw === 'object'
      && ['tooCheap', 'bargain', 'expensive', 'tooExpensive'].every((k) => typeof vwRaw[k] === 'number' && Number.isFinite(vwRaw[k]))
      ? { tooCheap: vwRaw.tooCheap, bargain: vwRaw.bargain, expensive: vwRaw.expensive, tooExpensive: vwRaw.tooExpensive }
      : undefined;
    const freeResponse = unredact(item.freeResponse);
    out.set(batch[i].id, {
      intent,
      ...(freeResponse ? { freeResponse } : {}),
      reason: unredact(item.reason) ?? (freeResponse ? freeResponse.slice(0, 80) : ''),
      trustBlocker: unredact(item.trustBlocker),
      switchingCost: unredact(item.switchingCost),
      ...(vw ? { vw } : {}),
    });
  }
  return out;
}

export interface SimulateAudienceDeps {
  callBatch: (req: { channel: 'dsh' | 'claude-cli'; system: string; prompt: string; signal: AbortSignal }) => Promise<string>;
  callFocusGroup?: (req: { channel: 'dsh' | 'claude-cli'; system: string; prompt: string; signal: AbortSignal }) => Promise<string>;
  ssrEmbedder?: SsrEmbedder;
  now?: () => number;
  signal?: AbortSignal;
  availableChannels?: readonly ('dsh' | 'claude-cli')[];
  onProgress?: (p: { completed: number; total: number; failedBatches: number }) => void;
}

interface BatchRunResult {
  samples: PersonaSample[];
  totalBatches: number;
  failedBatches: number;
}

async function runBatchItems(
  spec: AudiencePanelSpec,
  samples: PersonaSample[],
  seed: number,
  deps: SimulateAudienceDeps,
  channels: readonly ('dsh' | 'claude-cli')[],
  opts: { extraInstruction?: string; progressBase?: { completed: number; total: number; failedBatches: number } } = {},
): Promise<BatchRunResult> {
  const byId = new Map(samples.map((s) => [s.id, s]));
  const inMarket = samples.filter((s) => s.inMarket);
  const signal = deps.signal ?? new AbortController().signal;

  // 按通道切分为每批 ≤ 5 人的批次并行调用
  const batches: Array<{ channel: 'dsh' | 'claude-cli'; items: PersonaSample[] }> = [];
  for (const ch of channels) {
    const group = inMarket.filter((s) => s.channel === ch);
    for (let i = 0; i < group.length; i += AUDIENCE_BATCH_SIZE) {
      batches.push({ channel: ch, items: group.slice(i, i + AUDIENCE_BATCH_SIZE) });
    }
  }

  if (batches.length === 0) {
    return { samples, totalBatches: 0, failedBatches: 0 };
  }

  const base = opts.progressBase ?? { completed: 0, total: 0, failedBatches: 0 };
  const grandTotal = base.total + batches.length;
  let localCompleted = 0;
  let localFailed = 0;
  const succeededIds = new Set<string>();
  let firstError: unknown;

  const settled = await Promise.allSettled(
    batches.map(async (b) => {
      const { system, prompt, redactMap } = buildBatchPrompt(spec.proposal, b.items, seed, spec.locale, opts.extraInstruction);
      let usedChannel = b.channel;
      let rawText: string;
      try {
        rawText = await deps.callBatch({ channel: b.channel, system, prompt, signal });
      } catch (err) {
        if (signal.aborted) throw err;
        const alt = channels.find((c) => c !== b.channel);
        if (!alt) throw err;
        usedChannel = alt;
        rawText = await deps.callBatch({ channel: alt, system, prompt, signal });
      }
      const parsed = parseBatchReplies(rawText, b.items, redactMap);
      for (const s of b.items) {
        const patch = parsed.get(s.id);
        const target = byId.get(s.id)!;
        target.channel = usedChannel;
        if (patch) Object.assign(target, patch);
        else target.intent = target.intent ?? 'maybe';
        succeededIds.add(s.id);
      }
      localCompleted++;
      deps.onProgress?.({
        completed: base.completed + localCompleted,
        total: grandTotal,
        failedBatches: base.failedBatches + localFailed,
      });
    }),
  );

  for (const r of settled) {
    if (r.status === 'rejected') {
      if (firstError === undefined) firstError = r.reason;
      localFailed++;
      localCompleted++;
      deps.onProgress?.({
        completed: base.completed + localCompleted,
        total: grandTotal,
        failedBatches: base.failedBatches + localFailed,
      });
    }
  }

  if (localFailed === batches.length) {
    throw firstError instanceof Error ? firstError : new Error(String(firstError ?? 'all audience batches failed'));
  }

  // 保留全部样本槽位（失败批次的 inMarket 样本不填伪造 intent，由 computeIntentDist / vanWestendorp 跳过）
  return { samples, totalBatches: batches.length, failedBatches: localFailed };
}

async function runSinglePass(
  spec: AudiencePanelSpec,
  seed: number,
  deps: SimulateAudienceDeps,
  channels: readonly ('dsh' | 'claude-cli')[],
): Promise<BatchRunResult> {
  const samples = quotaSample({ sampleSize: spec.sampleSize, seed, segments: spec.segments }, channels);
  return runBatchItems(spec, samples, seed, deps, channels);
}

async function applySsrToSamples(
  samples: PersonaSample[],
  locale: Locale,
  embedder?: SsrEmbedder,
): Promise<'ssr-embedding' | 'ssr-lexical' | 'direct-enum'> {
  const withFree = samples.filter((s) => s.inMarket && typeof s.freeResponse === 'string' && s.freeResponse.trim().length > 0);
  if (withFree.length === 0) return 'direct-enum';
  let method: 'ssr-embedding' | 'ssr-lexical' = embedder ? 'ssr-embedding' : 'ssr-lexical';
  for (const s of withFree) {
    const res = await computeSsrDistribution(s.freeResponse!, locale, { embedder });
    s.ssrPmf = res.pmf;
    s.intent = res.intent;
    if (!s.reason) s.reason = s.freeResponse!.slice(0, 80);
    method = res.method;
  }
  return method;
}

function truncateQuote(s: string, max = 34): string {
  const chars = [...s.trim()];
  return chars.length <= max ? chars.join('') : chars.slice(0, max - 1).join('') + '…';
}

async function runMicroFocusGroup(
  spec: AudiencePanelSpec,
  samples: readonly PersonaSample[],
  preUpper: number,
  topTrustBlockers: readonly string[],
  deps: SimulateAudienceDeps,
  channel: 'dsh' | 'claude-cli',
): Promise<AudiencePanelSummary['focusGroup']> {
  const inMarket = samples.filter((s) => s.inMarket && s.intent);
  if (inMarket.length === 0) return undefined;

  const skeptics = inMarket
    .filter((s) => s.intent === 'never' || s.intent === 'unlikely')
    .slice(0, 2);
  const hesitants = inMarket
    .filter((s) => s.intent === 'maybe')
    .slice(0, 2);
  const buyers = [
    ...inMarket.filter((s) => s.intent === 'certain'),
    ...inMarket.filter((s) => s.intent === 'probable'),
  ].slice(0, 2);

  const panel: Array<{ persona: PersonaSample; role: 'skeptic' | 'hesitant' | 'buyer' }> = [
    ...skeptics.map((persona) => ({ persona, role: 'skeptic' as const })),
    ...hesitants.map((persona) => ({ persona, role: 'hesitant' as const })),
    ...buyers.map((persona) => ({ persona, role: 'buyer' as const })),
  ];
  if (panel.length === 0) return undefined;

  const fallbackTopObjection = topCounts(
    [...skeptics, ...hesitants].map((s) => s.trustBlocker || s.reason),
    1,
  )[0] ?? topTrustBlockers[0] ?? '性价比与替代品对比';

  const buildDeterministic = (): NonNullable<AudiencePanelSummary['focusGroup']> => {
    const transcript = panel.map(({ persona, role }) => {
      const base = role === 'skeptic'
        ? (persona.trustBlocker ? `质疑${persona.trustBlocker}，现用${persona.currentAlternative}够用` : (persona.reason || '性价比不够高'))
        : role === 'hesitant'
          ? (persona.trustBlocker ? `听到反对后更担心${persona.trustBlocker}，先观望` : (persona.reason || '再看首月口碑'))
          : (persona.reason ? `认可核心价值，但需解决${fallbackTopObjection}` : '满足日常刚需愿先试用');
      return { personaId: persona.id, role, quote: truncateQuote(base, 32) };
    });
    // 反方存在且高敏感/有顾虑时量化合理劝退幅度（8%–25%）
    const sensitiveCount = [...buyers, ...hesitants].filter((s) => s.priceSensitivity !== 'low').length;
    const dropFactor = skeptics.length === 0
      ? (topTrustBlockers.length > 0 ? 0.06 : 0)
      : Math.min(0.28, 0.08 + skeptics.length * 0.05 + sensitiveCount * 0.025);
    const postUpper = round4(clamp01(preUpper * (1 - dropFactor)));
    const persuasionDropPct = preUpper > 0 ? round2(Math.max(0, ((preUpper - postUpper) / preUpper) * 100)) : 0;
    return {
      transcript,
      preUpper: round4(preUpper),
      postUpper,
      persuasionDropPct,
      topObjection: truncateQuote(fallbackTopObjection, 28),
    };
  };

  if (!deps.callFocusGroup) return buildDeterministic();

  try {
    const signal = deps.signal ?? new AbortController().signal;
    const redacted = redact(spec.proposal);
    const system = [
      '你负责主持一场微型消费者焦点小组二轮交锋：反对者提出真实质疑，犹豫者与高意向者听完后各自回应并评估是否被劝退。',
      '只输出一个 JSON 对象：{"transcript":[{"personaId":"p-1","role":"skeptic|hesitant|buyer","quote":"<=30字台词"}],"postUpper":0.25,"topObjection":"最具杀伤力的反对点"}',
    ].join('\n');
    const prompt = [
      `待讨论方案：${redacted.text}`,
      `一轮折算购买意愿上界：${round4(preUpper)}`,
      '参会受访者：',
      ...panel.map(({ persona, role }) =>
        `- ${persona.id} (${role}): 现用=${persona.currentAlternative} / 意向=${persona.intent} / 理由=${redact(persona.reason ?? '').text} / 顾虑=${redact(persona.trustBlocker ?? '').text}`,
      ),
    ].join('\n');
    const raw = await deps.callFocusGroup({ channel, system, prompt, signal });
    const parsed = extractJson(raw) as Record<string, any> | undefined;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transcript) || parsed.transcript.length === 0) {
      return buildDeterministic();
    }
    const validRoles = new Set(['skeptic', 'hesitant', 'buyer']);
    const transcript = parsed.transcript
      .filter((x: any) => x && typeof x.personaId === 'string' && validRoles.has(x.role) && typeof x.quote === 'string' && x.quote.trim())
      .slice(0, 6)
      .map((x: any) => ({
        personaId: x.personaId.trim(),
        role: x.role as 'skeptic' | 'hesitant' | 'buyer',
        quote: truncateQuote(restore(x.quote.trim(), redacted.map), 32),
      }));
    if (transcript.length === 0) return buildDeterministic();
    const rawPost = typeof parsed.postUpper === 'number' && Number.isFinite(parsed.postUpper)
      ? clamp01(parsed.postUpper)
      : buildDeterministic().postUpper;
    const postUpper = round4(rawPost);
    const persuasionDropPct = preUpper > 0 ? round2(Math.max(0, ((preUpper - postUpper) / preUpper) * 100)) : 0;
    const topObjection = typeof parsed.topObjection === 'string' && parsed.topObjection.trim()
      ? truncateQuote(restore(parsed.topObjection.trim(), redacted.map), 28)
      : truncateQuote(fallbackTopObjection, 28);
    return {
      transcript,
      preUpper: round4(preUpper),
      postUpper,
      persuasionDropPct,
      topObjection,
    };
  } catch (err) {
    if (deps.signal?.aborted) throw err;
    return buildDeterministic();
  }
}

/**
 * 目标人群模拟完整引擎：
 * 配额抽样 → 每批 ≤ 5 人并发扮演（Promise.allSettled 单批断路切换备用通道重试、保留成功批次）
 * → SSR 语义相似度分布评分（有 freeResponse 自动启用，无则向后兼容枚举选档）
 * → 一致性黄牌检测（命中定向补抽最多 15–20 人并切换异构通道，仍命中则外扩区间 20%）
 * → 真实导入样本对照回灌 → Van Westendorp 严格单调校验与线性插值 + NMS 定价营收双曲线
 * → 微型焦点小组二轮交锋 + 意愿双重折算 + 9 人深访摘要 + 48h Prediction。
 */
export async function simulateAudience(
  spec: AudiencePanelSpec,
  deps: SimulateAudienceDeps,
): Promise<AudienceSimulationResult> {
  const now = (deps.now ?? Date.now)();
  const channels = deps.availableChannels?.length ? deps.availableChannels : (['dsh', 'claude-cli'] as const);
  const k = spec.calibrationK ?? DEFAULT_CALIBRATION_K;
  const calibrationN = spec.calibrationN ?? 0;

  const pass1 = await runSinglePass(spec, spec.seed, deps, channels);
  let samples = pass1.samples;
  let totalFailedBatches = pass1.failedBatches;
  let scoringMethod = await applySsrToSamples(samples, spec.locale, deps.ssrEmbedder);
  let check = detectInconsistency(samples);
  let resampled = false;

  if (check.warnings.length > 0) {
    resampled = true;
    const inMarketSamples = samples.filter((s) => s.inMarket);
    const suppCount = Math.min(20, inMarketSamples.length);
    if (suppCount > 0) {
      const altChannel = (ch: 'dsh' | 'claude-cli' | undefined): 'dsh' | 'claude-cli' => {
        if (channels.length > 1) return channels.find((c) => c !== ch) ?? channels[0];
        return ch ?? channels[0];
      };
      // 从原样本池中均匀选取最多 20 位在市场受访者，切换至异构通道并用反方/预算约束定向补抽后回填合并，严格保持配额比例与总样本量不变
      const picked = inMarketSamples.slice(0, suppCount);
      const suppSamples: PersonaSample[] = picked.map((s) => ({
        id: s.id,
        segmentId: s.segmentId,
        inMarket: s.inMarket,
        ageGroup: s.ageGroup,
        cityTier: s.cityTier,
        incomeBand: s.incomeBand,
        currentAlternative: s.currentAlternative,
        priceSensitivity: s.priceSensitivity,
        channel: altChannel(s.channel),
      }));
      const suppChannels: readonly ('dsh' | 'claude-cli')[] = channels.length > 1
        ? [...channels.slice(1), channels[0]]
        : channels;
      const extraInstruction = '【定向补抽要求】请严格立足独立反方视角与真实预算硬约束作答，结合现有替代品与现金压力给出独立判断，避免与既有群体趋同。';
      try {
        const pass2 = await runBatchItems(spec, suppSamples, spec.seed + 1, deps, suppChannels, {
          extraInstruction,
          progressBase: { completed: pass1.totalBatches, total: pass1.totalBatches, failedBatches: pass1.failedBatches },
        });
        totalFailedBatches += pass2.failedBatches;
        const pass2Method = await applySsrToSamples(pass2.samples, spec.locale, deps.ssrEmbedder);
        if (pass2Method !== 'direct-enum') scoringMethod = pass2Method;
        const replacedById = new Map(pass2.samples.filter((s) => s.intent).map((s) => [s.id, s]));
        samples = samples.map((s) => replacedById.get(s.id) ?? s);
      } catch (err) {
        if (deps.signal?.aborted) throw err;
        // 定向补抽批次全部失败时保留第一轮样本并标记部分批次失败，不销毁已有结果
        totalFailedBatches += Math.ceil(suppSamples.length / AUDIENCE_BATCH_SIZE);
      }
      check = detectInconsistency(samples);
    }
  }

  const warnings: AudienceWarning[] = [...check.warnings];
  if (spec.preferSsr === true && scoringMethod === 'direct-enum') {
    warnings.push({
      code: 'ssr_fallback',
      message: '样本未提供自由文本独白，未用 SSR，已退回枚举选档',
    });
  }
  if (totalFailedBatches > 0) {
    warnings.push({
      code: 'partial_batch_failed',
      message: `部分受访批次调用失败（${totalFailedBatches} 批失败，已按实际成功样本统计）`,
      metric: totalFailedBatches,
    });
  }

  const dist = computeIntentDist(samples);
  let will = willingness(dist, k);
  if (check.warnings.length > 0) {
    // 仍命中一致性黄牌：外扩区间 20%（clamp 0..1），且只外扩一次
    const lower = round4(clamp01(will.lower * 0.8));
    const upper = round4(clamp01(Math.max(lower, will.upper * 1.2)));
    will = { lower, upper, k: will.k };
  }

  // 真实导入样本回灌对照与顾虑汇总
  const imported = spec.importedSamples ?? [];
  let realSampleComparison: AudiencePanelSummary['realSampleComparison'];
  const importedBlockers = imported
    .map((s) => s.trustBlocker?.trim() || s.reason?.trim())
    .filter((x): x is string => Boolean(x));

  if (imported.length > 0) {
    const realWithIntent = imported.filter((s) => s.intent && INTENTS.includes(s.intent));
    if (realWithIntent.length > 0) {
      const realBuyRate = round4(
        realWithIntent.filter((s) => s.intent === 'certain' || s.intent === 'probable').length / realWithIntent.length,
      );
      const simInMarket = samples.filter((s) => s.inMarket && s.intent);
      const simPool = simInMarket.length ? simInMarket : samples;
      const simBuyRate = simPool.length
        ? round4(
          simPool.reduce((acc, s) => {
            if (s.ssrPmf) return acc + (s.ssrPmf.certain ?? 0) + (s.ssrPmf.probable ?? 0);
            return acc + (s.intent === 'certain' || s.intent === 'probable' ? 1 : 0);
          }, 0) / simPool.length,
        )
        : 0;
      const diffPctPoints = round2(Math.abs(realBuyRate - simBuyRate) * 100);
      realSampleComparison = {
        count: imported.length,
        realBuyRate,
        simBuyRate,
        diffPctPoints,
        note: `真实导入样本 vs 合成模拟对照（有效意向 ${realWithIntent.length}/${imported.length} 条）：真实购买率 ${Math.round(realBuyRate * 100)}% vs 合成 ${Math.round(simBuyRate * 100)}%，相差 ${diffPctPoints} 个百分点`,
      };
      if (diffPctPoints > 20) {
        warnings.push({
          code: 'real_sim_divergence',
          message: `真实导入样本与合成模拟购买率偏差超过 20 个百分点（真实 ${Math.round(realBuyRate * 100)}% vs 合成 ${Math.round(simBuyRate * 100)}%，相差 ${diffPctPoints} 个百分点）`,
          metric: diffPctPoints,
        });
      }
    }
  }

  const vwRows = samples.filter((s) => s.inMarket && s.vw).map((s) => s.vw!);
  const validVwRows = vwRows.filter(isValidVwRow);
  const invalidVwCount = vwRows.length - validVwRows.length;
  const vw = vanWestendorp(validVwRows);
  const priceCurve = computeNmsPriceCurve(samples, vw, 9);
  const currency = spec.locale === 'en-US' ? 'USD' : 'CNY';
  const calibratedLabel = calibrationN > 0 ? `已校准 ${calibrationN} 次` : '经验初值（未校准）';
  const deepDives = pickDeepDive(samples);
  const fermiRange = fermiProduct(spec.fermi);
  const topAlternatives = topCounts(samples.filter((s) => s.inMarket).map((s) => s.currentAlternative), 3);
  const simTopBlockers = topCounts(samples.filter((s) => s.inMarket).map((s) => s.trustBlocker), 3);
  const realTopBlockers = topCounts(importedBlockers, 2);
  const topTrustBlockers = [...new Set([...realTopBlockers, ...simTopBlockers])].slice(0, 4);
  const focusGroup = await runMicroFocusGroup(spec, samples, will.upper, topTrustBlockers, deps, channels[0]);

  const predId = `${spec.sessionId ?? 'audience'}:audience-48h:0`;
  const test48hAction = spec.locale === 'en-US'
    ? 'Run a 48h pre-order landing page or 10 customer phone interviews at the optimal price point'
    : '48 小时内上线预售页或完成 10 位目标客户电话访谈，实测真实转化率';
  const test48hMetric = `48 小时最小真实测试真实转化率 ≥ ${Math.round(will.lower * 100)}%`;

  const predictions: Prediction<SeatId>[] = [
    {
      id: predId,
      sessionId: spec.sessionId ?? 'audience',
      statement: `${test48hMetric}（模拟，非实证；来源：人群模拟下界）`,
      prob: will.lower,
      lockedAt: now,
      dueAt: now + 48 * HOUR,
    },
  ];

  const summary: AudiencePanelSummary = {
    mode: 'simulate',
    simulated: true,
    label: '模拟，非实证',
    sampleSize: samples.length,
    inMarketCount: samples.filter((s) => s.inMarket).length,
    intentDist: dist,
    willingness: {
      lower: will.lower,
      upper: will.upper,
      k: will.k,
      calibrationN,
      calibratedLabel,
    },
    priceRange: vw ? { ...vw, currency } : null,
    ...(fermiRange ? { fermiRange } : {}),
    topAlternatives,
    topTrustBlockers,
    warnings,
    resampled,
    deepDives,
    ...(check.channelComparison ? { channelComparison: check.channelComparison } : {}),
    ...(realSampleComparison ? { realSampleComparison } : {}),
    invalidVwCount,
    sources: [...(spec.sources ?? [])],
    test48h: { action: test48hAction, metric: test48hMetric, predictionId: predId },
    scoringMethod,
    ...(focusGroup ? { focusGroup } : {}),
    ...(priceCurve ? { priceCurve } : {}),
  };

  const importedNote = imported.length > 0
    ? `；含真实导入样本 ${imported.length} 条${realSampleComparison ? `（真实购买率 ${Math.round(realSampleComparison.realBuyRate * 100)}% vs 合成 ${Math.round(realSampleComparison.simBuyRate * 100)}%）` : '（未标注意向，已纳入顾虑证据）'}${realTopBlockers.length ? `，真实顾虑：${realTopBlockers.join('、')}` : ''}`
    : '';

  const evidence: EvidenceRef[] = [
    {
      id: `audience:${spec.sessionId ?? 'panel'}`,
      kind: 'audience_simulation',
      summary: `目标人群模拟（模拟，非实证，N=${summary.sampleSize}）：折算购买意愿 ${Math.round(will.lower * 100)}%–${Math.round(will.upper * 100)}%${vw ? `，可接受价格 ${vw.pmc}–${vw.pme} ${currency}（最优 ${vw.opp}）` : ''}${importedNote}`,
      simulated: true,
      sources: [...(spec.sources ?? [])],
    },
    ...(imported.length > 0
      ? [{
        id: `user_import:${spec.sessionId ?? 'panel'}`,
        kind: 'user_import' as const,
        summary: `用户真实导入样本（共 ${imported.length} 条${realSampleComparison ? `，真实购买率 ${Math.round(realSampleComparison.realBuyRate * 100)}% vs 合成 ${Math.round(realSampleComparison.simBuyRate * 100)}%` : '，未标注意向'}）${realTopBlockers.length ? `；主要顾虑：${realTopBlockers.join('、')}` : ''}`,
        simulated: false,
      }]
      : []),
  ];

  return { summary, samples, predictions, evidence };
}

/** 构造注入 CEO / 成本分析师的精简人群摘要（严格 ≤300 字，标明“模拟，非实证”）。 */
export function formatAudienceBrief(panel: AudiencePanelSummary): string {
  const lowPct = Math.round(panel.willingness.lower * 100);
  const highPct = Math.round(panel.willingness.upper * 100);
  const parts = [
    `【人群模拟证据（模拟，非实证，N=${panel.sampleSize}，在市场 ${panel.inMarketCount}）】`,
    `折算购买意愿区间 ${lowPct}%–${highPct}%（${panel.willingness.calibratedLabel}）。`,
  ];
  if (panel.priceRange) {
    parts.push(`可接受价格区间 ${panel.priceRange.pmc}–${panel.priceRange.pme} ${panel.priceRange.currency}，最优价 ${panel.priceRange.opp}。`);
  }
  if (panel.topTrustBlockers.length) {
    parts.push(`主要顾虑：${panel.topTrustBlockers.slice(0, 2).join('、')}。`);
  }
  if (panel.warnings.length) {
    parts.push(`黄牌提示：${panel.warnings.length} 项（已放宽区间）。`);
  }
  const full = parts.join('');
  const chars = [...full];
  return chars.length <= 300 ? full : chars.slice(0, 297).join('') + '…';
}

/** 构造注入并行专席与列席顾问的反对者画像与顾虑摘要（严格 ≤250 字，标明“模拟，非实证”）。 */
export function formatAudienceOpponentsBrief(panel: AudiencePanelSummary): string {
  const opponents = panel.deepDives.filter((d) => d.group === 'oppose').slice(0, 3);
  const parts = [`【人群反对者画像与顾虑（模拟，非实证，N=${panel.sampleSize}）】`];
  if (panel.topTrustBlockers.length) {
    parts.push(`核心顾虑：${panel.topTrustBlockers.slice(0, 3).join('、')}。`);
  }
  if (opponents.length) {
    const oppText = opponents
      .map((o) => `${o.profile}${o.reason ? `：${o.reason.slice(0, 32)}` : ''}`)
      .join('；');
    parts.push(`典型反对者：${oppText}。`);
  } else {
    const oppCount = panel.intentDist.unlikely + panel.intentDist.never;
    const pct = panel.intentDist.total > 0 ? Math.round((oppCount / panel.intentDist.total) * 100) : 0;
    parts.push(`反对/不买占比约 ${pct}%。`);
  }
  const full = parts.join('');
  const chars = [...full];
  return chars.length <= 250 ? full : chars.slice(0, 247).join('') + '…';
}
