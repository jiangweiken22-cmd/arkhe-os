export interface StopLossExtraction {
  amount: number;
  source: string;
  candidates: number;
}

const D: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const U: Record<string, number> = { 十: 10, 百: 100, 千: 1e3, 万: 1e4, 亿: 1e8 };

export function cnToNumber(s: string): number | null {
  let total = 0;
  let section = 0;
  let num = 0;
  let after = 0;
  let lastAfter = 0;
  for (const ch of s) {
    if (ch in D) {
      num = D[ch];
      lastAfter = after;
      after = 0;
      continue;
    }
    const u = U[ch];
    if (u === undefined) return null;
    if (u < 1e4) section += (num || 1) * u;
    else {
      total = ((total + section + num) || 1) * u;
      section = 0;
    }
    num = 0;
    after = u;
    lastAfter = 0;
  }
  if (num) section += lastAfter >= 100 ? (num * lastAfter) / 10 : num;
  return total + section;
}

const MUL: Record<string, number> = { 万: 1e4, w: 1e4, W: 1e4, 千: 1e3, k: 1e3, K: 1e3, 亿: 1e8 };
const AMOUNT = /([¥￥]\s*)?(?:(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)|([零〇一二两三四五六七八九十百千万亿]+))\s*(万|w|W|千|k|K|亿)?(?:(\d)(?![\d.]))?\s*(元|块|rmb|RMB|cny|CNY)?/g;
const NOT_MONEY = /^\s*(?:张|个|人|位|次|台|座|天|周|月|年|小时|份|倍|平|米|公里|km|%|％|美元|美金|刀|\$)/;
const STRONG = /止损|亏损|最多(?:能)?(?:亏|赔)|亏到|亏完|赔/;
const WEAK = /预算|投入|成本|上限|花/;

export function extractStopLoss(text: string): StopLossExtraction | null {
  const clauses = text.split(/[。；;！!？?\n，]|,(?!\d{3})/).filter((c) => c.trim());
  const found: Array<{ amount: number; clause: number; text: string }> = [];
  clauses.forEach((c, ci) => {
    for (const m of c.matchAll(AMOUNT)) {
      const [all, yen, arabic, cn, unit, tail, cur] = m;
      const idx = m.index ?? 0;
      if (NOT_MONEY.test(c.slice(idx + all.length))) continue;
      let v: number | null;
      if (arabic) {
        v = Number(arabic.replace(/,/g, '')) * (unit ? MUL[unit] : 1);
        if (tail && (unit === '万' || unit === 'w' || unit === 'W')) v += Number(tail) * 1e3;
        else if (tail) continue;
        // 裸数字（无 ¥、无单位、无“元”）：整段就是这个数，或所在小句有止损类词且 ≥ 100
        if (!yen && !unit && !cur && text.trim() !== all.trim() && !(STRONG.test(c) && v >= 100)) continue;
      } else if (cn) {
        if (tail) continue;
        if (!/[零〇一二两三四五六七八九十]/.test(cn) || /[几数多]$/.test(c.slice(0, idx))) continue; // “几万块”“数十万”不算
        v = cnToNumber(cn);
        if (v === null) continue;
        v *= unit ? MUL[unit] : 1;
        if (!unit && !cur && !/[百千万亿]/.test(cn)) continue;
      } else {
        continue;
      }
      v = Math.round(v);
      if (Number.isFinite(v) && v > 0) found.push({ amount: v, clause: ci, text: all.trim() });
    }
  });
  if (!found.length) return null;
  const pick = (re: RegExp) => found.filter((f) => re.test(clauses[f.clause]));
  const strong = pick(STRONG);
  const weak = strong.length ? strong : pick(WEAK);
  const pool = weak.length ? weak : found;
  const first = pool[0].clause;
  const best = pool.filter((f) => f.clause === first).reduce((a, b) => (b.amount > a.amount ? b : a));
  return { amount: best.amount, source: best.text, candidates: new Set(found.map((f) => f.amount)).size };
}
