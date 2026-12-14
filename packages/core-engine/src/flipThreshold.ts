/**
 * 改判条件的数值阈值解析、比对与文件类证据核验：
 * - 从 flipCondition 抽出 `<指标> (≤|<|≥|>|以内|以上|不低于|超过) <数值><单位>`，
 *   并在用户提供的新证据里寻找同一指标的观测值按方向比对（绝不从席位自身回复中取数，防止自证绕过）。
 * - 未抽到数值阈值时，检查改判条件是否要求正式文件（注册证/批文/协议/意见书等）及编号或日期。
 */
export interface Threshold {
  key: string;
  op: 'le' | 'ge';
  value: number;
  unit: string;
}

export type FlipCheck = {
  ok: boolean;
  reason: string;
  detail?: string;
};

const NUM = String.raw`(\d+(?:\.\d+)?)\s*(万元|万|元|单|人|%|％|个月|天|次|ms|毫秒|座|张|家|名|位|个|笔)?`;
const OPS: [RegExp, 'le' | 'ge'][] = [
  [new RegExp(String.raw`(降至|降到|低于|小于|不超过|不高于|<=|≤|<)\s*` + NUM + String.raw`(?:以内|以下)?`), 'le'],
  [new RegExp(NUM + String.raw`\s*(以内|以下)`), 'le'],
  [new RegExp(String.raw`(>=|≥|>|不低于|不少于|高于|超过|达到|至少)\s*` + NUM), 'ge'],
  [new RegExp(NUM + String.raw`\s*(以上)`), 'ge'],
];
const OP_TOKEN_RE = /^(降至|降到|低于|小于|不超过|不高于|<=|≤|<|>=|≥|>|不低于|不少于|高于|超过|达到|至少|以内|以下|以上)$/;
const AFTER = /(至少|不少于|不低于|>=|≥)\s*(\d+(?:\.\d+)?)\s*(家|名|位|个|单|人|张|笔|次|天|个月)\s*([\p{Script=Han}A-Za-z]{2,8})/u;
const OBSERVE_NUM_RE = /(\d+(?:\.\d+)?)\s*(万元|万|元|单|人|%|％|个月|天|次|ms|毫秒|座|张|家|名|位|个|笔)?/g;

function keyBefore(text: string, idx: number): string {
  const head = text.slice(Math.max(0, idx - 14), idx).replace(/[，,。；;：:\s]/g, '');
  const m = head.match(/([\p{Script=Han}A-Za-z]{2,8})$/u);
  return m ? m[1].replace(/^.*?(?:将|把|使|让)/, '').replace(/^(且|并|或|的)/, '') : '';
}

export function parseThresholds(flip: string): Threshold[] {
  const out: Threshold[] = [];
  for (const clause of flip.split(/[，,；;。]|或者|或/)) {
    const am = clause.match(AFTER);
    if (am) {
      out.push({
        key: am[4].replace(/(的|并|且).*$/, ''),
        op: 'ge',
        value: Number(am[2]),
        unit: am[3],
      });
      continue;
    }
    for (const [re, op] of OPS) {
      const m = clause.match(re);
      if (!m || m.index === undefined) continue;
      const nums = m.slice(1).filter(x => x && /^\d/.test(x));
      const units = m.slice(1).filter(x => x && !/^\d/.test(x) && !OP_TOKEN_RE.test(x));
      const key = keyBefore(clause, m.index);
      if (!nums.length || !key) continue;
      out.push({ key, op, value: Number(nums[0]), unit: units[0] ?? '' });
      break;
    }
  }
  return out;
}

function bigrams(s: string): Set<string> {
  const chars = [...s];
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) {
    out.add(chars[i] + chars[i + 1]);
  }
  return out;
}

interface ObservedMatch {
  value: number;
  index: number;
  length: number;
}

function observeMatch(t: Threshold, text: string): ObservedMatch | null {
  const kb = bigrams(t.key);
  let best: ObservedMatch | null = null;
  for (const m of text.matchAll(OBSERVE_NUM_RE)) {
    const i = m.index ?? 0;
    const ctx = text.slice(Math.max(0, i - 16), i + m[0].length + 10);
    const hit = [...kb].some(b => ctx.includes(b));
    if (!hit) continue;
    if (t.unit && m[2] && m[2] !== t.unit) continue;
    best = { value: Number(m[1]), index: i, length: m[0].length };
  }
  return best;
}

/** 在文本里找与阈值指标相关的观测值：指标名二元组命中 ≥1，且邻近出现同单位数字 */
export function observe(t: Threshold, text: string): number | null {
  return observeMatch(t, text)?.value ?? null;
}

const NEG_NEAR = /(还没|尚未|没有|未能|暂未|无法|没能|不到|未)/;

/**
 * 改口前提：当存在预设结构化阈值或 flipCondition 可解析出阈值时，
 * 必须在用户提供的 evidenceText 中找到同指标观测值、满足方向且命中位置附近无否定词。
 */
export function checkFlipSatisfied(
  flip: string,
  evidenceText: string,
  presetThresholds?: readonly Threshold[],
): FlipCheck | null {
  const ths = presetThresholds && presetThresholds.length > 0
    ? presetThresholds
    : parseThresholds(flip);
  if (!ths.length) return null;

  for (const t of ths) {
    const match = observeMatch(t, evidenceText);
    if (!match) continue;
    const v = match.value;
    const pass = t.op === 'le' ? v <= t.value : v >= t.value;
    const around = evidenceText.slice(Math.max(0, match.index - 12), match.index + Math.max(4, match.length));
    if (pass && !NEG_NEAR.test(around)) {
      return {
        ok: true,
        reason: 'threshold_met',
        detail: `${t.key} ${v}${t.unit} ${t.op === 'le' ? '≤' : '≥'} ${t.value}`,
      };
    }
    return {
      ok: false,
      reason: pass ? 'negated' : 'threshold_not_met',
      detail: `${t.key} 观测 ${v}${t.unit}，要求 ${t.op === 'le' ? '≤' : '≥'} ${t.value}${t.unit}`,
    };
  }

  return {
    ok: false,
    reason: 'no_observation',
    detail: ths.map(t => `${t.key}${t.op === 'le' ? '≤' : '≥'}${t.value}${t.unit}`).join('、'),
  };
}

const DOCS = [
  '注册证', '批文', '许可协议', '授权协议', '授权许可', '复核意见', '意见书',
  '合同', '协议', '回单', '流水', '压测报告', '渗透测试报告', '意向书', 'LOI', '执照', '许可证',
];
const DOC_ID = /(编号|文号|证号|No\.?|合同号|[A-Z]{2,}[-_]?\d{3,}|\d{4}[-/年]\d{1,2}[-/月]\d{1,2})/i;
const DOC_PENDING_RE = /(办理中|申请中|在走流程|准备|即将|下周|下月)/;

/** 文件类改判条件核验：要求新证据出现同类正式文件且附带编号或日期，且附近无否定词或未完成态 */
export function checkDocSatisfied(flip: string, newEvidence: string): FlipCheck | null {
  // 条件写的是“通过复审/复核/审查/审核/测试/验收”时，接受对应的结论文件（确认函、意见书、报告）
  const review = /(复审|复核|审查|审核|测试|验收)/.test(flip) ? ['确认函', '意见书', '复核意见', '报告'] : [];
  const need = [...new Set([...DOCS.filter(d => flip.includes(d)), ...review])];
  if (!need.length) return null;

  let firstFail: FlipCheck | null = null;
  for (const d of need) {
    const i = newEvidence.indexOf(d);
    if (i < 0) continue;
    const around = newEvidence.slice(Math.max(0, i - 10), i + d.length + 24);
    const negWindow = newEvidence.slice(Math.max(0, i - 10), i + d.length + 6);
    if (NEG_NEAR.test(negWindow) || DOC_PENDING_RE.test(around)) {
      firstFail ??= { ok: false, reason: 'doc_pending', detail: `${d} 尚未取得` };
      continue;
    }
    if (DOC_ID.test(around)) {
      return { ok: true, reason: 'doc_present', detail: d };
    }
    firstFail ??= { ok: false, reason: 'doc_without_id', detail: `${d} 未附编号或日期` };
  }

  return firstFail ?? { ok: false, reason: 'no_doc', detail: `缺少：${need.slice(0, 3).join('、')}` };
}
