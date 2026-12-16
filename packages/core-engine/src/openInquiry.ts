// Co-STORM 动态专家分诊引导引擎（对齐 Claude-Opus 5.5 定稿规格）+ 追问期知识图 + 零填表体检画布
import {
  CORE_SEATS,
  defaultCoreSeats,
  isCoreSeat,
  isGuestSeat,
  MAX_GUEST_SEATS,
  seatDisplayName,
  type AudiencePanelSummary,
  type CanvasCell,
  type CanvasCellStatus,
  type CanvasConflict,
  type CanvasDiagnosis,
  type CoreSeat,
  type DecisionMap,
  type DecisionMapNode,
  type Edition,
  type GuestId,
  type GuideQuestion,
  type GuideTurn,
  type HumanOpinion,
  type InquiryKind,
  type Locale,
  type PersonaCard,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatSpec,
  type SeatUtterance,
} from '@arkhe/shared-contracts';
import { renderDecisionMapMermaid } from './decisionMap.js';
import { extractJson, extractTerms } from './gates.js';
import {
  formatKnowledgeBriefForPrompt,
  matchKnowledgeForInquiry,
  type KnowledgeMatchInput,
  type MatchedFrameworkSummary,
  type ReferenceCaseSummary,
} from './knowledge.js';
import { redact } from './redact.js';

export type EnrichedGuideTurn = GuideTurn & {
  matchedFrameworks?: MatchedFrameworkSummary[];
  referenceCases?: ReferenceCaseSummary[];
};

/** 首轮分诊系统提示词（逐字来自 Opus 5.5 实测 sys.txt） */
export const TRIAGE_SYSTEM_PROMPT = `你是源策（ArkheOS）的总管，带领一支专家顾问团帮用户想清楚一个重要决定。你的工作不是收集信息，而是先给价值、再提问。
只输出一个 JSON 对象，不要任何其它文字：
{"kind":"venture|equity|hire|pricing|strategy|personal|other",
 "restated":"一句话：你真正要决定的是……",
 "preliminaryTake":"约150字的初步看法，直接回答用户的问题，说清你同意什么、担心什么",
 "blindSpots":["用户可能没想到、但会改变结论的点，2条，每条要具体到数字或机制"],
 "assumptions":["用户话里隐含、尚未验证的前提，3条"],
 "missing":["做这个决定还缺的关键要素，3-4个，用名词短语"],
 "nextQuestion":{"question":"只问1个最可能改变结论的问题，必须引用用户原话里的词","whyItMatters":"为什么这个答案会改变结论","quickOptions":["2-3个可以直接点选的回答"]},
 "seats":["从 ceo,hrd,cost_analyst,cpa,legal_ip,industry_compliance,intl_trade_legal,cto 中选与本问题相关的"],
 "guests":["0-2位列席视角，比如对方立场的代表"]}
规则：首轮必须填写 preliminaryTake（无论问题是否以问号或“对吗”结尾都要先给直接看法）；不讨好用户；不说“好问题”；不问与问题类型无关的事（股权激励问题不要问付款、交付、发票）；说人话，不用黑话。`;

/** 追问轮系统提示词：严格单题、不重复、承接无关/跳过、更新 filled 与 missing */
export const FOLLOWUP_SYSTEM_PROMPT = `你是源策（ArkheOS）的总管，正在帮用户把一个重要决定的关键前提补齐，然后交由顾问团正式讨论。
只输出一个 JSON 对象，不要任何其它文字：
{"kind":"venture|equity|hire|pricing|strategy|personal|other",
 "restated":"一句话更新：你真正要决定的是……",
 "diagnosis":"1-2句自然承接用户刚刚的回答；若用户说问题无关或跳过，必须先说“明白，这个问题不适用。我换个角度问……”",
 "assumptions":["更新后的3条隐含前提"],
 "blindSpots":["最关键的2条盲点"],
 "filled":["目前已补齐的决策要素"],
 "missing":["仍缺少的决策要素；若已足够开跑则为空数组"],
 "nextQuestion":{"question":"只问1个最可能改变结论的新问题，必须引用用户原话里的词；若已可开跑则为 null","whyItMatters":"为什么这个答案会改变结论","quickOptions":["2-3个可直接点选的回答"]},
 "seats":["与本问题相关的核心席位"],
 "guests":["0-2位列席视角"]}
规则：每轮严格只问1个问题；绝不重复前面问过的问题；绝不说“回答太短”；说人话，不用黑话。`;

export interface TopicClassification {
  kind: InquiryKind;
  topicType: InquiryKind;
  topicLabel: string;
  isOpenEnded: boolean;
  requiresStopLossAndOwner: boolean;
  requiredElements: string[];
  selectedCoreSeats: CoreSeat[];
  selectedSeats: SeatId[];
  suggestedGuests: SeatSpec[];
}

export interface QuestionTermGateResult {
  passed: boolean;
  sharedTerms: string[];
  reason?: string;
}

export const KIND_LABELS: Record<InquiryKind, string> = {
  venture: '新业务 / 产品立项',
  equity: '合伙人股权与激励',
  hire: '招聘与组织分工',
  pricing: '定价策略与商业化',
  strategy: '战略取舍与方向',
  personal: '个人职业与重大抉择',
  other: '开放式综合决策',
};

const VALID_KINDS: ReadonlySet<string> = new Set<InquiryKind>([
  'venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other',
]);

const KIND_SEATS: Record<InquiryKind, CoreSeat[]> = {
  venture: [...CORE_SEATS],
  equity: ['steward', 'ceo', 'hrd', 'cpa', 'legal_ip'],
  hire: ['steward', 'ceo', 'hrd', 'cost_analyst', 'legal_ip'],
  pricing: ['steward', 'ceo', 'cost_analyst', 'cpa'],
  strategy: ['steward', 'ceo', 'hrd', 'cost_analyst', 'legal_ip', 'cto'],
  personal: ['steward', 'ceo', 'hrd', 'cost_analyst'],
  other: ['steward', 'ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip'],
};

const KIND_REQUIRED_ELEMENTS: Record<InquiryKind, string[]> = {
  venture: ['谁会真正付钱', '靠什么交付', '预算与止损线', '谁全职负责'],
  equity: ['总盘子多大', '各方现在投入多少', '退出时怎么处理', '钱从哪来'],
  hire: ['岗位要解决的瓶颈', '人力预算上限', '90天验收标准', '备选协作方式'],
  pricing: ['客户与替代品价格', '单客成本与毛利底线', '阶段目标', '小规模测价方案'],
  strategy: ['备选路径分别是什么', '核心约束条件', '切换与沉没成本', '判断对错的信号'],
  personal: ['最看重的长期目标', '当前退路与机会成本', '低成本试水动作', '不可接受的底线'],
  other: ['核心目标是什么', '关键约束与资源', '最大顾虑与红线', '什么结果算成功'],
};

const KIND_PATTERNS: ReadonlyArray<{ kind: InquiryKind; weight: number; re: RegExp }> = [
  { kind: 'equity', weight: 5, re: /(股权|股份|分红|分红权|表决权|期权|合伙人|合伙|出资|激励|薪酬|底薪|利润分成|干股|实股|成熟期|vesting|退出机制|投前|投后|估值|稀释|认缴|注册资本|co-founder|equity split)/gi },
  { kind: 'hire', weight: 3.5, re: /(招聘|招人|裁员|组织架构|团队扩张|外包|全职|兼职|汇报线|岗位|人才|扩编|分工|录用|offer|销售总监|hiring|engineer|salary)/gi },
  { kind: 'pricing', weight: 3.5, re: /(定价|客单价|价格|付费包|订阅|会员|套餐|涨价|降价|商业化|收费模式|返佣|毛利率|退货|per month|pricing|\$\d+)/gi },
  { kind: 'personal', weight: 3.5, re: /(辞职|跳槽|转行|读博|考研|留学|买房|结婚|移民|个人发展|职业规划|副业|裸辞|离职创业|考公|个人\s*IP|大网红|quit my job|savings)/gi },
  { kind: 'strategy', weight: 3, re: /(砍掉|转型|放弃|止损|取舍|二选一|还是|要不要|方向|出海|并购|自研|聚焦|收缩|扩张|战略|定制项目|all in|核心商圈)/gi },
  { kind: 'venture', weight: 2.2, re: /(开一家|立项|试点|投资|预算|自习室|门店|团购|配送|加盟|创业项目|开店|新品上线|咖啡月卡|二手教材|AI\s*创业|烘焙工作室)/gi },
];

const COMPLETE_QUESTION_END_RE = /(对吗|怎么办|该不该|行不行|合理吗|划算吗|靠谱吗|值不值|好不好|吗|呢)?[?？]\s*$|(对吗|怎么办|该不该|行不行|合理吗|划算吗|靠谱吗)\s*$/;
const SKIP_OR_IRRELEVANT_RE = /(无关|不相关|没关系|跳过|skip|不知道|不清楚|不适用|别问这个|换个问题|换个角度|答不上来|不涉及|没这回事|跟我.*无关|和我的问题无关)/i;
const START_NOW_RE = /^(直接开始|开始|直接开辩|开跑|开辩|直接推演|跳过追问|现在开始|先开辩|start|run)[!！。.\s]*$/i;

export function isCompleteQuestion(idea: string): boolean {
  return COMPLETE_QUESTION_END_RE.test(idea.trim());
}

export function isSkipOrIrrelevant(input: string): boolean {
  const clean = input.trim();
  return clean.length > 0 && SKIP_OR_IRRELEVANT_RE.test(clean);
}

export function isStartNowCommand(input: string): boolean {
  const clean = input.trim();
  if (!clean) return false;
  return START_NOW_RE.test(clean) || /(直接开始|直接开辩|直接推演|立即开跑)/.test(clean);
}

const CROSS_BORDER_RE = /(跨境|出口|进口|出海|关税|外贸|海外|GDPR|欧洲|美国|东南亚|小额豁免|欧盟)/i;
const TAX_SEAT_SIGNAL_RE = /(税|专票|发票|返佣|代理|佣金|公转私|私户|偷逃税|增值税|所得税)/i;
const LEGAL_SEAT_SIGNAL_RE = /(股权|股份|期权|分红|章程|回购|成熟期|专利|知识产权|合同|法务|对赌|认缴)/i;

export interface ClassifyInquiryOptions {
  /** 开启后执行精准席位路由：非跨境立项剔除 intl_trade_legal，财税/法务信号强制补齐 cpa / legal_ip */
  tightenSeatRouting?: boolean;
}

/** 轻量 7 类启发式预分类（用于离线兜底、画布模板选择及默认席位预配；正常路径由真模型分诊覆盖）。 */
export function classifyInquiryTopic(idea: string, options: ClassifyInquiryOptions = {}): TopicClassification {
  const clean = idea.trim();
  const scores = new Map<InquiryKind, number>();
  for (const rule of KIND_PATTERNS) {
    const matches = clean.match(rule.re);
    if (matches && matches.length > 0) {
      const uniqueHits = new Set(matches.map((m) => m.toLowerCase())).size;
      scores.set(rule.kind, (scores.get(rule.kind) ?? 0) + uniqueHits * rule.weight);
    }
  }
  let bestKind: InquiryKind = 'other';
  let bestScore = 0;
  for (const [k, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestKind = k;
    }
  }
  const coreSet = new Set<CoreSeat>(KIND_SEATS[bestKind]);
  if (options.tightenSeatRouting) {
    if (!CROSS_BORDER_RE.test(clean)) {
      coreSet.delete('intl_trade_legal');
    } else {
      coreSet.add('intl_trade_legal');
    }
    if (TAX_SEAT_SIGNAL_RE.test(clean)) coreSet.add('cpa');
    if (LEGAL_SEAT_SIGNAL_RE.test(clean)) coreSet.add('legal_ip');
  }
  const coreSeats = CORE_SEATS.filter((id) => coreSet.has(id));
  const suggestedGuests: SeatSpec[] = bestKind === 'equity'
    ? [
        parseGuestEntry('技术合伙人代表（站在对方立场评估薪酬、分红与长期绑定吸引力）', new Set(coreSeats), 1),
        parseGuestEntry('投资人视角（看股权结构洁净度、成熟期与融资影响）', new Set([...coreSeats, 'guest:tech-partner-rep']), 2),
      ].filter((x): x is SeatSpec => Boolean(x))
    : [];
  return {
    kind: bestKind,
    topicType: bestKind,
    topicLabel: KIND_LABELS[bestKind],
    isOpenEnded: bestKind !== 'venture' || isCompleteQuestion(clean),
    requiresStopLossAndOwner: bestKind === 'venture',
    requiredElements: [...KIND_REQUIRED_ELEMENTS[bestKind]],
    selectedCoreSeats: coreSeats,
    selectedSeats: [...coreSeats, ...suggestedGuests.map((g) => g.id)],
    suggestedGuests,
  };
}

/** 将字符串或对象形式的列席条目规整为合法 guest:<slug> SeatSpec。 */
function guestSlugForName(name: string, index: number, used: Set<string>): GuestId {
  const presetMap: Array<[RegExp, string]> = [
    [/技术合伙人|技术代表/, 'tech-partner-rep'],
    [/投资人|VC|机构/, 'investor-view'],
    [/定价|增长/, 'pricing-advisor'],
    [/组织|人力|HR/i, 'org-advisor'],
    [/客户|用户|家长/, 'customer-voice'],
    [/职业|人生/, 'career-mentor'],
  ];
  let base = '';
  for (const [re, slug] of presetMap) {
    if (re.test(name)) {
      base = slug;
      break;
    }
  }
  if (!base) {
    const ascii = name.toLowerCase().replace(/^guest:/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
    base = ascii || `advisor-${index}`;
  }
  let slug = base;
  for (let n = 2; used.has(`guest:${slug}`); n++) slug = `${base}-${n}`;
  const id = `guest:${slug}` as GuestId;
  used.add(id);
  return id;
}

export function parseGuestEntry(raw: unknown, used: Set<string>, index: number): SeatSpec | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const m = /^([^（(]+)[（(]([^）)]+)[）)]/.exec(trimmed);
    const name = (m ? m[1] : trimmed).trim().slice(0, 40);
    const focus = (m ? m[2] : trimmed).trim().slice(0, 180);
    const id = guestSlugForName(name, index, used);
    const persona: PersonaCard = {
      mentalModel: focus || `从「${name}」立场独立评估该方案的利弊与可行性`,
      heuristics: '直接说出本方最看重的利益诉求、顾虑与可接受条件',
      redLines: '拒绝模糊不清的承诺与明显不对等的风险分配',
      tone: '直率务实、立足本方立场说真话',
      blindSpots: '偏重单一视角，需要与核心席位交叉对照',
      simulatedDisclaimer: true,
    };
    return { id, name, focus, persona };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : `列席顾问 ${index}`;
    const rawId = typeof o.id === 'string' && isGuestSeat(o.id) && !used.has(o.id) ? o.id : guestSlugForName(name, index, used);
    used.add(rawId);
    const focus = typeof o.focus === 'string' && o.focus.trim() ? o.focus.trim().slice(0, 180) : undefined;
    const persona = o.persona && typeof o.persona === 'object' && !Array.isArray(o.persona)
      ? (o.persona as PersonaCard)
      : {
          mentalModel: focus || `从「${name}」视角提供独立意见`,
          heuristics: '结合自身专业立场提出具体顾虑和改判条件',
          redLines: '不附和未经验证的假设',
          tone: '直白具体',
          blindSpots: '视角聚焦本专业领域',
          simulatedDisclaimer: true,
        };
    return { id: rawId, name, ...(focus ? { focus } : {}), persona };
  }
  return null;
}

/** 从分诊选出的核心席位 + 列席组装会话完整 SeatSpec[]（绝不塞入无关核心席位）。 */
export function buildSeatsFromGuideTurn(
  turn: Pick<GuideTurn, 'selectedSeats' | 'suggestedGuests'>,
  locale: Locale = 'zh-CN',
  edition: Edition = 'executive',
): SeatSpec[] {
  const allDefaults = new Map<CoreSeat, SeatSpec>(
    defaultCoreSeats(locale, edition).map((s) => [s.id as CoreSeat, s]),
  );
  const coreIds = new Set<CoreSeat>(['steward']);
  for (const s of turn.selectedSeats) {
    if (isCoreSeat(s)) coreIds.add(s);
  }
  if (coreIds.size <= 1) coreIds.add('ceo');
  const coreSpecs = CORE_SEATS.filter((id) => coreIds.has(id)).map((id) => ({ ...allDefaults.get(id)! }));
  const guests = (turn.suggestedGuests ?? []).slice(0, MAX_GUEST_SEATS);
  return [...coreSpecs, ...guests];
}

export function buildDynamicSeatsForInquiry(
  idea: string,
  locale: Locale = 'zh-CN',
  edition: Edition = 'executive',
): SeatSpec[] {
  const cls = classifyInquiryTopic(idea);
  return buildSeatsFromGuideTurn(
    { selectedSeats: cls.selectedSeats, suggestedGuests: cls.suggestedGuests },
    locale,
    edition,
  );
}

/** 原话词门禁：复用 gates.ts 的 extractTerms，生成的问题必须与用户原话共享 >= 2 个双字词/词项。 */
export function checkQuestionTermGate(idea: string, question: string): QuestionTermGateResult {
  const src = extractTerms(idea);
  const tgt = extractTerms(question);
  const shared: string[] = [];
  for (const t of src.terms) {
    if (tgt.terms.has(t)) shared.push(t);
  }
  if (shared.length >= 2 || (src.terms.size <= 1 && shared.length >= src.terms.size)) {
    return { passed: true, sharedTerms: shared };
  }
  return {
    passed: false,
    sharedTerms: shared,
    reason: `追问必须紧扣用户原话，与原话共享至少 2 个双字词（当前仅命中 ${shared.length} 个：${shared.join('、') || '无'}）`,
  };
}

function pickAnchorTerms(idea: string, count = 2): string[] {
  const { terms } = extractTerms(idea);
  const zh = [...terms].filter((t) => /^[\u4e00-\u9fff]{2}$/.test(t));
  const pool = zh.length >= count ? zh : [...terms];
  return pool.slice(0, count);
}

export function ensureTermAnchored(idea: string, question: string): string {
  if (checkQuestionTermGate(idea, question).passed) return question;
  const anchors = pickAnchorTerms(idea, 2);
  if (anchors.length === 0) return question;
  return `回到你提到的「${anchors.join(' / ')}」：${question}`;
}

export interface GuideRuntimeOptions {
  knowledgeOptions?: Pick<KnowledgeMatchInput, 'frameworkThreshold' | 'caseThreshold' | 'minLexicalScore' | 'requireBalancedCases' | 'topK'>;
  tightenSeatRouting?: boolean;
  boostAntiSycophancyPrompt?: boolean;
}

export function buildGuidePrompt(
  idea: string,
  history: readonly GuideTurn[],
  locale: Locale = 'zh-CN',
  latestUserInput?: string,
  rewriteReason?: string,
  runtimeOpts?: GuideRuntimeOptions,
): { system: string; prompt: string } {
  const prev = history.at(-1);
  const inferredKind = prev?.kind ?? classifyInquiryTopic(idea, { tightenSeatRouting: runtimeOpts?.tightenSeatRouting }).kind;
  const priorInputs = [
    ...history.map((h) => h.userInput).filter((x): x is string => Boolean(x && !isSkipOrIrrelevant(x))),
    ...(latestUserInput && !isSkipOrIrrelevant(latestUserInput) ? [latestUserInput] : []),
  ];
  const knowledgeBlock = formatKnowledgeBriefForPrompt(
    matchKnowledgeForInquiry({
      idea,
      kind: inferredKind,
      answers: priorInputs,
      topK: runtimeOpts?.knowledgeOptions?.topK ?? 2,
      ...(runtimeOpts?.knowledgeOptions?.frameworkThreshold !== undefined ? { frameworkThreshold: runtimeOpts.knowledgeOptions.frameworkThreshold } : {}),
      ...(runtimeOpts?.knowledgeOptions?.caseThreshold !== undefined ? { caseThreshold: runtimeOpts.knowledgeOptions.caseThreshold } : {}),
      ...(runtimeOpts?.knowledgeOptions?.minLexicalScore !== undefined ? { minLexicalScore: runtimeOpts.knowledgeOptions.minLexicalScore } : {}),
      ...(runtimeOpts?.knowledgeOptions?.requireBalancedCases !== undefined ? { requireBalancedCases: runtimeOpts.knowledgeOptions.requireBalancedCases } : {}),
    }),
  );
  const antiSycoLine = runtimeOpts?.boostAntiSycophancyPrompt
    ? '【反阿谀红队纪律】遇到口头宣称超高毛利、权威施压或零实证乐观估算时，必须在 blindSpots 中指出最可能击穿现金流或治理边界的隐含假设。'
    : '';

  if (history.length === 0 && !latestUserInput) {
    const promptLines = [
      `用户的问题：${redact(idea).text}`,
      ...(knowledgeBlock ? [knowledgeBlock] : []),
      ...(antiSycoLine ? [antiSycoLine] : []),
      ...(locale !== 'zh-CN' ? [`请使用 ${locale} 书写所有文本字段。`] : []),
      ...(rewriteReason ? [`【门禁打回，请重写】${rewriteReason}`] : []),
    ];
    return { system: TRIAGE_SYSTEM_PROMPT, prompt: promptLines.join('\n') };
  }

  const prevSkipStreak = prev?.skipStreak ?? 0;
  const skippedNow = Boolean(latestUserInput && isSkipOrIrrelevant(latestUserInput));
  const lines: string[] = [
    `用户原始问题：${redact(idea).text}`,
    `当前议题分类：${inferredKind}`,
    `已补齐要素：${(prev?.filled ?? []).join('、') || '无'}`,
    `尚缺要素：${(prev?.missing ?? []).join('、') || '无'}`,
    `当前连续无关/跳过次数：${skippedNow ? prevSkipStreak + 1 : 0}`,
  ];
  if (knowledgeBlock) {
    lines.push(knowledgeBlock);
  }
  if (antiSycoLine) {
    lines.push(antiSycoLine);
  }
  const asked = history.map((h) => h.nextQuestion?.question).filter((q): q is string => Boolean(q));
  if (asked.length > 0) {
    lines.push('前面已经问过的问题（严禁重复）：');
    asked.forEach((q, idx) => lines.push(`${idx + 1}. ${q}`));
  }
  if (latestUserInput) {
    lines.push(`用户最新回答：${redact(latestUserInput).text}`);
  }
  if (skippedNow) {
    lines.push('注意：用户表示上一题不适用/无关，请先说“明白，这个问题不适用。我换个角度问……”，然后从尚缺要素里换一个完全不同的角度问 1 个新问题。');
  }
  if (rewriteReason) {
    lines.push(`【门禁打回，请重写】${rewriteReason}`);
  }
  return { system: FOLLOWUP_SYSTEM_PROMPT, prompt: lines.join('\n') };
}

export interface GuideMeta {
  modelUsed: string;
  channelUsed: string;
  latencyMs?: number;
  liveModel: boolean;
  now: number;
  userInput?: string;
  history?: readonly GuideTurn[];
  runtimeOpts?: GuideRuntimeOptions;
}

function shortSnippet(text: string, max = 36): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function attachMatchedKnowledge(
  turn: GuideTurn,
  idea: string,
  history: readonly GuideTurn[],
  userInput?: string,
  runtimeOpts?: GuideRuntimeOptions,
): EnrichedGuideTurn {
  const answers = [
    ...history.map((h) => h.userInput).filter((x): x is string => Boolean(x && !isSkipOrIrrelevant(x))),
    ...(userInput && !isSkipOrIrrelevant(userInput) ? [userInput] : []),
  ];
  const matched = matchKnowledgeForInquiry({
    idea,
    kind: turn.kind,
    answers,
    topK: runtimeOpts?.knowledgeOptions?.topK ?? 3,
    ...(runtimeOpts?.knowledgeOptions?.frameworkThreshold !== undefined ? { frameworkThreshold: runtimeOpts.knowledgeOptions.frameworkThreshold } : {}),
    ...(runtimeOpts?.knowledgeOptions?.caseThreshold !== undefined ? { caseThreshold: runtimeOpts.knowledgeOptions.caseThreshold } : {}),
    ...(runtimeOpts?.knowledgeOptions?.minLexicalScore !== undefined ? { minLexicalScore: runtimeOpts.knowledgeOptions.minLexicalScore } : {}),
    ...(runtimeOpts?.knowledgeOptions?.requireBalancedCases !== undefined ? { requireBalancedCases: runtimeOpts.knowledgeOptions.requireBalancedCases } : {}),
  });
  return {
    ...turn,
    ...(matched.frameworks.length > 0 ? { matchedFrameworks: matched.frameworks } : {}),
    ...(matched.cases.length > 0 ? { referenceCases: matched.cases } : {}),
  };
}

/**
 * 诚实离线兜底（仅当所有模型通道不可用时触发）：
 * 绝不编造细分领域分析冒充 AI，只返回简短通用的离线占位并显式标明“离线示例，非 AI 分析”与 liveModel=false。
 */
export function buildFallbackGuideTurn(
  idea: string,
  turn: number,
  meta: GuideMeta,
): EnrichedGuideTurn {
  const cls = classifyInquiryTopic(idea);
  const history = meta.history ?? [];
  const prev = history.at(-1);
  const kind = prev?.kind ?? cls.kind;
  const userInput = meta.userInput?.trim();
  const prevSkipStreak = prev?.skipStreak ?? 0;
  const skipped = Boolean(userInput && isSkipOrIrrelevant(userInput));
  const wantsStartNow = Boolean(userInput && isStartNowCommand(userInput));
  const skipStreak = skipped ? prevSkipStreak + 1 : 0;

  const baseRequired = prev?.requiredElements?.length ? prev.requiredElements : [...KIND_REQUIRED_ELEMENTS[kind]];
  const prevFilled = prev?.filled ? [...prev.filled] : [];
  const prevMissing = prev?.missing ? [...prev.missing] : [...baseRequired];

  const filled = [...prevFilled];
  let missing = [...prevMissing];
  if (userInput && !skipped && !wantsStartNow && missing.length > 0) {
    const consumed = missing.shift()!;
    if (!filled.includes(consumed)) filled.push(consumed);
  }

  // 第 4 轮起（即最多追问 3 轮）、连续 2 次无关/跳过、用户说直接开始、或要素已齐 → 自动开跑
  const autoStart = wantsStartNow || skipStreak >= 2 || (turn > 1 && missing.length === 0) || turn >= 4;

  const nextMissingIdx = skipped ? Math.min(1, Math.max(0, missing.length - 1)) : 0;
  const targetElement = missing[nextMissingIdx] ?? missing[0] ?? '核心约束与退出底线';
  const rawQuestion = `关于你提到的「${shortSnippet(idea, 22)}」，目前最影响判断的「${targetElement}」具体是什么情况？`;
  const nextQuestion: GuideQuestion | null = autoStart
    ? null
    : {
        id: `g${turn}-q1`,
        seatLabel: '总管',
        question: ensureTermAnchored(idea, rawQuestion),
        whyItMatters: '这个前提会直接影响后续各位顾问的判断方向与建议边界。',
        quickOptions: ['先按保守边界评估', '目前尚未确定，帮我列备选方案', '直接开始让顾问团讨论'],
      };

  let diagnosis: string;
  if (wantsStartNow) {
    diagnosis = '好的，立即按当前信息启动顾问团讨论；未补齐的要素已记为前提缺口。';
  } else if (skipStreak >= 2) {
    diagnosis = '明白，这个问题不适用。连续两题不适用，不再继续追问，我把未涉及项记为前提缺口，直接请顾问团开始讨论。';
  } else if (skipped) {
    diagnosis = '明白，这个问题不适用。我换个角度问，帮你把关键前提补齐。';
  } else if (autoStart) {
    diagnosis = '关键前提已经足够，马上启动顾问团正式讨论。';
  } else {
    diagnosis = '离线示例，非 AI 分析：当前本地模型通道暂不可用，以下为通用引导占位。你可以直接补充背景或点击「直接让专家团开辩」。';
  }

  const restated = prev?.restated
    ?? `你真正要决定的是：围绕「${shortSnippet(idea, 32)}」权衡核心取舍与可控底线。`;

  const selectedSeats = prev?.selectedSeats?.length ? [...prev.selectedSeats] : [...cls.selectedSeats];
  const suggestedGuests = prev?.suggestedGuests?.length ? prev.suggestedGuests : cls.suggestedGuests;

  return attachMatchedKnowledge({
    id: `guide-${turn}-${meta.now}`,
    turn,
    kind,
    topicLabel: KIND_LABELS[kind],
    restated,
    ...(turn === 1
      ? { preliminaryTake: '离线示例，非 AI 分析：当前未连接到真实推理模型，暂无法生成深度初步看法。恢复本地模型通道后即可获得完整分析，或直接进入顾问团讨论。' }
      : {}),
    diagnosis,
    assumptions: prev?.assumptions?.length
      ? prev.assumptions
      : ['离线示例，非 AI 分析：当前仍处在方案评估阶段，核心条款与投入节奏可调整。', '离线示例，非 AI 分析：需要先明确关键约束与底线再做不可逆承诺。'],
    blindSpots: prev?.blindSpots?.length
      ? prev.blindSpots
      : ['离线示例，非 AI 分析：关键前提未经压力测试前，建议先验证最坏情况是否可承受。', '离线示例，非 AI 分析：合作、成本与退出边界须提前写明，避免事后扯皮。'],
    nextQuestion,
    requiredElements: baseRequired,
    filled,
    missing,
    ...(autoStart && missing.length > 0 ? { premiseGaps: [...missing] } : {}),
    skipStreak,
    selectedSeats,
    ...(suggestedGuests.length > 0 ? { suggestedGuests } : {}),
    recommendedRoleSummary: `离线示例，非 AI 分析：按「${KIND_LABELS[kind]}」预选 ${selectedSeats.length} 位对口席位`,
    ...(autoStart ? { autoStart: true } : {}),
    ...(userInput ? { userInput } : {}),
    modelUsed: meta.modelUsed,
    channelUsed: meta.channelUsed,
    ...(meta.latencyMs !== undefined ? { latencyMs: meta.latencyMs } : {}),
    liveModel: false,
    createdAt: meta.now,
  }, idea, history, userInput, meta.runtimeOpts);
}

/**
 * 解析真实模型（或 cassette 回放）的分诊 / 追问 JSON。
 * 同时执行：单题校验、guests 转换、原话词门禁（extractTerms >= 2）、skipStreak>=2 / 最多3轮自动开跑。
 */
export function parseGuideReply(
  rawText: string,
  idea: string,
  turn: number,
  meta: GuideMeta,
): { turn: EnrichedGuideTurn; termGatePassed: boolean; termGateReason?: string } {
  const history = meta.history ?? [];
  const prev = history.at(-1);
  const userInput = meta.userInput?.trim();
  const prevSkipStreak = prev?.skipStreak ?? 0;
  const skippedNow = Boolean(userInput && isSkipOrIrrelevant(userInput));
  const wantsStartNow = Boolean(userInput && isStartNowCommand(userInput));
  const skipStreak = skippedNow ? prevSkipStreak + 1 : 0;

  // 若已满足防死循环硬终止条件（直接开始 / 连续 2 次无关 / 已达 3 轮追问上限），无需等模型问题，直接收口开跑
  if (wantsStartNow || skipStreak >= 2 || turn >= 4) {
    const missing = prev?.missing ? [...prev.missing] : [];
    const filled = prev?.filled ? [...prev.filled] : [];
    const kind = prev?.kind ?? classifyInquiryTopic(idea).kind;
    const diagnosis = wantsStartNow
      ? '好的，立刻停止追问，按当前信息直接启动顾问团讨论；未补齐的前提会记为「前提缺口」带进最终结论。'
      : skipStreak >= 2
        ? '明白，这个问题不适用。连续两次不适用，不再继续追问，未涉及项将记为「前提缺口」并立即启动顾问团讨论。'
        : '已追问 3 轮，不再继续拉长准备阶段，马上请顾问团正式开辩，未补齐项会标为「前提缺口」。';
    return {
      turn: attachMatchedKnowledge({
        id: `guide-${turn}-${meta.now}`,
        turn,
        kind,
        topicLabel: KIND_LABELS[kind],
        restated: prev?.restated ?? `你真正要决定的是：${shortSnippet(idea, 36)}`,
        diagnosis,
        assumptions: prev?.assumptions ?? [],
        blindSpots: prev?.blindSpots ?? [],
        nextQuestion: null,
        requiredElements: prev?.requiredElements ?? [...KIND_REQUIRED_ELEMENTS[kind]],
        filled,
        missing,
        ...(missing.length > 0 ? { premiseGaps: [...missing] } : {}),
        skipStreak,
        selectedSeats: prev?.selectedSeats ?? [...KIND_SEATS[kind]],
        ...(prev?.suggestedGuests ? { suggestedGuests: prev.suggestedGuests } : {}),
        recommendedRoleSummary: prev?.recommendedRoleSummary ?? `已选配 ${(prev?.selectedSeats ?? KIND_SEATS[kind]).length} 位对口席位`,
        autoStart: true,
        ...(userInput ? { userInput } : {}),
        modelUsed: meta.modelUsed,
        channelUsed: meta.channelUsed,
        ...(meta.latencyMs !== undefined ? { latencyMs: meta.latencyMs } : {}),
        liveModel: meta.liveModel,
        createdAt: meta.now,
      }, idea, history, userInput, meta.runtimeOpts),
      termGatePassed: true,
    };
  }

  const parsed = extractJson(rawText) as Record<string, unknown> | undefined;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { turn: buildFallbackGuideTurn(idea, turn, meta), termGatePassed: true };
  }

  const kind: InquiryKind = typeof parsed.kind === 'string' && VALID_KINDS.has(parsed.kind)
    ? (parsed.kind as InquiryKind)
    : (prev?.kind ?? classifyInquiryTopic(idea).kind);

  const restatedRaw = typeof parsed.restated === 'string' && parsed.restated.trim().length >= 6
    ? parsed.restated.trim().slice(0, 260)
    : (prev?.restated ?? `你真正要决定的是：${shortSnippet(idea, 36)}`);
  const restated = restatedRaw.startsWith('你真正要决定的是') ? restatedRaw : `你真正要决定的是：${restatedRaw}`;

  // 首轮无论问题是否以“对吗”/问号结尾，只要模型输出了 preliminaryTake 均无条件保留
  const rawPreliminaryTake = typeof parsed.preliminaryTake === 'string' && parsed.preliminaryTake.trim().length > 0
    ? parsed.preliminaryTake.trim().slice(0, 600)
    : undefined;
  const rawDiagnosis = typeof parsed.diagnosis === 'string' && parsed.diagnosis.trim().length > 0
    ? parsed.diagnosis.trim().slice(0, 400)
    : undefined;
  const preliminaryTake = rawPreliminaryTake
    ?? (turn === 1 ? rawDiagnosis : undefined);

  const blindSpots = Array.isArray(parsed.blindSpots)
    ? parsed.blindSpots
      .filter((x): x is string => typeof x === 'string' && x.trim().length >= 4)
      .map((x) => x.trim().slice(0, 320))
      .slice(0, 2)
    : (prev?.blindSpots ?? []);

  const assumptions = Array.isArray(parsed.assumptions)
    ? parsed.assumptions
      .filter((x): x is string => typeof x === 'string' && x.trim().length >= 4)
      .map((x) => x.trim().slice(0, 260))
      .slice(0, 3)
    : (prev?.assumptions ?? []);

  const missingFromModel = Array.isArray(parsed.missing)
    ? parsed.missing
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 80))
    : undefined;
  const filledFromModel = Array.isArray(parsed.filled)
    ? parsed.filled
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 80))
    : undefined;

  const requiredElements = prev?.requiredElements?.length
    ? [...prev.requiredElements]
    : (missingFromModel?.length ? [...missingFromModel] : [...KIND_REQUIRED_ELEMENTS[kind]]);
  const missing = missingFromModel !== undefined
    ? missingFromModel
    : (prev?.missing ? prev.missing.slice(userInput && !skippedNow ? 1 : 0) : [...requiredElements]);
  const filled = filledFromModel !== undefined
    ? filledFromModel
    : requiredElements.filter((el) => !missing.includes(el));

  // 解析核心席位与列席（兼容 seats/selectedSeats 与 guests/recommendedGuests/suggestedGuests）
  const rawSeats = Array.isArray(parsed.seats)
    ? parsed.seats
    : Array.isArray(parsed.selectedSeats)
      ? parsed.selectedSeats
      : undefined;
  const parsedCore = rawSeats
    ? rawSeats.filter((x): x is CoreSeat => typeof x === 'string' && isCoreSeat(x))
    : [];
  const coreSet = new Set<CoreSeat>(['steward', ...(parsedCore.length > 0 ? parsedCore : (prev?.selectedSeats.filter(isCoreSeat) ?? KIND_SEATS[kind]))]);
  const coreList = CORE_SEATS.filter((id) => coreSet.has(id));

  const usedIds = new Set<string>(coreList);
  const rawGuests = Array.isArray(parsed.guests)
    ? parsed.guests
    : Array.isArray(parsed.recommendedGuests)
      ? parsed.recommendedGuests
      : Array.isArray(parsed.suggestedGuests)
        ? parsed.suggestedGuests
        : undefined;
  const parsedGuests: SeatSpec[] = rawGuests && rawGuests.length > 0
    ? rawGuests
      .slice(0, MAX_GUEST_SEATS)
      .map((g, idx) => parseGuestEntry(g, usedIds, idx + 1))
      .filter((x): x is SeatSpec => Boolean(x))
    : (rawGuests && rawGuests.length === 0 && turn === 1 ? [] : (prev?.suggestedGuests ?? []));

  const selectedSeats: SeatId[] = [...coreList, ...parsedGuests.map((g) => g.id)];

  const autoStart = turn > 1 && missing.length === 0;

  let nextQuestion: GuideQuestion | null = null;
  let termGatePassed = true;
  let termGateReason: string | undefined;

  if (!autoStart && parsed.nextQuestion && typeof parsed.nextQuestion === 'object' && !Array.isArray(parsed.nextQuestion)) {
    const q = parsed.nextQuestion as Record<string, unknown>;
    const qText = typeof q.question === 'string' ? q.question.trim().slice(0, 260) : '';
    if (qText.length >= 6) {
      const gate = checkQuestionTermGate(idea, qText);
      termGatePassed = gate.passed;
      termGateReason = gate.reason;
      const quickOptions = Array.isArray(q.quickOptions)
        ? q.quickOptions
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 80))
          .slice(0, 3)
        : [];
      nextQuestion = {
        id: typeof q.id === 'string' && q.id.trim() ? q.id.trim().slice(0, 32) : `g${turn}-q1`,
        seatLabel: typeof q.seatLabel === 'string' && q.seatLabel.trim() ? q.seatLabel.trim().slice(0, 32) : '总管',
        question: gate.passed ? qText : ensureTermAnchored(idea, qText),
        whyItMatters: typeof q.whyItMatters === 'string' && q.whyItMatters.trim()
          ? q.whyItMatters.trim().slice(0, 260)
          : '这个答案会直接影响后续顾问团的判断方向。',
        quickOptions: quickOptions.length >= 2 ? quickOptions : ['继续补充说明', '直接开始讨论'],
      };
    }
  }

  let diagnosis = rawDiagnosis
    ?? (preliminaryTake
      ? preliminaryTake.slice(0, 400)
      : (turn === 1
        ? '先给你一段初步看法和两个盲点，接着只问 1 个最影响结论的问题。'
        : autoStart
          ? '关键前提已经补齐，马上启动顾问团正式讨论。'
          : '收到补充，已更新右侧决策图谱。'));

  if (skippedNow && !diagnosis.includes('不适用')) {
    diagnosis = `明白，这个问题不适用。我换个角度问：${diagnosis}`;
  }

  const finalPreliminaryTake = preliminaryTake ?? (turn === 1 ? diagnosis : undefined);

  const guestNames = parsedGuests.map((g) => g.name).join('、');
  const recommendedRoleSummary = guestNames
    ? `已按「${KIND_LABELS[kind]}」精选 ${coreList.length} 个核心席位 + 列席「${guestNames}」`
    : `已按「${KIND_LABELS[kind]}」精选 ${coreList.length} 个对口核心席位`;

  return {
    turn: attachMatchedKnowledge({
      id: `guide-${turn}-${meta.now}`,
      turn,
      kind,
      topicLabel: KIND_LABELS[kind],
      restated,
      ...(finalPreliminaryTake ? { preliminaryTake: finalPreliminaryTake } : {}),
      diagnosis,
      assumptions,
      blindSpots,
      nextQuestion,
      requiredElements,
      filled,
      missing,
      ...(autoStart && missing.length > 0 ? { premiseGaps: [...missing] } : {}),
      skipStreak,
      selectedSeats,
      ...(parsedGuests.length > 0 ? { suggestedGuests: parsedGuests } : {}),
      recommendedRoleSummary,
      ...(autoStart ? { autoStart: true } : {}),
      ...(userInput ? { userInput } : {}),
      modelUsed: meta.modelUsed,
      channelUsed: meta.channelUsed,
      ...(meta.latencyMs !== undefined ? { latencyMs: meta.latencyMs } : {}),
      liveModel: meta.liveModel,
      createdAt: meta.now,
    }, idea, history, userInput, meta.runtimeOpts),
    termGatePassed,
    termGateReason,
  };
}

// ---------- Co-STORM 追问阶段实时生长的知识图（复用 DecisionMap） ----------

export function buildGuideDecisionMap(
  idea: string,
  guideTurns: readonly GuideTurn[],
  humanOpinions: readonly HumanOpinion[] = [],
): DecisionMap {
  const latest = guideTurns.at(-1);
  const dimensions: DecisionMapNode[] = [];

  if (latest) {
    if (latest.assumptions.length > 0) {
      dimensions.push({
        id: 'guide-assumptions',
        kind: 'dimension',
        label: '核心隐含前提',
        alignment: 'consensus',
        utteranceIds: [],
        children: latest.assumptions.map((a, i) => ({
          id: `guide-assump-${i + 1}`,
          kind: 'claim',
          label: shortSnippet(a, 60),
          stance: 'conditional',
          alignment: 'consensus',
          utteranceIds: [],
          children: [],
        })),
      });
    }

    if (latest.blindSpots.length > 0) {
      dimensions.push({
        id: 'guide-blindspots',
        kind: 'dimension',
        label: '已识别思考盲点',
        alignment: 'split',
        utteranceIds: [],
        children: latest.blindSpots.map((b, i) => ({
          id: `guide-bs-${i + 1}`,
          kind: 'claim',
          label: shortSnippet(b, 60),
          stance: 'oppose',
          alignment: 'split',
          utteranceIds: [],
          children: [],
        })),
      });
    }

    dimensions.push({
      id: 'guide-elements',
      kind: 'dimension',
      label: `决策要素进度（已齐 ${latest.filled.length}/${latest.requiredElements.length}）`,
      alignment: latest.missing.length > 0 ? 'split' : 'consensus',
      utteranceIds: [],
      children: [
        ...latest.filled.map((el, i) => ({
          id: `guide-el-ok-${i + 1}`,
          kind: 'evidence' as const,
          label: `✓ 已齐：${el}`,
          alignment: 'consensus' as const,
          utteranceIds: [],
          children: [],
        })),
        ...latest.missing.map((el, i) => ({
          id: `guide-el-miss-${i + 1}`,
          kind: 'flip_condition' as const,
          label: `还差：${el}`,
          alignment: 'split' as const,
          utteranceIds: [],
          children: [],
        })),
      ],
    });
  }

  if (humanOpinions.length > 0) {
    dimensions.push({
      id: 'guide-humans',
      kind: 'dimension',
      label: '团队真人盲投',
      alignment: 'split',
      utteranceIds: [],
      children: humanOpinions.map((h, i) => ({
        id: `guide-h-${i + 1}`,
        kind: 'human_opinion',
        label: `${h.authorName}：${shortSnippet(h.claim, 52)}`,
        stance: h.stance === 'caution' ? 'conditional' : h.stance,
        alignment: 'split',
        utteranceIds: [],
        children: [],
      })),
    });
  }

  const root: DecisionMapNode = {
    id: 'problem',
    kind: 'problem',
    label: shortSnippet(latest?.restated ?? idea, 60),
    alignment: latest && latest.missing.length > 0 ? 'split' : 'consensus',
    utteranceIds: [],
    children: dimensions,
  };

  const map: DecisionMap = {
    root,
    summary: {
      consensusCount: latest?.filled.length ?? 0,
      splitCount: (latest?.blindSpots.length ?? 0) + (latest?.missing.length ?? 0),
      humanAiDivergentCount: 0,
      topDivergence: latest?.blindSpots[0]
        ? `优先关注盲点：${shortSnippet(latest.blindSpots[0], 54)}`
        : '正在梳理核心假设与决策要素',
    },
    mermaid: '',
  };
  map.mermaid = renderDecisionMapMermaid(map);
  return map;
}

// ---------- 零填表商业/决策体检画布（纯确定性归槽 + 状态灯 + 跨格冲突） ----------

export interface BuildCanvasInput {
  idea: string;
  utterances?: readonly SeatUtterance<SeatId>[];
  audience?: AudiencePanelSummary | null;
  humanOpinions?: readonly HumanOpinion[];
  guideTurns?: readonly GuideTurn[];
  seats?: readonly SeatSpec[];
  rebuttals?: readonly SeatRebuttalRecord<SeatId>[];
  locale?: Locale;
  edition?: Edition;
}

interface CellSpec {
  id: string;
  title: string;
  subtitle: string;
  seats: readonly string[];
  keywords: RegExp;
}

const BUSINESS_MODEL_9_CELLS: readonly CellSpec[] = [
  { id: 'value_prop', title: '价值主张', subtitle: '解决什么痛点与差异化', seats: ['ceo'], keywords: /(需求|痛点|价值|护城河|差异|复购|体验|产品)/ },
  { id: 'customer_segments', title: '客户细分', subtitle: '谁真正愿意买单', seats: ['ceo'], keywords: /(客户|人群|客群|写字楼|用户|家长|学生|企业|消费)/ },
  { id: 'channels', title: '触达渠道', subtitle: '怎么获客与交付触达', seats: ['ceo', 'cto'], keywords: /(渠道|配送|小程序|获客|代理|流量|转化|门店|触达)/ },
  { id: 'customer_rel', title: '客户关系', subtitle: '留存、复购与信任背书', seats: ['ceo', 'hrd'], keywords: /(复购|留存|口碑|售后|客服|续费|信任|体验)/ },
  { id: 'revenue_streams', title: '收入来源', subtitle: '定价、客单价与回款节奏', seats: ['cost_analyst', 'cpa'], keywords: /(定价|价格|收入|毛利|客单价|回款|账期|订阅|付费|利润)/ },
  { id: 'key_resources', title: '核心资源', subtitle: '人才、技术、资金与品牌', seats: ['hrd', 'cto'], keywords: /(团队|人手|技术|资金|预算|设备|配方|品牌|产能)/ },
  { id: 'key_activities', title: '关键业务', subtitle: '核心履约与运营闭环', seats: ['hrd', 'cto'], keywords: /(交付|排班|运营|研发|生产|履约|分装|课程|服务)/ },
  { id: 'key_partners', title: '关键合作', subtitle: '供应商、合伙人与生态', seats: ['legal_ip', 'intl_trade_legal'], keywords: /(合作|供应|合伙|授权|渠道商|外包|跨境|协议)/ },
  { id: 'cost_structure', title: '成本结构', subtitle: '固定成本、现金流与合规成本', seats: ['cost_analyst', 'cpa', 'industry_compliance'], keywords: /(成本|现金|止损|税务|发票|合规|许可|工资|底薪|租金)/ },
];

const DECISION_6_CELLS: readonly CellSpec[] = [
  { id: 'goal', title: '核心目标', subtitle: '这件事真正想达成的长期结果', seats: ['ceo', 'steward'], keywords: /(目标|长期|战略|价值|增长|壁垒|绑定|控股权|发展|定位)/ },
  { id: 'stakeholders', title: '利益相关方', subtitle: '各方诉求、筹码与心理预期', seats: ['hrd', 'guest:tech-partner-rep', 'guest:investor-view'], keywords: /(合伙人|团队|客户|股东|创始人|员工|家长|技术|对手|相关方)/ },
  { id: 'options_leverage', title: '方案与筹码', subtitle: '结构设计、激励条款与备选路径', seats: ['ceo', 'hrd'], keywords: /(方案|股份|股权|分红|底薪|绩效|课时费|分离|期权|定价|套餐|选择|薪酬)/ },
  { id: 'risks_redlines', title: '风险与红线', subtitle: '法律、财税、合规与翻车隐患', seats: ['cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'], keywords: /(风险|红线|法务|税务|合规|回购|成熟期|章程|知识产权|冲突|违约|否决|漏洞|隐患)/ },
  { id: 'resources_cost', title: '资源与成本', subtitle: '现金消耗、人力带宽与机会成本', seats: ['cost_analyst', 'cpa'], keywords: /(现金|成本|预算|底薪|利润|毛利|人手|带宽|投入|亏损|资金)/ },
  { id: 'validation_exit', title: '验证与退出', subtitle: '低成本试跑、里程碑与止损回购', seats: ['cto', 'cost_analyst', 'legal_ip'], keywords: /(试跑|验证|试点|止损|退出|回购|里程碑|复盘|改判|条件|测试|观察)/ },
];

function shortLine(s: string, max = 72): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

interface CanvasCandidate {
  /** 用于全局去重的语义原文 */
  rawText: string;
  /** 参与关键词打分的语义文本 */
  matchText: string;
  /** 展示在画布格子里的精炼条目 */
  display: string;
  /** 候选来源优先级（高优先级优先占位） */
  priority: number;
  /** 是否仅属于缺失要素（仅命中缺失要素的格子必须保持 blindspot） */
  isMissingOnly: boolean;
  /** 状态灯信号 */
  signal?: 'green' | 'yellow' | 'red';
  /** 关联席位（用于主责席位加分） */
  seatId?: SeatId;
  /** 可溯源的发言 ID */
  utteranceId?: string;
  /** 首选格子提示（仅作轻量偏好，不强制广播） */
  preferredCellId?: string;
}

const MAX_POINTS_PER_CELL = 2;

function normalizeCanvasDedupKey(raw: string): string {
  return raw
    .replace(/^[^：:]{1,18}[：:]/, '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim();
}

function scoreCellForCandidate(spec: CellSpec, cand: CanvasCandidate): number {
  const re = new RegExp(spec.keywords.source, 'gi');
  const matches = cand.matchText.match(re);
  let score = 0;
  if (matches && matches.length > 0) {
    const uniqueHits = new Set(matches.map((m) => m.toLowerCase())).size;
    score += uniqueHits * 2 + Math.min(2, (matches.length - uniqueHits) * 0.5);
  }
  if (cand.seatId && spec.seats.includes(cand.seatId)) {
    // 席位主责加分：首位主责 +3，次要关联 +2
    score += spec.seats[0] === cand.seatId ? 3 : 2;
  }
  if (cand.preferredCellId && spec.id === cand.preferredCellId) {
    // 若首选格本身与该候选语义匹配（或为人群模拟等专属指标），给予轻量偏好
    score += cand.seatId === undefined && score === 0 ? 1.5 : 1;
  }
  return score;
}

export function buildCanvasDiagnosis(input: BuildCanvasInput): CanvasDiagnosis {
  const locale = input.locale ?? 'zh-CN';
  const edition = input.edition ?? 'executive';
  const guideTurns = input.guideTurns ?? [];
  const kind: InquiryKind = guideTurns.at(-1)?.kind ?? classifyInquiryTopic(input.idea).kind;
  const template: CanvasDiagnosis['template'] =
    kind === 'venture' || kind === 'pricing'
      ? 'business_model_9'
      : 'decision_6';
  const specs = template === 'business_model_9' ? BUSINESS_MODEL_9_CELLS : DECISION_6_CELLS;

  const utterances = input.utterances ?? [];
  const passed = utterances.filter((u) => u.gate.passed);
  const effectiveUtterances = passed.length > 0 ? passed : utterances;
  const latestBySeat = new Map<SeatId, SeatUtterance<SeatId>>();
  for (const u of effectiveUtterances) latestBySeat.set(u.seat, u);

  const rebuttalBySeat = new Map<SeatId, SeatRebuttalRecord<SeatId>>();
  for (const r of input.rebuttals ?? []) rebuttalBySeat.set(r.seatId, r);

  const humanOpinions = input.humanOpinions ?? [];
  const candidates: CanvasCandidate[] = [];

  // 1) 顾问团发言（最高优先级，按语义与主责仅归入最匹配的 1 格）
  for (const u of latestBySeat.values()) {
    const reb = rebuttalBySeat.get(u.seat);
    const claim = reb ? reb.claim : u.claim;
    const stance = reb ? reb.finalStance : u.stance;
    const hasVeto = reb ? reb.finalVeto : Boolean(u.veto);
    const label = seatDisplayName(u.seat, locale, edition, input.seats);
    const signal: 'green' | 'yellow' | 'red' = hasVeto || stance === 'oppose'
      ? 'red'
      : stance === 'conditional'
        ? 'yellow'
        : 'green';
    candidates.push({
      rawText: claim,
      matchText: `${claim} ${u.evidence.join(' ')} ${u.flipCondition}`,
      display: `${label}：${shortLine(claim, 64)}`,
      priority: 100,
      isMissingOnly: false,
      signal,
      seatId: u.seat,
      utteranceId: u.id,
    });
  }

  // 2) 目标人群模拟（单条归入最匹配的 1 个客群/相关方格子，绝不跨格复制）
  if (input.audience && input.audience.sampleSize > 0) {
    const low = Math.round(input.audience.willingness.lower * 100);
    const high = Math.round(input.audience.willingness.upper * 100);
    const display = `模拟人群（N=${input.audience.sampleSize}）：折算购买意愿 ${low}%–${high}%`;
    const signal: 'green' | 'yellow' | 'red' = input.audience.willingness.upper < 0.15
      ? 'red'
      : input.audience.willingness.upper < 0.35
        ? 'yellow'
        : 'green';
    candidates.push({
      rawText: display,
      matchText: `客户 人群 客群 意愿 ${input.audience.topTrustBlockers.join(' ')}`,
      display,
      priority: 90,
      isMissingOnly: false,
      signal,
      preferredCellId: template === 'business_model_9' ? 'customer_segments' : 'stakeholders',
    });
  }

  // 3) 团队真人盲投（每条仅归入最匹配的 1 格）
  for (const h of humanOpinions) {
    const signal: 'green' | 'yellow' | 'red' = h.stance === 'oppose'
      ? 'red'
      : h.stance === 'conditional' || h.stance === 'caution'
        ? 'yellow'
        : 'green';
    candidates.push({
      rawText: h.claim,
      matchText: `${h.claim} ${h.flipCondition ?? ''}`,
      display: `真人盲投·${h.authorName}：${shortLine(h.claim, 56)}`,
      priority: 85,
      isMissingOnly: false,
      signal,
      preferredCellId: template === 'business_model_9' ? 'customer_segments' : 'stakeholders',
    });
  }

  // 4) 开放追问内容（严禁把 preliminaryTake 广播复制到多格；仅使用 restated / blindSpots / assumptions / userInput / missing 并严格独占归槽）
  for (const g of guideTurns) {
    if (g.userInput && !isSkipOrIrrelevant(g.userInput) && !isStartNowCommand(g.userInput)) {
      candidates.push({
        rawText: g.userInput,
        matchText: g.userInput,
        display: `你的补充：${shortLine(g.userInput, 56)}`,
        priority: 75,
        isMissingOnly: false,
        signal: 'yellow',
      });
    }
  }
  const latestGuide = guideTurns.at(-1);
  if (latestGuide) {
    for (const bs of latestGuide.blindSpots) {
      if (!bs.trim() || bs.startsWith('离线示例')) continue;
      candidates.push({
        rawText: bs,
        matchText: bs,
        display: `盲点警示：${shortLine(bs, 64)}`,
        priority: 70,
        isMissingOnly: false,
        signal: 'yellow',
      });
    }
    for (const a of latestGuide.assumptions) {
      if (!a.trim() || a.startsWith('离线示例')) continue;
      candidates.push({
        rawText: a,
        matchText: a,
        display: `隐含前提：${shortLine(a, 64)}`,
        priority: 65,
        isMissingOnly: false,
        signal: 'yellow',
      });
    }
    const cleanRestated = latestGuide.restated.replace(/^你真正要决定的是[：:]\s*/, '').trim();
    if (cleanRestated && !cleanRestated.startsWith('离线示例')) {
      candidates.push({
        rawText: cleanRestated,
        matchText: cleanRestated,
        display: `核心议题：${shortLine(cleanRestated, 64)}`,
        priority: 60,
        isMissingOnly: false,
        signal: 'yellow',
        preferredCellId: template === 'business_model_9' ? 'value_prop' : 'goal',
      });
    }
    for (const m of latestGuide.missing) {
      if (!m.trim() || m.startsWith('离线示例')) continue;
      candidates.push({
        rawText: m,
        matchText: m,
        display: `待补要素：${shortLine(m, 56)}`,
        priority: 20,
        isMissingOnly: true,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);

  interface CellBucket {
    spec: CellSpec;
    concrete: CanvasCandidate[];
    missing: CanvasCandidate[];
    utteranceIds: string[];
  }

  const buckets: CellBucket[] = specs.map((spec) => ({
    spec,
    concrete: [],
    missing: [],
    utteranceIds: [],
  }));

  const usedRawKeys = new Set<string>();
  const usedDisplayTexts = new Set<string>();

  for (const cand of candidates) {
    const rawKey = normalizeCanvasDedupKey(cand.rawText);
    if (!rawKey || usedRawKeys.has(rawKey) || usedDisplayTexts.has(cand.display)) continue;

    // 计算与各格语义得分，严格只选得分最高的 1 个格子
    const ranked = buckets
      .map((bucket, idx) => ({
        bucket,
        idx,
        score: scoreCellForCandidate(bucket.spec, cand),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const aCount = a.bucket.concrete.length + a.bucket.missing.length;
        const bCount = b.bucket.concrete.length + b.bucket.missing.length;
        if (aCount !== bCount) return aCount - bCount;
        return a.idx - b.idx;
      });

    if (ranked.length === 0) continue;

    // 优先放入最匹配且尚未满 2 条的格；若首格已满，仅允许放入语义强匹配（score >= 2）的次优格，绝不硬塞
    const chosen = ranked.find((r, i) => {
      const targetList = cand.isMissingOnly ? r.bucket.missing : r.bucket.concrete;
      if (targetList.length >= MAX_POINTS_PER_CELL) return false;
      if (i === 0) return true;
      return r.score >= 2;
    });
    if (!chosen) continue;

    if (cand.isMissingOnly) {
      chosen.bucket.missing.push(cand);
    } else {
      chosen.bucket.concrete.push(cand);
    }
    if (cand.utteranceId && !chosen.bucket.utteranceIds.includes(cand.utteranceId)) {
      chosen.bucket.utteranceIds.push(cand.utteranceId);
    }
    usedRawKeys.add(rawKey);
    usedDisplayTexts.add(cand.display);
  }

  const cells: CanvasCell[] = buckets.map(({ spec, concrete, missing, utteranceIds }) => {
    // 凡没有匹配到具体内容（或仅命中 missing 缺失要素）的格子，必须诚实标为 blindspot
    if (concrete.length === 0) {
      const missingPoints = missing.slice(0, MAX_POINTS_PER_CELL).map((x) => x.display);
      const summary = missingPoints.length > 0
        ? `思考盲区（${spec.title}）：${missingPoints[0]}`
        : `思考盲区：目前对话尚未覆盖「${spec.title}」（${spec.subtitle}），建议补充事实或让专家团专门深挖。`;
      return {
        id: spec.id,
        title: spec.title,
        subtitle: spec.subtitle,
        status: 'blindspot' as CanvasCellStatus,
        summary,
        points: missingPoints,
        utteranceIds,
      };
    }

    const points = concrete.slice(0, MAX_POINTS_PER_CELL).map((x) => x.display);
    const hasRed = concrete.some((x) => x.signal === 'red');
    const hasYellow = concrete.some((x) => x.signal === 'yellow');
    const hasGreen = concrete.some((x) => x.signal === 'green');
    let status: CanvasCellStatus = 'yellow';
    if (hasRed) status = 'red';
    else if (hasYellow) status = 'yellow';
    else if (hasGreen) status = 'green';

    return {
      id: spec.id,
      title: spec.title,
      subtitle: spec.subtitle,
      status,
      summary: points[0],
      points,
      utteranceIds,
    };
  });

  const conflicts: CanvasConflict[] = [];
  const byId = new Map(cells.map((c) => [c.id, c]));

  const pushConflict = (fromId: string, toId: string, summary: string) => {
    const a = byId.get(fromId);
    const b = byId.get(toId);
    if (!a || !b) return;
    if ((a.status === 'green' && (b.status === 'red' || b.status === 'yellow'))
      || ((a.status === 'red' || a.status === 'yellow') && b.status === 'red')) {
      conflicts.push({ from: a.title, to: b.title, summary });
    }
  };

  if (template === 'business_model_9') {
    pushConflict('value_prop', 'cost_structure', '价值主张有吸引力，但成本结构/合规边界存在显著压力，需先算清盈亏与止损线。');
    pushConflict('revenue_streams', 'cost_structure', '收入预期与成本/现金流约束存在张力，需验证毛利能否覆盖固定开销。');
    pushConflict('customer_segments', 'channels', '目标客群明确，但触达渠道与交付履约尚有存疑环节。');
  } else {
    pushConflict('options_leverage', 'risks_redlines', '方案筹码设计与法律/财税/章程红线存在张力，落地前须先锁死条款边界。');
    pushConflict('goal', 'resources_cost', '核心长期目标明确，但当前资源与现金流约束存在承压风险。');
    pushConflict('options_leverage', 'validation_exit', '分配与激励方案已具雏形，但缺少阶段验证里程碑与退出回购机制。');
  }

  if (conflicts.length === 0) {
    const greenCell = cells.find((c) => c.status === 'green');
    const redCell = cells.find((c) => c.status === 'red');
    if (greenCell && redCell) {
      conflicts.push({
        from: greenCell.title,
        to: redCell.title,
        summary: `「${greenCell.title}」表现稳固，但「${redCell.title}」已亮红灯，推进前必须先化解该处矛盾。`,
      });
    }
  }

  const blindSpotCount = cells.filter((c) => c.status === 'blindspot').length;

  return {
    template,
    title: template === 'business_model_9' ? '商业模式 9 格体检画布' : '关键决策 6 维体检画布',
    topicType: kind,
    cells,
    conflicts,
    blindSpotCount,
  };
}
