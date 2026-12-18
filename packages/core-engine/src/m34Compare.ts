import {
  M34_COMPARE_COLUMNS,
  M34_COMPARE_COLUMNS_EN,
  M34_UNCOMPUTED_LABEL,
  M34_UNCOMPUTED_LABEL_EN,
  seatDisplayName,
  verdictDisplayName,
  type AuditReport,
  type CashflowProjection,
  type CurrencyCode,
  type Edition,
  type ForkPremise,
  type HoldBaseline,
  type Locale,
  type M34BranchCompareRow,
  type M34BranchCompareTable,
  type M34CompareOpponent,
  type M34CompareStatus,
  type SeatId,
  type SeatSpec,
  type SeatUtterance,
  type SessionLedgerState,
  type SessionState,
  type VerdictOrder,
} from '@arkhe/shared-contracts';

export interface M34BranchSessionInput {
  id: string;
  idea: string;
  edition: Edition;
  locale: Locale;
  parentId: string | null;
  premise: ForkPremise | null;
  state: SessionState;
  stopLossCny: number;
  owner: string;
  seats: readonly SeatSpec[];
  utterances: readonly SeatUtterance<SeatId>[];
  order: VerdictOrder<SeatId> | null;
  audit: AuditReport<SeatId> | null;
  holdBaseline?: HoldBaseline | null;
  ledgerState?: SessionLedgerState | null;
  updatedAt: number;
}

export interface M34LedgerNumbers {
  investCny: number | null;
  worstLossCny: number | null;
  worstLossSource: 'pessimistic_drawdown' | 'stop_loss' | null;
  paybackMonths: number | null;
  paybackStatus: 'computed' | 'beyond_12m' | 'uncomputed';
}

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  GBP: '£',
  SGD: 'S$',
};

export function formatPlainCny(amount: number, locale: Locale = 'zh-CN', currency: CurrencyCode = 'CNY'): string {
  const abs = Math.abs(Math.round(amount));
  const sign = amount < 0 ? '-' : '';
  const sym = CURRENCY_SYMBOLS[currency] ?? '¥';
  if (locale === 'en-US' || currency !== 'CNY') {
    if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
    if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
    return `${sign}${sym}${abs.toLocaleString('en-US')}`;
  }
  if (abs >= 100_000_000) return `${sign}¥${(abs / 100_000_000).toFixed(2).replace(/\.00$/, '')}亿`;
  if (abs >= 10_000) return `${sign}¥${(abs / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return `${sign}¥${abs.toLocaleString('en-US')}`;
}

function toCompareStatus(state: SessionState): M34CompareStatus {
  if (state === 'draft' || state === 'grilling') return 'grilling';
  if (state === 'suspended') return 'suspended';
  if (state === 'issued') return 'issued';
  return 'running';
}

/**
 * 严格从已有账本（order.cashflow / stopLossCny）提取三项核心财务指标：
 * 绝不编造或猜测任何缺项数字。
 */
export function extractLedgerNumbers(
  cashflow: CashflowProjection | null | undefined,
  stopLossCny?: number | null,
): M34LedgerNumbers {
  const validStopLoss = typeof stopLossCny === 'number' && Number.isFinite(stopLossCny) && stopLossCny > 0
    ? Math.round(stopLossCny)
    : (cashflow && Number.isFinite(cashflow.stopLossCny) && cashflow.stopLossCny > 0 ? Math.round(cashflow.stopLossCny) : null);

  const hasValidCashflow = Boolean(
    cashflow
    && Array.isArray(cashflow.base)
    && cashflow.base.length > 0
    && cashflow.base.every((n) => typeof n === 'number' && Number.isFinite(n)),
  );

  if (!hasValidCashflow || !cashflow) {
    return {
      investCny: null,
      worstLossCny: validStopLoss,
      worstLossSource: validStopLoss !== null ? 'stop_loss' : null,
      paybackMonths: null,
      paybackStatus: 'uncomputed',
    };
  }

  let cumBase = 0;
  let minCumBase = 0;
  let sawNegativeBase = false;
  let paybackMonths: number | null = null;

  for (let i = 0; i < cashflow.base.length; i++) {
    cumBase += cashflow.base[i];
    if (cumBase < minCumBase) minCumBase = cumBase;
    if (cumBase < 0) sawNegativeBase = true;
    if (sawNegativeBase && paybackMonths === null && cumBase >= 0) {
      paybackMonths = i + 1;
    }
  }

  const paybackStatus: M34LedgerNumbers['paybackStatus'] = !sawNegativeBase
    ? 'computed'
    : paybackMonths !== null
      ? 'computed'
      : 'beyond_12m';
  const resolvedPaybackMonths = !sawNegativeBase ? 1 : paybackMonths;

  const investCny = Math.round(Math.abs(Math.min(0, minCumBase)));

  let worstLossCny: number | null = null;
  let worstLossSource: M34LedgerNumbers['worstLossSource'] = null;
  const hasPess = Array.isArray(cashflow.pessimistic)
    && cashflow.pessimistic.length > 0
    && cashflow.pessimistic.every((n) => typeof n === 'number' && Number.isFinite(n));
  if (hasPess) {
    let cumPess = 0;
    let minCumPess = 0;
    for (const v of cashflow.pessimistic) {
      cumPess += v;
      if (cumPess < minCumPess) minCumPess = cumPess;
    }
    if (minCumPess < 0) {
      worstLossCny = Math.round(Math.abs(minCumPess));
      worstLossSource = 'pessimistic_drawdown';
    }
  }
  if (worstLossCny === null && validStopLoss !== null) {
    worstLossCny = validStopLoss;
    worstLossSource = 'stop_loss';
  }

  return {
    investCny,
    worstLossCny,
    worstLossSource,
    paybackMonths: resolvedPaybackMonths,
    paybackStatus,
  };
}

/**
 * 与前端 `derive48hAction` 保持同一口径提炼「48 小时第一步」：
 * 若会话既无人群 48h 验证建议也尚未出结论，严格返回 null，绝不编造。
 */
export function deriveFirstStep48hFromSession(session: M34BranchSessionInput): string | null {
  const isEn = session.locale === 'en-US';
  const panel = session.order?.audience ?? null;
  if (panel?.test48h?.action?.trim()) {
    return panel.test48h.action.trim();
  }

  const order = session.order;
  const audit = session.audit;
  if (!order || !audit) {
    return null;
  }

  const veto = audit.vetoes?.[0];
  if (order.verdict === 'blocked' && veto) {
    return isEn
      ? `Hold off spending—run a 30-minute check with 1 specialist on "${veto.reason.slice(0, 64)}" first.`
      : `暂不花钱启动，先针对「${veto.reason.slice(0, 48)}」找 1 位相关专业人士或一线渠道做 30 分钟核实`;
  }

  const topDissent = audit.dissents?.[0];
  const topFlip = audit.flipThresholds?.find((f) => (topDissent ? f.seat === topDissent.seat : true))
    ?? audit.flipThresholds?.[0];

  if (topFlip) {
    return isEn
      ? 'Spend under 10% of your stop-loss cap to ask 5-10 real buyers for a paid deposit or pre-order.'
      : '用不超过止损线 10% 的极小成本，直接围绕该前提找 5–10 位真实潜在客户做收定金/预约测试';
  }
  if (order.predictions?.[0]) {
    return isEn
      ? `Run a 48-hour low-cost test with real buyers on "${order.predictions[0].statement.slice(0, 64)}".`
      : `围绕「${order.predictions[0].statement.slice(0, 48)}」用最小成本向真实客户做 48 小时验证`;
  }
  return isEn
    ? 'Skip heavy build-out for now—pitch a 1-page offer to 10 real buyers and ask for a small deposit.'
    : '先不投入重资产开发或采购，用一页说明或最小样板直接向 10 位真实客户收意向金';
}

function collectOpponents(session: M34BranchSessionInput): M34CompareOpponent[] {
  const bySeat = new Map<SeatId, M34CompareOpponent>();

  for (const v of session.audit?.vetoes ?? []) {
    bySeat.set(v.seat, {
      seatId: v.seat,
      seatName: seatDisplayName(v.seat, session.locale, session.edition, session.seats),
      veto: true,
      reason: v.reason,
    });
  }

  const latestBySeat = new Map<SeatId, SeatUtterance<SeatId>>();
  for (const u of session.utterances) {
    if (u.gate.passed) latestBySeat.set(u.seat, u);
  }
  for (const u of latestBySeat.values()) {
    if (u.veto || u.stance === 'oppose') {
      if (!bySeat.has(u.seat)) {
        bySeat.set(u.seat, {
          seatId: u.seat,
          seatName: seatDisplayName(u.seat, session.locale, session.edition, session.seats),
          veto: Boolean(u.veto),
          reason: u.veto?.reason || u.claim,
        });
      }
    }
  }

  for (const d of session.audit?.dissents ?? []) {
    if (!bySeat.has(d.seat)) {
      bySeat.set(d.seat, {
        seatId: d.seat,
        seatName: seatDisplayName(d.seat, session.locale, session.edition, session.seats),
        veto: false,
        reason: d.claim,
      });
    }
  }

  return [...bySeat.values()];
}

function buildHoldBaselineRow(root: M34BranchSessionInput, locale: Locale, now: number): M34BranchCompareRow {
  const isEn = locale === 'en-US';
  const currency: CurrencyCode = root.ledgerState?.currency ?? (isEn ? 'USD' : 'CNY');
  const hb = root.holdBaseline;
  const zeroDisplay = formatPlainCny(0, locale, currency);
  return {
    sessionId: `${root.id}:hold-baseline`,
    isBaseline: true,
    isHoldBaseline: true,
    branchLabel: isEn ? 'Keep Status Quo (Baseline)' : '守好老本行（不做这事）',
    premiseText: hb?.summary?.trim()
      || (isEn
        ? 'Do not launch this bet yet; keep existing cash, customers, and weekly hours intact'
        : '如果不做这事，守好老本行：零新增投入、保住现有现金与精力'),
    state: 'issued',
    verdict: 'watch',
    verdictLabel: isEn ? 'Status Quo Baseline' : '对照基准',
    investCny: 0,
    investDisplay: zeroDisplay,
    worstLossCny: 0,
    worstLossDisplay: isEn ? `${zeroDisplay} (no new cash risk)` : `${zeroDisplay}（无新增亏损）`,
    paybackMonths: 0,
    paybackStatus: 'computed',
    paybackDisplay: isEn ? 'Immediate (no outlay)' : '无需回本',
    opponents: [],
    opponentsDisplay: isEn ? 'None (reference baseline)' : '无（基准对照）',
    firstStep48h: hb?.opportunityCostNote?.trim()
      || (isEn
        ? 'Compare every option against doing nothing before committing real cash'
        : '把每个新方案都和“不动、守好老本行”比一比，明显更划算再出手'),
    firstStep48hDisplay: hb?.opportunityCostNote?.trim()
      || (isEn
        ? 'Compare every option against doing nothing before committing real cash'
        : '把每个新方案都和“不动、守好老本行”比一比，明显更划算再出手'),
    stopLossCny: 0,
    owner: root.order?.owner || root.owner || (isEn ? 'Owner' : '本人'),
    updatedAt: root.updatedAt || now,
  };
}

/**
 * 构造 M3.4 / M3.5「多方案并排比一比」固定五列对照表：
 * 默认第 0 行为「守好老本行（不做这事）」对照基准（holdBaseline），
 * 随后列出原方案与所有分叉设想；严格零编造：任何尚未算出的字段保持 null 并显示「这项还没算出来」。
 */
export function buildFiveColumnCompareTable(input: {
  rootSessionId: string;
  currentSessionId: string;
  sessions: readonly M34BranchSessionInput[];
  now?: number;
  locale?: Locale;
  includeHoldBaseline?: boolean;
}): M34BranchCompareTable {
  const now = input.now ?? Date.now();
  const root = input.sessions.find((s) => s.id === input.rootSessionId) ?? input.sessions[0];
  const locale: Locale = input.locale ?? root?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const uncomputedLabel = isEn ? M34_UNCOMPUTED_LABEL_EN : M34_UNCOMPUTED_LABEL;
  const columns = isEn ? M34_COMPARE_COLUMNS_EN : M34_COMPARE_COLUMNS;
  const includeHoldBaseline = input.includeHoldBaseline !== false;

  const ordered = [
    ...(root ? [root] : []),
    ...input.sessions
      .filter((s) => !root || s.id !== root.id)
      .sort((a, b) => a.updatedAt - b.updatedAt),
  ];

  const sessionRows: M34BranchCompareRow[] = ordered.map((s, idx) => {
    const isBaseline = root ? s.id === root.id : idx === 0;
    const state = toCompareStatus(s.state);
    const verdict = s.order?.verdict ?? null;
    const currency: CurrencyCode = s.ledgerState?.currency ?? (isEn ? 'USD' : 'CNY');
    const verdictLabel = verdict
      ? verdictDisplayName(verdict, locale)
      : state === 'running'
        ? (isEn ? 'In progress' : '讨论中')
        : state === 'suspended'
          ? (isEn ? 'Paused' : '已暂停')
          : (isEn ? 'Not started' : '还没开聊');

    const stopLossRaw = s.order?.stopLossCny ?? s.stopLossCny;
    const stopLossCny = Number.isFinite(stopLossRaw) && stopLossRaw > 0 ? Math.round(stopLossRaw) : null;
    const ledger = extractLedgerNumbers(s.order?.cashflow, stopLossCny);

    const investDisplay = ledger.investCny !== null ? formatPlainCny(ledger.investCny, locale, currency) : uncomputedLabel;
    const worstLossDisplay = ledger.worstLossCny !== null
      ? ledger.worstLossSource === 'stop_loss'
        ? (isEn
          ? `${formatPlainCny(ledger.worstLossCny, locale, currency)} (stop-loss cap)`
          : `${formatPlainCny(ledger.worstLossCny, locale, currency)}（停手上限）`)
        : formatPlainCny(ledger.worstLossCny, locale, currency)
      : uncomputedLabel;
    const paybackDisplay = ledger.paybackStatus === 'computed' && ledger.paybackMonths !== null
      ? ledger.paybackMonths <= 1
        ? (isEn ? 'Breaks even in month 1' : '第 1 个月即打平')
        : (isEn ? `Month ${ledger.paybackMonths}` : `第 ${ledger.paybackMonths} 个月回本`)
      : ledger.paybackStatus === 'beyond_12m'
        ? (isEn ? 'Over 12 months' : '12 个月内未回本')
        : uncomputedLabel;

    const opponents = collectOpponents(s);
    const hasDebateData = s.utterances.some((u) => u.gate.passed) || s.audit !== null;
    const opponentsDisplay = !hasDebateData
      ? uncomputedLabel
      : opponents.length === 0
        ? (isEn ? 'No objections' : '暂无反对意见')
        : opponents
            .slice(0, 3)
            .map((o) => `${o.seatName}${o.veto ? (isEn ? ' (veto)' : '（叫停）') : ''}`)
            .join(isEn ? ', ' : '、')
          + (opponents.length > 3 ? (isEn ? ` +${opponents.length - 3} more` : ` 等 ${opponents.length} 位`) : '');

    const firstStep48h = deriveFirstStep48hFromSession({ ...s, locale });
    const firstStep48hDisplay = firstStep48h ?? uncomputedLabel;

    const branchLabel = isBaseline
      ? (isEn ? 'Original Plan' : '原方案')
      : (isEn ? `Option ${idx}` : `设想 ${idx}`);
    const premiseText = isBaseline
      ? s.idea.trim().slice(0, 100)
      : (s.premise?.text?.trim() || s.idea.trim().slice(0, 100));

    return {
      sessionId: s.id,
      isBaseline,
      branchLabel,
      premiseText,
      state,
      verdict,
      verdictLabel,
      investCny: ledger.investCny,
      investDisplay,
      worstLossCny: ledger.worstLossCny,
      worstLossDisplay,
      paybackMonths: ledger.paybackMonths,
      paybackStatus: ledger.paybackStatus,
      paybackDisplay,
      opponents,
      opponentsDisplay,
      firstStep48h,
      firstStep48hDisplay,
      stopLossCny,
      owner: s.order?.owner || s.owner || (isEn ? 'TBD' : '待定'),
      updatedAt: s.updatedAt,
    };
  });

  const rows: M34BranchCompareRow[] = includeHoldBaseline && root
    ? [buildHoldBaselineRow(root, locale, now), ...sessionRows]
    : sessionRows;

  return {
    rootSessionId: root?.id ?? input.rootSessionId,
    currentSessionId: input.currentSessionId,
    columns,
    rows,
    generatedAt: now,
  };
}
