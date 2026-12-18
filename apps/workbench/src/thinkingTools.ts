import type { CashflowProjection, DataFeedAttachment, InquiryKind } from '@arkhe/shared-contracts';
import { BILINGUAL_THINKING_TOOLS, type CurrencyCode, type UiLocale } from '@arkhe/i18n-locales';
import { applyWhatIfCashflow, computeCashflowSummary, type CashflowSummary } from './cashflow.js';
import { formatMoney } from './format.js';

export type ThinkingToolId =
  | 'ev_tree'
  | 'seven_hats'
  | 'ccc_cash'
  | 'slicing_pie'
  | 'pre_mortem'
  | 'kano'
  | 'seven_powers'
  | 'ansoff'
  | 'bmc'
  | 'negotiation'
  | 'base_zero'
  | 'calibration';

export interface ThinkingToolMeta {
  id: ThinkingToolId;
  /** Opus §2.3 定稿白话工具名（绝对不含学名） */
  title: string;
  /** 一行说清它干嘛 */
  subtitle: string;
  /** 仅在「查看背后依据」折叠区展示的方法出处 */
  methodOrigin: string;
  group: 'think' | 'ledger';
}

export const THINKING_TOOLS: readonly ThinkingToolMeta[] = [
  {
    id: 'ev_tree',
    title: '走哪条路更划算',
    subtitle: '拖一拖成和不成的可能性，自动算出平均能赚多少',
    methodOrigin: '这个方法叫 EV 决策树',
    group: 'ledger',
  },
  {
    id: 'seven_hats',
    title: '一个角度一个角度看（不吵架）',
    subtitle: '摆事实 → 凭直觉 → 找死穴 → 看赚头 → 想新招 → 算底账 → 定下一步',
    methodOrigin: '这个方法叫七顶思考帽',
    group: 'think',
  },
  {
    id: 'ccc_cash',
    title: '垫钱和回款会不会断流',
    subtitle: '拉动账期滑块，看哪个月现金会见底',
    methodOrigin: '这个方法叫 CCC 现金循环',
    group: 'ledger',
  },
  {
    id: 'slicing_pie',
    title: '合伙人怎么分股不伤和气',
    subtitle: '按各自真金白银和出力折算，算出不吵架的比例',
    methodOrigin: '这个方法叫 Slicing Pie',
    group: 'ledger',
  },
  {
    id: 'pre_mortem',
    title: '假设一年后做砸了，会死在哪',
    subtitle: '先当它已经失败，倒着找四类死因',
    methodOrigin: '这个方法叫 Pre-Mortem',
    group: 'think',
  },
  {
    id: 'kano',
    title: '先砍掉哪些没用功能',
    subtitle: '分出“没有会骂人”和“有了才惊喜”的',
    methodOrigin: '这个方法叫 Kano',
    group: 'think',
  },
  {
    id: 'seven_powers',
    title: '别人三个月能不能抄走',
    subtitle: '看你手上有没有真的抄不走的东西',
    methodOrigin: '这个方法叫 7 Powers',
    group: 'think',
  },
  {
    id: 'ansoff',
    title: '步子是不是迈太大了',
    subtitle: '看你同时换了几样东西（客户 / 产品 / 地方）',
    methodOrigin: '这个方法叫 Ansoff',
    group: 'think',
  },
  {
    id: 'bmc',
    title: '生意九宫格体检',
    subtitle: '九个格子填一遍，空的那格就是漏洞',
    methodOrigin: '这个方法叫 BMC',
    group: 'think',
  },
  {
    id: 'negotiation',
    title: '提前跟对方分身练一次谈判',
    subtitle: '说错了能退回重来，练到你不心虚为止',
    methodOrigin: '这个方法叫 BATNA / ShadowBox',
    group: 'think',
  },
  {
    id: 'base_zero',
    title: '对比：如果不做这事',
    subtitle: '守好现在的老本行，一年后是什么样',
    methodOrigin: '这个方法叫 Base-0 机会成本',
    group: 'ledger',
  },
  {
    id: 'calibration',
    title: '你过去估得准不准',
    subtitle: '已自动按你以往的乐观程度，留出了安全余量',
    methodOrigin: '这个方法叫 Brier 校准',
    group: 'ledger',
  },
];

export function getThinkingTools(locale: UiLocale = 'zh-CN'): ThinkingToolMeta[] {
  if (locale !== 'en-US') return [...THINKING_TOOLS];
  return THINKING_TOOLS.map((tool) => {
    const tr = BILINGUAL_THINKING_TOOLS[tool.id];
    return tr
      ? {
          ...tool,
          title: tr.title['en-US'],
          subtitle: tr.subtitle['en-US'],
          methodOrigin: tr.methodOrigin['en-US'],
        }
      : tool;
  });
}

export interface PartnerContribution {
  id: string;
  name: string;
  cashCny: number;
  monthlyHours: number;
  hourlyValueCny: number;
}

export type FeatureBucket = 'must_have' | 'better_more' | 'delighter' | 'cut_now';

export interface FeatureItem {
  id: string;
  name: string;
  bucket: FeatureBucket;
  devCostCny: number;
}

export interface SingleLedgerState {
  /** 单客价格 */
  unitPriceCny: number;
  /** 单客直接成本 */
  unitCostCny: number;
  /** 月成交单数 */
  monthlyVolume: number;
  /** 每月固定开销（房租/工资/服务器） */
  monthlyFixedCostCny: number;
  /** 启动一次性投入 */
  initialInvestCny: number;
  /** 最多亏多少停手 */
  stopLossCny: number;
  /** 客户多久回款（天） */
  receivableDays: number;
  /** 供应商给多少天账期（天） */
  payableDays: number;
  /** 备货压款天数（天） */
  inventoryDays: number;
  /** 做成的可能性（5–95） */
  successProbPct: number;
  /** 收入波动假设（-40..40） */
  revenueDeltaPct: number;
  /** 成本波动假设（-30..30） */
  costDeltaPct: number;
  /** 守好老本行一年能赚多少 */
  keepCurrentAnnualProfitCny: number;
  /** 过往乐观偏差留出的安全余量（%，如 15 代表自动打 85 折） */
  optimismMarginPct: number;
  /** 合伙人出钱出力清单 */
  partners: PartnerContribution[];
  /** 功能取舍清单 */
  features: FeatureItem[];
  /** 7 项抄不走的底牌开关 */
  moatFlags: [boolean, boolean, boolean, boolean, boolean, boolean, boolean];
  /** 同时换了几样：新客户 / 新产品 / 新地方 */
  jumpFlags: { newCustomer: boolean; newProduct: boolean; newRegion: boolean };
  /** 7 步不吵架顺序讨论当前步骤 0..6 */
  sevenStepIndex: number;
  /** 自动预填来源说明（如上传表格/跨项目准头校准） */
  prefillNotes?: string[];
}

export interface ComputedThinkingTools {
  linkedCashflow: CashflowProjection;
  cashflowSummary: CashflowSummary;
  evTree: {
    adjustedProbPct: number;
    upsideAnnualNetCny: number;
    downsideLossCny: number;
    expectedValueCny: number;
    decisionKindLabel: string;
    isIrreversible: boolean;
    verdictHint: string;
  };
  sevenSteps: Array<{
    step: number;
    label: string;
    prompt: string;
    livePoint: string;
  }>;
  cashCycle: {
    cycleDays: number;
    workingCapitalGapCny: number;
    worstCashMonth: number | null;
    worstCashCny: number;
    warning: string;
  };
  partnerSplit: Array<{
    id: string;
    name: string;
    weightedPoints: number;
    sharePct: number;
  }>;
  preMortemQuadrants: Array<{
    title: string;
    riskLevel: 'high' | 'medium' | 'low';
    reason: string;
  }>;
  kanoSummary: {
    mustCount: number;
    cutCount: number;
    savedCostCny: number;
    effectiveInvestCny: number;
  };
  moatSummary: {
    checkedCount: number;
    verdict: string;
  };
  jumpSummary: {
    changedCount: number;
    riskLabel: string;
    advice: string;
  };
  keepCurrentCompare: {
    doNewAnnualCny: number;
    keepOldAnnualCny: number;
    incrementalDiffCny: number;
    worthSwitching: boolean;
  };
  calibrationNote: {
    rawProbPct: number;
    adjustedProbPct: number;
    safetyMarginPct: number;
    plainHint: string;
  };
}

export const MOAT_PLAIN_LABELS: readonly [string, string, string, string, string, string, string] = [
  '老客户越多、新客户越容易来（用的人互相带动）',
  '客户换掉你很麻烦（数据、习惯或流程已经长在一起）',
  '你手上有别人拿不到的稀缺资源（牌照、独家货源或专利）',
  '卖得越多单件越便宜，小对手拼不过价格',
  '靠口碑就能卖得更贵，不用天天打价格战',
  '切的是老牌大厂自己不敢做、一做就伤老生意的细分切口',
  '手艺和流程磨了很久，别人照抄也做不出同样效果',
];

export const MOAT_PLAIN_LABELS_EN: readonly [string, string, string, string, string, string, string] = [
  'More users bring in even more users naturally',
  'Switching away from you is painful for buyers (data, habits, or workflow)',
  'You hold something rare others cannot buy (license, exclusive supply, or IP)',
  'Higher volume makes your unit cost cheaper than smaller rivals',
  'Your reputation lets you charge more without endless price wars',
  'You focus on a niche big players will not touch because it hurts their old business',
  'Your craft and process took years to hone and cannot be copied overnight',
];

export function getMoatPlainLabels(locale: UiLocale = 'zh-CN'): readonly string[] {
  return locale === 'en-US' ? MOAT_PLAIN_LABELS_EN : MOAT_PLAIN_LABELS;
}

export const SEVEN_STEP_LABELS = [
  { label: '摆事实', prompt: '先只看已经拿到的数字和真实情况，不带立场' },
  { label: '凭直觉', prompt: '不讲道理，凭第一感觉这件事最让你心里发毛的是哪一点' },
  { label: '找死穴', prompt: '如果三个月后黄了，最可能是哪一个环节先断掉' },
  { label: '看赚头', prompt: '如果做顺了，最好的回报和复利藏在哪里' },
  { label: '想新招', prompt: '不重投的前提下，有没有换个更轻的做法绕开死穴' },
  { label: '算底账', prompt: '把垫钱、账期、止损和守老本行的差额摆到台面上' },
  { label: '定下一步', prompt: '只挑一件 48 小时内能自己做完的小验证，立刻动手' },
] as const;

export const SEVEN_STEP_LABELS_EN = [
  { label: 'Facts only', prompt: 'Look strictly at hard numbers and real facts without taking sides' },
  { label: 'Gut check', prompt: 'Skip the logic for a second — what makes you uneasy about this?' },
  { label: 'Weakest link', prompt: 'If this stalls in 90 days, which link breaks first?' },
  { label: 'Real upside', prompt: 'If it works well, where does lasting profit come from?' },
  { label: 'Lighter move', prompt: 'How could you test this for a fraction of the cost?' },
  { label: 'Cash reality', prompt: 'Put cash lag, stop-loss, and staying put side by side' },
  { label: '48h test', prompt: 'Pick one tiny check you can finish yourself in 48 hours' },
] as const;

export interface ExtractedLedgerPrefill {
  patch: Partial<SingleLedgerState>;
  matchedLabels: string[];
}

/** 从已上传的 PDF / Excel / CSV 附件统计中自动提取价格、成本、单量、固定开销、账期与投入数字。 */
export function extractLedgerPrefillFromFiles(
  files?: readonly DataFeedAttachment[],
  locale: UiLocale = 'zh-CN',
): ExtractedLedgerPrefill {
  if (!files || files.length === 0) return { patch: {}, matchedLabels: [] };
  const patch: Partial<SingleLedgerState> = {};
  const matchedLabels: string[] = [];
  const isEn = locale === 'en-US';

  const applyStat = (name: string, avg: number, latest: number | undefined, sum: number) => {
    const col = name.toLowerCase();
    const val = Number.isFinite(latest) && (latest ?? 0) > 0 ? latest! : avg;
    if (!Number.isFinite(val) || val <= 0) return;

    if (patch.unitPriceCny === undefined && /(单价|客单|售价|定价|price|arpu|ticket|unit.?price)/i.test(col)) {
      patch.unitPriceCny = Math.max(1, Math.round(val));
      matchedLabels.push(isEn ? `Price from ${name}` : `单价取自「${name}」`);
    } else if (patch.unitCostCny === undefined && /(单件成本|单位成本|进货价|拿货价|物料成本|unit.?cost|cogs)/i.test(col)) {
      patch.unitCostCny = Math.max(0, Math.round(val));
      matchedLabels.push(isEn ? `Unit cost from ${name}` : `单件成本取自「${name}」`);
    } else if (patch.monthlyVolume === undefined && /(月单量|订单数|销量|成交数|客流|orders|volume|units|qty)/i.test(col)) {
      patch.monthlyVolume = Math.max(1, Math.round(val));
      matchedLabels.push(isEn ? `Monthly orders from ${name}` : `月单量取自「${name}」`);
    } else if (patch.monthlyFixedCostCny === undefined && /(月固定|固定开销|房租|人力成本|工资|月费用|fixed.?cost|rent|payroll|overhead)/i.test(col)) {
      patch.monthlyFixedCostCny = Math.max(0, Math.round(val));
      matchedLabels.push(isEn ? `Monthly fixed cost from ${name}` : `月固定开销取自「${name}」`);
    } else if (patch.initialInvestCny === undefined && /(启动投入|装修|初始投资|开模|预算|startup|invest|setup|capex)/i.test(col)) {
      patch.initialInvestCny = Math.max(0, Math.round(sum > val * 2 && /明细|项/.test(col) ? sum : val));
      matchedLabels.push(isEn ? `Upfront spend from ${name}` : `启动投入取自「${name}」`);
    } else if (patch.receivableDays === undefined && /(回款|应收|账期|receivable|net.?days)/i.test(col)) {
      patch.receivableDays = Math.max(0, Math.min(180, Math.round(val)));
      matchedLabels.push(isEn ? `Payout lag from ${name}` : `回款天数取自「${name}」`);
    } else if (patch.payableDays === undefined && /(应付|供应商账期|payable)/i.test(col)) {
      patch.payableDays = Math.max(0, Math.min(180, Math.round(val)));
      matchedLabels.push(isEn ? `Supplier credit from ${name}` : `供应商账期取自「${name}」`);
    }
  };

  for (const file of files) {
    for (const sheet of file.sheets ?? []) {
      for (const st of sheet.numericStats ?? []) {
        applyStat(st.column, st.avg, st.latest, st.sum);
      }
    }
    for (const metric of file.extractedMetrics ?? []) {
      const m = /^([^:：=]+)[:：=]\s*(?:[^\d-]*)(\d[\d,.]*)\s*(万|k|K)?/.exec(metric.trim());
      if (!m) continue;
      let num = Number(m[2].replace(/,/g, ''));
      if (!Number.isFinite(num) || num <= 0) continue;
      if (m[3] === '万') num *= 10_000;
      else if (m[3] === 'k' || m[3] === 'K') num *= 1_000;
      applyStat(m[1].trim(), num, num, num);
    }
  }

  return { patch, matchedLabels };
}

/** 从议题原话提取合理初始价格与启动投入，避免全场景千篇一律套用同一套假模板数字。 */
function extractHintsFromIdea(idea?: string): Partial<SingleLedgerState> {
  if (!idea?.trim()) return {};
  const text = idea.trim();
  const patch: Partial<SingleLedgerState> = {};

  const priceMatch =
    /(?:定价|售价|客单价|收费|单价|月卡|包月)\s*[约大概为是]?\s*[¥$€£]?\s*(\d+(?:\.\d+)?)\s*(?:元|块|\/月|\/年|\/次|\/人)?/i.exec(text) ??
    /[¥$€£]\s*(\d+(?:\.\d+)?)\s*(?:\/mo|\/month|\/yr|\/unit|per)/i.exec(text);
  if (priceMatch) {
    const p = Math.round(Number(priceMatch[1]));
    if (Number.isFinite(p) && p >= 5 && p <= 50_000) {
      patch.unitPriceCny = p;
      patch.unitCostCny = Math.round(p * 0.35);
    }
  }

  const investMatch =
    /(?:投|投入|预算|启动资金|启动费|invest|budget)\s*[约大概为是]?\s*[¥$€£]?\s*(\d+(?:\.\d+)?)\s*(万|k|K|元|块)?/i.exec(text);
  if (investMatch) {
    let amt = Number(investMatch[1]);
    const unit = investMatch[2];
    if (unit === '万') amt *= 10_000;
    else if (unit === 'k' || unit === 'K') amt *= 1_000;
    if (Number.isFinite(amt) && amt >= 500) {
      patch.initialInvestCny = Math.round(amt);
    }
  }

  return patch;
}

function ledgerStorageKey(sessionId: string): string {
  return `arkhe.m35.ledger.${sessionId}`;
}

export function loadSessionLedger(sessionId: string): SingleLedgerState | null {
  try {
    const raw = (globalThis as { localStorage?: Storage }).localStorage?.getItem(ledgerStorageKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SingleLedgerState>;
    if (!parsed || typeof parsed.unitPriceCny !== 'number' || !Array.isArray(parsed.partners) || !Array.isArray(parsed.features)) {
      return null;
    }
    return parsed as SingleLedgerState;
  } catch {
    return null;
  }
}

export function saveSessionLedger(sessionId: string, ledger: SingleLedgerState): void {
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(ledgerStorageKey(sessionId), JSON.stringify(ledger));
  } catch {
    /* ignore quota */
  }
}

export function createInitialLedgerState(opts: {
  idea?: string;
  stopLossCny?: number;
  cashflow?: CashflowProjection | null;
  calibrationK?: number | null;
  calibrationSafetyMarginPct?: number | null;
  files?: readonly DataFeedAttachment[];
  locale?: UiLocale;
} = {}): SingleLedgerState {
  const locale = opts.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const ideaHints = extractHintsFromIdea(opts.idea);
  const filePrefill = extractLedgerPrefillFromFiles(opts.files, locale);

  const stopLoss =
    opts.stopLossCny && opts.stopLossCny > 0
      ? opts.stopLossCny
      : filePrefill.patch.initialInvestCny ?? ideaHints.initialInvestCny ?? 50_000;

  let optimismMarginPct: number;
  const prefillNotes: string[] = [...filePrefill.matchedLabels];
  if (typeof opts.calibrationSafetyMarginPct === 'number' && Number.isFinite(opts.calibrationSafetyMarginPct)) {
    optimismMarginPct = Math.max(0, Math.min(35, Math.round(opts.calibrationSafetyMarginPct)));
    if (optimismMarginPct > 0) {
      prefillNotes.push(
        isEn
          ? `Safety cushion auto-set to ${optimismMarginPct}% from past forecasts`
          : `已按跨项目历史准头自动留出 ${optimismMarginPct}% 安全余量`,
      );
    }
  } else {
    const calK = typeof opts.calibrationK === 'number' && Number.isFinite(opts.calibrationK) ? opts.calibrationK : 0.85;
    optimismMarginPct = Math.max(0, Math.min(35, Math.round((1 - Math.min(1, calK)) * 60)));
  }

  const unitPriceCny = filePrefill.patch.unitPriceCny ?? ideaHints.unitPriceCny ?? 150;
  const unitCostCny =
    filePrefill.patch.unitCostCny ??
    ideaHints.unitCostCny ??
    Math.round(unitPriceCny * 0.35);
  const initialInvestCny =
    filePrefill.patch.initialInvestCny ??
    ideaHints.initialInvestCny ??
    Math.round(stopLoss * 0.65);

  const baseFeatures: FeatureItem[] = isEn
    ? [
        { id: 'f-1', name: 'Core delivery & payment flow', bucket: 'must_have', devCostCny: Math.round(initialInvestCny * 0.25) },
        { id: 'f-2', name: 'Basic support & refund path', bucket: 'must_have', devCostCny: Math.round(initialInvestCny * 0.12) },
        { id: 'f-3', name: 'Repeat-buyer follow-up reminders', bucket: 'delighter', devCostCny: Math.round(initialInvestCny * 0.15) },
        { id: 'f-4', name: 'Nice-to-have polish & extra bells', bucket: 'cut_now', devCostCny: Math.round(initialInvestCny * 0.3) },
      ]
    : [
        { id: 'f-1', name: '首版核心交付与收款流程', bucket: 'must_have', devCostCny: Math.round(initialInvestCny * 0.25) },
        { id: 'f-2', name: '基础售后与退改兜底', bucket: 'must_have', devCostCny: Math.round(initialInvestCny * 0.12) },
        { id: 'f-3', name: '老客回访与复购提醒', bucket: 'delighter', devCostCny: Math.round(initialInvestCny * 0.15) },
        { id: 'f-4', name: '锦上添花的装饰性功能', bucket: 'cut_now', devCostCny: Math.round(initialInvestCny * 0.3) },
      ];

  return {
    unitPriceCny,
    unitCostCny,
    monthlyVolume: filePrefill.patch.monthlyVolume ?? 120,
    monthlyFixedCostCny: filePrefill.patch.monthlyFixedCostCny ?? Math.round(stopLoss * 0.25),
    initialInvestCny,
    stopLossCny: stopLoss,
    receivableDays: filePrefill.patch.receivableDays ?? 15,
    payableDays: filePrefill.patch.payableDays ?? 15,
    inventoryDays: filePrefill.patch.inventoryDays ?? 10,
    successProbPct: 55,
    revenueDeltaPct: 0,
    costDeltaPct: 0,
    keepCurrentAnnualProfitCny: 120_000,
    optimismMarginPct,
    partners: [
      { id: 'p-founder', name: isEn ? 'Founder (Me)' : '发起人（我）', cashCny: Math.round(stopLoss * 0.6), monthlyHours: 160, hourlyValueCny: 200 },
      { id: 'p-partner', name: isEn ? 'Partner' : '合伙人', cashCny: Math.round(stopLoss * 0.2), monthlyHours: 120, hourlyValueCny: 200 },
    ],
    features: baseFeatures,
    moatFlags: [false, true, false, false, false, true, false],
    jumpFlags: { newCustomer: false, newProduct: true, newRegion: false },
    sevenStepIndex: 0,
    ...(prefillNotes.length > 0 ? { prefillNotes } : {}),
  };
}

/** 根据用户第一句话自动挑出唯一 1 个最合用的小工具（Opus §三.2 渐进披露）。 */
export function pickPrimaryToolId(idea: string, kind?: InquiryKind | null, hasCashflow = false): ThinkingToolId {
  const s = idea.trim();
  if (kind === 'equity' || /(分股|股权|合伙|出资|干股|分红|equity|split|co-?founder)/i.test(s)) return 'slicing_pie';
  if (/(账期|垫钱|回款|压货|现金流|垫资|赊账|货款|cash\s*flow|net\s*60|receivable|working capital)/i.test(s)) return 'ccc_cash';
  if (/(谈判|砍价|合同|报价|谈条件|房东|供应商|negotiat|landlord|contract|supplier)/i.test(s)) return 'negotiation';
  if (/(抄走|竞争|大厂|护城河|壁垒|对手|copy|competitor|rival)/i.test(s)) return 'seven_powers';
  if (/(功能|砍掉|先做哪|版本|需求太多|feature|cut|scope|v1)/i.test(s)) return 'kano';
  if (/(死穴|做砸|失败|泼冷水|风险|坑|fail|risk|wrong|weak spot)/i.test(s)) return 'pre_mortem';
  if (/(不做了|守着|老本行|辞职|换赛道|机会成本|stay put|quit|keep my)/i.test(s)) return 'base_zero';
  if (/(出海|跨行|转型|扩张|新市场|同时做|overseas|expand|new market|cross-border)/i.test(s)) return 'ansoff';
  if (hasCashflow) return 'ev_tree';
  return 'ev_tree';
}

/** 构造与单一账本实时联动的 12 个月三态现金流曲线。 */
export function buildLinkedCashflow(ledger: SingleLedgerState, baseCashflow?: CashflowProjection | null): CashflowProjection {
  const cutSavings = ledger.features
    .filter((f) => f.bucket === 'cut_now')
    .reduce((acc, f) => acc + Math.max(0, f.devCostCny), 0);
  const effectiveInvest = Math.max(0, ledger.initialInvestCny - cutSavings);
  const cycleDays = Math.max(0, ledger.inventoryDays + ledger.receivableDays - ledger.payableDays);
  const lagMonths = Math.min(4, Math.floor(cycleDays / 30));

  if (baseCashflow) {
    const scaled = applyWhatIfCashflow(baseCashflow, ledger.revenueDeltaPct, ledger.costDeltaPct);
    const shiftSeries = (arr: readonly number[]) =>
      arr.map((v, i) => {
        let next = v;
        if (i === 0 && cutSavings > 0) next += Math.round(cutSavings * 0.5);
        if (lagMonths > 0 && i < lagMonths && next > 0) {
          next = Math.round(next * 0.45);
        }
        return next;
      });
    return {
      ...scaled,
      optimistic: shiftSeries(scaled.optimistic),
      base: shiftSeries(scaled.base),
      pessimistic: shiftSeries(scaled.pessimistic),
      stopLossCny: ledger.stopLossCny,
    };
  }

  const revScale = 1 + ledger.revenueDeltaPct / 100;
  const costScale = 1 + ledger.costDeltaPct / 100;
  const monthlyRevenue = Math.max(0, ledger.unitPriceCny * ledger.monthlyVolume * revScale);
  const monthlyVarCost = Math.max(0, ledger.unitCostCny * ledger.monthlyVolume * costScale);
  const monthlyFixed = Math.max(0, ledger.monthlyFixedCostCny * costScale);

  const buildCurve = (demandMult: number) => {
    const out: number[] = [];
    for (let m = 0; m < 12; m++) {
      const ramp = Math.min(1, 0.35 + m * 0.12);
      const revIn = m < lagMonths ? monthlyRevenue * demandMult * ramp * 0.3 : monthlyRevenue * demandMult * ramp;
      const costOut = monthlyVarCost * demandMult * ramp + monthlyFixed + (m === 0 ? effectiveInvest : 0);
      out.push(Math.round(revIn - costOut));
    }
    return out;
  };

  return {
    optimistic: buildCurve(1.25),
    base: buildCurve(1.0),
    pessimistic: buildCurve(0.72),
    stopLossCny: ledger.stopLossCny,
    sourceUtteranceId: 'single-ledger',
  };
}

/** 单一账本核心重算引擎：任意改一处价格/账期/概率/功能，12 个工具毫秒级同步重算。 */
export function computeAllThinkingTools(
  ledger: SingleLedgerState,
  baseCashflow?: CashflowProjection | null,
  locale: UiLocale = 'zh-CN',
  currency: CurrencyCode = 'CNY',
): ComputedThinkingTools {
  const isEn = locale === 'en-US';
  const fmt = (n: number) => formatMoney(n, currency, locale);
  const cutSavings = ledger.features
    .filter((f) => f.bucket === 'cut_now')
    .reduce((acc, f) => acc + Math.max(0, f.devCostCny), 0);
  const effectiveInvest = Math.max(0, ledger.initialInvestCny - cutSavings);
  const linkedCashflow = buildLinkedCashflow(ledger, baseCashflow);
  const cashflowSummary = computeCashflowSummary(linkedCashflow);

  const changedCount =
    (ledger.jumpFlags.newCustomer ? 1 : 0)
    + (ledger.jumpFlags.newProduct ? 1 : 0)
    + (ledger.jumpFlags.newRegion ? 1 : 0);
  const jumpPenaltyPct = changedCount >= 3 ? 12 : changedCount === 2 ? 6 : 0;

  const adjustedProbPct = Math.max(
    5,
    Math.min(95, Math.round(ledger.successProbPct * (1 - ledger.optimismMarginPct / 100) - jumpPenaltyPct)),
  );
  const p = adjustedProbPct / 100;

  const upsideAnnualNetCny = Math.max(0, Math.round(cashflowSummary.cumOptimistic[11] ?? 0));
  const downsideLossCny = Math.max(
    effectiveInvest,
    Math.abs(Math.min(0, Math.round(cashflowSummary.worstDrawdown))),
  );
  const expectedValueCny = Math.round(p * upsideAnnualNetCny - (1 - p) * downsideLossCny);
  const isIrreversible = effectiveInvest >= ledger.stopLossCny * 0.9 || downsideLossCny >= 100_000;
  const decisionKindLabel = isIrreversible
    ? (isEn ? 'Hard-to-undo big bet' : '退不回来的大决定')
    : (isEn ? 'Easy-to-reverse small test' : '随时能退回的小试水');
  const verdictHint =
    expectedValueCny > ledger.keepCurrentAnnualProfitCny * 0.25
      ? (isEn
          ? 'The average payoff looks positive — still watch the worst-case drop against your stop-loss.'
          : '平均算下来有正赚头，但先盯住最差情况别跌穿停手线')
      : expectedValueCny > 0
        ? (isEn
            ? 'Barely positive — shrink this into a lighter test before scaling up.'
            : '勉强打平略赚，建议先缩成更轻的小试水再放量')
        : (isEn
            ? 'On these numbers it loses money on average — raise price, trim costs, or cut upfront spend first.'
            : '按当前假设平均算下来不划算，要么提价降本、要么先砍启动投入');

  const cycleDays = Math.round(ledger.inventoryDays + ledger.receivableDays - ledger.payableDays);
  const dailyOutflow = Math.max(
    0,
    (ledger.unitCostCny * ledger.monthlyVolume + ledger.monthlyFixedCostCny) / 30,
  );
  const workingCapitalGapCny = Math.max(0, Math.round(dailyOutflow * Math.max(0, cycleDays)));
  let worstCashCny = 0;
  let worstCashMonth: number | null = null;
  cashflowSummary.cumPessimistic.forEach((val, idx) => {
    if (worstCashMonth === null || val < worstCashCny) {
      worstCashCny = val;
      worstCashMonth = idx + 1;
    }
  });
  const cashWarning =
    cashflowSummary.pessimisticBreachMonth !== null
      ? (isEn
          ? `Worst case crosses your stop-loss in month ${cashflowSummary.pessimisticBreachMonth} — shorten payout lag or ask for deposits.`
          : `第 ${cashflowSummary.pessimisticBreachMonth} 个月悲观情况下会跌穿停手线，先压账期或收预付款`)
      : cycleDays > 45
        ? (isEn
            ? `Cash sits tied up for ${cycleDays} days — growing faster will drain cash faster.`
            : `垫钱周期长达 ${cycleDays} 天，生意越做大反而越缺现金`)
        : cycleDays <= 0
          ? (isEn
              ? 'You collect money before paying suppliers — low cash stress.'
              : '先收钱后付货，现金压力小，容错高')
          : (isEn
              ? `Keep roughly ${cycleDays} days of cash buffer ready for timing gaps.`
              : `大约要提前垫 ${cycleDays} 天的周转金，记得留够备用金`);

  const rawPoints = ledger.partners.map((pt) => {
    const cashPoints = Math.max(0, pt.cashCny) * 2;
    const sweatPoints = Math.max(0, pt.monthlyHours) * Math.max(0, pt.hourlyValueCny) * 6;
    return { id: pt.id, name: pt.name || (isEn ? 'Partner' : '合伙人'), weightedPoints: cashPoints + sweatPoints };
  });
  const totalPoints = rawPoints.reduce((s, x) => s + x.weightedPoints, 0);
  const partnerSplit = rawPoints.map((x) => ({
    ...x,
    sharePct: totalPoints > 0 ? Math.round((x.weightedPoints / totalPoints) * 1000) / 10 : 0,
  }));

  const unitMargin = ledger.unitPriceCny - ledger.unitCostCny;
  const preMortemQuadrants = [
    {
      title: isEn ? 'Buyers do not pay' : '客户不买单',
      riskLevel: (unitMargin <= 0 || adjustedProbPct < 40 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason:
        unitMargin <= 0
          ? (isEn ? 'Price does not even cover direct cost — every sale loses money.' : '单价还没盖住单件成本，卖一单亏一单')
          : (isEn
              ? `After the safety cushion (${adjustedProbPct}% odds), get 3 paid deposits before building.`
              : `按留出安全余量后的成算（${adjustedProbPct}%），得先拿 3 笔真定金证明不是自嗨`),
    },
    {
      title: isEn ? 'Cash runs out' : '现金撑不住',
      riskLevel: (cashflowSummary.pessimisticBreachMonth !== null || cycleDays > 45 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason: cashWarning,
    },
    {
      title: isEn ? 'Team or delivery slips' : '团队或交付掉链子',
      riskLevel: (changedCount >= 2 ? 'high' : 'low') as 'high' | 'medium' | 'low',
      reason:
        changedCount >= 2
          ? (isEn
              ? `Changing ${changedCount} big things at once will stretch your hands and know-how.`
              : `同时换了 ${changedCount} 样东西，人手和经验大概率跟不上`)
          : (isEn
              ? 'Cut non-essential extras first so version one stays light and reliable.'
              : '先砍掉非必需功能，把首版做轻做稳'),
    },
    {
      title: isEn ? 'Copied or market shifts' : '对手抄走或风向突变',
      riskLevel: (ledger.moatFlags.filter(Boolean).length <= 1 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason:
        ledger.moatFlags.filter(Boolean).length <= 1
          ? (isEn
              ? 'Almost nothing stops a rival from copying this and starting a price war.'
              : '目前几乎没有抄不走的底牌，卖火后容易被同行打价格战')
          : (isEn
              ? 'You have some staying power — keep a close eye on repeat buyers.'
              : '有一定防抄底牌，重点盯住老客留存'),
    },
  ];

  const kanoSummary = {
    mustCount: ledger.features.filter((f) => f.bucket === 'must_have').length,
    cutCount: ledger.features.filter((f) => f.bucket === 'cut_now').length,
    savedCostCny: cutSavings,
    effectiveInvestCny: effectiveInvest,
  };

  const checkedCount = ledger.moatFlags.filter(Boolean).length;
  const moatSummary = {
    checkedCount,
    verdict:
      checkedCount >= 3
        ? (isEn ? 'Solid staying power — hard for rivals to clone in 90 days.' : '有实打实的底牌，同行三个月很难直接抄走')
        : checkedCount >= 1
          ? (isEn ? 'Some edge, but still thin — avoid heavy upfront spending.' : '有一点门槛，但还不够厚，别靠烧钱铺摊子')
          : (isEn ? 'Wide open to copycats — figure out why buyers will stay before scaling.' : '几乎裸奔，谁有流量都能三个月抄一套一样的，先想清楚靠什么留住客户'),
  };

  const jumpSummary = {
    changedCount,
    riskLabel: isEn
      ? (changedCount >= 3 ? 'All 3 changed — very high risk' : changedCount === 2 ? '2 changed — big leap' : changedCount === 1 ? '1 changed — steady step' : 'Same lane — safest')
      : (changedCount >= 3 ? '三样全换，风险极高' : changedCount === 2 ? '两样一起换，步子偏大' : changedCount === 1 ? '只换一样，步子稳' : '在老地盘深耕，最稳'),
    advice:
      changedCount >= 2
        ? (isEn
            ? 'Lock at least one factor down first (e.g. sell to existing buyers first), then expand.'
            : '建议先把其中一样固定住（比如先只卖给老客户，或者先只卖现有产品），跑通再扩')
        : (isEn
            ? 'Manageable jump — good shape for a small, fast test.'
            : '改动范围可控，可以小步快跑试水'),
  };

  const doNewAnnualCny = Math.round(cashflowSummary.baseTotal);
  const keepOldAnnualCny = Math.round(ledger.keepCurrentAnnualProfitCny);
  const incrementalDiffCny = doNewAnnualCny - keepOldAnnualCny;
  const keepCurrentCompare = {
    doNewAnnualCny,
    keepOldAnnualCny,
    incrementalDiffCny,
    worthSwitching: incrementalDiffCny > 0,
  };

  const stepMeta = isEn ? SEVEN_STEP_LABELS_EN : SEVEN_STEP_LABELS;
  const sevenSteps = stepMeta.map((s, idx) => {
    const livePoints = isEn
      ? [
          `Price ${fmt(ledger.unitPriceCny)}, unit cost ${fmt(ledger.unitCostCny)}, upfront ${fmt(effectiveInvest)}, cash lag ${cycleDays} days.`,
          `This looks like a "${decisionKindLabel}" with worst-case loss around ${fmt(downsideLossCny)}.`,
          preMortemQuadrants.find((q) => q.riskLevel === 'high')?.reason ?? cashWarning,
          `If things go well, annual net is about ${fmt(upsideAnnualNetCny)} (${incrementalDiffCny >= 0 ? '+' : ''}${fmt(incrementalDiffCny)} vs staying put).`,
          cutSavings > 0
            ? `Cutting ${kanoSummary.cutCount} extras already saves ${fmt(cutSavings)}, and asking for deposits trims cash lag.`
            : 'Trim nice-to-have extras first so version one stays lean.',
          `Average payoff is ${fmt(expectedValueCny)}, with worst-case drop of ${fmt(Math.abs(Math.min(0, Math.round(cashflowSummary.worstDrawdown))))}.`,
          'Within 48 hours, ask 3 real buyers for a paid deposit or written pre-order.',
        ]
      : [
          `当前单价 ${fmt(ledger.unitPriceCny)}、单件成本 ${fmt(ledger.unitCostCny)}、启动投入 ${fmt(effectiveInvest)}，回款周期 ${cycleDays} 天。`,
          `这件事目前属于「${decisionKindLabel}」，最坏可能亏到 ${fmt(downsideLossCny)}。`,
          preMortemQuadrants.find((q) => q.riskLevel === 'high')?.reason ?? cashWarning,
          `顺利的话一年净进账约 ${fmt(upsideAnnualNetCny)}，比守老本行差额 ${fmt(incrementalDiffCny)}。`,
          cutSavings > 0 ? `先砍掉 ${kanoSummary.cutCount} 个没用功能已省下 ${fmt(cutSavings)}，还能把账期改收预付款。` : '把非核心功能先砍掉，首版只留收款和核心体验。',
          `平均算下来期望净回报 ${fmt(expectedValueCny)}，悲观最深回撤 ${fmt(Math.abs(Math.min(0, Math.round(cashflowSummary.worstDrawdown))))}。`,
          '48 小时内找 3 个真实买家，拿收款码或预售意向书测一次真掏钱。',
        ];
    return {
      step: idx + 1,
      label: s.label,
      prompt: s.prompt,
      livePoint: livePoints[idx],
    };
  });

  const calibrationNote = {
    rawProbPct: ledger.successProbPct,
    adjustedProbPct,
    safetyMarginPct: ledger.optimismMarginPct + jumpPenaltyPct,
    plainHint:
      ledger.optimismMarginPct > 0
        ? (isEn
            ? `Trimmed ${ledger.optimismMarginPct}% off your optimism based on past forecast checks.`
            : `按你过往估数的偏乐观程度，已自动扣掉 ${ledger.optimismMarginPct}% 的水分`)
        : (isEn
            ? 'Using your raw odds for now — come back in 30 days to log what really happened.'
            : '目前按你填的原始把握来算，记得 30 天后回来核对一次真实结果'),
  };

  return {
    linkedCashflow,
    cashflowSummary,
    evTree: {
      adjustedProbPct,
      upsideAnnualNetCny,
      downsideLossCny,
      expectedValueCny,
      decisionKindLabel,
      isIrreversible,
      verdictHint,
    },
    sevenSteps,
    cashCycle: {
      cycleDays,
      workingCapitalGapCny,
      worstCashMonth,
      worstCashCny: Math.round(worstCashCny),
      warning: cashWarning,
    },
    partnerSplit,
    preMortemQuadrants,
    kanoSummary,
    moatSummary,
    jumpSummary,
    keepCurrentCompare,
    calibrationNote,
  };
}
