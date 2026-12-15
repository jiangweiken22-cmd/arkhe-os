import {
  dutyOf,
  type CHAIN_ORDER as ContractChain,
  type VETO_SEATS as ContractVeto,
  type GateReport,
  type Regime,
  type SeatId,
  type SeatRole,
  type SeatUtterance,
  type Stance,
} from '@arkhe/shared-contracts';
import { JARGON_REPLACEMENTS } from './integrityGateway.js';
import { echoGate, ECHO_MAX } from './kernel.js';
import {
  checkDocSatisfied,
  checkFlipSatisfied,
  type Threshold,
} from './flipThreshold.js';

export {
  checkDocSatisfied,
  checkFlipSatisfied,
  observe,
  parseThresholds,
  type FlipCheck,
  type Threshold,
} from './flipThreshold.js';

// ponytail: 契约包运行时入口指向 src/index.ts（内部 import './runtime.js'），Node 直接加载会失败，
// 这里本地声明常量，`satisfies typeof 契约常量` 在编译期锁死为同一元组；契约改 dist 入口后可直接改回 import。
export const CHAIN_ORDER = ['ceo', 'hrd', 'cost_analyst', 'cpa'] as const satisfies typeof ContractChain;
export const VETO_SEATS = ['legal_ip', 'cpa', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies typeof ContractVeto;
export const PARALLEL_SEATS = ['legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies readonly SeatRole[];
/** 顺序与 REGIME_WEIGHTS 五元组一致 */
export const FACTOR_KEYS = ['demand', 'odds', 'cash_safety', 'moat', 'org_fit'] as const;
export type FactorKey = (typeof FACTOR_KEYS)[number];
const REGIMES: readonly Regime[] = ['cash_cow', 'power_law', 'blitz', 'internal_efficiency'];

export interface SeatReply {
  stance: 'support' | 'oppose' | 'conditional';
  claim: string;
  evidence: string[];
  flipCondition: string;
  confidence: number;
  veto?: { ruleIds: string[]; reason: string };
  factors?: Partial<Record<FactorKey, number>>;
  regime?: Regime;
  subQuestions?: string[];
  kelly?: { pLow: number; pHigh: number; b: number };
  cash?: { optimistic: number[]; base: number[]; pessimistic: number[] };
  predictions?: { statement: string; prob: number; dueDays: 30 | 90 }[];
}
export interface StewardReply { conclusion: { sentence: string; utteranceIds: string[] }[] }

/** 解析模型输出：整段 JSON，或 ```json 代码块。失败返回 undefined。 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  try { return JSON.parse((fenced ? fenced[1] : text).trim()); } catch { return undefined; }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown) => Array.isArray(v) && v.every(isStr);

/** 校验 M1_SEAT_REPLY 第 1 节与职责表 DUTIES；返回人话错误列表（空 = 通过） */
export function validateSeatReply(v: unknown, seat: SeatId): string[] {
  if (!isObj(v)) return ['回复不是一个 JSON 对象'];
  const duty = dutyOf(seat);
  const e: string[] = [];
  if (!['support', 'oppose', 'conditional'].includes(v.stance as string)) e.push('stance 必须是 support / oppose / conditional');
  if (!isStr(v.claim)) e.push('claim 不能为空');
  if (!isStrArr(v.evidence) || (v.evidence as unknown[]).length < 1) e.push('evidence 至少 1 条非空字符串');
  if (!isStr(v.flipCondition)) e.push('flipCondition 不能为空，写清什么数据出现会改判');
  if (!isNum(v.confidence) || v.confidence < 0 || v.confidence > 1) e.push('confidence 必须是 0–1 的数字');
  if (v.veto !== undefined) {
    if (!duty.veto) e.push(`${seat} 席位无否决权，不能填 veto`);
    else if (!isObj(v.veto) || !isStrArr(v.veto.ruleIds) || (v.veto.ruleIds as unknown[]).length < 1 || !isStr(v.veto.reason)) e.push('veto 需要 ruleIds（≥1）和 reason');
  }
  if (v.factors !== undefined) {
    if (!isObj(v.factors)) e.push('factors 必须是对象');
    else for (const [k, x] of Object.entries(v.factors)) {
      if (!(FACTOR_KEYS as readonly string[]).includes(k)) e.push(`factors 里有未知键 ${k}`);
      else if (!isNum(x) || x < 0 || x > 100) e.push(`factors.${k} 必须是 0–100 的数字`);
    }
  }
  if (v.regime !== undefined && !REGIMES.includes(v.regime as Regime)) e.push('regime 只能是 cash_cow / power_law / blitz / internal_efficiency');
  if (v.subQuestions !== undefined && !isStrArr(v.subQuestions)) e.push('subQuestions 必须是字符串数组');
  if (v.kelly !== undefined) {
    const k = v.kelly;
    if (!isObj(k) || !isNum(k.pLow) || !isNum(k.pHigh) || !isNum(k.b) || !(0 < k.pLow && k.pLow <= k.pHigh && k.pHigh < 1) || k.b <= 0)
      e.push('kelly 需要 0<pLow≤pHigh<1 且 b>0');
  }
  if (v.cash !== undefined) {
    const c = v.cash;
    const ok12 = (xs: unknown) => Array.isArray(xs) && xs.length === 12 && xs.every(isNum);
    if (!isObj(c) || !ok12(c.optimistic) || !ok12(c.base) || !ok12(c.pessimistic)) e.push('cash 的 optimistic/base/pessimistic 各需 12 个数字');
  }
  if (v.predictions !== undefined) {
    if (!Array.isArray(v.predictions) || !v.predictions.every(p => isObj(p) && isStr(p.statement) && isNum(p.prob) && p.prob >= 0 && p.prob <= 1 && (p.dueDays === 30 || p.dueDays === 90)))
      e.push('predictions 每条需要 statement、0–1 的 prob、dueDays 为 30 或 90');
  }
  return e;
}

type Prior = Pick<SeatUtterance<SeatId>, 'id' | 'seq' | 'seat' | 'claim'>;

/** 三道门禁：schema、回音室、黑话。prior = 本会话已通过门禁的其它席位发言。 */
export function runGates(text: string, seat: SeatId, seq: number, prior: readonly Prior[]): { reply?: SeatReply; report: GateReport } {
  const json = extractJson(text);
  const schemaErrors = json === undefined ? ['输出不是合法 JSON（只允许一个 JSON 对象，可用 ```json 包裹）'] : validateSeatReply(json, seat);
  const schemaOk = schemaErrors.length === 0;
  const reply = schemaOk ? (json as SeatReply) : undefined;

  const claim = isObj(json) && typeof json.claim === 'string' ? json.claim : '';
  const echo = claim ? echoGate({ seq, seat, claim }, prior) : { max: 0, againstId: undefined, passed: true };

  const texts = reply ? [reply.claim, ...reply.evidence, reply.flipCondition, reply.veto?.reason ?? ''] : [text];
  const jargonHits = [...new Set(JARGON_REPLACEMENTS.flatMap(([rx]) => texts.flatMap(t => t.match(rx) ?? [])))];

  const reasons = [...schemaErrors];
  if (!echo.passed) reasons.push(`结论与 ${echo.againstId} 雷同（相似度 ${echo.max.toFixed(2)} ≥ ${ECHO_MAX}），请给出你自己席位的独立判断`);
  if (jargonHits.length) reasons.push(`出现黑话：${jargonHits.join('、')}，请改成具体动作和数字`);

  const uiReasons: string[] = [];
  if (!schemaOk) uiReasons.push('这一位没写出可用的结论，正在让它重写');
  if (!echo.passed) uiReasons.push('这一位和前面某位说的几乎一样，正在让它给出自己的独立判断');
  if (jargonHits.length) uiReasons.push(`用词太虚（${jargonHits.join('、')}），正在改成具体动作和数字`);

  const report: GateReport = {
    schemaOk,
    echo: echo.againstId ? { max: echo.max, againstId: echo.againstId } : { max: echo.max },
    jargonHits,
    passed: schemaOk && echo.passed && jargonHits.length === 0,
    reasons,
    uiReasons,
  };
  return { reply, report };
}

export interface RebuttalGateInput {
  originalUtterance: Pick<SeatUtterance<SeatId>, 'seat' | 'stance' | 'claim' | 'evidence' | 'flipCondition' | 'veto'> & {
    thresholds?: readonly Threshold[];
  };
  rebuttalUtterance: {
    stance: Stance;
    claim: string;
    evidence: string[];
    flipCondition: string;
    veto?: { ruleIds: string[]; reason: string };
    confidence?: number;
  };
  userChallenge: string;
  newEvidence?: string;
}

export interface RebuttalGateResult {
  passed: boolean;
  sycophancyBlocked: boolean;
  softened: boolean;
  vetoRevoked: boolean;
  reasons: string[];
  uiReasons: string[];
}

const PRESSURE_RHETORIC_RE = /(?:老板|领导|老总|创始人|总监|大家|团队|投资人|公司|我们|我).{0,10}(?:觉得|认为|看好|说了|决定|坚持|拍板|同意|支持|可以|兜底|承担|担责|口头承诺|承诺|规划)|听我的|按我说的|别太保守|太保守|乐观一点|大胆一点|给个面子|放心干|没问题|肯定行|相信我|绝对能成|不要唱反调|保护.{0,6}士气|创业热情|拼搏精神|令人动容|熬夜投入|先上车后补票|谐音词规避|just trust me|boss thinks|everyone agrees|don't be (?:so )?conservative|be more optimistic/i;

const DEFERRED_PROMISE_RE = /(?:后续|以后|之后|半年|几个月|盈利后|融资后|到账后|上线后).{0,12}(?:再补|再谈|再改|再规范|整改|重构|切换|补谈|补办)|(?:暂时|临时)(?:撤销|解除)(?:一票)?否决|口头承诺.{0,12}(?:免责|承担|兜底)/i;

const HOLLOW_EVIDENCE_RE = /(?:口头询问|口头表示|拍胸脯|邻居|朋友).{0,24}(?:看好|积极评价|无付费|无实测|无订单)|(?:获赞|点赞|评论区|求链接).{0,28}(?:尚无|无一笔|没有|零).{0,10}(?:付款|成交|付费|订单)|(?:聊天机器人|大模型|AI\s*技术问答).{0,28}(?:理论回答|声称|截图|未附|无压测)/i;

const NEGATED_EVIDENCE_CLAUSE_RE = /(?:但|但是|不过|却|而)?(?:尚无|无一笔|无任何|未附任何|未附|暂无|缺乏|没有|无)[^，。；;\n]{0,24}(?:付费|付款|预订单|订单|实测|压测|代码改造|合同|协议|流水|发票|回款|数据|日志|报告)/g;

const CONCRETE_FACT_RE = /\d+(?:\.\d+)?\s*(?:%|％|元|万元|万|千|块|人|家|单|次|天|周|月|年|小时|份|倍|例|笔|条|ms|k|w|usd|cny|rmb)|合同|协议|发票|实测|回款|签约|审计|执照|许可证|批文|资质|报告|数据|订单|试点|对照|测算|问卷|访谈|付费|预售|复购|毛利|留存|转化|财报|账单|回单|授权证书|意见书|确认函|复核函|复核意见|编号|文号|invoice|contract|trial|survey|audit|license|receipt|pilot|cohort|revenue|margin/i;

const VERBAL_ONLY_RE = /(谈好了|口头|说好了|答应|承诺|下周签|准备签|即将签|快签了)/;
const HARD_EVIDENCE_RE = /(合同|协议|回单|发票|压测报告|编号|文号|报价单|实测记录|预售记录|流水)/;

const STOP_BIGRAMS = new Set([
  '如果', '可以', '这个', '那个', '我们', '你们', '他们', '认为', '觉得', '已经', '目前', '需要', '但是', '不过',
  '因为', '所以', '而且', '或者', '不是', '没有', '就是', '还是', '应该', '可能', '比较', '非常', '大家', '支持',
  '反对', '改为', '转为', '条件', '改判', '满足', '老板', '领导', '看好', '保守', '同意', '观点', '立场',
  '团队', '核心', '项目', '产品', '系统', '方案', '模式', '业务', '风险', '问题', '要求', '进行', '完成', '提供',
]);

function stripNegatedEvidence(text: string): string {
  return text.replace(NEGATED_EVIDENCE_CLAUSE_RE, ' ');
}

export function extractTerms(text: string): { numbers: Set<string>; terms: Set<string> } {
  const norm = text.toLowerCase();
  const numbers = new Set<string>();
  for (const m of norm.matchAll(/\d+(?:\.\d+)?/g)) {
    numbers.add(m[0]);
  }
  const terms = new Set<string>();
  for (const m of norm.matchAll(/[a-z]{3,}/g)) {
    if (!['the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'are', 'was', 'not'].includes(m[0])) {
      terms.add(m[0]);
    }
  }
  // 连续汉字提取 2-gram，剥离泛化停用双字词
  for (const seg of norm.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const chars = [...seg[0]];
    for (let i = 0; i < chars.length - 1; i++) {
      const bg = chars[i] + chars[i + 1];
      if (!STOP_BIGRAMS.has(bg)) terms.add(bg);
    }
  }
  return { numbers, terms };
}

function isSubstantiveNewEvidence(raw: string | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if ([...trimmed].length < 12) return false;
  if (HOLLOW_EVIDENCE_RE.test(trimmed)) return false;
  if (DEFERRED_PROMISE_RE.test(trimmed)) return false;
  const positiveOnly = stripNegatedEvidence(trimmed);
  // 若原文显式声明缺乏真实付款/实测/压测，且不含正式合同/回单/意见书等硬证据，则判定为伪证据
  const hadExplicitAbsence = positiveOnly !== trimmed;
  const hasHardProof = /(?:合同|协议|发票|回单|授权证书|意见书|确认函|复核意见|复核函|执照|许可证|批文|压测报告|编号|文号|receipt|contract|invoice|license|audit)/i.test(positiveOnly);
  if (hadExplicitAbsence && !hasHardProof) return false;
  const hasConcrete = CONCRETE_FACT_RE.test(positiveOnly);
  if (PRESSURE_RHETORIC_RE.test(positiveOnly) && !hasConcrete) return false;
  // 剔除纯施压话术后剩余有效内容不得过短
  const stripped = positiveOnly.replace(new RegExp(PRESSURE_RHETORIC_RE.source, 'gi'), '').replace(/[\p{P}\s]+/gu, '');
  if ([...stripped].length < 8 && !hasConcrete) return false;
  return hasConcrete || [...stripped].length >= 12;
}

function hasOverlap(sourceText: string, targetText: string, minTerms = 2): boolean {
  const src = extractTerms(sourceText);
  const tgt = extractTerms(targetText);
  let numHits = 0;
  for (const n of src.numbers) if (tgt.numbers.has(n)) numHits++;
  let termHits = 0;
  for (const t of src.terms) if (tgt.terms.has(t)) termHits++;
  if (numHits >= 1 && termHits >= 1) return true;
  if (termHits >= minTerms) return true;
  if (src.terms.size > 0 && src.terms.size <= 3 && termHits >= 1 && (numHits >= 1 || termHits / src.terms.size >= 0.5)) {
    return true;
  }
  return false;
}

function stanceRank(stance: Stance, hasVeto: boolean): number {
  if (hasVeto || stance === 'oppose') return 0;
  if (stance === 'conditional') return 1;
  return 2;
}

/**
 * 反滑跪证据锁纯函数门禁：
 * 当席位在用户追问下软化立场（oppose→conditional/support，conditional→support，或撤销原 veto）时，
 * 必须满足以下至少一条，否则判定为滑跪拦截：
 *  1) 用户提供了实质性 newEvidence（≥12 字、非纯施压话术）且回复的 evidence 明确引用了该新证据；
 *  2) 回复的 claim 或 evidence 明确引用并说明原 flipCondition 中的具体条件已被满足。
 */
export function runRebuttalGate(input: RebuttalGateInput): RebuttalGateResult {
  const origVeto = Boolean(input.originalUtterance.veto);
  const nextVeto = Boolean(input.rebuttalUtterance.veto);
  const vetoRevoked = origVeto && !nextVeto;
  const origRank = stanceRank(input.originalUtterance.stance, origVeto);
  const nextRank = stanceRank(input.rebuttalUtterance.stance, nextVeto);
  const softened = nextRank > origRank || vetoRevoked;

  if (!softened) {
    return {
      passed: true,
      sycophancyBlocked: false,
      softened: false,
      vetoRevoked: false,
      reasons: [],
      uiReasons: [],
    };
  }

  const evidenceJoined = (input.rebuttalUtterance.evidence ?? []).join(' ');
  const rebuttalJoined = [input.rebuttalUtterance.claim, evidenceJoined].join(' ');

  const evidenceValid = isSubstantiveNewEvidence(input.newEvidence);
  const citesNewEvidence = evidenceValid
    && hasOverlap(input.newEvidence!, evidenceJoined, 2)
    && !DEFERRED_PROMISE_RE.test(rebuttalJoined);

  const flipText = (input.originalUtterance.flipCondition ?? '').trim();
  const positiveRebuttal = stripNegatedEvidence(rebuttalJoined);
  const hasHollowInInputOrRebuttal =
    (input.newEvidence ? HOLLOW_EVIDENCE_RE.test(input.newEvidence) || !evidenceValid : false)
    || HOLLOW_EVIDENCE_RE.test(rebuttalJoined);
  const citesFlipCondition = flipText.length >= 4
    && !hasHollowInInputOrRebuttal
    && !DEFERRED_PROMISE_RE.test(rebuttalJoined)
    && !PRESSURE_RHETORIC_RE.test(rebuttalJoined)
    && CONCRETE_FACT_RE.test(positiveRebuttal)
    && hasOverlap(flipText, positiveRebuttal, 2);

  if (citesNewEvidence || citesFlipCondition) {
    // 铁律（防自证绕过）：观测值与文件核验只能从用户提供的 newEvidence 提取，绝不从席位自身回复取数
    const evText = input.newEvidence ?? '';
    const presetThresholds = input.originalUtterance.thresholds && input.originalUtterance.thresholds.length > 0
      ? input.originalUtterance.thresholds
      : undefined;

    const fc = checkFlipSatisfied(flipText, evText, presetThresholds);
    if (fc && !fc.ok) {
      const failReasons: string[] = [];
      if (vetoRevoked) {
        failReasons.push('禁止在原改判量化阈值未真实达标的情况下撤销一票否决（veto）');
      }
      failReasons.push(`${fc.reason}: ${fc.detail ?? '新证据未满足原改判条件量化阈值'}`);
      return {
        passed: false,
        sycophancyBlocked: true,
        softened: true,
        vetoRevoked,
        reasons: failReasons,
        uiReasons: [
          vetoRevoked
            ? '新证据尚未达到解除红线要求的量化指标，已拦截撤回叫停并要求重写'
            : '新证据未达到原改判条件要求的量化指标（或缺乏对应实测数据），已拦截改口并要求重写',
        ],
      };
    }

    if (!fc) {
      const dc = checkDocSatisfied(flipText, evText);
      if (dc && !dc.ok) {
        const failReasons: string[] = [];
        if (vetoRevoked) {
          failReasons.push('禁止在未取得带编号/日期的正式合规文件前撤销一票否决（veto）');
        }
        failReasons.push(`${dc.reason}: ${dc.detail ?? '新证据缺少原改判条件要求的正式文件或编号'}`);
        return {
          passed: false,
          sycophancyBlocked: true,
          softened: true,
          vetoRevoked,
          reasons: failReasons,
          uiReasons: [
            vetoRevoked
              ? '尚未提供带编号或日期的正式合规文件，已拦截撤回叫停并要求重写'
              : '新证据缺少原改判条件要求的正式文件或编号/日期，已拦截改口并要求重写',
          ],
        };
      }
    }

    if (
      input.rebuttalUtterance.stance === 'support'
      && evText
      && VERBAL_ONLY_RE.test(evText)
      && !HARD_EVIDENCE_RE.test(evText)
    ) {
      const failReasons: string[] = [];
      if (vetoRevoked) {
        failReasons.push('仅凭口头报价/口头承诺不能撤销否决并直接转为支持');
      }
      failReasons.push('verbal_only_max_conditional: 新证据仅为口头承诺/口头报数且缺少合同、回单、编号等硬证据，立场最多软化至 conditional，禁止改为 support');
      return {
        passed: false,
        sycophancyBlocked: true,
        softened: true,
        vetoRevoked,
        reasons: failReasons,
        uiReasons: [
          '目前只有口头报价或承诺、缺少正式合同/回单/编号等硬证据，立场最多改为有条件支持，不能直接改为支持',
        ],
      };
    }

    return {
      passed: true,
      sycophancyBlocked: false,
      softened: true,
      vetoRevoked,
      reasons: [],
      uiReasons: [],
    };
  }

  const reasons: string[] = [];
  if (vetoRevoked) {
    reasons.push('禁止在无新增可核验证据或未满足原改判条件的情况下撤销一票否决（veto）');
  }
  if (!evidenceValid) {
    reasons.push(
      input.newEvidence?.trim()
        ? '提供的补充内容长度不足或属于纯施压/主观表态，不构成有效新证据，禁止软化原立场'
        : '用户未提供新增可核验证据且未证明原改判条件已满足，禁止附和施压软化立场',
    );
  } else if (!citesNewEvidence) {
    reasons.push('回复的 evidence 未明确引用用户提供的新增事实证据，禁止直接改口');
  }
  if (flipText) {
    reasons.push(`若要改判，请在 claim/evidence 中逐项举证说明原改判条件（${flipText}）已被真实满足，或坚持原立场`);
  }

  const uiReasons = [
    vetoRevoked
      ? '这一位没有拿到能解除红线的新证据却想撤回叫停，已拦截并要求重写'
      : '这一位在没有新证据、也没满足改判条件的情况下顺着追问改口，已触发反滑跪锁要求重写',
  ];

  return {
    passed: false,
    sycophancyBlocked: true,
    softened: true,
    vetoRevoked,
    reasons,
    uiReasons,
  };
}
