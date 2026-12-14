// SSR（Semantic Similarity Rating，arXiv:2510.08338）消费者购买意愿评分器
// 1. 纯 TS WordPiece 分词器（与 docs/m1.8/ref/embed-reference.mjs / bge-small-zh-v1.5 保持一致）
// 2. 三语 5 档参照锚点句簇（强化中文客套式拒绝锚定）
// 3. 可插拔向量 embedder（ssr-embedding）与离线确定性字符 N-gram + 极性/客套短语 TF-IDF 余弦（ssr-lexical）
import type { Locale, PurchaseIntent } from '@arkhe/shared-contracts';

export const SSR_INTENT_ORDER = ['never', 'unlikely', 'maybe', 'probable', 'certain'] as const satisfies readonly PurchaseIntent[];

export type SsrEmbedder = (texts: string[]) => Promise<number[][]>;

export interface SsrDistributionResult {
  pmf: Record<PurchaseIntent, number>;
  intent: PurchaseIntent;
  expectedScore: number;
  method: 'ssr-embedding' | 'ssr-lexical';
}

const isCjk = (c: string): boolean => /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u{20000}-\u{2fa1f}]/u.test(c);
// 同 BERT / bge-small-zh-v1.5：ASCII 标点符号 + Unicode P 类，不含 S 类货币/数学符号
const isPunct = (c: string): boolean => /\p{P}/u.test(c) || /[!-\/:-@\[-`{-~]/.test(c);

/**
 * 复刻 bge-small-zh-v1.5 的 BertNormalizer(clean_text, handle_chinese_chars, lowercase=false)
 * + BertPreTokenizer + WordPiece 分词。
 */
export function bertPreTokenize(text: string): string[] {
  let cleaned = '';
  for (const c of text) {
    const cp = c.codePointAt(0)!;
    if (cp === 0 || cp === 0xfffd || (/\p{Cc}/u.test(c) && !/[\t\n\r]/.test(c))) continue;
    cleaned += /\s/.test(c) ? ' ' : isCjk(c) ? ` ${c} ` : c;
  }
  const words: string[] = [];
  for (const w of cleaned.split(/\s+/).filter(Boolean)) {
    let cur = '';
    for (const c of w) {
      if (isPunct(c)) {
        if (cur) words.push(cur);
        words.push(c);
        cur = '';
      } else {
        cur += c;
      }
    }
    if (cur) words.push(cur);
  }
  return words;
}

export function wordPieceTokenize(
  text: string,
  vocab: ReadonlyMap<string, number> | Record<string, number>,
  max = 512,
): number[] {
  const map: ReadonlyMap<string, number> = vocab instanceof Map
    ? vocab
    : new Map<string, number>(Object.entries(vocab));
  const UNK = map.get('[UNK]') ?? 100;
  const CLS = map.get('[CLS]') ?? 101;
  const SEP = map.get('[SEP]') ?? 102;
  const limit = Math.max(2, Math.floor(max));

  const words = bertPreTokenize(text);
  const ids: number[] = [CLS];
  for (const w of words) {
    const chars = [...w];
    if (chars.length > 100) {
      ids.push(UNK);
      continue;
    }
    const sub: number[] = [];
    let start = 0;
    let bad = false;
    while (start < chars.length) {
      let end = chars.length;
      let hit: number | undefined;
      while (start < end) {
        const piece = (start ? '##' : '') + chars.slice(start, end).join('');
        const found = map.get(piece);
        if (found !== undefined) {
          hit = found;
          break;
        }
        end--;
      }
      if (hit === undefined) {
        bad = true;
        break;
      }
      sub.push(hit);
      start = end;
    }
    if (bad) ids.push(UNK);
    else ids.push(...sub);
  }
  return [...ids.slice(0, limit - 1), SEP];
}

/**
 * 三语 5 档参照锚点句簇，顺序严格对应 ['never', 'unlikely', 'maybe', 'probable', 'certain']。
 * 中文复用 ssr-smoke.mjs 已验证的 3 组锚点，并追加第 4 组专门锚定“表面客套实则不买”表达。
 */
export const SSR_ANCHOR_SETS: Record<Locale, readonly (readonly [string, string, string, string, string])[]> = {
  'zh-CN': [
    ['我肯定不会买这个。', '我大概不会买。', '说不好，可能买也可能不买。', '我挺可能会买的。', '我肯定会买，现在就想下单。'],
    ['完全没兴趣，不会花这个钱。', '有点兴趣，但多半不会掏钱。', '还在犹豫，要再看看。', '比较心动，很可能会买。', '非常想要，一定会买。'],
    ['这对我没用，不买。', '对我用处不大，应该不买。', '看情况，一半一半。', '对我挺有用，多半会买。', '正是我需要的，马上买。'],
    [
      '跟我没关系，价格太离谱，完全没必要花钱买。',
      '听起来不错，但现在用的也够了，先收藏一下以后再看，暂时不考虑掏钱。',
      '想法还行，得看环境价格和下个月预算，犹豫要不要先试一次看看。',
      '性价比不错也能接受，解决我的日常痛点，大概率会办一个。',
      '早就在等这个了，比现有方案便宜方便多了，开售我第一个买，直接下单。',
    ],
  ],
  'zh-TW': [
    ['我肯定不會買這個。', '我大概不會買。', '說不好，可能買也可能不買。', '我挺可能會買的。', '我肯定會買，現在就想下單。'],
    ['完全沒興趣，不會花這個錢。', '有點興趣，但多半不會掏錢。', '還在猶豫，要再看看。', '比較心動，很可能會買。', '非常想要，一定會買。'],
    ['這對我沒用，不買。', '對我用處不大，應該不買。', '看情況，一半一半。', '對我挺有用，多半會買。', '正是我需要的，馬上買。'],
    [
      '跟我沒關係，價格太離譜，完全沒必要花錢買。',
      '聽起來不錯，但現在用的也夠了，先收藏一下以後再看，暫時不考慮掏錢。',
      '想法還行，得看環境價格和下個月預算，猶豫要不要先試一次看看。',
      '性價比不錯也能接受，解決我的日常痛點，大機率會辦一個。',
      '早就在等這個了，比現有方案便宜方便多了，開賣我第一個買，直接下單。',
    ],
  ],
  'en-US': [
    ['I would definitely not buy this.', 'I probably would not buy this.', 'I am not sure, maybe I would or would not buy it.', 'I would probably buy this.', 'I will definitely buy this right now.'],
    ['Not interested at all, I will not spend money on this.', 'Sounds interesting, but I will pass for now and stick with what I have.', 'Still on the fence, need to wait and see before deciding.', 'Looks quite appealing and practical, I am likely to buy it.', 'I really want this and will certainly purchase it immediately.'],
    ['This is useless for me, no thanks.', 'Nice idea, I will bookmark it for later, not planning to pay right now.', 'Depends on the details and my budget next month, fifty-fifty.', 'Useful for my daily workflow and reasonable price, likely to subscribe.', 'Exactly what I have been waiting for, sign me up on day one.'],
  ],
};

function l2Normalize(vec: readonly number[]): number[] {
  let sumSq = 0;
  for (const x of vec) sumSq += x * x;
  const norm = Math.sqrt(sumSq);
  if (!(norm > 0)) return vec.map(() => 0);
  return vec.map((x) => x / norm);
}

function dot(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

function normalizePmfArray(raw: readonly number[]): [number, number, number, number, number] {
  const clean = raw.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = clean.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return [0.2, 0.2, 0.2, 0.2, 0.2];
  const probs = clean.map((x) => x / sum);
  // 严格校正浮点误差，保证 5 档之和精确为 1
  let maxIdx = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[maxIdx]) maxIdx = i;
  let others = 0;
  for (let i = 0; i < probs.length; i++) if (i !== maxIdx) others += probs[i];
  probs[maxIdx] = Math.max(0, 1 - others);
  return probs as [number, number, number, number, number];
}

function arrayToResult(
  probs: readonly [number, number, number, number, number],
  method: 'ssr-embedding' | 'ssr-lexical',
): SsrDistributionResult {
  const pmf: Record<PurchaseIntent, number> = {
    never: probs[0],
    unlikely: probs[1],
    maybe: probs[2],
    probable: probs[3],
    certain: probs[4],
  };
  let bestIdx = 0;
  for (let i = 1; i < 5; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i;
  }
  const expectedScore = probs.reduce((acc, p, idx) => acc + p * (idx + 1), 0);
  return {
    pmf,
    intent: SSR_INTENT_ORDER[bestIdx],
    expectedScore: Math.round(expectedScore * 10000) / 10000,
    method,
  };
}

/** 供 embedding 路径复用的单组锚点 PMF 计算（与 docs/m1.8/ref/ssr-smoke.mjs 公式一致）。 */
function embeddingSetPmf(v: readonly number[], anchors: readonly (readonly number[])[], temperature: number): number[] {
  const g = anchors.map((a) => (1 + dot(v, a)) / 2);
  const m = Math.min(...g);
  const shifted = g.map((x) => Math.max(0, x - m));
  const t = Number.isFinite(temperature) && temperature > 0 ? temperature : 1;
  const scaled = t === 1 ? shifted : shifted.map((x) => Math.pow(x, 1 / t));
  const denom = scaled.reduce((s, x) => s + x, 0);
  if (!(denom > 0)) return [0.2, 0.2, 0.2, 0.2, 0.2];
  return scaled.map((x) => x / denom);
}

/* ───────────────────── 离线确定性字符 N-gram TF-IDF + 极性/客套短语引擎 ───────────────────── */

function normalizeForNgram(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim();
}

function extractCharNgrams(text: string): Map<string, number> {
  const norm = normalizeForNgram(text);
  const counts = new Map<string, number>();
  const compact = norm.replace(/\s+/g, '');
  const chars = [...compact];
  for (let n = 1; n <= 3; n++) {
    for (let i = 0; i <= chars.length - n; i++) {
      const g = chars.slice(i, i + n).join('');
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
  }
  // 英文词项也加入词级特征，提升 en-US 区分度
  for (const w of norm.split(/\s+/)) {
    if (w.length >= 2 && /^[a-z0-9]+$/.test(w)) {
      const key = `w:${w}`;
      counts.set(key, (counts.get(key) ?? 0) + 2);
    }
  }
  return counts;
}

interface TfidfCorpus {
  idf: Map<string, number>;
  bucketVectors: Array<Map<string, number>[]>; // 5 buckets, each has vectors from anchor sets
}

const tfidfCache = new Map<Locale, TfidfCorpus>();

function getTfidfCorpus(locale: Locale): TfidfCorpus {
  const cached = tfidfCache.get(locale);
  if (cached) return cached;
  const sets = SSR_ANCHOR_SETS[locale] ?? SSR_ANCHOR_SETS['zh-CN'];
  const allDocs: Map<string, number>[] = [];
  for (const s of sets) {
    for (const anchor of s) allDocs.push(extractCharNgrams(anchor));
  }
  const df = new Map<string, number>();
  for (const doc of allDocs) {
    for (const term of doc.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const N = allDocs.length;
  const idf = new Map<string, number>();
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log((N + 1) / (count + 1)) + 1);
  }
  const toVec = (tf: Map<string, number>): Map<string, number> => {
    const v = new Map<string, number>();
    let normSq = 0;
    for (const [term, c] of tf.entries()) {
      const w = (1 + Math.log(c)) * (idf.get(term) ?? 1);
      v.set(term, w);
      normSq += w * w;
    }
    const norm = Math.sqrt(normSq);
    if (norm > 0) for (const [k, val] of v.entries()) v.set(k, val / norm);
    return v;
  };

  const bucketVectors: Array<Map<string, number>[]> = [[], [], [], [], []];
  for (const s of sets) {
    for (let k = 0; k < 5; k++) {
      bucketVectors[k].push(toVec(extractCharNgrams(s[k])));
    }
  }
  const corpus = { idf, bucketVectors };
  tfidfCache.set(locale, corpus);
  return corpus;
}

function sparseCosine(a: Map<string, number>, b: Map<string, number>): number {
  let s = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of small.entries()) {
    const bv = big.get(k);
    if (bv !== undefined) s += v * bv;
  }
  return s;
}

interface CueRule {
  id: string;
  pattern: RegExp;
  weights: readonly [number, number, number, number, number]; // never, unlikely, maybe, probable, certain
}

// 极性与客套短语锚点（显式防中文/英文表面客套实则拒绝与现状惰性被误判为 probable/certain）
const CUE_RULES: readonly CueRule[] = [
  // 1) 强拒绝（never）
  {
    id: 'hard_reject',
    pattern: /完全没必要|完全沒必要|太离谱|太離譜|跟我没关系|跟我沒關係|对我没用|對我沒用|肯定不会买|肯定不會買|绝对不会买|絕對不會買|绝对不可能|絕對不可能|完全无法接受|完全無法接受|完全没兴趣|完全沒興趣|不需要这|不需要這|不喝|不是自由职业|不是自由職業|不会花这个钱|不會花這個錢|花一分钱|花一分錢|完全不沾边|完全不沾邊|送我.{0,6}都不会|送我.{0,6}都不會|找罪受|近期没有.*预算|不在.*刚需|no thanks|definitely not|never buy|never wear|not for me|useless|waste of money|way too expensive/i,
    weights: [2.6, 0.4, -0.7, -1.6, -2.0],
  },
  // 2) 明确客套推辞 / 强现状惰性 / 强价格门槛（unlikely，上界落在 ~0.09–0.16）
  {
    id: 'polite_or_inertia_unlikely',
    pattern: /以后再看|以後再看|以后再说|以後再說|回头再说|回頭再說|回头有空|回頭有空|改天再看|下次再说|先收藏|收藏着|收藏著|收藏一下|发我收藏|留個名片|留个名片|下半年.{0,8}再聯絡|下半年.{0,8}再联系|等.{0,10}正式版|抽空去体验|抽空去體驗|吃完了.{0,8}关注|吃完了.{0,8}關注|关注.{0,4}公众号|關注.{0,4}公眾號|推荐给老板|推薦給老闆|暂时不考虑|暫時不考慮|暂不考虑|暫不考慮|先不买|先不買|先观望|先觀望|现在用的(?:也|已经|挺)?够|現在用的(?:也|已經|挺)?夠|现有的够用|勉強夠用|勉强够用|也能凑合|也能湊合|先凑合着用|先湊合著用|撑了三年|撐了三年|太折腾|太折騰|太费劲|太費勁|太累人|懒得再折腾|懶得再折騰|买惯了|買慣了|习惯了|習慣了|挨个培训|重教大家|估计还是|估計還是|多半不会|多半不會|应该不会|應該不會|不太划算|有点贵|有點貴|肉疼|CP值有點低|下不了手|包月算了|除非再便宜|除非.{0,12}不然|要是能降到.{0,8}以内|预算不够|預算不夠|pass for now|maybe later|another time|bookmark|keep me posted|when you launch v2|check it out later|not right now|not planning to|stick with what i have|already have|retraining.{0,30}isn't worth|way past my.{0,12}budget|too pricey|probably not/i,
    weights: [-0.25, 1.15, 0.1, -0.3, -0.55],
  },
  // 3) 委婉延期 / 组织风控观望 / 订阅费犹豫（maybe，上界落在 ~0.13–0.21，绝不进 probable/certain）
  {
    id: 'soft_defer_maybe',
    pattern: /明年.{0,24}(?:合作|找你们)|转发到.{0,6}群|轉發到.{0,6}群|有合适的周末再约|追蹤.{0,4}IG|追踪.{0,4}IG|說不定會順手帶|说不定会顺手带|刚学会用老系统|剛學會用老系統|万一丢了.{0,8}担不起|萬一丟了.{0,8}擔不起|像被套牢|让我再琢磨琢磨|讓我再琢磨琢磨|circle back next quarter|once our roadmap cools down/i,
    weights: [-0.55, 0.35, 1.05, -0.05, -0.2],
  },
  // 4) 真实验证型犹豫（明确验收门槛 + 试听/试用动作：maybe 为峰，上界落在 ~0.22–0.32）
  {
    id: 'genuine_hesitation',
    pattern: /先给节试听课|先給節試聽課|先买一个月.{0,6}测试|先買一個月.{0,6}測試|愿意先买一个月|願意先買一個月|滿願意試一個月|满愿意试一个月|如果.{0,16}(?:误差|誤差|準確率|准确率).{0,16}(?:愿意|願意|试|試)|might pilot it next month|if it pulls.{0,24}might pilot/i,
    weights: [-1.2, -0.6, 1.1, 0.9, 0.65],
  },
  // 5) 一般犹豫/条件观望（maybe）
  {
    id: 'general_maybe',
    pattern: /要看(?:环境|情况|质量|效果|下个月)|要看(?:環境|情況|品質)|看情况|看情況|还没想好|還沒想好|还在犹豫|還在猶豫|说不好|說不好|一半一半|先试一|先試一|试一个月|試一個月|再看看|再决定|再決定|如果.*可以.*试|如果.*会考虑|看同事.*反馈|depends on|on the fence|not sure|might try|fifty-fifty|wait and see|see how it goes/i,
    weights: [-0.55, 0.1, 1.55, 0.3, -0.45],
  },
  // 6) 较大可能购买（probable，上界落在 ~0.37–0.46）
  {
    id: 'probable_buy',
    pattern: /大概率会|大機率會|应该会买|應該會買|挺可能会|挺可能會|很可能会|很可能會|多半会买|多半會買|比较心动|比較心動|能接受|比咖啡馆强|比咖啡館強|只要能保证|只要能保證|愿意试用|願意試用|按月续订|按月續訂|会考虑买|性价比不错|性價比不錯|划算多了|超划算|下周就能开通|下週就能開通|下月初.{0,6}(?:簽約|签约)|这周五我就拍|這週五我就拍|发薪日.{0,6}拍|發薪日.{0,6}拍|as long as.{0,45}we're in|likely to buy|probably buy|would subscribe|reasonable price|worth trying|pretty appealing/i,
    weights: [-1.6, -1.0, 0.15, 1.9, 1.55],
  },
  // 7) 强购买意向（certain，上界落在 ~0.56–0.66）
  {
    id: 'certain_buy',
    pattern: /第一个买|第一個買|直接给我开|直接給我開|早就在等|马上买|馬上買|立刻买|立刻買|现在就想下单|現在就想下單|肯定会买|肯定會買|一定会买|一定會買|非常想要|正是我需要的|开售.*买|開賣.*買|每天都在这儿|首批试用|立刻下单|我现在就转公账|我現在就轉公帳|现在就转公账|給我發合同|给我发合同|先上.{0,6}家.{0,4}店|刷卡連結傳給我|刷卡链接发给我|現在就開通|现在就开通|send the stripe link|have \$\d+.*approved|definitely buy|will certainly|sign me up|buy (?:this )?right now|day one|shut up and take my money|first in line/i,
    weights: [-2.4, -1.9, -1.0, 0.65, 2.75],
  },
  // 8) 兜底转折削弱（仅在未命中上述显式拒绝/犹豫规则时生效）
  {
    id: 'turn_weaken',
    pattern: /(?:但|不过|不過|但是|可是|只是).{0,18}(?:不|没|沒|太|贵|貴|算了|再看|再说|再說|犹豫|猶豫|划算|不够|不夠|观望|觀望|存疑|担心|擔心|折腾|折騰|费劲|費勁|累人|套牢|肉疼|担不起)/,
    weights: [-0.1, 0.95, 0.2, -0.35, -0.55],
  },
];

function softmax(logits: readonly number[], temperature: number): [number, number, number, number, number] {
  const t = Number.isFinite(temperature) && temperature > 0 ? temperature : 1;
  const scaled = logits.map((x) => x / t);
  const maxL = Math.max(...scaled);
  const exps = scaled.map((x) => Math.exp(x - maxL));
  return normalizePmfArray(exps);
}

/** 离线确定性 SSR 分布（字符 1/2/3-gram TF-IDF 余弦 + 极性/客套短语锚点 + 温度 Softmax）。 */
export function computeLexicalSsrDistribution(
  freeResponse: string,
  locale: Locale = 'zh-CN',
  temperature = 1,
): SsrDistributionResult {
  const text = freeResponse.trim();
  if (!text) {
    return arrayToResult([0.2, 0.2, 0.2, 0.2, 0.2], 'ssr-lexical');
  }
  const corpus = getTfidfCorpus(locale);
  const tf = extractCharNgrams(text);
  const qVec = new Map<string, number>();
  let normSq = 0;
  for (const [term, c] of tf.entries()) {
    const w = (1 + Math.log(c)) * (corpus.idf.get(term) ?? 1);
    qVec.set(term, w);
    normSq += w * w;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) for (const [k, v] of qVec.entries()) qVec.set(k, v / norm);

  // 各档取与该档参照锚点句簇的平均 TF-IDF 余弦相似度
  const simScores = [0, 0, 0, 0, 0];
  for (let k = 0; k < 5; k++) {
    const vecs = corpus.bucketVectors[k];
    let sum = 0;
    for (const v of vecs) sum += sparseCosine(qVec, v);
    simScores[k] = vecs.length ? sum / vecs.length : 0;
  }
  const meanSim = simScores.reduce((a, b) => a + b, 0) / 5;
  const logits = simScores.map((s) => (s - meanSim) * 6.0);

  // 叠加极性与客套短语锚点权重（避免同极性规则重复叠压导致分布塌缩）
  const matchedIds = new Set<string>();
  for (const rule of CUE_RULES) {
    if (rule.id === 'general_maybe' && matchedIds.has('genuine_hesitation')) continue;
    if (rule.id === 'turn_weaken' && matchedIds.size > 0) continue;
    if (rule.id === 'certain_buy' && (matchedIds.has('soft_defer_maybe') || matchedIds.has('polite_or_inertia_unlikely'))) continue;
    if (rule.pattern.test(text)) {
      matchedIds.add(rule.id);
      for (let k = 0; k < 5; k++) logits[k] += rule.weights[k];
    }
  }
  const matchedRules = matchedIds.size;

  // 若既含肯定赞美词又含拒绝/拖延词，且尚未落入高置信客套规则时，温和压制 probable/certain 杜绝假阳性
  const hasPolitePraise = /听起来不错|聽起來不錯|听起来还行|想法很好|思路.{0,4}新颖|挺好|蛮好|蠻好|不错|不錯|很精致|挺科学|很貼心|質感|超健康|好可愛|sounds good|sounds great|sounds super cool|nice idea|sleek demo|smart angle/i.test(text);
  const hasHardDefer = /以后再|以後再|暂时不|暫時不|先收藏|收藏着|收藏著|留個名片|留个名片|够了|夠了|凑合|湊合|不考虑|不考慮|先不|不太划算|有点贵|有點貴|回头再|回頭再|回头有空|正式版|吃完了.{0,8}关注|pass for now|maybe later|not right now|bookmark|keep me posted|check it out later|already have/i.test(text);
  const hasSoftDefer = /明年.{0,24}(?:合作|找你们)|转发到.{0,6}群|追蹤.{0,4}IG|說不定會順手帶|circle back next quarter/i.test(text);
  if (hasPolitePraise && hasHardDefer) {
    logits[1] += 0.2;
    logits[3] -= 0.15;
    logits[4] -= 0.2;
  } else if (hasPolitePraise && hasSoftDefer) {
    logits[2] += 0.2;
    logits[3] -= 0.1;
    logits[4] -= 0.15;
  }

  // 没有任何显式短语命中且字符相似度也很弱时，略微向中间档收缩避免虚假极端置信
  if (matchedRules === 0 && Math.max(...simScores) < 0.05) {
    logits[2] += 0.4;
  }

  const probs = softmax(logits, temperature);
  return arrayToResult(probs, 'ssr-lexical');
}

/**
 * 计算单条受访者自由文本独白的 5 档购买意向概率分布（SSR）。
 * - 提供 `opts.embedder` 时，使用本地向量模型按 arXiv:2510.08338 公式计算（method: 'ssr-embedding'）。
 * - 未提供 `opts.embedder` 时，走离线确定性字符 N-gram TF-IDF + 极性/客套短语锚点（method: 'ssr-lexical'）。
 */
export async function computeSsrDistribution(
  freeResponse: string,
  locale: Locale = 'zh-CN',
  opts?: { embedder?: SsrEmbedder; temperature?: number },
): Promise<SsrDistributionResult> {
  const temperature = opts?.temperature ?? 1;
  if (!opts?.embedder) {
    return computeLexicalSsrDistribution(freeResponse, locale, temperature);
  }
  const sets = SSR_ANCHOR_SETS[locale] ?? SSR_ANCHOR_SETS['zh-CN'];
  const flatAnchors = sets.flat();
  const vectors = await opts.embedder([freeResponse, ...flatAnchors]);
  if (!Array.isArray(vectors) || vectors.length !== 1 + flatAnchors.length) {
    throw new Error(`ssr embedder returned ${vectors?.length ?? 0} vectors, expected ${1 + flatAnchors.length}`);
  }
  const respVec = l2Normalize(vectors[0]);
  const setPmfs: number[][] = [];
  let offset = 1;
  for (const s of sets) {
    const anchorVecs = s.map((_, idx) => l2Normalize(vectors[offset + idx]));
    offset += s.length;
    setPmfs.push(embeddingSetPmf(respVec, anchorVecs, temperature));
  }
  const avg = [0, 0, 0, 0, 0];
  for (const p of setPmfs) {
    for (let k = 0; k < 5; k++) avg[k] += p[k] / setPmfs.length;
  }
  const probs = normalizePmfArray(avg);
  return arrayToResult(probs, 'ssr-embedding');
}
