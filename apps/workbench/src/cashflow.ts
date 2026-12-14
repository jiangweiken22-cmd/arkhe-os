import type { CashflowProjection } from '@arkhe/shared-contracts';

export interface CashflowSummary {
  cumOptimistic: number[];
  cumBase: number[];
  cumPessimistic: number[];
  /** 第 12 个月基准累计净现金 */
  baseTotal: number;
  /** 1–12 月悲观累计序列最低点 */
  worstDrawdown: number;
  stopLossCny: number;
  /** 悲观累计首次触及/跌破 -stopLossCny 的月份（1–12），未触及为 null */
  pessimisticBreachMonth: number | null;
  /** 基准累计首次触及/跌破 -stopLossCny 的月份（1–12），未触及为 null */
  baseBreachMonth: number | null;
  yMin: number;
  yMax: number;
}

export function cumulative12(monthly: readonly number[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (let i = 0; i < 12; i++) {
    acc += Number.isFinite(monthly[i]) ? monthly[i] : 0;
    out.push(acc);
  }
  return out;
}

function scaleMonthlyNet(value: number, revenueDeltaPct: number, costDeltaPct: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  if (revenueDeltaPct === 0 && costDeltaPct === 0) return value;
  const rev = revenueDeltaPct / 100;
  const cost = costDeltaPct / 100;
  if (value > 0) {
    // 正向净现金月份：收入变化直接缩放净流入，成本超出按 0.5 弹性压缩净流入（斜率严格 > 0，保证三态曲线绝不交叉）
    return Math.round(value * (1 + rev - 0.5 * cost));
  }
  // 负向净现金（投入/烧钱）月份：成本超出放大亏损，收入波动按 0.35 弹性缓解/加剧净流出
  return Math.round(value * (1 + cost - 0.35 * rev));
}

/**
 * 财务账本「What-If 假设滑块沙盘」纯函数重算：
 * revenueDeltaPct ∈ [-40, +40]，costDeltaPct ∈ [-30, +30]。
 * 当两个滑块均为 0 时原样返回基准数据，确保 100% 兼容原始账本断言。
 */
export function applyWhatIfCashflow(
  cf: CashflowProjection,
  revenueDeltaPct: number,
  costDeltaPct: number,
): CashflowProjection {
  if (revenueDeltaPct === 0 && costDeltaPct === 0) return cf;
  return {
    ...cf,
    optimistic: cf.optimistic.map((v) => scaleMonthlyNet(v, revenueDeltaPct, costDeltaPct)),
    base: cf.base.map((v) => scaleMonthlyNet(v, revenueDeltaPct, costDeltaPct)),
    pessimistic: cf.pessimistic.map((v) => scaleMonthlyNet(v, revenueDeltaPct, costDeltaPct)),
  };
}

export function computeCashflowSummary(cf: CashflowProjection): CashflowSummary {
  const cumOptimistic = cumulative12(cf.optimistic);
  const cumBase = cumulative12(cf.base);
  const cumPessimistic = cumulative12(cf.pessimistic);
  const baseTotal = cumBase[11] ?? 0;
  const worstDrawdown = Math.min(...cumPessimistic);
  const stopLossCny = Number.isFinite(cf.stopLossCny) && cf.stopLossCny > 0 ? cf.stopLossCny : 0;
  const stopLine = -stopLossCny;

  let pessimisticBreachMonth: number | null = null;
  let baseBreachMonth: number | null = null;
  if (stopLossCny > 0) {
    for (let i = 0; i < 12; i++) {
      if (pessimisticBreachMonth === null && cumPessimistic[i] <= stopLine) pessimisticBreachMonth = i + 1;
      if (baseBreachMonth === null && cumBase[i] <= stopLine) baseBreachMonth = i + 1;
    }
  }

  const allValues = [
    0,
    ...cumOptimistic,
    ...cumBase,
    ...cumPessimistic,
    ...(stopLossCny > 0 ? [stopLine] : []),
  ];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = rawMax - rawMin;
  const pad = span > 0 ? span * 0.1 : 1000;

  return {
    cumOptimistic,
    cumBase,
    cumPessimistic,
    baseTotal,
    worstDrawdown,
    stopLossCny,
    pessimisticBreachMonth,
    baseBreachMonth,
    yMin: rawMin - pad,
    yMax: rawMax + pad,
  };
}

export function formatAxisCny(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(1).replace(/\.0$/, '')}万`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(0)}k`;
  return `${sign}${Math.round(abs)}`;
}
