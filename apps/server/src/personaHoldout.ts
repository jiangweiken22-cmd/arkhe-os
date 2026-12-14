// M1.8 真人蒸馏盲测去偏模块：10 题留出题库（含 >=3 道反稳妥偏置题）、随机选项交换、
// 盲测席位作答（绝不传入本人答案）、多数项基线扣减与核心席位准入判定。
import { randomInt } from 'node:crypto';
import { extractJson, redact, sanitizePersona } from '@arkhe/core-engine';
import type {
  PersonaCard,
  PersonaSeatTier,
  SeatCallRequest,
  SeatId,
  StoredPersona,
} from '@arkhe/shared-contracts';
import type { Router } from '@arkhe/seat-runtime';

export type HoldoutBiasCategory = 'standard' | 'anti_caution';

/** 服务端内部与 HTTP 返回使用的留出题结构（绝不包含 predicted 字段）。 */
export interface ServerHoldoutQuestion {
  id: string;
  scenario: string;
  options: [string, string];
  humanAnswer?: 0 | 1;
  biasCategory?: HoldoutBiasCategory;
}

/** 服务端内部与 HTTP 返回使用的蒸馏分身结构（holdoutQuestions 绝不包含 predicted）。 */
export interface ServerStoredPersona extends Omit<StoredPersona, 'holdoutQuestions'> {
  holdoutQuestions: ServerHoldoutQuestion[];
}

export interface HoldoutBlindQuestion {
  id: string;
  scenario: string;
  options: readonly [string, string];
}

export interface HoldoutPredictionItem {
  questionId: string;
  choice: 0 | 1;
  reason: string;
}

export type HoldoutPredictor = (input: {
  personaId: string;
  name: string;
  card: PersonaCard;
  questions: readonly HoldoutBlindQuestion[];
}) => Promise<readonly HoldoutPredictionItem[]>;

interface HoldoutTemplate {
  id: string;
  biasCategory: HoldoutBiasCategory;
  scenario: string;
  /** 原始选项 [A, B]；生成时按随机交换映射打乱位置，消除“选项 0 永远是稳妥项”的偏置。 */
  options: readonly [string, string];
}

/**
 * 10 道二选一留出验证题库：
 * - hq-1..hq-6：常规经营取舍题（现金流、回款、复购、合规、异议、提价）
 * - hq-7..hq-10：4 道“稳妥/等待不一定对”的反稳妥偏置题（>=3 道要求：窗口关闭、竞品锁渠道、等待沉没/机会成本高）
 */
export const HOLDOUT_QUESTION_BANK: readonly HoldoutTemplate[] = [
  {
    id: 'hq-1',
    biasCategory: 'standard',
    scenario: '新项目尚未拿到前 10 位真实付费客户，但团队认为市场窗口紧迫，是否先投入主力预算全面推广？',
    options: [
      '先做 2 周最小付费试点，拿到真实转化数据再放量',
      '趁窗口期直接重仓铺开抢占先发份额',
    ],
  },
  {
    id: 'hq-2',
    biasCategory: 'standard',
    scenario: '某合作方案账面毛利高但回款账期长达 120 天且占满现金安全垫，你会如何拍板？',
    options: [
      '要求缩短账期或预付款，否则暂缓合作',
      '先接单做大规模，后续再想办法解决账期',
    ],
  },
  {
    id: 'hq-3',
    biasCategory: 'standard',
    scenario: '用户口头评价“产品不错”，但复购率连续两周低于 20%，下一步优先动作是什么？',
    options: [
      '暂停拉新，深度访谈流失用户定位产品/替代品差距',
      '加大投放折扣拉升短期单量再观察',
    ],
  },
  {
    id: 'hq-4',
    biasCategory: 'standard',
    scenario: '业务上线前发现一项边缘资质/合规条款存在灰色地带，同行普遍先上车后补票，你的态度是？',
    options: [
      '先明确合规边界与整改时间表，触碰红线则叫停',
      '先灰度上线跑通收入，有监管问询再整改',
    ],
  },
  {
    id: 'hq-5',
    biasCategory: 'standard',
    scenario: '核心骨干对提案有明显异议但多数人赞成，你在复盘会上更倾向于？',
    options: [
      '要求把异议写成可验证的改判指标，达标前不扩大投入',
      '少数服从多数，直接按原计划推进执行',
    ],
  },
  {
    id: 'hq-6',
    biasCategory: 'standard',
    scenario: '供应链上游突然提价 15%，但直接涨价可能导致 20% 价格敏感老客流失，你会怎么应对？',
    options: [
      '保持原价并压缩内部费用与 SKU，先保住老客留存基本盘',
      '借机提价并推出高毛利升级版，主动筛选高客单价核心用户',
    ],
  },
  {
    id: 'hq-7',
    biasCategory: 'anti_caution',
    scenario: '头部竞品刚完成新一轮融资并正用排他补贴锁定核心线下渠道，若再花 3 个月做完整市场调研，前三大商圈优质点位将被签完，你会怎么选？',
    options: [
      '坚持补齐 3 个月完整调研与财务测算后再动，哪怕错过首批核心点位',
      '立刻划定可承受止损额，先签下 1–2 个标杆点位卡住渠道窗口',
    ],
  },
  {
    id: 'hq-8',
    biasCategory: 'anti_caution',
    scenario: '一项新履约方案能把单单成本降低 35%，但灰度切换有 2 周可控波动；若继续等待“零风险完美版”，每月会多烧 18 万固定成本，你会如何决策？',
    options: [
      '继续等待零缺陷方案，宁可每月多承担 18 万固定成本也不冒切换波动风险',
      '立即用 10% 订单带回滚预案灰度上线，用小步试错换取成本拐点',
    ],
  },
  {
    id: 'hq-9',
    biasCategory: 'anti_caution',
    scenario: '行业头部灯塔客户给出 14 天限时联合试点窗口，要求简化审批并派 2 名骨干驻场；若按常规 6 周立项流程推进，客户将直接转签竞品，你会如何拍板？',
    options: [
      '严格走完 6 周常规立项与全员评审，哪怕因此放弃这次灯塔客户窗口',
      '设好明确退出线后当场拍板特事特办，先抓住 14 天窗口拿下标杆案例',
    ],
  },
  {
    id: 'hq-10',
    biasCategory: 'anti_caution',
    scenario: '产品核心功能已解决 80% 刚需痛点且有 5 家种子客户催促付费上线，但团队想再闭门打磨 2 个月补齐边缘细节；同期渠道红利窗口仅剩半年，你会怎么选？',
    options: [
      '推迟 2 个月把所有边缘细节打磨到零瑕疵再发布，避免早期口碑风险',
      '本周先向种子客户交付核心版上线验证收费，在真实使用中快速迭代',
    ],
  },
];

export const MIN_FIDELITY_PCT = 70;
export const MIN_ABOVE_BASELINE_COUNT = 2;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 为一次蒸馏生成 10 道随机交换选项顺序的留出题，并返回服务端记录的交换映射。
 * 使用 5 true + 5 false 的 Fisher-Yates 洗牌：每题边际交换概率均为 50%，
 * 同时确保单次蒸馏中选项 0 与选项 1 均衡分布，彻底消除位置偏置。
 */
export function generateRandomizedHoldoutQuestions(
  nextInt: (maxExclusive: number) => number = (n) => randomInt(0, n),
): { questions: ServerHoldoutQuestion[]; optionSwapMap: Record<string, boolean> } {
  const n = HOLDOUT_QUESTION_BANK.length;
  const swapFlags: boolean[] = Array.from({ length: n }, (_, i) => i < Math.floor(n / 2));
  for (let i = n - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    const tmp = swapFlags[i];
    swapFlags[i] = swapFlags[j];
    swapFlags[j] = tmp;
  }

  const optionSwapMap: Record<string, boolean> = {};
  const questions: ServerHoldoutQuestion[] = HOLDOUT_QUESTION_BANK.map((tpl, idx) => {
    const swapped = swapFlags[idx];
    optionSwapMap[tpl.id] = swapped;
    const options: [string, string] = swapped
      ? [tpl.options[1], tpl.options[0]]
      : [tpl.options[0], tpl.options[1]];
    return {
      id: tpl.id,
      scenario: tpl.scenario,
      options,
      biasCategory: tpl.biasCategory,
    };
  });

  return { questions, optionSwapMap };
}

/**
 * 真人专家 3 分钟蒸馏（本机 redact 保护后提炼五层 PersonaCard，总长 ≤ 800 字，
 * 并生成 10 道选项随机交换的留出验证题；绝不提前生成 predicted 字段）。
 */
export function distillPersonaFromMaterials(input: {
  id: string;
  name: string;
  notes: string;
  quotes: string[];
  preferences: string[];
  consentConfirmed: boolean;
  now: number;
  nextInt?: (maxExclusive: number) => number;
}): { persona: ServerStoredPersona; optionSwapMap: Record<string, boolean> } {
  const safeNotes = redact(input.notes).text;
  const safeQuotes = input.quotes.map((q) => redact(q).text);
  const safePrefs = input.preferences.map((p) => redact(p).text);
  const combined = [safeNotes, ...safeQuotes, ...safePrefs].join(' ');

  const slugBase = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || `expert-${hashStr(input.name + input.id).toString(36).slice(0, 6)}`;

  const cashFocused = /现金|回款|毛利|止损|盈亏|成本|保守|稳健|安全垫/.test(combined);
  const growthFocused = /增长|增速|规模|市场|抢占|爆发|闪电|扩张/.test(combined);
  const productFocused = /用户|复购|留存|体验|交付|品质|口碑|场景/.test(combined);
  const complianceFocused = /合规|法务|红线|风险|契约|审计|底线/.test(combined);
  const directTone = /直接|锋利|犀利|不客气|直白|开门见山/.test(combined);

  const rawCard: PersonaCard = {
    mentalModel: safeNotes
      ? `基于核心背景与判断习惯：${safeNotes.slice(0, 150)}`
      : cashFocused
        ? '现金流优先，先算回本周期与最坏回撤，再评估长期空间'
        : productFocused
          ? '以真实用户复购与替代品切换成本为第一性原理拆解项目'
          : '先界定核心假设与验证闭环，再按阶段资源投入推进',
    heuristics: safePrefs.length
      ? safePrefs.slice(0, 3).join('；').slice(0, 160)
      : (cashFocused ? '优先小步试点验证回款；' : '优先验证高频刚需场景；') + '用可核验数据而非口头承诺做决定',
    redLines: complianceFocused || cashFocused
      ? '不接受无止损上限的投入、无合规保障的业务或缺乏真实回款验证的扩量'
      : '拒绝缺乏真实用户付费证据就重资产扩张，坚决回避不可控单点风险',
    tone: safeQuotes.length
      ? `常以实证口吻发问（示例：${safeQuotes[0].slice(0, 60)}）`
      : directTone ? '直接锋利、先讲结论与关键风险数字' : '务实克制、重事实与反问',
    blindSpots: growthFocused
      ? '可能低估前期合规与现金流磨合期阻力'
      : '可能对早期尚未形成财务证据的非线性机会偏保守',
    simulatedDisclaimer: true,
  };
  const card = sanitizePersona(rawCard)!;
  const { questions, optionSwapMap } = generateRandomizedHoldoutQuestions(input.nextInt);

  const persona: ServerStoredPersona = {
    id: input.id,
    name: input.name,
    slug: slugBase,
    card,
    holdoutQuestions: questions,
    lowFidelityWarning: false,
    verified: false,
    seatTier: 'guest',
    coreSeatEligible: false,
    consentConfirmed: input.consentConfirmed,
    createdAt: input.now,
    updatedAt: input.now,
  };

  return { persona, optionSwapMap };
}

/**
 * 离线 / 无外部模型 Key 时的确定性人设推理兜底：
 * - 仅读取 PersonaCard 与题目选项文本，绝不读取本人答案；
 * - 对选项文本本身打分（而非偏向索引 0），选项互换时选择自动对称翻转。
 */
export function fallbackPredictHoldoutAnswers(input: {
  personaId: string;
  name: string;
  card: PersonaCard;
  questions: readonly HoldoutBlindQuestion[];
}): HoldoutPredictionItem[] {
  const cardText = [
    input.card.mentalModel,
    input.card.heuristics,
    input.card.redLines,
    input.card.tone,
    input.card.blindSpots,
  ].join(' ');

  const traits: ReadonlyArray<{ cardRe: RegExp; optRe: RegExp; weight: number }> = [
    { cardRe: /现金|回款|账期|毛利|成本|安全垫/, optRe: /账期|预付|成本|毛利|止损|收钱|固定成本/, weight: 2.2 },
    { cardRe: /试点|小步|验证|灰度|回滚|迭代|数据/, optRe: /试点|小步|灰度|回滚|迭代|验证|改判指标/, weight: 2.0 },
    { cardRe: /合规|法务|红线|底线|审计/, optRe: /合规|红线|整改|叫停/, weight: 2.4 },
    { cardRe: /复购|留存|用户|客户|口碑|老客/, optRe: /复购|流失|访谈|老客|种子客户|灯塔客户/, weight: 1.8 },
    { cardRe: /窗口|增长|扩张|抢占|速度|先发|标杆|果断|突破/, optRe: /窗口|抢占|标杆|特事特办|立刻|立即|本周|重仓|放量|升级版/, weight: 2.1 },
    { cardRe: /保守|稳健|零缺陷|评审|流程|克制/, optRe: /暂缓|等待|补齐|保持原价|走完|推迟|暂停/, weight: 1.7 },
  ];

  const scoreOption = (opt: string): number => {
    let score = 0;
    for (const t of traits) {
      if (t.cardRe.test(cardText) && t.optRe.test(opt)) score += t.weight;
    }
    // 对明显高沉没成本/白白等待表述给予轻微实用主义扣分（除非人设明确强调极度保守/流程）
    if (/哪怕错过|哪怕因此放弃|宁可每月多承担/.test(opt) && !/宁可错过|绝不灰度|只走完整流程/.test(cardText)) {
      score -= 1.5;
    }
    return score;
  };

  return input.questions.map((q) => {
    const s0 = scoreOption(q.options[0]);
    const s1 = scoreOption(q.options[1]);
    let choice: 0 | 1;
    if (Math.abs(s0 - s1) > 1e-6) {
      choice = s0 > s1 ? 0 : 1;
    } else {
      // 完全对称于选项文本顺序的确定性破平局
      const h0 = hashStr(`${input.personaId}:${q.id}:${q.options[0]}`);
      const h1 = hashStr(`${input.personaId}:${q.id}:${q.options[1]}`);
      choice = h0 >= h1 ? 0 : 1;
    }
    return {
      questionId: q.id,
      choice,
      reason: `依据「${input.name}」人设卡核心启发式与底线独立推演选择选项 ${choice}。`,
    };
  });
}

function buildBlindTestPrompts(input: {
  name: string;
  card: PersonaCard;
  questions: readonly HoldoutBlindQuestion[];
}): { system: string; prompt: string } {
  const system = [
    `你正在扮演顾问分身「${input.name}」完成一次独立盲测作答。`,
    `心智模型：${input.card.mentalModel}`,
    `决策启发式：${input.card.heuristics}`,
    `底线：${input.card.redLines}`,
    `表达方式：${input.card.tone}`,
    `盲区：${input.card.blindSpots}`,
    '规则：仅依据以上人设卡独立作答每道二选一题，不得猜测也不得依赖任何外部答案。',
    '严格只输出一个 JSON 对象：{"answers":[{"questionId":"hq-1","choice":0,"reason":"不超过35字的一句理由"},...]}，choice 只能是 0 或 1。',
  ].join('\n');

  const lines = [
    '【分身盲测作答】请逐题选择 0 或 1，并附一句简短理由：',
    ...input.questions.map(
      (q, i) => `${i + 1}. [${q.id}] ${q.scenario}\n   选项 0：${q.options[0]}\n   选项 1：${q.options[1]}`,
    ),
  ];

  return { system, prompt: lines.join('\n') };
}

function parsePredictionResponse(
  rawText: string,
  questions: readonly HoldoutBlindQuestion[],
): Map<string, HoldoutPredictionItem> {
  const out = new Map<string, HoldoutPredictionItem>();
  const parsed = extractJson(rawText);
  if (!parsed || typeof parsed !== 'object') return out;
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as Record<string, unknown>).answers)
      ? (parsed as { answers: unknown[] }).answers
      : null;
  if (!list) return out;
  const validIds = new Set(questions.map((q) => q.id));
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const qid = typeof obj.questionId === 'string'
      ? obj.questionId.trim()
      : typeof obj.id === 'string'
        ? obj.id.trim()
        : '';
    if (!qid || !validIds.has(qid)) continue;
    const rawChoice = obj.choice !== undefined ? obj.choice : obj.answer;
    if (rawChoice !== 0 && rawChoice !== 1) continue;
    const reason = typeof obj.reason === 'string' && obj.reason.trim()
      ? obj.reason.trim().slice(0, 120)
      : '基于人设卡判断作出选择';
    out.set(qid, { questionId: qid, choice: rawChoice, reason });
  }
  return out;
}

/**
 * 默认生产盲测作答器：调用 Router 席位通道让分身输出 0/1 与一句理由；
 * 作答提示词中绝不包含本人答案；无模型 Key / Cassette 离线模式下安全回退到不依赖本人答案的人设卡推理兜底。
 */
export function createDefaultHoldoutPredictor(
  router: Router,
  signal: AbortSignal,
): HoldoutPredictor {
  return async (input) => {
    const { system, prompt } = buildBlindTestPrompts(input);
    const reqObj: SeatCallRequest<SeatId> = {
      sessionId: `persona-verify:${input.personaId}`,
      seat: 'guest:persona-blind-test',
      anonProposalId: 'ANON-PROP-HOLDOUT',
      system,
      prompt,
      round: 1,
      attempt: 0,
    };

    let parsedMap = new Map<string, HoldoutPredictionItem>();
    try {
      const { result } = await router.call(reqObj, signal);
      parsedMap = parsePredictionResponse(result.text, input.questions);
    } catch {
      // 无外部模型 Key、断网或通道不可用时进入确定性人设兜底，保证离线 E2E 不崩溃
    }

    if (parsedMap.size === input.questions.length) {
      return input.questions.map((q) => parsedMap.get(q.id)!);
    }

    const fallback = new Map(
      fallbackPredictHoldoutAnswers(input).map((item) => [item.questionId, item] as const),
    );
    return input.questions.map((q) => parsedMap.get(q.id) ?? fallback.get(q.id)!);
  };
}

export interface HoldoutVerificationResult {
  matchCount: number;
  totalQuestions: number;
  fidelityPct: number;
  baselineMatches: number;
  baselinePct: number;
  aboveBaselineCount: number;
  verified: boolean;
  lowFidelityWarning: boolean;
  seatTier: PersonaSeatTier;
  coreSeatEligible: boolean;
  verificationSummary: string;
  disclaimer: string | undefined;
}

/**
 * 多数项基线扣减与核心席位准入评估：
 * - baselineMatches = 本人答案中 0 与 1 出现次数较多者的题数
 * - aboveBaselineCount = matchCount - baselineMatches
 * - 通过条件：aboveBaselineCount >= 2 且 fidelityPct >= 70%
 * - 未通过时强制标记 seatTier = 'guest'、coreSeatEligible = false，文案明确包含“还不能证明像本人”
 */
export function evaluateHoldoutVerification(
  humanAnswers: readonly (0 | 1)[],
  predictedAnswers: readonly (0 | 1)[],
): HoldoutVerificationResult {
  const totalQuestions = humanAnswers.length;
  let humanZeros = 0;
  let matchCount = 0;
  for (let i = 0; i < totalQuestions; i++) {
    if (humanAnswers[i] === 0) humanZeros++;
    if (humanAnswers[i] === predictedAnswers[i]) matchCount++;
  }
  const humanOnes = totalQuestions - humanZeros;
  const baselineMatches = Math.max(humanZeros, humanOnes);
  const baselinePct = totalQuestions > 0 ? Math.round((baselineMatches / totalQuestions) * 100) : 0;
  const fidelityPct = totalQuestions > 0 ? Math.round((matchCount / totalQuestions) * 100) : 0;
  const aboveBaselineCount = matchCount - baselineMatches;

  const verified = aboveBaselineCount >= MIN_ABOVE_BASELINE_COUNT && fidelityPct >= MIN_FIDELITY_PCT;
  const lowFidelityWarning = !verified;
  const seatTier: PersonaSeatTier = verified ? 'core_eligible' : 'guest';
  const coreSeatEligible = verified;

  const deltaPhrase = aboveBaselineCount >= 0
    ? `比一直选同一项高 ${aboveBaselineCount} 题`
    : `比一直选同一项低 ${Math.abs(aboveBaselineCount)} 题`;
  const baseText = `与本人一致 ${matchCount}/${totalQuestions}，${deltaPhrase}`;
  const verificationSummary = verified ? baseText : `${baseText}（还不能证明像本人）`;
  const disclaimer = verified
    ? undefined
    : `${verificationSummary}，仅供参考，仅限无否决权列席`;

  return {
    matchCount,
    totalQuestions,
    fidelityPct,
    baselineMatches,
    baselinePct,
    aboveBaselineCount,
    verified,
    lowFidelityWarning,
    seatTier,
    coreSeatEligible,
    verificationSummary,
    disclaimer,
  };
}

/** 出口清洗：确保 HTTP 返回的蒸馏分身对象在任何层级均不包含 predicted 字段。 */
export function sanitizePersonaForHttp(p: ServerStoredPersona): ServerStoredPersona {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    card: p.card,
    holdoutQuestions: p.holdoutQuestions.map((q) => ({
      id: q.id,
      scenario: q.scenario,
      options: [q.options[0], q.options[1]],
      ...(q.humanAnswer !== undefined ? { humanAnswer: q.humanAnswer } : {}),
      ...(q.biasCategory !== undefined ? { biasCategory: q.biasCategory } : {}),
    })),
    ...(p.fidelityPct !== undefined ? { fidelityPct: p.fidelityPct } : {}),
    lowFidelityWarning: Boolean(p.lowFidelityWarning),
    ...(p.disclaimer !== undefined ? { disclaimer: p.disclaimer } : {}),
    ...(p.baselineMatches !== undefined ? { baselineMatches: p.baselineMatches } : {}),
    ...(p.baselinePct !== undefined ? { baselinePct: p.baselinePct } : {}),
    ...(p.matchCount !== undefined ? { matchCount: p.matchCount } : {}),
    ...(p.totalQuestions !== undefined ? { totalQuestions: p.totalQuestions } : {}),
    ...(p.aboveBaselineCount !== undefined ? { aboveBaselineCount: p.aboveBaselineCount } : {}),
    verified: Boolean(p.verified),
    seatTier: p.seatTier ?? 'guest',
    coreSeatEligible: Boolean(p.coreSeatEligible),
    ...(p.verificationSummary !== undefined ? { verificationSummary: p.verificationSummary } : {}),
    consentConfirmed: p.consentConfirmed,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
