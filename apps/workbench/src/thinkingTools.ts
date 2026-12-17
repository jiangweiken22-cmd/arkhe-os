import type { CashflowProjection, InquiryKind } from '@arkhe/shared-contracts';
import { applyWhatIfCashflow, computeCashflowSummary, type CashflowSummary } from './cashflow.js';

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

export interface NegotiationStep {
  id: string;
  userLine: string;
  counterLine: string;
  riskHint: string;
}

export interface SingleLedgerState {
  /** 单客价格（元） */
  unitPriceCny: number;
  /** 单客直接成本（元） */
  unitCostCny: number;
  /** 月成交单数 */
  monthlyVolume: number;
  /** 每月固定开销（房租/工资/服务器，元） */
  monthlyFixedCostCny: number;
  /** 启动一次性投入（元） */
  initialInvestCny: number;
  /** 最多亏多少停手（元） */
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
  /** 守好老本行一年能赚多少（元） */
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
  /** 谈判练手历史（支持退回上一句重来） */
  negotiationHistory: NegotiationStep[];
}

export interface ComputedThinkingTools {
  /** 调整后的 12 个月现金流（与单一账本实时联动） */
  linkedCashflow: CashflowProjection;
  cashflowSummary: CashflowSummary;
  /** 1. 走哪条路更划算 */
  evTree: {
    adjustedProbPct: number;
    upsideAnnualNetCny: number;
    downsideLossCny: number;
    expectedValueCny: number;
    decisionKindLabel: '随时能退回的小试水' | '退不回来的大决定';
    verdictHint: string;
  };
  /** 2. 一个角度一个角度看 */
  sevenSteps: Array<{
    step: number;
    label: string;
    prompt: string;
    livePoint: string;
  }>;
  /** 3. 垫钱和回款会不会断流 */
  cashCycle: {
    cycleDays: number;
    workingCapitalGapCny: number;
    worstCashMonth: number | null;
    worstCashCny: number;
    warning: string;
  };
  /** 4. 合伙人怎么分股不伤和气 */
  partnerSplit: Array<{
    id: string;
    name: string;
    weightedPoints: number;
    sharePct: number;
  }>;
  /** 5. 假设一年后做砸了，会死在哪 */
  preMortemQuadrants: Array<{
    title: string;
    riskLevel: 'high' | 'medium' | 'low';
    reason: string;
  }>;
  /** 6. 先砍掉哪些没用功能 */
  kanoSummary: {
    mustCount: number;
    cutCount: number;
    savedCostCny: number;
    effectiveInvestCny: number;
  };
  /** 7. 别人三个月能不能抄走 */
  moatSummary: {
    checkedCount: number;
    verdict: string;
  };
  /** 8. 步子是不是迈太大了 */
  jumpSummary: {
    changedCount: number;
    riskLabel: string;
    advice: string;
  };
  /** 11. 对比：如果不做这事 */
  keepCurrentCompare: {
    doNewAnnualCny: number;
    keepOldAnnualCny: number;
    incrementalDiffCny: number;
    worthSwitching: boolean;
  };
  /** 12. 你过去估得准不准 */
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

export const SEVEN_STEP_LABELS = [
  { label: '摆事实', prompt: '先只看已经拿到的数字和真实情况，不带立场' },
  { label: '凭直觉', prompt: '不讲道理，凭第一感觉这件事最让你心里发毛的是哪一点' },
  { label: '找死穴', prompt: '如果三个月后黄了，最可能是哪一个环节先断掉' },
  { label: '看赚头', prompt: '如果做顺了，最好的回报和复利藏在哪里' },
  { label: '想新招', prompt: '不重投的前提下，有没有换个更轻的做法绕开死穴' },
  { label: '算底账', prompt: '把垫钱、账期、止损和守老本行的差额摆到台面上' },
  { label: '定下一步', prompt: '只挑一件 48 小时内能自己做完的小验证，立刻动手' },
] as const;

export function createInitialLedgerState(opts: {
  stopLossCny?: number;
  cashflow?: CashflowProjection | null;
  calibrationK?: number | null;
} = {}): SingleLedgerState {
  const stopLoss = opts.stopLossCny && opts.stopLossCny > 0 ? opts.stopLossCny : 80_000;
  const calK = typeof opts.calibrationK === 'number' && Number.isFinite(opts.calibrationK) ? opts.calibrationK : 0.78;
  // 按过往校准系数折算安全余量（0%–35%）
  const optimismMarginPct = Math.max(0, Math.min(35, Math.round((1 - Math.min(1, calK)) * 60)));

  return {
    unitPriceCny: 299,
    unitCostCny: 110,
    monthlyVolume: 180,
    monthlyFixedCostCny: 24_000,
    initialInvestCny: Math.round(stopLoss * 0.75),
    stopLossCny: stopLoss,
    receivableDays: 30,
    payableDays: 15,
    inventoryDays: 15,
    successProbPct: 55,
    revenueDeltaPct: 0,
    costDeltaPct: 0,
    keepCurrentAnnualProfitCny: 120_000,
    optimismMarginPct,
    partners: [
      { id: 'p-founder', name: '发起人（我）', cashCny: Math.round(stopLoss * 0.6), monthlyHours: 160, hourlyValueCny: 200 },
      { id: 'p-partner', name: '合伙人', cashCny: Math.round(stopLoss * 0.2), monthlyHours: 120, hourlyValueCny: 200 },
    ],
    features: [
      { id: 'f-1', name: '核心下单与收款', bucket: 'must_have', devCostCny: 12_000 },
      { id: 'f-2', name: '基础售后与退款入口', bucket: 'must_have', devCostCny: 6_000 },
      { id: 'f-3', name: '老客复购提醒', bucket: 'delighter', devCostCny: 8_000 },
      { id: 'f-4', name: '炫酷后台大屏与多级权限', bucket: 'cut_now', devCostCny: 28_000 },
    ],
    moatFlags: [false, true, false, false, false, true, false],
    jumpFlags: { newCustomer: false, newProduct: true, newRegion: false },
    sevenStepIndex: 0,
    negotiationHistory: [],
  };
}

/** 根据用户第一句话自动挑出唯一 1 个最合用的小工具（Opus §三.2 渐进披露）。 */
export function pickPrimaryToolId(idea: string, kind?: InquiryKind | null, hasCashflow = false): ThinkingToolId {
  const s = idea.trim();
  if (kind === 'equity' || /(分股|股权|合伙|出资|干股|分红)/.test(s)) return 'slicing_pie';
  if (/(账期|垫钱|回款|压货|现金流|垫资|赊账|货款)/.test(s)) return 'ccc_cash';
  if (/(谈判|砍价|合同|报价|谈条件|房东|供应商)/.test(s)) return 'negotiation';
  if (/(抄走|竞争|大厂|护城河|壁垒|对手)/.test(s)) return 'seven_powers';
  if (/(功能|砍掉|先做哪|MVP|版本|需求太多)/.test(s)) return 'kano';
  if (/(死穴|做砸|失败|泼冷水|风险|坑)/.test(s)) return 'pre_mortem';
  if (/(不做了|守着|老本行|辞职|换赛道|机会成本)/.test(s)) return 'base_zero';
  if (/(出海|跨行|转型|扩张|新市场|同时做)/.test(s)) return 'ansoff';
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
    // 叠加账本滑块（收入/成本波动 + 账期延后 + 砍功能省下的启动费）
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
): ComputedThinkingTools {
  const cutSavings = ledger.features
    .filter((f) => f.bucket === 'cut_now')
    .reduce((acc, f) => acc + Math.max(0, f.devCostCny), 0);
  const effectiveInvest = Math.max(0, ledger.initialInvestCny - cutSavings);
  const linkedCashflow = buildLinkedCashflow(ledger, baseCashflow);
  const cashflowSummary = computeCashflowSummary(linkedCashflow);

  // 步子迈太大时，自动额外提示风险并压低保守胜率
  const changedCount =
    (ledger.jumpFlags.newCustomer ? 1 : 0)
    + (ledger.jumpFlags.newProduct ? 1 : 0)
    + (ledger.jumpFlags.newRegion ? 1 : 0);
  const jumpPenaltyPct = changedCount >= 3 ? 12 : changedCount === 2 ? 6 : 0;

  // 12. 过往准头校准：自动按乐观程度留出安全余量
  const adjustedProbPct = Math.max(
    5,
    Math.min(95, Math.round(ledger.successProbPct * (1 - ledger.optimismMarginPct / 100) - jumpPenaltyPct)),
  );
  const p = adjustedProbPct / 100;

  // 1. 走哪条路更划算（期望净收益 + 可退回判定）
  const upsideAnnualNetCny = Math.max(0, Math.round(cashflowSummary.cumOptimistic[11] ?? 0));
  const downsideLossCny = Math.max(
    effectiveInvest,
    Math.abs(Math.min(0, Math.round(cashflowSummary.worstDrawdown))),
  );
  const expectedValueCny = Math.round(p * upsideAnnualNetCny - (1 - p) * downsideLossCny);
  const isIrreversible = effectiveInvest >= ledger.stopLossCny * 0.9 || downsideLossCny >= 100_000;
  const decisionKindLabel = isIrreversible ? '退不回来的大决定' : '随时能退回的小试水';
  const verdictHint =
    expectedValueCny > ledger.keepCurrentAnnualProfitCny * 0.25
      ? '平均算下来有正赚头，但先盯住最差情况别跌穿停手线'
      : expectedValueCny > 0
        ? '勉强打平略赚，建议先缩成更轻的小试水再放量'
        : '按当前假设平均算下来不划算，要么提价降本、要么先砍启动投入';

  // 3. 垫钱和回款会不会断流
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
      ? `第 ${cashflowSummary.pessimisticBreachMonth} 个月悲观情况下会跌穿停手线，先压账期或收预付款`
      : cycleDays > 45
        ? `垫钱周期长达 ${cycleDays} 天，生意越做大反而越缺现金`
        : cycleDays <= 0
          ? '先收钱后付货，现金压力小，容错高'
          : `大约要提前垫 ${cycleDays} 天的周转金，记得留够备用金`;

  // 4. 合伙人怎么分股不伤和气（真金白银按 2 倍风险折算，出力按 1 倍折算）
  const rawPoints = ledger.partners.map((pt) => {
    const cashPoints = Math.max(0, pt.cashCny) * 2;
    const sweatPoints = Math.max(0, pt.monthlyHours) * Math.max(0, pt.hourlyValueCny) * 6;
    return { id: pt.id, name: pt.name || '合伙人', weightedPoints: cashPoints + sweatPoints };
  });
  const totalPoints = rawPoints.reduce((s, x) => s + x.weightedPoints, 0);
  const partnerSplit = rawPoints.map((x) => ({
    ...x,
    sharePct: totalPoints > 0 ? Math.round((x.weightedPoints / totalPoints) * 1000) / 10 : 0,
  }));

  // 5. 假设一年后做砸了，会死在哪（四类死因与账本实时联动）
  const unitMargin = ledger.unitPriceCny - ledger.unitCostCny;
  const preMortemQuadrants = [
    {
      title: '客户不买单',
      riskLevel: (unitMargin <= 0 || adjustedProbPct < 40 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason:
        unitMargin <= 0
          ? '单价还没盖住单件成本，卖一单亏一单'
          : `按留出安全余量后的成算（${adjustedProbPct}%），得先拿 3 笔真定金证明不是自嗨`,
    },
    {
      title: '现金撑不住',
      riskLevel: (cashflowSummary.pessimisticBreachMonth !== null || cycleDays > 45 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason: cashWarning,
    },
    {
      title: '团队或交付掉链子',
      riskLevel: (changedCount >= 2 ? 'high' : 'low') as 'high' | 'medium' | 'low',
      reason:
        changedCount >= 2
          ? `同时换了 ${changedCount} 样东西，人手和经验大概率跟不上`
          : '先砍掉非必需功能，把首版做轻做稳',
    },
    {
      title: '对手抄走或风向突变',
      riskLevel: (ledger.moatFlags.filter(Boolean).length <= 1 ? 'high' : 'medium') as 'high' | 'medium' | 'low',
      reason:
        ledger.moatFlags.filter(Boolean).length <= 1
          ? '目前几乎没有抄不走的底牌，卖火后容易被同行打价格战'
          : '有一定防抄底牌，重点盯住老客留存',
    },
  ];

  // 6. 先砍掉哪些没用功能
  const kanoSummary = {
    mustCount: ledger.features.filter((f) => f.bucket === 'must_have').length,
    cutCount: ledger.features.filter((f) => f.bucket === 'cut_now').length,
    savedCostCny: cutSavings,
    effectiveInvestCny: effectiveInvest,
  };

  // 7. 别人三个月能不能抄走
  const checkedCount = ledger.moatFlags.filter(Boolean).length;
  const moatSummary = {
    checkedCount,
    verdict:
      checkedCount >= 3
        ? '有实打实的底牌，同行三个月很难直接抄走'
        : checkedCount >= 1
          ? '有一点门槛，但还不够厚，别靠烧钱铺摊子'
          : '几乎裸奔，谁有流量都能三个月抄一套一样的，先想清楚靠什么留住客户',
  };

  // 8. 步子是不是迈太大了
  const jumpSummary = {
    changedCount,
    riskLabel: changedCount >= 3 ? '三样全换，风险极高' : changedCount === 2 ? '两样一起换，步子偏大' : changedCount === 1 ? '只换一样，步子稳' : '在老地盘深耕，最稳',
    advice:
      changedCount >= 2
        ? '建议先把其中一样固定住（比如先只卖给老客户，或者先只卖现有产品），跑通再扩'
        : '改动范围可控，可以小步快跑试水',
  };

  // 11. 对比：如果不做这事
  const doNewAnnualCny = Math.round(cashflowSummary.baseTotal);
  const keepOldAnnualCny = Math.round(ledger.keepCurrentAnnualProfitCny);
  const incrementalDiffCny = doNewAnnualCny - keepOldAnnualCny;
  const keepCurrentCompare = {
    doNewAnnualCny,
    keepOldAnnualCny,
    incrementalDiffCny,
    worthSwitching: incrementalDiffCny > 0,
  };

  // 2. 一个角度一个角度看（实时引用单一账本数据）
  const sevenSteps = SEVEN_STEP_LABELS.map((s, idx) => {
    const livePoints = [
      `当前单价 ${ledger.unitPriceCny} 元、单件成本 ${ledger.unitCostCny} 元、启动投入 ${effectiveInvest} 元，回款周期 ${cycleDays} 天。`,
      `这件事目前属于「${decisionKindLabel}」，最坏可能亏到 ${downsideLossCny} 元。`,
      preMortemQuadrants.find((q) => q.riskLevel === 'high')?.reason ?? cashWarning,
      `顺利的话一年净进账约 ${upsideAnnualNetCny} 元，比守老本行多出 ${incrementalDiffCny} 元。`,
      cutSavings > 0 ? `先砍掉 ${kanoSummary.cutCount} 个没用功能已省下 ${cutSavings} 元，还能把账期改收预付款。` : '把非核心功能先砍掉，首版只留收款和核心体验。',
      `平均算下来期望净回报 ${expectedValueCny} 元，悲观最深回撤 ${Math.abs(Math.min(0, Math.round(cashflowSummary.worstDrawdown)))} 元。`,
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
        ? `按你过往估数的偏乐观程度，已自动扣掉 ${ledger.optimismMarginPct}% 的水分`
        : '目前按你填的原始把握来算，记得 30 天后回来核对一次真实结果',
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

/** 本地确定性谈判陪练回应（支持一步步退回重练，引用当前账本底线）。 */
export function simulateNegotiationReply(
  userLine: string,
  ledger: SingleLedgerState,
): { counterLine: string; riskHint: string } {
  const clean = userLine.trim();
  if (/(降价|打折|便宜|优惠|少算)/.test(clean)) {
    const floorPrice = Math.round(ledger.unitCostCny * 1.35);
    return {
      counterLine: `行，那你再让 15%，账期拉到 60 天，我今天就能拍板。`,
      riskHint: `小心被同时压价和拉账期：你的保本底价大约 ${floorPrice} 元，让价就必须换现款或预付。`,
    };
  }
  if (/(预付|定金|全款|现结|先付)/.test(clean)) {
    return {
      counterLine: `先付全款风险全在我这边，要不首单先付 30% 定金，验收完 15 天内结清？`,
      riskHint: `这是好信号：只要把账期锁在 15 天内，你的垫钱压力会直接砍半。`,
    };
  }
  if (/(不做了|算了|换一家|退出|底线)/.test(clean)) {
    return {
      counterLine: `别急着走，条件还能谈。你最在意的是单价还是回款时间，咱们挑一样先定下来。`,
      riskHint: `守住底线有效：记住如果不做这单、守老本行一年还有 ${ledger.keepCurrentAnnualProfitCny} 元，别做亏本买卖。`,
    };
  }
  return {
    counterLine: `听起来不错，但同类报价普遍比你低两成，你凭什么值这个价？`,
    riskHint: `对方在试探你的底气：直接亮出你能帮他省下的具体钱或时间，别急着自己先降价。`,
  };
}
