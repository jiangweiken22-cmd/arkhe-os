import type {
  AudiencePanelSummary,
  CanvasCellStatus,
  CanvasDiagnosis,
  CashflowProjection,
  SeatId,
  SeatUtterance,
} from '@arkhe/shared-contracts';
import type { ProcessItem, Thread, VerdictItem } from './thread.js';
import type {
  ExtendedAudiencePanelSummary,
  ExtendedGuideTurn,
  ExtendedSessionSnapshot,
  GroundingBrief,
  GroundingEvidenceItem,
  MatchedFramework,
  ReferenceCase,
  RsiEvolutionItem,
  RsiHoldoutGate,
  RsiQualityMetric,
  RsiStatusResponse,
} from './m18Types.js';
import { computeCashflowSummary } from './cashflow.js';

export type BmcCellId =
  | 'segments'
  | 'value_pain'
  | 'channels'
  | 'retention'
  | 'revenue'
  | 'moat_resources'
  | 'activities'
  | 'partners'
  | 'cost_tax';

export type BmcConflictRuleId =
  | 'pricing_vs_willingness'
  | 'channel_tax_vs_ledger'
  | 'moat_vs_cac'
  | 'equity_mismatch'
  | 'capacity_vs_revenue'
  | 'general_tension';

export interface BmcCellSpec {
  id: BmcCellId;
  order: number;
  title: string;
  subtitle: string;
  disciplineTag: string;
  blindspotPrompt: string;
  defaultForkSuggestion: string;
  supplementPrompt: string;
  strongKeywords: readonly string[];
  keywords: readonly string[];
  preferredSeats: readonly string[];
}

export interface BmcCell {
  id: BmcCellId;
  order: number;
  title: string;
  subtitle: string;
  disciplineTag: string;
  status: CanvasCellStatus;
  summary: string;
  points: string[];
  utteranceIds: string[];
  blindspotPrompt: string;
  forkSuggestion: string;
  supplementPrompt: string;
  conflictIds: string[];
}

export interface BmcCrossCellConflict {
  id: string;
  ruleId: BmcConflictRuleId;
  fromCellId: BmcCellId;
  toCellId: BmcCellId;
  fromTitle: string;
  toTitle: string;
  severity: 'high' | 'medium';
  headline: string;
  summary: string;
  forkSuggestion: string;
  supplementPrompt: string;
}

export interface BmcNineGridDiagnosis {
  template: 'fusion_bmc_9';
  title: string;
  cells: BmcCell[];
  conflicts: BmcCrossCellConflict[];
  blindSpotCount: number;
  coveredCount: number;
}

export interface BmcBuildInput {
  idea?: string;
  snapshot?: ExtendedSessionSnapshot | null;
  thread?: Thread | null;
  audience?: AudiencePanelSummary | ExtendedAudiencePanelSummary | null;
  cashflow?: CashflowProjection | null;
}

export interface SessionKnowledgeBundle {
  frameworks: MatchedFramework[];
  cases: ReferenceCase[];
  evidence: GroundingEvidenceItem[];
  summary?: string;
  hasLiveWeb: boolean;
  isFallback: boolean;
  updatedAt?: number;
}

export const BMC_CELL_SPECS: readonly BmcCellSpec[] = [
  {
    id: 'segments',
    order: 1,
    title: '① 目标客群',
    subtitle: '卖给谁 · 细分人群',
    disciplineTag: '客户细分',
    blindspotPrompt: '最先掏真钱的那 20 个种子客户到底是谁？他们平时在哪出现、年预算有多少？',
    defaultForkSuggestion: '假设先聚焦支付意愿最强的单一细分客群，砍掉泛人群试错范围',
    supplementPrompt: '补充目标客群：我们最先服务的具体人群、决策人与预算范围是 ',
    strongKeywords: ['目标客群', '客户群', '细分人群', '种子用户', '目标用户', '家长', '白领', '中小学生', '企业主', 'B2B', 'B2C', '付费人群', '客群'],
    keywords: ['人群', '客户', '学员', '学生', '用户', '受众', '买单', '写字楼', '社区', '中学', '消费者', '群体'],
    preferredSeats: ['ceo'],
  },
  {
    id: 'value_pain',
    order: 2,
    title: '② 真痛点与替代品',
    subtitle: '解决什么刚需 / 现在用户怎么凑合',
    disciplineTag: '价值主张',
    blindspotPrompt: '如果今天没有你的产品，用户现在怎么凑合解决？凭什么愿意花钱换掉现有替代品？',
    defaultForkSuggestion: '假设只打一个用户当下愿意付费换掉替代品的刚需场景，砍掉锦上添花功能',
    supplementPrompt: '补充真痛点与替代品：用户现在主要靠什么凑合，我们的核心差异点是 ',
    strongKeywords: ['痛点', '替代品', '刚需', '价值主张', '核心卖点', '差异化', '为什么买', '凑合', '需求', '场景'],
    keywords: ['解决', '体验', '效果', '功能', '价值', '优势', '方案', '产品', '服务', '午休', '夜读', '自习'],
    preferredSeats: ['ceo'],
  },
  {
    id: 'channels',
    order: 3,
    title: '③ 获客与触达渠道',
    subtitle: '怎么低成本找到他们',
    disciplineTag: '渠道通路',
    blindspotPrompt: '不靠熟人捧场，前 100 个陌生付费客户打算通过哪条低成本渠道稳定拿到？',
    defaultForkSuggestion: '假设放弃高价公域投流，改用低成本本地转介绍或渠道合作验证前 50 单',
    supplementPrompt: '补充获客渠道：我们打算通过哪些渠道触达首批付费客户，预计获客成本是 ',
    strongKeywords: ['获客', '渠道', '触达', '招生', '引流', '投流', '买量', '地推', '转介绍', '公域', '私域', 'CAC', '流量'],
    keywords: ['推广', '营销', '广告', '获客费', '曝光', '拉新', '裂变', '投放', '门店', '选址', '线上', '线下'],
    preferredSeats: ['ceo'],
  },
  {
    id: 'retention',
    order: 4,
    title: '④ 留存与复购关系',
    subtitle: '怎么留住并持续复购',
    disciplineTag: '客户关系',
    blindspotPrompt: '客户买完第一次之后，为什么还会续费或推荐朋友？如果不续费，前期获客费赚得回来吗？',
    defaultForkSuggestion: '假设先设计清晰的续费与老带新机制，把二次复购率验证到 40% 以上再扩张',
    supplementPrompt: '补充留存与复购：客户首购后如何产生续费、复购或转介绍 ',
    strongKeywords: ['留存', '复购', '续费', 'LTV', '粘性', '口碑', '信任', '老带新', '社群', '会员', '俱乐部'],
    keywords: ['长期', '回购率', '续班', '回头客', '关系', '满意度', '流失', '活跃', '陪伴'],
    preferredSeats: ['ceo'],
  },
  {
    id: 'revenue',
    order: 5,
    title: '⑤ 收费模式与定价',
    subtitle: '怎么收钱 · 客单价与频次',
    disciplineTag: '收入来源',
    blindspotPrompt: '打算按次、按月还是按年收费？这个客单价客户真会痛快掏钱，还是会嫌贵扭头就走？',
    defaultForkSuggestion: '假设改为低门槛体验价加阶梯年卡，先验证 48 小时预付款转化率',
    supplementPrompt: '补充收费与定价：我们的收费方式、客单价、预收款节奏与预期营收是 ',
    strongKeywords: ['定价', '收费', '客单价', '月卡', '年卡', '订阅', '学费', '报名费', '营收', '变现', '预付款', '售价', '套餐', '毛利率'],
    keywords: ['价格', '收入', '回款', '单价', '付费', '元/月', '元/次', '付费包', '赞助', '流水', '买单'],
    preferredSeats: ['cost_analyst', 'ceo'],
  },
  {
    id: 'moat_resources',
    order: 6,
    title: '⑥ 核心能力与壁垒',
    subtitle: '凭什么是你 · 护城河与团队股权',
    disciplineTag: '核心资源与治理',
    blindspotPrompt: '如果隔壁同行照抄你的模式并降价 30%，你凭什么活下来？核心团队的股权与退出规则锁死了吗？',
    defaultForkSuggestion: '假设将核心股权绑定 4 年成熟期与离职回购条款，并明确不可替代的壁垒资产',
    supplementPrompt: '补充核心壁垒与团队股权：我们的核心竞争力、知识产权与团队激励安排是 ',
    strongKeywords: ['壁垒', '护城河', '股权', '股份', '分红权', '成熟期', '期权', '激励', '底薪', '知识产权', '职务作品', '章程', '控制权', '核心竞争力'],
    keywords: ['技术', '团队', '人才', '研发', '稀缺', '不可替代', '优势', '专利', '品牌', '代码', '版权', '留住'],
    preferredSeats: ['legal_ip', 'hrd', 'cto'],
  },
  {
    id: 'activities',
    order: 7,
    title: '⑦ 关键动作与交付',
    subtitle: '每天必须跑通的核心环节',
    disciplineTag: '关键业务',
    blindspotPrompt: '去掉创始人亲自救火，这套服务每天怎么标准化交付？单量翻 3 倍时哪个环节会最先卡死？',
    defaultForkSuggestion: '假设把核心交付流程拆成可复制的标准件与 3 个月试跑里程碑，去掉对个人手工作业的依赖',
    supplementPrompt: '补充关键动作与交付：日常必须跑通的核心流程、交付方式与产能边界是 ',
    strongKeywords: ['交付', '履约', '课程运营', '带课', '课时', '排期', '试跑', '里程碑', '运维', '保洁', '门禁', '消防', '标准', '产能'],
    keywords: ['运营', '执行', '流程', '落地', '研发', '上课', '黑客松', '值守', '监控', '合规', '备案', '日常'],
    preferredSeats: ['hrd', 'cto', 'industry_compliance'],
  },
  {
    id: 'partners',
    order: 8,
    title: '⑧ 关键外部伙伴',
    subtitle: '供应链 / 渠道 / 合伙协作',
    disciplineTag: '重要伙伴',
    blindspotPrompt: '除了自己干，哪些外部伙伴（供应商、场地物业、渠道代理或技术合伙人）缺一不可？分账怎么谈妥？',
    defaultForkSuggestion: '假设先签清晰的阶段性合作与分账边界协议，避免对单一外部伙伴形成锁死依赖',
    supplementPrompt: '补充外部伙伴：关键供应链、场地物业、渠道代理或合伙人的分工与分成方式是 ',
    strongKeywords: ['合伙人', '供应商', '供应链', '物业', '外包', '兼职', '代理', '渠道商', '分销', '合作方', '联名', '场地方', '返佣'],
    keywords: ['合作', '伙伴', '外部', '协作者', '讲师', '顾问', '第三方', '股东', '联动', '签约'],
    preferredSeats: ['hrd', 'legal_ip', 'intl_trade_legal'],
  },
  {
    id: 'cost_tax',
    order: 9,
    title: '⑨ 成本底线与税后账本',
    subtitle: '固定投入 / 变动成本 / 税票与现金流',
    disciplineTag: '成本与税后账本',
    blindspotPrompt: '算过扣掉增值税票、渠道抽成和退换货后的真实到手净利吗？最坏情况下账上现金能撑几个月？',
    defaultForkSuggestion: '假设把前期固定投入压降 35%、锁死税后可分配利润口径并设 6 个月现金安全垫',
    supplementPrompt: '补充成本与税后账本：前期投入、月固定成本、税票进项与最坏止损底线是 ',
    strongKeywords: ['成本', '现金流', '税后', '税负', '专票', '进项', '增值税', '个税', '止损', '回本', '利润', '利润分成', '人力成本', '租金', '装修', '毛利', '抽成', '备用金', '亏损'],
    keywords: ['预算', '资金', '投入', '开支', '支出', '发薪', '社保', '账期', '垫资', '税务', '财务', '盈亏', '烧钱', '净利'],
    preferredSeats: ['cpa', 'cost_analyst'],
  },
];

export const BMC_CELL_STATUS_LABELS: Record<CanvasCellStatus, string> = {
  green: '稳固',
  yellow: '存疑',
  red: '红线',
  blindspot: '思考盲区',
};

interface CandidateItem {
  rawText: string;
  matchText: string;
  display: string;
  priority: number;
  signal: 'green' | 'yellow' | 'red';
  isMissingOnly: boolean;
  seat?: string;
  utteranceId?: string;
  preferredCellId?: BmcCellId;
}

const MAX_POINTS_PER_CELL = 3;

function shortText(text: string, max = 66): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const chars = [...clean];
  return chars.length <= max ? clean : `${chars.slice(0, max - 1).join('')}…`;
}

export function normalizeBmcDedupKey(text: string): string {
  return text
    .replace(/^(?:待补要素|前提缺口|核心顾虑|盲点|风险|建议|总管|模拟客户|账本实测|用户补充|原话要点|补充事实|中途补充|红线叫停|主要顾虑|用户现有替代品)[：:\s]+/u, '')
    .replace(/[，。！？、；：“”‘’"'()（）【】[\]\s·—–\-:：,.!?;]+/g, '')
    .toLowerCase()
    .trim();
}

function bigrams(str: string): Set<string> {
  const set = new Set<string>();
  const chars = [...str];
  if (chars.length <= 2) {
    if (str) set.add(str);
    return set;
  }
  for (let i = 0; i < chars.length - 1; i++) {
    set.add(chars[i] + chars[i + 1]);
  }
  return set;
}

function isNearDuplicate(key: string, existingKeys: readonly string[]): boolean {
  if (!key) return true;
  for (const prev of existingKeys) {
    if (prev === key) return true;
    const minLen = Math.min(key.length, prev.length);
    if (minLen >= 10 && (key.includes(prev) || prev.includes(key))) return true;
    if (minLen >= 12) {
      const a = bigrams(key);
      const b = bigrams(prev);
      let inter = 0;
      for (const g of a) if (b.has(g)) inter++;
      const union = a.size + b.size - inter;
      if (union > 0 && inter / union >= 0.72) return true;
    }
  }
  return false;
}

function isOfflinePlaceholder(text: string): boolean {
  const clean = text.trim();
  return !clean || clean.startsWith('离线示例，非 AI 分析') || clean.startsWith('思考盲区：目前对话尚未覆盖');
}

function splitMeaningfulClauses(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean
    .split(/[。！？!?；;\n]+/u)
    .map((s) => s.trim())
    .filter((s) => [...s].length >= 6);
  return parts.length > 0 ? parts : [clean];
}

function scoreCandidateForSpec(spec: BmcCellSpec, cand: CandidateItem): number {
  let score = 0;
  const hay = cand.matchText;
  for (const kw of spec.strongKeywords) {
    if (hay.includes(kw)) score += 3;
  }
  for (const kw of spec.keywords) {
    if (hay.includes(kw)) score += 1;
  }
  if (cand.preferredCellId === spec.id) score += 2.5;
  if (cand.seat && spec.preferredSeats.includes(cand.seat)) score += 1.5;
  return score;
}

function collectUtterances(thread?: Thread | null): SeatUtterance<SeatId>[] {
  if (!thread) return [];
  const proc = thread.items.find((it): it is ProcessItem => it.kind === 'process');
  if (!proc) return [];
  const bySeat = new Map<string, SeatUtterance<SeatId>>();
  for (const entry of proc.entries) {
    if (entry.type === 'seat' && entry.utterance) {
      bySeat.set(entry.utterance.seat, entry.utterance);
    }
  }
  return [...bySeat.values()];
}

const PRICE_CONTEXT_RE = /(?:定价|客单价|售价|月卡|年卡|套餐|收费|订阅|报名费|学费|每期|每单|单价|卖价|付费包)/;
const NON_PRICE_AMOUNT_RE = /(?:预算|投入|启动|资金|房租|租金|装修|底薪|年薪|月薪|营收|止损|流水|融资|估值|亏损|成本|开支|支出|注册资本|积蓄|押金|备用金)/;

export function extractPricesCny(text: string): number[] {
  const out: number[] = [];
  const rx = /(\d+(?:\.\d+)?)\s*(?:元|块|rmb|cny)(\/(?:月|年|次|人|期|套|杯))?/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 0 || val >= 10_000_000) continue;
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    const after = text.slice(m.index + m[0].length, Math.min(text.length, m.index + m[0].length + 10));
    const hasUnitSuffix = Boolean(m[2]);
    // 紧邻预算/启动资金/房租/底薪/年薪/营收/止损等非定价金额，严格排除
    if (NON_PRICE_AMOUNT_RE.test(before) && !PRICE_CONTEXT_RE.test(before.slice(-6))) continue;
    if (!hasUnitSuffix && !PRICE_CONTEXT_RE.test(before) && !PRICE_CONTEXT_RE.test(after)) continue;
    out.push(val);
  }
  return out;
}

function mapLegacyCellId(rawId: string, rawTitle: string): BmcCellId | undefined {
  const s = `${rawId} ${rawTitle}`;
  if (/segment|客群|人群|受众|客户细分/.test(s)) return 'segments';
  if (/value|痛点|替代|价值|目标/.test(s)) return 'value_pain';
  if (/channel|获客|渠道|触达/.test(s)) return 'channels';
  if (/retention|relation|留存|复购|关系/.test(s)) return 'retention';
  if (/revenue|收费|定价|收入/.test(s)) return 'revenue';
  if (/moat|resource|options|壁垒|股权|激励|核心资源|筹码/.test(s)) return 'moat_resources';
  if (/activit|交付|关键动作|关键业务|执行/.test(s)) return 'activities';
  if (/partner|伙伴|合作|外包|供应/.test(s)) return 'partners';
  if (/cost|tax|risk|成本|税|现金|红线|验证/.test(s)) return 'cost_tax';
  return undefined;
}

/**
 * 构建白话融合版商业模式九宫格（9-Grid Fusion BMC）：
 * - 严格 9 格固定结构，白话主标题 + 经管学科轻副标；
 * - 全局严格去重 + 单格独占归槽，任意两格绝不出现重复或近似重复文案；
 * - 未被实质信息覆盖（或仅命中 missing / premiseGaps）的格子诚实标为 blindspot（思考盲区），并附白话追问。
 */
export function buildBmcNineGrid(input: BmcBuildInput): BmcNineGridDiagnosis {
  const snap = input.snapshot ?? null;
  const thread = input.thread ?? null;
  const verdictItem = thread?.items.find((it): it is VerdictItem => it.kind === 'verdict') ?? null;
  const audience = input.audience ?? thread?.audience ?? verdictItem?.order.audience ?? null;
  const cashflow = input.cashflow ?? verdictItem?.order.cashflow ?? null;
  const utterances = collectUtterances(thread);
  const guideTurns = (snap?.guide ?? []) as readonly ExtendedGuideTurn[];
  const latestGuide = guideTurns.at(-1) ?? null;
  const idea = (input.idea ?? snap?.idea ?? '').trim();

  const candidates: CandidateItem[] = [];

  // 1. 顾问席位正式发言（优先级最高，带溯源 utteranceId）
  for (const u of utterances) {
    if (!u.claim.trim()) continue;
    const signal: 'green' | 'yellow' | 'red' = u.veto
      ? 'red'
      : u.stance === 'oppose'
        ? 'red'
        : u.stance === 'conditional'
          ? 'yellow'
          : 'green';
    candidates.push({
      rawText: u.claim,
      matchText: `${u.claim} ${u.evidence.join(' ')}`,
      display: shortText(u.claim, 64),
      priority: u.veto ? 110 : u.stance === 'oppose' ? 98 : 90,
      signal,
      isMissingOnly: false,
      seat: u.seat,
      utteranceId: u.id,
    });
    if (u.veto?.reason?.trim()) {
      candidates.push({
        rawText: u.veto.reason,
        matchText: u.veto.reason,
        display: `红线叫停：${shortText(u.veto.reason, 58)}`,
        priority: 115,
        signal: 'red',
        isMissingOnly: false,
        seat: u.seat,
        utteranceId: u.id,
      });
    }
    if (u.evidence[0] && !isOfflinePlaceholder(u.evidence[0])) {
      candidates.push({
        rawText: u.evidence[0],
        matchText: u.evidence[0],
        display: shortText(u.evidence[0], 62),
        priority: 72,
        signal: u.stance === 'oppose' ? 'yellow' : 'green',
        isMissingOnly: false,
        seat: u.seat,
        utteranceId: u.id,
      });
    }
  }

  // 2. 合成人群反馈（定向归入 ① 客群 / ② 替代品 / ⑤ 定价）
  if (audience) {
    const lowPct = Math.round(audience.willingness.lower * 100);
    const highPct = Math.round(audience.willingness.upper * 100);
    const segSummary = `模拟人群（n=${audience.sampleSize}）折算购买意愿 ${lowPct}%–${highPct}%`;
    candidates.push({
      rawText: segSummary,
      matchText: `目标客群 购买意愿 ${segSummary}`,
      display: segSummary,
      priority: 94,
      signal: highPct < 20 ? 'red' : highPct < 38 ? 'yellow' : 'green',
      isMissingOnly: false,
      preferredCellId: 'segments',
    });
    if (audience.topAlternatives.length > 0) {
      const altText = `用户现有替代品：${audience.topAlternatives.slice(0, 3).join('、')}`;
      candidates.push({
        rawText: altText,
        matchText: `替代品 痛点 ${altText}`,
        display: shortText(altText, 64),
        priority: 86,
        signal: 'yellow',
        isMissingOnly: false,
        preferredCellId: 'value_pain',
      });
    }
    if (audience.priceRange) {
      const pr = audience.priceRange;
      const prText = `客户划算价格带 ¥${Math.round(pr.pmc)}–¥${Math.round(pr.pme)}（最优点约 ¥${Math.round(pr.opp)}）`;
      candidates.push({
        rawText: prText,
        matchText: `定价 价格 收费 ${prText}`,
        display: prText,
        priority: 92,
        signal: 'green',
        isMissingOnly: false,
        preferredCellId: 'revenue',
      });
    }
    if (audience.topTrustBlockers.length > 0) {
      const blocker = `主要顾虑：${audience.topTrustBlockers.slice(0, 2).join('；')}`;
      candidates.push({
        rawText: blocker,
        matchText: `信任 复购 痛点 ${blocker}`,
        display: shortText(blocker, 64),
        priority: 82,
        signal: 'yellow',
        isMissingOnly: false,
        preferredCellId: 'retention',
      });
    }
  }

  // 3. 税后现金流账本（定向归入 ⑨ 成本底线与税后账本）
  if (cashflow) {
    const cf = computeCashflowSummary(cashflow);
    const cfSummary = cf.pessimisticBreachMonth
      ? `12个月税后基准累计 ¥${Math.round(cf.baseTotal).toLocaleString('en-US')}，悲观第 ${cf.pessimisticBreachMonth} 月触及止损线`
      : `12个月税后基准累计 ¥${Math.round(cf.baseTotal).toLocaleString('en-US')}，最坏回撤 ¥${Math.round(cf.worstDrawdown).toLocaleString('en-US')}`;
    candidates.push({
      rawText: cfSummary,
      matchText: `成本 税后 现金流 止损 ${cfSummary}`,
      display: cfSummary,
      priority: 96,
      signal: cf.pessimisticBreachMonth !== null || cf.baseTotal < 0 ? 'red' : cf.worstDrawdown < 0 ? 'yellow' : 'green',
      isMissingOnly: false,
      preferredCellId: 'cost_tax',
    });
  } else if (snap && snap.stopLossCny > 0) {
    const slText = `已设定最高止损上限 ¥${Math.round(snap.stopLossCny).toLocaleString('en-US')}`;
    candidates.push({
      rawText: slText,
      matchText: `成本 止损 现金流 ${slText}`,
      display: slText,
      priority: 74,
      signal: 'green',
      isMissingOnly: false,
      preferredCellId: 'cost_tax',
    });
  }

  // 4. 开放式引导卡（restated / preliminaryTake / blindSpots / assumptions / filled / missing）
  for (const turn of guideTurns) {
    for (const spot of turn.blindSpots ?? []) {
      if (isOfflinePlaceholder(spot)) continue;
      for (const clause of splitMeaningfulClauses(spot).slice(0, 2)) {
        candidates.push({
          rawText: clause,
          matchText: clause,
          display: shortText(clause, 64),
          priority: 80,
          signal: 'red',
          isMissingOnly: false,
        });
      }
    }
    for (const assump of turn.assumptions ?? []) {
      if (isOfflinePlaceholder(assump)) continue;
      candidates.push({
        rawText: assump,
        matchText: assump,
        display: shortText(assump, 64),
        priority: 70,
        signal: 'yellow',
        isMissingOnly: false,
      });
    }
    if (turn.preliminaryTake && !isOfflinePlaceholder(turn.preliminaryTake)) {
      for (const clause of splitMeaningfulClauses(turn.preliminaryTake).slice(0, 3)) {
        candidates.push({
          rawText: clause,
          matchText: clause,
          display: shortText(clause, 64),
          priority: 66,
          signal: 'yellow',
          isMissingOnly: false,
        });
      }
    }
    if (turn.userInput && !isOfflinePlaceholder(turn.userInput) && !/无关|跳过|直接开始/.test(turn.userInput)) {
      candidates.push({
        rawText: turn.userInput,
        matchText: turn.userInput,
        display: `补充事实：${shortText(turn.userInput, 56)}`,
        priority: 68,
        signal: 'green',
        isMissingOnly: false,
      });
    }
  }

  // 5. 原始议题与立项回答、中途插话
  if (idea) {
    for (const clause of splitMeaningfulClauses(idea).slice(0, 4)) {
      candidates.push({
        rawText: clause,
        matchText: clause,
        display: shortText(clause, 62),
        priority: 58,
        signal: 'green',
        isMissingOnly: false,
      });
    }
  }
  for (const ans of snap?.answers ?? []) {
    if (!ans.trim()) continue;
    candidates.push({
      rawText: ans,
      matchText: ans,
      display: shortText(ans, 62),
      priority: 62,
      signal: 'green',
      isMissingOnly: false,
    });
  }
  for (const note of snap?.humanNotes ?? []) {
    if (!note.text.trim()) continue;
    candidates.push({
      rawText: note.text,
      matchText: note.text,
      display: `中途补充：${shortText(note.text, 56)}`,
      priority: 64,
      signal: 'yellow',
      isMissingOnly: false,
    });
  }

  // 6. 后端旧画布如有实质要点也一并纳入候选（严格去重、不重复显示）
  if (snap?.canvas?.cells) {
    for (const oldCell of snap.canvas.cells) {
      if (oldCell.status === 'blindspot') continue;
      const mapped = mapLegacyCellId(oldCell.id, oldCell.title);
      for (const pt of oldCell.points ?? []) {
        if (isOfflinePlaceholder(pt) || pt.startsWith('待补要素：')) continue;
        candidates.push({
          rawText: pt,
          matchText: `${oldCell.title} ${pt}`,
          display: shortText(pt, 62),
          priority: 52,
          signal: oldCell.status === 'red' ? 'red' : oldCell.status === 'green' ? 'green' : 'yellow',
          isMissingOnly: false,
          preferredCellId: mapped,
          utteranceId: oldCell.utteranceIds?.[0],
        });
      }
    }
  }

  // 7. 缺失要素与前提缺口（只作为盲区提示，不伪装成已覆盖实质内容）
  const missingList = [
    ...(latestGuide?.missing ?? []),
    ...(latestGuide?.premiseGaps ?? []),
    ...(snap?.premiseGaps ?? []),
    ...(verdictItem?.order.premiseGaps ?? []),
  ];
  for (const m of missingList) {
    if (isOfflinePlaceholder(m)) continue;
    candidates.push({
      rawText: m,
      matchText: m,
      display: `待补要素：${shortText(m, 54)}`,
      priority: 20,
      signal: 'yellow',
      isMissingOnly: true,
    });
  }

  // 按优先级从高到低独占分配至单格
  candidates.sort((a, b) => b.priority - a.priority);

  interface Bucket {
    spec: BmcCellSpec;
    concrete: CandidateItem[];
    missing: CandidateItem[];
    utteranceIds: string[];
  }

  const buckets: Bucket[] = BMC_CELL_SPECS.map((spec) => ({
    spec,
    concrete: [],
    missing: [],
    utteranceIds: [],
  }));

  const usedKeys: string[] = [];
  const usedDisplays = new Set<string>();

  for (const cand of candidates) {
    const dedupKey = normalizeBmcDedupKey(cand.rawText);
    if (!dedupKey || usedDisplays.has(cand.display) || isNearDuplicate(dedupKey, usedKeys)) {
      continue;
    }

    const ranked = buckets
      .map((bucket, idx) => ({
        bucket,
        idx,
        score: scoreCandidateForSpec(bucket.spec, cand),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const aCnt = a.bucket.concrete.length + a.bucket.missing.length;
        const bCnt = b.bucket.concrete.length + b.bucket.missing.length;
        if (aCnt !== bCnt) return aCnt - bCnt;
        return a.idx - b.idx;
      });

    if (ranked.length === 0) continue;

    // 严格独占：仅落入最匹配且未满的单个格子（绝不把同一条塞入两格）
    const chosen = ranked.find((item, rankIdx) => {
      const list = cand.isMissingOnly ? item.bucket.missing : item.bucket.concrete;
      if (list.length >= MAX_POINTS_PER_CELL) return false;
      if (rankIdx === 0) return true;
      return item.score >= 3;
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
    usedKeys.push(dedupKey);
    usedDisplays.add(cand.display);
  }

  const cells: BmcCell[] = buckets.map(({ spec, concrete, missing, utteranceIds }) => {
    if (concrete.length === 0) {
      const missingPts = missing.slice(0, 2).map((x) => x.display);
      const summary = missingPts.length > 0
        ? `尚未补齐：${missingPts[0].replace(/^待补要素：/, '')}。${spec.blindspotPrompt}`
        : spec.blindspotPrompt;
      return {
        id: spec.id,
        order: spec.order,
        title: spec.title,
        subtitle: spec.subtitle,
        disciplineTag: spec.disciplineTag,
        status: 'blindspot',
        summary,
        points: missingPts,
        utteranceIds,
        blindspotPrompt: spec.blindspotPrompt,
        forkSuggestion: spec.defaultForkSuggestion,
        supplementPrompt: spec.supplementPrompt,
        conflictIds: [],
      };
    }

    const points = concrete.slice(0, MAX_POINTS_PER_CELL).map((x) => x.display);
    const hasRed = concrete.some((x) => x.signal === 'red');
    const hasYellow = concrete.some((x) => x.signal === 'yellow');
    const status: CanvasCellStatus = hasRed ? 'red' : hasYellow ? 'yellow' : 'green';
    return {
      id: spec.id,
      order: spec.order,
      title: spec.title,
      subtitle: spec.subtitle,
      disciplineTag: spec.disciplineTag,
      status,
      summary: points[0],
      points,
      utteranceIds,
      blindspotPrompt: spec.blindspotPrompt,
      forkSuggestion: `假设针对「${spec.title}」做出关键调整：${spec.defaultForkSuggestion.replace(/^假设/, '')}`,
      supplementPrompt: spec.supplementPrompt,
      conflictIds: [],
    };
  });

  const conflicts = detectBmcCrossCellConflicts(snap, cells, {
    thread,
    audience,
    cashflow,
    utterances,
    idea,
  });

  // 回写联动冲突 ID 到对应的两个格子，供画布高亮边缘联动
  for (const conflict of conflicts) {
    const fromCell = cells.find((c) => c.id === conflict.fromCellId);
    const toCell = cells.find((c) => c.id === conflict.toCellId);
    if (fromCell && !fromCell.conflictIds.includes(conflict.id)) fromCell.conflictIds.push(conflict.id);
    if (toCell && !toCell.conflictIds.includes(conflict.id)) toCell.conflictIds.push(conflict.id);
  }

  const blindSpotCount = cells.filter((c) => c.status === 'blindspot').length;

  return {
    template: 'fusion_bmc_9',
    title: '商业模式融合九宫格体检',
    cells,
    conflicts,
    blindSpotCount,
    coveredCount: cells.length - blindSpotCount,
  };
}

export interface ConflictDetectContext {
  thread?: Thread | null;
  audience?: AudiencePanelSummary | ExtendedAudiencePanelSummary | null;
  cashflow?: CashflowProjection | null;
  utterances?: readonly SeatUtterance<SeatId>[];
  idea?: string;
}

/**
 * 跨格商业闭环与税后账本自动冲突检测：
 * 交叉核对九宫格各格、合成人群支付意愿、税后现金流账本与股权治理信号。
 */
export function detectBmcCrossCellConflicts(
  sessionSnapshot: ExtendedSessionSnapshot | null | undefined,
  cells: readonly BmcCell[],
  ctx: ConflictDetectContext = {},
): BmcCrossCellConflict[] {
  const byId = new Map<BmcCellId, BmcCell>(cells.map((c) => [c.id, c]));
  const verdictItem = ctx.thread?.items.find((it): it is VerdictItem => it.kind === 'verdict') ?? null;
  const audience = ctx.audience ?? ctx.thread?.audience ?? verdictItem?.order.audience ?? null;
  const cashflow = ctx.cashflow ?? verdictItem?.order.cashflow ?? null;
  const utterances = ctx.utterances ?? collectUtterances(ctx.thread);

  const corpusParts: string[] = [
    ctx.idea ?? sessionSnapshot?.idea ?? '',
    ...(sessionSnapshot?.answers ?? []),
    ...(sessionSnapshot?.humanNotes ?? []).map((n) => n.text),
    ...(sessionSnapshot?.guide ?? []).flatMap((g) => [
      g.restated,
      g.preliminaryTake ?? '',
      g.diagnosis,
      ...(g.blindSpots ?? []),
      ...(g.assumptions ?? []),
      ...(g.missing ?? []),
      g.userInput ?? '',
    ]),
    ...utterances.flatMap((u) => [u.claim, ...u.evidence, u.veto?.reason ?? '']),
    ...(audience?.topTrustBlockers ?? []),
    audience?.focusGroup?.topObjection ?? '',
  ];
  const fullText = corpusParts.filter(Boolean).join('\n');

  const conflicts: BmcCrossCellConflict[] = [];
  const seenRule = new Set<BmcConflictRuleId>();

  const pushConflict = (
    ruleId: BmcConflictRuleId,
    fromCellId: BmcCellId,
    toCellId: BmcCellId,
    severity: 'high' | 'medium',
    summary: string,
    forkSuggestion: string,
    supplementPrompt: string,
  ) => {
    if (seenRule.has(ruleId)) return;
    const from = byId.get(fromCellId);
    const to = byId.get(toCellId);
    if (!from || !to) return;
    seenRule.add(ruleId);
    conflicts.push({
      id: `bmc-conflict:${ruleId}`,
      ruleId,
      fromCellId,
      toCellId,
      fromTitle: from.title,
      toTitle: to.title,
      severity,
      headline: `${from.title} × ${to.title}`,
      summary,
      forkSuggestion,
      supplementPrompt,
    });
  };

  // 规则 1：⑤ 定价 vs ① 客群支付意愿冲突
  const proposedPrices = extractPricesCny(
    [ctx.idea ?? sessionSnapshot?.idea ?? '', ...(sessionSnapshot?.answers ?? [])].join(' '),
  );
  const maxProposedPrice = proposedPrices.length > 0 ? Math.max(...proposedPrices) : null;
  const priceExceedsAudience = Boolean(
    audience?.priceRange && maxProposedPrice !== null && maxProposedPrice > audience.priceRange.pme,
  );
  const lowWillingnessOrPricePushback = Boolean(
    (audience && audience.willingness.upper < 0.25)
    || /(太贵|价格偏高|价格太高|买不起|不值|客单价撑不起|预算不足|付费意愿低|价格敏感)/.test(fullText),
  );
  if (priceExceedsAudience && audience?.priceRange && maxProposedPrice !== null) {
    pushConflict(
      'pricing_vs_willingness',
      'revenue',
      'segments',
      'high',
      `拟定价格（¥${Math.round(maxProposedPrice)}）超出合成人群划算上限（¥${Math.round(audience.priceRange.pme)}），直接上架容易卡在首购转化。`,
      `假设将首购定价下调至 ¥${Math.round(audience.priceRange.opp)} 附近，或拆出低门槛体验档降低首单决策阻力`,
      '补充定价与客群预算：针对目标客群的实际支付意愿，我考虑把定价/套餐调整为 ',
    );
  } else if (lowWillingnessOrPricePushback && (byId.get('revenue')?.status !== 'blindspot' || proposedPrices.length > 0)) {
    pushConflict(
      'pricing_vs_willingness',
      'revenue',
      'segments',
      'medium',
      '当前客群反馈存在明显价格阻力或付费意愿偏低，定价梯度与客群预算承受力尚未对齐。',
      '假设重设价格锚点为“低门槛体验卡 + 进阶高毛利包”，先用 48 小时预付款实测真实转化',
      '补充定价与客群承受力：现有意向客户实际愿意掏多少钱、心理底价是 ',
    );
  }

  // 规则 2：③/⑧ 渠道返佣或采购缺专票 vs ⑨ 税后账本冲突（仅在真实负面风险信号或 CPA 反对/否决时触发，防正向合规表述假阳性）
  const cfSummary = cashflow ? computeCashflowSummary(cashflow) : null;
  const ledgerNegativeOrBreach = Boolean(
    cfSummary && (cfSummary.pessimisticBreachMonth !== null || cfSummary.baseTotal < 0),
  );
  const cpaRedFlag = utterances.some((u) => u.seat === 'cpa' && (u.stance === 'oppose' || Boolean(u.veto)));
  const taxOrRebateRiskSignal = /(缺专票|无专票|没专票|开不出.{0,6}专票|私户|走私账|无票返佣|不开票|利润分成.{0,14}(?:重复|抽水)|重复抽水|同一笔收入.{0,10}拿|税负倒挂)/.test(
    fullText,
  );
  if (ledgerNegativeOrBreach || taxOrRebateRiskSignal || cpaRedFlag) {
    const partnerFocused = /(合伙人|返佣|私户|外包|供应商|采购|兼职|课时费)/.test(fullText);
    const fromId: BmcCellId = partnerFocused ? 'partners' : 'channels';
    const detail = ledgerNegativeOrBreach && cfSummary?.pessimisticBreachMonth
      ? `税后账本在悲观情景第 ${cfSummary.pessimisticBreachMonth} 个月即触及止损线${taxOrRebateRiskSignal ? '，且存在返佣/税票或利润口径重叠风险' : ''}，极易把账面毛利吃穿。`
      : '存在渠道返佣、私户结算、缺增值税进项专票或利润/分红重复抽水风险，扣税后真实净利可能远低于账面预期。';
    pushConflict(
      'channel_tax_vs_ledger',
      fromId,
      'cost_tax',
      'high',
      detail,
      '假设全部渠道返佣与外采均纳入合规开票与税后可分配净利口径，并砍掉重复分成项与前期固定开销',
      '补充税票与账本口径：渠道返佣/采购是否能拿进项专票，税后真实净利率约 ',
    );
  }

  // 规则 3：⑥ 壁垒缺失 vs ③ 高获客成本冲突
  const moatCell = byId.get('moat_resources');
  const retentionCell = byId.get('retention');
  const moatOrRetentionWeak = Boolean(
    moatCell?.status === 'blindspot'
    || moatCell?.status === 'red'
    || retentionCell?.status === 'blindspot'
    || retentionCell?.status === 'red'
    || retentionCell?.status === 'yellow'
    || /(壁垒不足|容易被抄|难替代|无护城河|复购率低|留存差|续费与复购)/.test(fullText),
  );
  const highCacOrCapex = /(投流|买量|信息流|广告费|获客成本|CAC|获客费|烧钱|高价推广|重装修|重投入|前期投入\s*\d+|租金占比偏高|买流量)/.test(
    fullText,
  );
  if (moatOrRetentionWeak && highCacOrCapex) {
    pushConflict(
      'moat_vs_cac',
      'moat_resources',
      'channels',
      'high',
      '当前护城河或复购留存机制偏薄弱，却依赖付费投流或重前置投入拉新，极易陷入“买一单亏一单（LTV 盖不住 CAC）”陷阱。',
      '假设先砍掉重前置投放与轻资产验证自然口碑复购，等单客复购能盖住获客成本 3 倍后再放大投放',
      '补充壁垒与获客成本：单客获客成本大约多少，靠什么让老客持续复购 ',
    );
  }

  // 规则 4：⑥/⑧ 合伙股权与投入错配冲突（仅在负面治理风险信号或法务/人力反对否决时触发，防正向合规条款误报）
  const equitySignal = /(股份|股权|分红权|利润分成|期权池|合伙人|平分股份|同股不同权)/.test(fullText);
  const legalOrHrdRedFlag = utterances.some(
    (u) => (u.seat === 'legal_ip' || u.seat === 'hrd') && (u.stance === 'oppose' || Boolean(u.veto)),
  );
  const negativeGovernanceRisk = /(不设成熟期|无成熟期|未设成熟期|没设成熟期|直接平分|平分股份|口头约定|离开.{0,8}带走|兼职.{0,12}(?:实股|股份)|无回购|没签章程|未写进章程|偏高股份|四项叠加|三项都给)/.test(
    fullText,
  );
  if (equitySignal && (negativeGovernanceRisk || legalOrHrdRedFlag)) {
    pushConflict(
      'equity_mismatch',
      'moat_resources',
      'partners',
      'high',
      '合伙人投入程度（全职/兼职）、现金底薪与长期股权/分红权尚未切清，若缺少 4 年成熟期、章程落签与离职回购条款，后期极易散伙锁死。',
      '假设先设 3 个月试跑期，再按“高薪少股 / 低薪多股”两档自选，并把 4 年成熟期与离职回购写进公司章程',
      '补充合伙股权安排：各位合伙人是否全职投入、成熟期与离职回购条款打算怎么定 ',
    );
  }

  // 规则 5：⑦ 交付产能 vs ⑤ 营收目标冲突（去除特例词，仅基于通用人力交付与规模扩张张力判定）
  const manualDeliverySignal = /(课时费|带课|个人交付|手工|亲自|1对1|一对一|老师|兼职授课|创始人自己|人力交付|手工作业)/.test(
    fullText,
  );
  const scaleRevenueSignal = /(规模化|百万|千万|连锁|扩张|增长|年营收|多期|高营收|持续放大|卖课|批量|多店)/.test(
    fullText,
  );
  if (manualDeliverySignal && scaleRevenueSignal) {
    pushConflict(
      'capacity_vs_revenue',
      'activities',
      'revenue',
      'medium',
      '交付仍强依赖核心人员/讲师按课时手工投入，与规模化营收预期存在产能天花板冲突，人一忙起来交付质量和利润都会被拖垮。',
      '假设将标准化工具/助教体系与核心研发解耦，把人效上限提高 3 倍后再扩大招生/接单规模',
      '补充交付产能边界：不增加核心人手时，每月最多能稳定交付多少单/多少学员 ',
    );
  }

  // 兜底：若 5 类规则都未命中但画布里存在“红线格 + 稳固格”，提示一般性商业张力
  if (conflicts.length === 0) {
    const redCell = cells.find((c) => c.status === 'red');
    const greenCell = cells.find((c) => c.status === 'green');
    if (redCell && greenCell) {
      pushConflict(
        'general_tension',
        greenCell.id,
        redCell.id,
        'medium',
        `「${greenCell.title}」已具雏形，但「${redCell.title}」亮起红线风险，盲目推进会把前方优势拖进坑里。`,
        `假设先消除「${redCell.title}」暴露的核心红线，再按既定节奏推进`,
        `补充「${redCell.title}」的关键边界条件：`,
      );
    }
  }

  return conflicts;
}

const FALLBACK_FRAMEWORKS: Record<string, { frameworks: MatchedFramework[]; cases: ReferenceCase[] }> = {
  equity: {
    frameworks: [
      {
        id: 'fw-dynamic-equity',
        name: '动态股权与 4 年成熟期（Vesting + 1 年 Cliff）',
        domain: '公司治理',
        summary: '现金底薪与股权本质是风险交换；兼职不给核心实股，全职核心合伙人须分 4 年成熟并配套离职回购条款。',
        redline: '未满 1 年离职 0% 归属；同股不同权分红须写进公司章程，口头约定无效。',
        source: '经管基准语料库',
      },
      {
        id: 'fw-profit-waterfall',
        name: '税后可分配利润瀑布口径',
        domain: '财税治理',
        summary: '分红池与按股分红互斥，须在扣除创始团队市场价薪酬、税费与 15%–25% 运营备用金后再计提。',
        redline: '严禁把“营收提成 / 课时费 + 税前利润分成 + 按股分红”三层叠加重复抽水。',
        source: '经管基准语料库',
      },
    ],
    cases: [
      {
        id: 'case-equity-neg',
        title: '早期平均分股无成熟期导致“半年离职带走 30% 死股”',
        outcome: 'negative',
        lesson: '技术合伙人兼职半年退出却带走核心实股，导致后续融资尽调被投资人一票否决。',
        source: '经管基准语料库',
      },
      {
        id: 'case-equity-pos',
        title: '“3 个月试跑 + 高薪少股 / 低薪多股两档菜单”平滑落地',
        outcome: 'positive',
        lesson: '用试跑期里程碑奖金验证默契，再按个人风险偏好自选薪酬股权组合，显著降低前期现金流压力。',
        source: '经管基准语料库',
      },
    ],
  },
  pricing: {
    frameworks: [
      {
        id: 'fw-ltv-cac',
        name: '单位经济模型（LTV ÷ CAC ≥ 3）',
        domain: '商业定价',
        summary: '首购毛利与续费生命周期价值必须稳稳覆盖获客与交付成本，避免低价走量变成“卖一单亏一单”。',
        redline: 'LTV / CAC < 3 或回本周期超过 12 个月时，禁止盲目放大付费投放。',
        source: '经管基准语料库',
      },
      {
        id: 'fw-tiered-anchor',
        name: '三档阶梯定价与价值锚定',
        domain: '定价策略',
        summary: '用低门槛体验档降低决策阻力，用中档主力版跑量，用高毛利专属服务拉高客单价。',
        redline: '切忌只给单一高价无体验入口，或只卖赔本低价却没有向上转化路径。',
        source: '经管基准语料库',
      },
    ],
    cases: [
      {
        id: 'case-pricing-neg',
        title: 'SaaS 盲目低价 99 元走量被客服与算力成本反噬',
        outcome: 'negative',
        lesson: '低客单吸引大量高咨询低续费客户，算力与售后人力吃光毛利，3 个月被迫提价引发口碑反噬。',
        source: '经管基准语料库',
      },
      {
        id: 'case-pricing-pos',
        title: '“48 小时付费体验包 + 行业模板年费升级”验证真实支付意愿',
        outcome: 'positive',
        lesson: '先用小额付费筛掉伪需求，再按客户节约的人时定价，毛利率稳定在 65% 以上。',
        source: '经管基准语料库',
      },
    ],
  },
  venture: {
    frameworks: [
      {
        id: 'fw-unit-breakeven',
        name: '盈亏平衡与税后现金回本红线',
        domain: '创业财务',
        summary: '重前置投入项目须先算清满座率/翻台率底线、增值税进项链条与最坏情景下的现金安全垫。',
        redline: '线下轻资产项目静态回本超过 12 个月、或悲观现金流击穿止损线时必须先缩减前期固定投入。',
        source: '经管基准语料库',
      },
      {
        id: 'fw-pretotype',
        name: '48 小时最小可验证测试（Pretotyping）',
        domain: '精益创业',
        summary: '在签租约、做重装修或写大段代码前，先用预售链接、体验卡或意向定金测出陌生人真实买单率。',
        redline: '口头点赞不算需求，必须见到真实预付款或可核验的预约转化率。',
        source: '经管基准语料库',
      },
    ],
    cases: [
      {
        id: 'case-venture-neg',
        title: '社区自习室一次性重装修 20 万却忽略淡季空置率',
        outcome: 'negative',
        lesson: '只按考试季满座算账，开学淡季上座率跌破 35%，固定房租半年吃空现金流。',
        source: '经管基准语料库',
      },
      {
        id: 'case-venture-pos',
        title: '先借闲置场地跑 2 周预售月卡再定店面面积',
        outcome: 'positive',
        lesson: '花不到 5000 元测出写字楼午休与夜读真实复购，把重资产赌博变成低风险复制。',
        source: '经管基准语料库',
      },
    ],
  },
  default: {
    frameworks: [
      {
        id: 'fw-bmc-loop',
        name: '商业模式九宫格闭环与税后净利检验',
        domain: '商业战略',
        summary: '把“卖给谁、凭什么买、怎么获客、怎么留存、怎么赚钱、底线成本”拉到同一张账本上交叉排雷。',
        redline: '任何“前端有需求、后端算不平税后现金流”的方案，必须先补齐闭环再放大投入。',
        source: '经管基准语料库',
      },
    ],
    cases: [
      {
        id: 'case-default-pos',
        title: '先设止损上限与 30/90 天复盘门禁的小步试水法',
        outcome: 'positive',
        lesson: '把不可逆的大投入拆成可撤退的小实验，用真实成交数据而非主观拍脑袋决定加码。',
        source: '经管基准语料库',
      },
    ],
  },
};

function inferKnowledgeBucket(idea: string, kind?: string): keyof typeof FALLBACK_FRAMEWORKS {
  if (kind === 'equity' || /(股权|股份|合伙人|分红权|激励|期权|底薪)/.test(idea)) return 'equity';
  if (kind === 'pricing' || /(定价|客单价|收费|套餐|月卡|年费|订阅|SaaS)/.test(idea)) return 'pricing';
  if (kind === 'venture' || /(自习室|开店|创业|立项|新业务|投入\s*\d+|门店|黑客松|俱乐部)/.test(idea)) return 'venture';
  return 'default';
}

export function isLiveWebSource(sourceType?: string, url?: string): boolean {
  if (sourceType === 'live_web' || sourceType === 'web') return true;
  if (sourceType === 'benchmark_corpus' || sourceType === 'corpus') return false;
  return Boolean(url && /^https?:\/\//i.test(url));
}

export function extractGroundingItems(brief?: GroundingBrief | null): GroundingEvidenceItem[] {
  if (!brief) return [];
  const raw = brief.items ?? brief.evidence ?? brief.sources ?? [];
  const seen = new Set<string>();
  const out: GroundingEvidenceItem[] = [];
  for (const item of raw) {
    const key = `${item.title}|${item.url ?? ''}`;
    if (!item.title?.trim() || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * 汇总后端返回的经管框架、正反商业案例与外部补数证据；
 * 当后端尚未返回该增量字段时，自动以本地轻量的经管基准语料库做优雅兜底（明确标注来源，绝不伪造实时全网检索）。
 */
export function deriveSessionKnowledge(opts: {
  idea: string;
  snapshot?: ExtendedSessionSnapshot | null;
  turn?: ExtendedGuideTurn | null;
  localOverride?: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
}): SessionKnowledgeBundle {
  const snap = opts.snapshot ?? null;
  const turn = opts.turn ?? snap?.guide?.at(-1) ?? null;

  const rawFrameworks = [
    ...(opts.localOverride?.frameworks ?? []),
    ...(turn?.matchedFrameworks ?? []),
    ...(snap?.matchedFrameworks ?? []),
  ];
  const rawCases = [
    ...(opts.localOverride?.cases ?? []),
    ...(turn?.referenceCases ?? []),
    ...(snap?.referenceCases ?? []),
  ];
  const brief = opts.localOverride?.groundingBrief ?? turn?.groundingBrief ?? snap?.groundingBrief ?? null;
  const rawEvidence = extractGroundingItems(brief);

  // 去重
  const dedupBy = <T>(list: T[], keyFn: (x: T) => string): T[] => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const item of list) {
      const k = keyFn(item);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  };

  const serverFrameworks = dedupBy(rawFrameworks, (f) => f.name.trim());
  const serverCases = dedupBy(rawCases, (c) => c.title.trim());

  // 尊重服务端“宁缺毋滥”的空匹配结果：当服务端明确返回 matchedFrameworks/referenceCases 数组（即使为 []）时，不强塞默认兜底
  const serverProvidedKnowledge = Boolean(
    Array.isArray(opts.localOverride?.frameworks)
    || Array.isArray(opts.localOverride?.cases)
    || Array.isArray(snap?.matchedFrameworks)
    || Array.isArray(snap?.referenceCases)
    || Array.isArray(turn?.matchedFrameworks)
    || Array.isArray(turn?.referenceCases),
  );

  const bucketKey = inferKnowledgeBucket(opts.idea || snap?.idea || '', turn?.kind);
  const fallback = FALLBACK_FRAMEWORKS[bucketKey] ?? FALLBACK_FRAMEWORKS.default;

  const frameworks = serverProvidedKnowledge
    ? serverFrameworks
    : (serverFrameworks.length > 0 ? serverFrameworks : fallback.frameworks);
  const cases = serverProvidedKnowledge
    ? serverCases
    : (serverCases.length > 0 ? serverCases : fallback.cases);
  const evidence: GroundingEvidenceItem[] = rawEvidence.length > 0
    ? rawEvidence
    : serverProvidedKnowledge
      ? []
      : [
          {
            id: `corpus-${bucketKey}`,
            title: `${frameworks[0]?.name ?? '商业模式闭环基线'} · 定量红线核对`,
            snippet: frameworks[0]?.redline ?? frameworks[0]?.summary ?? '依据经管基准语料库自动匹配的定量校验口径。',
            source: '经管基准语料库',
            sourceType: 'benchmark_corpus',
            credibility: 'high',
          },
        ];

  const hasLiveWeb = evidence.some((e) => isLiveWebSource(e.sourceType, e.url));
  const isFallback = !serverProvidedKnowledge && serverFrameworks.length === 0 && serverCases.length === 0 && rawEvidence.length === 0;

  return {
    frameworks,
    cases,
    evidence,
    summary: brief?.summary,
    hasLiveWeb,
    isFallback,
    updatedAt: brief?.updatedAt,
  };
}

export interface NormalizedRsiStatus {
  source: 'server' | 'local';
  holdoutGate: RsiHoldoutGate;
  dimensions: RsiQualityMetric[];
  evolutions: RsiEvolutionItem[];
  version?: string;
  updatedAt?: number;
}

function metricStatus(score: number): 'good' | 'warn' | 'risk' {
  if (score >= 75) return 'good';
  if (score >= 50) return 'warn';
  return 'risk';
}

/**
 * 离线或后端 /api/rsi/status 404 时，基于当前会话真实指标计算 5 维质量体检与留出集门禁状态。
 */
export function computeLocalRsiStatus(opts: {
  snapshot?: ExtendedSessionSnapshot | null;
  thread?: Thread | null;
  bmc?: BmcNineGridDiagnosis | null;
  now?: number;
}): NormalizedRsiStatus {
  const snap = opts.snapshot ?? null;
  const thread = opts.thread ?? null;
  const bmc = opts.bmc ?? buildBmcNineGrid({ snapshot: snap, thread });
  const verdict = thread?.items.find((it): it is VerdictItem => it.kind === 'verdict') ?? null;
  const utterances = collectUtterances(thread);
  const guideTurns = snap?.guide ?? [];
  const latestGuide = guideTurns.at(-1) ?? null;

  // 1. 追问聚焦度
  let focusScore = 76;
  let focusDetail = '紧扣核心议题展开拆解';
  if (latestGuide) {
    const filledRatio = latestGuide.requiredElements.length > 0
      ? latestGuide.filled.length / latestGuide.requiredElements.length
      : 0.5;
    focusScore = Math.max(40, Math.min(96, Math.round(70 + filledRatio * 24 - latestGuide.skipStreak * 12)));
    focusDetail = latestGuide.skipStreak > 0
      ? `累计跳过 ${latestGuide.skipStreak} 题，已自动收口前提缺口`
      : `已聚焦 ${latestGuide.topicLabel}，补齐 ${latestGuide.filled.length} 项要素`;
  } else if (snap) {
    focusScore = Math.max(45, Math.min(96, Math.round(snap.grill.clarity * 100)));
    focusDetail = `前提清晰度 ${Math.round(snap.grill.clarity * 100)}%，已答 ${snap.answers.length} 题`;
  }

  // 2. 证据扎实度
  const withEvidence = utterances.filter((u) => u.evidence.length > 0).length;
  const groundingCount = extractGroundingItems(snap?.groundingBrief).length;
  const evidenceScore = utterances.length > 0
    ? Math.min(98, Math.round((withEvidence / utterances.length) * 80 + Math.min(18, groundingCount * 6 + (verdict?.order.cashflow ? 8 : 0) + (thread?.audience ? 8 : 0))))
    : Math.min(82, 52 + groundingCount * 10 + (guideTurns.length > 0 ? 12 : 0));
  const evidenceDetail = utterances.length > 0
    ? `${withEvidence}/${utterances.length} 位顾问附带可核查依据${groundingCount > 0 ? `，外部补数 ${groundingCount} 条` : ''}`
    : `已接入经管基准红线${groundingCount > 0 ? `与 ${groundingCount} 条外部证据` : ''}`;

  // 3. 九宫格覆盖度
  const coverageScore = Math.round((bmc.coveredCount / Math.max(1, bmc.cells.length)) * 100);
  const coverageDetail = `已覆盖 ${bmc.coveredCount}/${bmc.cells.length} 格，诚实标出 ${bmc.blindSpotCount} 处思考盲区`;

  // 4. 多席位观点张力
  const stances = new Set(utterances.map((u) => u.stance));
  const echoBlocks = verdict?.audit.echoBlocks ?? 0;
  const dissentCount = verdict?.dissents.length ?? 0;
  const tensionScore = utterances.length > 0
    ? Math.max(45, Math.min(96, 56 + stances.size * 12 + Math.min(12, dissentCount * 6) - echoBlocks * 8))
    : 64;
  const tensionDetail = utterances.length > 0
    ? `形成 ${stances.size} 种立场交锋、${dissentCount} 条不同意见，回音室重审 ${echoBlocks} 次`
    : '等待专家团开辩以检验多席位立场张力';

  // 5. 风险闭环度
  const flipsCount = verdict?.flips.length ?? 0;
  const hasStopLoss = (verdict?.stopLossCny ?? snap?.stopLossCny ?? 0) > 0;
  const hasOwner = Boolean(verdict?.owner || snap?.owner);
  const riskScore = Math.min(
    96,
    46
      + (bmc.conflicts.length > 0 ? 16 : 8)
      + Math.min(18, flipsCount * 5)
      + (hasStopLoss ? 8 : 0)
      + (hasOwner ? 8 : 0),
  );
  const riskDetail = `已识别 ${bmc.conflicts.length} 处跨格冲突与 ${flipsCount} 条反转条件${hasStopLoss ? '，已锁止损上限' : ''}`;

  const dimensions: RsiQualityMetric[] = [
    { id: 'focus', label: '追问聚焦度', score: focusScore, detail: focusDetail, status: metricStatus(focusScore) },
    { id: 'evidence', label: '证据扎实度', score: evidenceScore, detail: evidenceDetail, status: metricStatus(evidenceScore) },
    { id: 'bmc_coverage', label: '九宫格覆盖度', score: coverageScore, detail: coverageDetail, status: metricStatus(coverageScore) },
    { id: 'tension', label: '多席位观点张力', score: tensionScore, detail: tensionDetail, status: metricStatus(tensionScore) },
    { id: 'risk_closure', label: '风险闭环度', score: riskScore, detail: riskDetail, status: metricStatus(riskScore) },
  ];

  const avg = Math.round(dimensions.reduce((sum, d) => sum + d.score, 0) / dimensions.length);
  const passed = avg >= 60 && echoBlocks <= 2;

  const evolutions: RsiEvolutionItem[] = [
    {
      id: 'evo-bmc9-dedup',
      title: '九宫格独占归槽与盲区诚实标注规则',
      summary: '严格禁止跨格复读同一句话，未覆盖维度强制标为思考盲区并附带白话启发追问。',
      targetModule: '商业画布引擎',
      promoted: true,
    },
    {
      id: 'evo-cross-conflict',
      title: '跨格商业闭环与税后账本冲突排雷器',
      summary: `自动交叉核验定价/支付意愿、税票/账本、壁垒/获客、股权与交付产能 5 类高频踩坑（当前检出 ${bmc.conflicts.length} 处）。`,
      targetModule: '商业闭环门禁',
      promoted: true,
    },
    ...(verdict && (verdict.audit.rebuttalBlocks ?? 0) > 0
      ? [
          {
            id: 'evo-anti-sycophancy',
            title: '反滑跪证据锁生效记录',
            summary: `本次会话成功拦截 ${verdict.audit.rebuttalBlocks} 次无新证据改口，维护独立判断基线。`,
            targetModule: '反滑跪门禁',
            promoted: true,
          },
        ]
      : []),
  ];

  return {
    source: 'local',
    holdoutGate: {
      passed,
      passRatePct: avg,
      totalCases: 5,
      passedCases: dimensions.filter((d) => d.score >= 60).length,
      lastRunAt: opts.now ?? Date.now(),
      summary: passed
        ? '当前会话 5 维质量自检达标（本地实时核算基线）'
        : '部分维度覆盖不足，建议先补齐九宫格思考盲区再定稿',
    },
    dimensions,
    evolutions,
    updatedAt: opts.now ?? Date.now(),
  };
}

const MODULE_LABELS: Record<string, string> = {
  grill_tree: '追问引导树',
  persona_skill: '席位人设策略',
  quant_weights: '量化权重模型',
  orchestrator_route: '多席位编排路由',
  knowledge_base: '经管知识库',
  grounding: '全网补数检索',
};

/**
 * 将后端 /api/rsi/status 返回的任意可选结构规范化为中文展示结构（绝不露出英文内部枚举）。
 */
export function normalizeRsiStatus(
  raw: RsiStatusResponse | null | undefined,
  fallback: NormalizedRsiStatus,
): NormalizedRsiStatus {
  if (!raw) return fallback;
  const dims = Array.isArray(raw.dimensions) && raw.dimensions.length > 0
    ? raw.dimensions.map((d) => ({
        ...d,
        score: Math.max(0, Math.min(100, Math.round(d.score))),
        status: d.status ?? metricStatus(d.score),
      }))
    : raw.metrics && Object.keys(raw.metrics).length > 0
      ? fallback.dimensions.map((fd) => {
          const val = raw.metrics?.[fd.id];
          if (typeof val !== 'number' || !Number.isFinite(val)) return fd;
          const pct = val <= 1 ? Math.round(val * 100) : Math.round(val);
          return { ...fd, score: Math.max(0, Math.min(100, pct)), status: metricStatus(pct) };
        })
      : fallback.dimensions;

  const rawEvos = raw.recentPromotions ?? raw.evolutions ?? raw.history ?? [];
  const evolutions: RsiEvolutionItem[] = rawEvos.length > 0
    ? rawEvos.map((item, idx) => ({
        ...item,
        id: item.id ?? item.patchId ?? `srv-evo-${idx}`,
        title: item.title ?? item.patchId ?? `演进条目 ${idx + 1}`,
        targetModule: item.targetModule ? (MODULE_LABELS[item.targetModule] ?? item.targetModule) : undefined,
      }))
    : fallback.evolutions;

  return {
    source: raw.source ?? 'server',
    holdoutGate: raw.holdoutGate ?? fallback.holdoutGate,
    dimensions: dims,
    evolutions,
    version: raw.version,
    updatedAt: raw.updatedAt ?? Date.now(),
  };
}

/**
 * 拼装白话融合九宫格 + 跨格商业闭环冲突 + 经管框架与证据出处的 Markdown 段落。
 */
export function buildBmcMarkdownSection(
  bmc: BmcNineGridDiagnosis,
  knowledge?: SessionKnowledgeBundle | null,
): string {
  const lines: string[] = [];

  lines.push(`## ${bmc.title}（已覆盖 ${bmc.coveredCount}/9 格 · ${bmc.blindSpotCount} 处思考盲区）`);
  lines.push('');
  for (const cell of bmc.cells) {
    const icon = cell.status === 'green' ? '🟢' : cell.status === 'yellow' ? '🟡' : cell.status === 'red' ? '🔴' : '⚪';
    const statusLabel = BMC_CELL_STATUS_LABELS[cell.status];
    lines.push(`### ${icon} ${cell.title}（${cell.subtitle}） — ${statusLabel}`);
    if (cell.status === 'blindspot') {
      lines.push(`- **思考盲区提示**：${cell.blindspotPrompt}`);
      for (const pt of cell.points) {
        lines.push(`- ${pt}`);
      }
    } else if (cell.points.length > 0) {
      for (const pt of cell.points) {
        lines.push(`- ${pt}`);
      }
    } else {
      lines.push(`- ${cell.summary}`);
    }
    lines.push('');
  }

  lines.push(`## 跨格商业闭环冲突清单（${bmc.conflicts.length} 处）`);
  lines.push('');
  if (bmc.conflicts.length === 0) {
    lines.push('暂未检出明显跨格闭环冲突，仍建议结合上方思考盲区做 48 小时小步实测。');
    lines.push('');
  } else {
    for (const c of bmc.conflicts) {
      const sev = c.severity === 'high' ? '高风险' : '需留意';
      lines.push(`- ⚡ **${c.headline}**（${sev}）：${c.summary}`);
      lines.push(`  - 建议反事实假设：${c.forkSuggestion}`);
    }
    lines.push('');
  }

  if (knowledge) {
    lines.push('## 参考经管理论、正反案例与外部证据出处');
    lines.push('');
    if (knowledge.frameworks.length > 0) {
      lines.push('### 匹配经管理论与定量红线');
      for (const fw of knowledge.frameworks) {
        lines.push(`- **${fw.name}**${fw.domain ? `（${fw.domain}）` : ''}：${fw.summary ?? ''}${fw.redline ? `｜红线：${fw.redline}` : ''}`);
      }
      lines.push('');
    }
    if (knowledge.cases.length > 0) {
      lines.push('### 真实商业正反案例警示');
      for (const rc of knowledge.cases) {
        const tag = rc.outcome === 'positive' ? '正例' : rc.outcome === 'negative' ? '反例' : '对照';
        lines.push(`- **【${tag}】${rc.title}**：${rc.lesson}${rc.url ? `（[出处](${rc.url})）` : ''}`);
      }
      lines.push('');
    }
    if (knowledge.evidence.length > 0) {
      lines.push('### 外部补数与基准出处');
      for (const ev of knowledge.evidence) {
        const badge = isLiveWebSource(ev.sourceType, ev.url) ? '实时全网检索' : '经管基准语料库';
        const link = ev.url ? `[${ev.title}](${ev.url})` : ev.title;
        lines.push(`- [${badge}] ${link}${ev.snippet ? ` — ${ev.snippet}` : ''}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd();
}
