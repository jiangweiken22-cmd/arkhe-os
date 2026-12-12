import type {
  LocaleCode,
  QuantFactorInput,
  QuantVerdictResult,
  ScoringRegimeId,
  TaxAdjustedPnLSnapshot,
  VerdictSignal,
  WhiteboardFunnelNode,
} from '@arkhe/shared-contracts';

export const REGIME_WEIGHTS: Record<
  ScoringRegimeId,
  { weights: [number, number, number, number, number]; benchmark: [number, number, number, number, number] }
> = {
  cashcow: { weights: [0.25, 0.10, 0.30, 0.20, 0.15], benchmark: [80, 65, 82, 75, 75] },
  powerlaw: { weights: [0.25, 0.35, 0.10, 0.20, 0.10], benchmark: [80, 85, 60, 78, 65] },
  blitz: { weights: [0.30, 0.25, 0.15, 0.15, 0.15], benchmark: [85, 78, 65, 72, 75] },
  efficiency: { weights: [0.15, 0.15, 0.30, 0.10, 0.30], benchmark: [70, 65, 85, 60, 85] },
};

function tr(locale: LocaleCode, zhCN: string, zhTW: string, enUS: string): string {
  if (locale === 'en-US') return enUS;
  if (locale === 'zh-TW') return zhTW;
  return zhCN;
}

/**
 * Stock-Selection-Style Multi-Regime Strategic Quant Scorer.
 * Computes weighted composite score, Strategic Sharpe ratio, 1/4-Kelly capital position %,
 * and enforces Hard Veto circuit breakers.
 */
export function scoreStrategicIdea(
  input: QuantFactorInput,
  regime: ScoringRegimeId,
  locale: LocaleCode = 'zh-CN'
): QuantVerdictResult {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const demand = clamp(input.pmfPainScore, 0, 100);
  const odds = clamp(input.asymmetricOddsRatio, 0.5, 25);
  const safety = clamp(input.cashPaybackSafety, 0, 100);
  const moat = clamp(input.antiCrushMoat, 0, 100);
  const org = clamp(input.orgBandwidthFit, 0, 100);
  const dd = clamp(input.maxCashDrawdownPct, 0, 100);

  const oddsScore = clamp(Math.round(20 + 80 * (1 - Math.exp(-(odds - 1) / 4.2))), 10, 100);
  const normalizedFactors: [number, number, number, number, number] = [demand, oddsScore, safety, moat, org];
  const { weights } = REGIME_WEIGHTS[regime];

  const compositeScore = Number(
    normalizedFactors.reduce((acc, score, idx) => acc + score * weights[idx], 0).toFixed(1)
  );

  // Normalized by 112 so high-conviction scores (95-100) genuinely reach the 0.85 probability ceiling
  const winProbability = Number(clamp((demand * 0.4 + moat * 0.35 + org * 0.25) / 112, 0.12, 0.85).toFixed(3));
  const rawKelly = odds > 0 ? Math.max(0, winProbability - (1 - winProbability) / odds) : 0;
  const quarterKellyPositionPct = Math.min(30, Math.round(rawKelly * 25));
  const strategicSharpe = Number(
    Math.max(0, (winProbability * odds - (1 - winProbability)) / (1 + dd / 10)).toFixed(2)
  );

  const vetoReasons: string[] = [];
  if (input.hardProfessionalVeto) {
    vetoReasons.push(
      tr(
        locale,
        '法务/CPA财税/合规/技术专席触发红线一票否决',
        '法務/會計稅務/法遵/技術專席觸發紅線一票否決',
        'Hard Veto triggered by Legal / CPA-Tax / Compliance / CTO specialist gate'
      )
    );
  }
  if (dd > 25) {
    vetoReasons.push(
      tr(
        locale,
        `悲观最大资金回撤 ${dd}% 击穿公司自由现金 25% 铁律红线`,
        `悲觀最大資金回撤 ${dd}% 擊穿公司自由現金 25% 鐵律紅線`,
        `Pessimistic max cash drawdown ${dd}% breaches the 25% free-cash hard limit`
      )
    );
  }
  if (safety < 35) {
    vetoReasons.push(
      tr(
        locale,
        `税后现金回本安全垫仅 ${safety} 分（低于 35 分生死线）`,
        `稅後現金回本安全墊僅 ${safety} 分（低於 35 分生死線）`,
        `Post-tax payback safety score is ${safety} (below the 35-point survival floor)`
      )
    );
  }
  if (org < 25) {
    vetoReasons.push(
      tr(
        locale,
        `核心骨干严重过载（组织顺滑度 ${org} 分），强推将拖垮主业`,
        `核心骨幹嚴重過載（組織順滑度 ${org} 分），強推將拖垮主業`,
        `Core team severely overloaded (org bandwidth ${org}/100); forcing launch endangers core business`
      )
    );
  }

  let verdict: VerdictSignal;
  if (vetoReasons.length > 0) {
    verdict = 'HARD_VETO_GRAVEYARD';
  } else if (compositeScore >= 80 && strategicSharpe >= 1.6) {
    verdict = 'CORE_CONVICTION';
  } else if (compositeScore >= 68) {
    verdict = 'CALL_OPTION_MVP';
  } else if (demand >= 75 || odds >= 8) {
    verdict = 'LIMIT_ORDER_WATCH';
  } else {
    verdict = 'HARD_VETO_GRAVEYARD';
  }

  return {
    regime,
    compositeScore,
    normalizedFactors,
    winProbability,
    strategicSharpe,
    quarterKellyPositionPct: vetoReasons.length > 0 ? 0 : quarterKellyPositionPct,
    verdict,
    vetoReasons,
  };
}

/**
 * Bi-directionally compiles Multiplayer Whiteboard Funnel Nodes into a 12-Month
 * Post-Tax & Receivable-Lag-Adjusted 3-State Cash Flow Sandbox.
 */
export function compileWhiteboardToTaxPnL(
  nodes: WhiteboardFunnelNode[],
  capexStartup: number,
  monthlyFixedOpex: number,
  effectiveVatAndCorpTaxPct: number,
  receivableDaysLag: number,
  availableMasterCash: number,
  initialMonthlyTraffic = 10000
): TaxAdjustedPnLSnapshot {
  const lagMonths = Math.min(4, Math.max(0, Math.round(receivableDaysLag / 30)));
  const taxRate = Math.min(0.55, Math.max(0, effectiveVatAndCorpTaxPct / 100));
  const initialPostCapexCash = availableMasterCash - capexStartup;

  const simulateScenario = (multiplier: number): number[] => {
    const curve: number[] = [];
    let cumulativeCash = initialPostCapexCash;
    const accruedGrossInflows: number[] = [];

    for (let m = 0; m < 12; m++) {
      const ramp = 0.45 + (m / 11) * 0.95;
      let activeVolume = initialMonthlyTraffic * ramp * multiplier;
      let monthlyGrossProfit = 0;

      for (const node of nodes) {
        activeVolume = activeVolume * (Math.max(0, node.conversionPct) / 100);
        const rev = activeVolume * node.unitPrice;
        const varCost = activeVolume * node.unitVariableCost;
        monthlyGrossProfit += rev - varCost;
      }

      const postTaxContribution = monthlyGrossProfit > 0
        ? monthlyGrossProfit * (1 - taxRate)
        : monthlyGrossProfit;
      accruedGrossInflows.push(postTaxContribution);

      const collectedCashInflow = m >= lagMonths ? accruedGrossInflows[m - lagMonths] : 0;
      cumulativeCash = Math.round(cumulativeCash + collectedCashInflow - monthlyFixedOpex);
      curve.push(cumulativeCash);
    }
    return curve;
  };

  const optimistic = simulateScenario(1.32);
  const baseline = simulateScenario(1.0);
  const pessimistic = simulateScenario(0.65);

  let breakevenMonth: number | null = null;
  for (let m = 0; m < baseline.length; m++) {
    const prev = m === 0 ? initialPostCapexCash : baseline[m - 1];
    if (baseline[m] > prev && baseline[m] >= availableMasterCash) {
      breakevenMonth = m + 1;
      break;
    }
  }

  const minCashPoint = Math.min(...baseline);
  const circuitBreakerTriggered = minCashPoint < availableMasterCash * 0.2;

  return {
    capexStartup,
    monthlyFixedOpex,
    effectiveVatAndCorpTaxPct,
    receivableDaysLag,
    breakevenMonth,
    minCashPoint,
    monthlyNetCashCurve: { optimistic, baseline, pessimistic },
    circuitBreakerTriggered,
  };
}
