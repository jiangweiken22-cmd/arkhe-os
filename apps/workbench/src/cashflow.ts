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
