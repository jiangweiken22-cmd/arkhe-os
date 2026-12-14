// SSR 近邻降档保护（零新依赖纯函数模块）。
// 词法版 ssr.ts 负责主结果；仅当中文回复被词法版判 probable/certain，
// 且中文标注库中 k=3 余弦相似度加权投票判 maybe 或更低时，单向降档为 maybe。
// embedder 由调用方注入：单测使用假向量，生产接入 onnxruntime-web + bge-small-zh。
import type { Locale, PurchaseIntent } from '@arkhe/shared-contracts';
import { SSR_INTENT_ORDER, type SsrEmbedder } from './ssr.js';

export interface BankEntry {
  id?: string;
  locale?: Locale;
  text: string;
  intent: PurchaseIntent;
  vec?: number[];
}

export interface GuardNeighbor {
  text: string;
  intent: PurchaseIntent;
  sim: number;
}

export interface GuardResult {
  intent: PurchaseIntent;
  guarded: boolean;
  neighbors: GuardNeighbor[];
}

export interface SsrGuardSummary {
  totalCount: number;
  guardedCount: number;
  guardRate: number;
  overThreshold: boolean;
}

function dot(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

function isChineseLocale(locale: Locale): boolean {
  return locale === 'zh-CN' || locale === 'zh-TW';
}

/** 预计算标注库向量，返回附带 `vec` 的新数组（不修改入参）。 */
export async function prepareBank(
  bank: readonly BankEntry[],
  embed: SsrEmbedder,
): Promise<BankEntry[]> {
  if (bank.length === 0) return [];
  const vs = await embed(bank.map((b) => b.text));
  return bank.map((b, i) => ({ ...b, vec: vs[i] }));
}

/**
 * 基于 k 近邻余弦相似度加权投票的 SSR 单向降档保护：
 * - 词法档位低于 probable（即 never | unlikely | maybe）或有效标注库不足 k 条时，不调用 embed，直接透传。
 * - 否则取点积余弦相似度最高的 k 条近邻做五档加权投票；最高票档位 <= maybe（并列取较低档）时降档为 maybe。
 */
export async function guardIntent(
  text: string,
  lexical: PurchaseIntent,
  bank: readonly BankEntry[],
  embed: SsrEmbedder,
  k = 3,
): Promise<GuardResult> {
  if (SSR_INTENT_ORDER.indexOf(lexical) < 3 || k <= 0) {
    return { intent: lexical, guarded: false, neighbors: [] };
  }
  const ready = bank.filter(
    (b): b is BankEntry & { vec: number[] } => Array.isArray(b.vec) && b.vec.length > 0,
  );
  if (ready.length < k) {
    return { intent: lexical, guarded: false, neighbors: [] };
  }
  const [v] = await embed([text]);
  if (!Array.isArray(v) || v.length === 0) {
    return { intent: lexical, guarded: false, neighbors: [] };
  }
  const top: GuardNeighbor[] = ready
    .map((b) => ({ text: b.text, intent: b.intent, sim: dot(v, b.vec) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k);
  const votes = [0, 0, 0, 0, 0];
  for (const n of top) {
    votes[SSR_INTENT_ORDER.indexOf(n.intent)] += n.sim;
  }
  const knn = votes.indexOf(Math.max(...votes));
  return knn <= 2
    ? { intent: 'maybe', guarded: true, neighbors: top }
    : { intent: lexical, guarded: false, neighbors: top };
}

/**
 * 按语言与离线可用性门控的降档入口：
 * - 未注入 embed 或非中文（en-US）时直接透传词法结果，不调用模型、不降档；
 * - 中文（zh-CN / zh-TW）且提供 embed 时委托给 guardIntent。
 */
export async function guardIntentByLocale(
  locale: Locale,
  text: string,
  lexical: PurchaseIntent,
  bank: readonly BankEntry[],
  embed?: SsrEmbedder,
  k = 3,
): Promise<GuardResult> {
  if (!embed || !isChineseLocale(locale)) {
    return { intent: lexical, guarded: false, neighbors: [] };
  }
  return guardIntent(text, lexical, bank, embed, k);
}

/** 汇总批量降档率，默认超过 30% 触发 overThreshold 预警（供 audience.panel 摘要使用）。 */
export function summarizeSsrGuard(
  results: readonly Pick<GuardResult, 'guarded'>[],
  warnThreshold = 0.3,
): SsrGuardSummary {
  const totalCount = results.length;
  const guardedCount = results.filter((r) => r.guarded).length;
  const guardRate = totalCount === 0 ? 0 : guardedCount / totalCount;
  return {
    totalCount,
    guardedCount,
    guardRate,
    overThreshold: guardRate > warnThreshold,
  };
}
