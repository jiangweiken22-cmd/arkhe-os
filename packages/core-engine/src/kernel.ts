// 蓝图 §三[3] 逐字落盘。纯函数，不调用 Date.now()。
import type { SeatId, SeatUtterance, Factor, Verdict, CashScenario, Prediction } from '@arkhe/shared-contracts';
function invariant(c: unknown, m: string): asserts c { if (!c) throw new Error(`INVARIANT: ${m}`); }

/* ① 回音室门禁：中文用字 bigram，英文和数字按词；先剔除数字，避免引用同一个数字被误判 */
export const ECHO_MAX = 0.6;
export function shingles(text: string): Set<string> {
  const out = new Set<string>();
  for (const run of text.toLowerCase().replace(/\d+(\.\d+)?%?/g, ' ').match(/[a-z]+|\p{Script=Han}+/gu) ?? []) {
    if (!/\p{Script=Han}/u.test(run)) { out.add(run); continue; }
    const cs = [...run];
    if (cs.length === 1) out.add(run);
    for (let i = 0; i < cs.length - 1; i++) out.add(cs[i] + cs[i + 1]);
  }
  return out;
}
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
type U = Pick<SeatUtterance<SeatId>, 'id' | 'seq' | 'seat' | 'claim'>;
export function echoGate(cand: Omit<U, 'id'>, prior: readonly U[]) {
  const c = shingles(cand.claim);
  let max = 0, againstId: string | undefined;
  for (const p of prior) {
    invariant(p.seq < cand.seq, `零前视：prior.seq=${p.seq} ≥ cand.seq=${cand.seq}`);
    if (p.seat === cand.seat) continue; // 自己的发言不算附和
    const s = jaccard(c, shingles(p.claim));
    if (s > max) { max = s; againstId = p.id; }
  }
  return { max, againstId, passed: max < ECHO_MAX };
}

/* ② 量化打分 + 1/4 凯利 + Strategic Sharpe */
export const CUTS = { go: 75, pilot: 60, watch: 45 } as const; // 低于 45 为 graveyard
export const KELLY_CAP = 0.25;
export function quantScore(fs: readonly Factor[], w: Readonly<Record<string, number>>, decisionSeq: number): number {
  const keys = Object.keys(w);
  const sum = keys.reduce((s, k) => s + w[k], 0);
  invariant(Math.abs(sum - 1) < 1e-9, `权重和=${sum}`);
  let score = 0;
  for (const k of keys) {
    const f = fs.find(x => x.key === k);
    invariant(f, `缺因子 ${k}`);
    invariant(Number.isFinite(f.value) && f.value >= 0 && f.value <= 100, `因子 ${k} 越界或 NaN`);
    invariant(f.asOfSeq <= decisionSeq, `零前视：因子 ${k} 来自裁决之后`);
    invariant(f.sourceUtteranceIds.length > 0 || f.humanEdited, `因子 ${k} 无来源`);
    score += w[k] * f.value;
  }
  return score;
}
export function toVerdict(score: number, vetoed: boolean): Verdict {
  invariant(Number.isFinite(score), 'score NaN');
  if (vetoed) return 'blocked';
  return score >= CUTS.go ? 'go' : score >= CUTS.pilot ? 'pilot' : score >= CUTS.watch ? 'watch' : 'graveyard';
}
/** b：成功时每投入 1 元净赚 b 元；失败时亏掉全部投入。按概率下界计算，估计偏乐观时少下注。 */
export function quarterKelly(pLow: number, pHigh: number, b: number, v: Verdict): number {
  invariant([pLow, pHigh, b].every(Number.isFinite), '输入含 NaN/Infinity');
  invariant(0 < pLow && pLow <= pHigh && pHigh < 1, 'p 区间非法');
  invariant(b > 0, '赔率 b 必须 >0');
  if (v !== 'go' && v !== 'pilot') return 0; // watch、graveyard、blocked 锁定 0%
  return Math.min(KELLY_CAP, Math.max(0, (b * pLow - (1 - pLow)) / b / 4));
}
/** 三态加权（0.25/0.5/0.25）后的 12 个月期末累计净现金，除以悲观情景的最大累计亏损 */
export function strategicSharpe(s: readonly CashScenario[]): number | null {
  const cum = (xs: readonly number[]) => xs.reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x], []);
  const by = Object.fromEntries(s.map(x => [x.label, cum(x.monthlyNetAfterTax)]));
  invariant(by.optimistic?.length === 12 && by.base?.length === 12 && by.pessimistic?.length === 12, '三态需各 12 个月');
  const exp = 0.25 * by.optimistic[11] + 0.5 * by.base[11] + 0.25 * by.pessimistic[11];
  const dd = -Math.min(0, ...by.pessimistic);
  invariant(Number.isFinite(exp) && Number.isFinite(dd), 'NaN');
  return dd === 0 ? null : exp / dd; // 无回撤时不可比较，返回 null
}

/* ③ Brier 校准：只统计已回填、且回填时间不晚于 now 的预测 */
export const BRIER_MIN_N = 10; // 样本少于 10 条时，界面标注“未校准”
export function brier(preds: readonly Prediction<SeatId>[], nowMs: number) {
  invariant(Number.isFinite(nowMs), 'now 必须由调用方注入');
  const done = preds.filter(p => p.outcome !== undefined && p.resolvedAt !== undefined && p.resolvedAt <= nowMs);
  for (const p of done) {
    invariant(p.prob >= 0 && p.prob <= 1, `${p.id} 概率越界`);
    invariant(p.outcome === 0 || p.outcome === 1, `${p.id} 结果必须是二元`);
    invariant(p.lockedAt < p.resolvedAt!, `零前视：${p.id} 在锁定之前已知结果`);
  }
  if (done.length === 0) return { score: null, skill: null, n: 0, calibrated: false };
  const score = done.reduce((s, p) => s + (p.prob - p.outcome!) ** 2, 0) / done.length;
  const base = done.reduce((s, p) => s + p.outcome!, 0) / done.length;
  const ref = base * (1 - base); // 基准：每次都报历史基率时的 Brier
  return { score, skill: ref === 0 ? null : 1 - score / ref, n: done.length, calibrated: done.length >= BRIER_MIN_N };
}
// 按席位校准（供 A5 和 RSI 使用）：brier(preds.filter(p => p.seat === seat), now)
