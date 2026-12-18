import type {
  Locale,
  M34CalibrationBucket,
  M34CalibrationPredictionItem,
  M34CalibrationReport,
  M34CalibrationSeatStat,
  SeatId,
} from '@arkhe/shared-contracts';

/** 跨项目历史预测校准最低样本门槛：低于 5 条已出结果的记录，绝不吹出准确率。 */
export const MIN_CALIBRATION_SAMPLES = 5;
/** 单个顾问历史准头最低样本门槛：低于 3 条已出结果的记录，同样明说样本太少。 */
export const MIN_SEAT_CALIBRATION_SAMPLES = 3;
const EMPIRICAL_BAYES_PRIOR = 4;
const MAX_SAFETY_MARGIN_PCT = 35;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round(n: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function isM34PredictionHit(prob: number, outcome: 0 | 1): boolean {
  return (prob >= 0.5 ? 1 : 0) === outcome;
}

export function computeM34BrierScore(items: readonly { prob: number; outcome: 0 | 1 }[]): number | null {
  if (items.length === 0) return null;
  let sum = 0;
  for (const it of items) {
    const p = clamp(it.prob, 0, 1);
    const diff = p - it.outcome;
    sum += diff * diff;
  }
  return round(sum / items.length, 4);
}

function buildBuckets(resolved: readonly { prob: number; outcome: 0 | 1 }[]): M34CalibrationBucket[] {
  const ranges: Array<{ label: string; min: number; max: number; inclusiveMax?: boolean }> = [
    { label: '0–29%', min: 0, max: 0.3 },
    { label: '30–49%', min: 0.3, max: 0.5 },
    { label: '50–69%', min: 0.5, max: 0.7 },
    { label: '70–89%', min: 0.7, max: 0.9 },
    { label: '90–100%', min: 0.9, max: 1.0, inclusiveMax: true },
  ];
  const out: M34CalibrationBucket[] = [];
  for (const r of ranges) {
    const list = resolved.filter((x) => {
      const p = clamp(x.prob, 0, 1);
      return p >= r.min && (r.inclusiveMax ? p <= r.max : p < r.max);
    });
    if (list.length === 0) continue;
    const avgPred = list.reduce((a, x) => a + clamp(x.prob, 0, 1), 0) / list.length;
    const avgHit = list.reduce((a, x) => a + x.outcome, 0) / list.length;
    out.push({
      rangeLabel: r.label,
      count: list.length,
      avgPredictedPct: Math.round(avgPred * 100),
      actualHitPct: Math.round(avgHit * 100),
    });
  }
  return out;
}

function buildSeatStats(
  resolved: readonly M34CalibrationPredictionItem[],
  minSeatSamples = MIN_SEAT_CALIBRATION_SAMPLES,
  locale: Locale = 'zh-CN',
): M34CalibrationSeatStat[] {
  const isEn = locale === 'en-US';
  const grouped = new Map<SeatId, M34CalibrationPredictionItem[]>();
  for (const p of resolved) {
    if (!p.seat || (p.outcome !== 0 && p.outcome !== 1)) continue;
    const arr = grouped.get(p.seat) ?? [];
    arr.push(p);
    grouped.set(p.seat, arr);
  }

  const stats: M34CalibrationSeatStat[] = [];
  for (const [seatId, list] of grouped.entries()) {
    const resolvedCount = list.length;
    const hitCount = list.filter((x) => isM34PredictionHit(x.prob, x.outcome as 0 | 1)).length;
    if (resolvedCount < minSeatSamples) {
      stats.push({
        seatId,
        resolvedCount,
        sufficient: false,
        hitCount,
        accuracyPct: null,
        brierScore: null,
        avgBiasPct: null,
        plainBadge: isEn
          ? `Only ${resolvedCount} checked so far—too few to score yet`
          : `只核对过 ${resolvedCount} 条，样本太少，暂不算准头`,
      });
      continue;
    }
    const accuracyPct = Math.round((hitCount / resolvedCount) * 100);
    const brierScore = computeM34BrierScore(list as { prob: number; outcome: 0 | 1 }[]);
    const avgBias = list.reduce((acc, x) => acc + (clamp(x.prob, 0, 1) - (x.outcome as 0 | 1)), 0) / resolvedCount;
    const avgBiasPct = Math.round(avgBias * 100);
    const styleTag = isEn
      ? (avgBiasPct >= 12 ? 'tends optimistic' : avgBiasPct <= -12 ? 'tends cautious' : 'well calibrated')
      : (avgBiasPct >= 12 ? '偏乐观' : avgBiasPct <= -12 ? '偏谨慎' : '估得较稳');
    stats.push({
      seatId,
      resolvedCount,
      sufficient: true,
      hitCount,
      accuracyPct,
      brierScore,
      avgBiasPct,
      plainBadge: isEn
        ? `${hitCount}/${resolvedCount} right (${accuracyPct}%) · ${styleTag}`
        : `核对过 ${resolvedCount} 条、对了 ${hitCount} 条（${accuracyPct}%）· ${styleTag}`,
    });
  }

  stats.sort((a, b) => {
    if (a.sufficient !== b.sufficient) return a.sufficient ? -1 : 1;
    if (b.resolvedCount !== a.resolvedCount) return b.resolvedCount - a.resolvedCount;
    return (a.brierScore ?? 1) - (b.brierScore ?? 1);
  });
  return stats;
}

/**
 * 跨项目历史预测准头自动校准：
 * - 比对跨会话历史预测与后来回填的真实结果（outcome: 0 | 1）
 * - 硬红线：已出结果样本数 < minSampleSize（默认 5）时，必须明说样本太少，`sufficient = false` 且 `accuracyPct = null`，绝不吹出一个准确率。
 */
export function computeCrossProjectCalibration(input: {
  predictions: readonly Omit<M34CalibrationPredictionItem, 'overdue'>[];
  minSampleSize?: number;
  now?: number;
  locale?: Locale;
}): M34CalibrationReport {
  const now = input.now ?? Date.now();
  const locale = input.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const minSampleSize = Math.max(3, Math.floor(input.minSampleSize ?? MIN_CALIBRATION_SAMPLES));

  const items: M34CalibrationPredictionItem[] = input.predictions.map((p) => ({
    ...p,
    overdue: p.outcome === undefined && p.dueAt <= now,
  }));

  const resolvedPredictions = items
    .filter((p) => p.outcome === 0 || p.outcome === 1)
    .sort((a, b) => (b.resolvedAt ?? b.lockedAt) - (a.resolvedAt ?? a.lockedAt));
  const pendingPredictions = items
    .filter((p) => p.outcome === undefined)
    .sort((a, b) => a.dueAt - b.dueAt);

  const resolvedCount = resolvedPredictions.length;
  const pendingCount = pendingPredictions.length;
  const overdueCount = pendingPredictions.filter((p) => p.overdue).length;
  const hitCount = resolvedPredictions.filter((p) => isM34PredictionHit(p.prob, p.outcome as 0 | 1)).length;
  const seatStats = buildSeatStats(resolvedPredictions, MIN_SEAT_CALIBRATION_SAMPLES, locale);

  if (resolvedCount < minSampleSize) {
    const needMore = minSampleSize - resolvedCount;
    const plainHint = isEn
      ? (resolvedCount === 0
        ? `No checked outcomes yet (too few samples; need at least ${minSampleSize} resolved calls before scoring accuracy).`
        : `Only ${resolvedCount} resolved calls so far—too few samples (${needMore} more needed to reach ${minSampleSize}). We will not guess an accuracy score from tiny numbers.`)
      : (resolvedCount === 0
        ? `还没有核对过历史结果（当前样本太少，至少需要 ${minSampleSize} 条已核对记录），暂不算准头。`
        : `目前只核对过 ${resolvedCount} 条历史记录，样本太少（还差 ${needMore} 条才到 ${minSampleSize} 条门槛），暂不算准头，不会拿两三条记录硬算准确率。`);
    return {
      minSampleSize,
      sufficient: false,
      totalPredictions: items.length,
      resolvedCount,
      pendingCount,
      overdueCount,
      hitCount,
      accuracyPct: null,
      brierScore: null,
      optimismBiasPct: null,
      recommendedSafetyMarginPct: null,
      plainHint,
      seatStats,
      buckets: [],
      pendingPredictions,
      resolvedPredictions,
      updatedAt: now,
    };
  }

  const accuracyPct = Math.round((hitCount / resolvedCount) * 100);
  const brierScore = computeM34BrierScore(resolvedPredictions as { prob: number; outcome: 0 | 1 }[]);
  const rawBias =
    resolvedPredictions.reduce((acc, p) => acc + (clamp(p.prob, 0, 1) - (p.outcome as 0 | 1)), 0)
    / resolvedCount;
  const optimismBiasPct = Math.round(rawBias * 100);
  const smoothedBias = (resolvedCount * rawBias) / (EMPIRICAL_BAYES_PRIOR + resolvedCount);
  const recommendedSafetyMarginPct = smoothedBias > 0
    ? clamp(Math.round(smoothedBias * 100), 0, MAX_SAFETY_MARGIN_PCT)
    : 0;

  let plainHint: string;
  if (isEn) {
    if (optimismBiasPct >= 8) {
      plainHint = `Checked ${resolvedCount} past calls across projects: ${hitCount} hit (${accuracyPct}%). Your forecasts tend to run ~${optimismBiasPct}% optimistic—auto-applying a ${recommendedSafetyMarginPct}% safety buffer in the ledger.`;
    } else if (optimismBiasPct <= -8) {
      plainHint = `Checked ${resolvedCount} past calls across projects: ${hitCount} hit (${accuracyPct}%). Your forecasts lean cautious (~${Math.abs(optimismBiasPct)}% conservative)—no extra discount needed.`;
    } else {
      plainHint = `Checked ${resolvedCount} past calls across projects: ${hitCount} hit (${accuracyPct}%). Your estimates are well calibrated overall.`;
    }
  } else {
    if (optimismBiasPct >= 8) {
      plainHint = `跨项目核对过 ${resolvedCount} 条历史判断，猜对 ${hitCount} 条（准头 ${accuracyPct}%）；平时平均估高了约 ${optimismBiasPct}%，建议算账时自动留出 ${recommendedSafetyMarginPct}% 安全余量。`;
    } else if (optimismBiasPct <= -8) {
      plainHint = `跨项目核对过 ${resolvedCount} 条历史判断，猜对 ${hitCount} 条（准头 ${accuracyPct}%）；平时估得偏谨慎（低估约 ${Math.abs(optimismBiasPct)}%），无需再额外打折。`;
    } else {
      plainHint = `跨项目核对过 ${resolvedCount} 条历史判断，猜对 ${hitCount} 条（准头 ${accuracyPct}%），整体估得挺稳。`;
    }
  }

  return {
    minSampleSize,
    sufficient: true,
    totalPredictions: items.length,
    resolvedCount,
    pendingCount,
    overdueCount,
    hitCount,
    accuracyPct,
    brierScore,
    optimismBiasPct,
    recommendedSafetyMarginPct,
    plainHint,
    seatStats,
    buckets: buildBuckets(resolvedPredictions as { prob: number; outcome: 0 | 1 }[]),
    pendingPredictions,
    resolvedPredictions,
    updatedAt: now,
  };
}
