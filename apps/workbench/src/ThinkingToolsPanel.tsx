import { useMemo, useState } from 'react';
import type { CashflowProjection, InquiryKind } from '@arkhe/shared-contracts';
import { BILINGUAL_COLLAB_M40, CURRENCIES, type CurrencyCode } from '@arkhe/i18n-locales';
import { formatMoney } from './format';
import { useAppPrefs } from './i18n';
import {
  computeAllThinkingTools,
  getMoatPlainLabels,
  getThinkingTools,
  pickPrimaryToolId,
  type FeatureBucket,
  type SingleLedgerState,
  type ThinkingToolId,
} from './thinkingTools';

export interface ThinkingToolsPanelProps {
  idea: string;
  kind?: InquiryKind | null;
  ledger: SingleLedgerState;
  onLedgerChange(updater: (prev: SingleLedgerState) => SingleLedgerState): void;
  baseCashflow?: CashflowProjection | null;
  readOnly?: boolean;
  remoteUpdatedBy?: string | null;
  liveSynced?: boolean;
  onOpenBmcCanvas?(): void;
  onOpenNegotiationPractice?(): void;
}

const FEATURE_BUCKET_LABELS_ZH: Record<FeatureBucket, string> = {
  must_have: '没有会骂人',
  better_more: '越多越好',
  delighter: '有了才惊喜',
  cut_now: '现在先砍掉',
};

const FEATURE_BUCKET_LABELS_EN: Record<FeatureBucket, string> = {
  must_have: 'Must-have',
  better_more: 'More is better',
  delighter: 'Nice surprise',
  cut_now: 'Cut for now',
};

export function ThinkingToolsPanel({
  idea,
  kind = null,
  ledger,
  onLedgerChange,
  baseCashflow = null,
  readOnly = false,
  remoteUpdatedBy = null,
  liveSynced = false,
  onOpenBmcCanvas,
  onOpenNegotiationPractice,
}: ThinkingToolsPanelProps) {
  const { locale, isEn, currency, setCurrency, t } = useAppPrefs();
  const syncCopy = BILINGUAL_COLLAB_M40[locale]?.ledgerSync ?? BILINGUAL_COLLAB_M40['zh-CN'].ledgerSync;
  const tools = useMemo(() => getThinkingTools(locale), [locale]);
  const moatLabels = useMemo(() => getMoatPlainLabels(locale), [locale]);
  const bucketLabels = isEn ? FEATURE_BUCKET_LABELS_EN : FEATURE_BUCKET_LABELS_ZH;

  const recommendedId = useMemo(
    () => pickPrimaryToolId(idea, kind, Boolean(baseCashflow)),
    [idea, kind, baseCashflow],
  );
  const [selectedId, setSelectedId] = useState<ThinkingToolId | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);

  const activeId = selectedId ?? recommendedId;
  const activeMeta = tools.find((item) => item.id === activeId) ?? tools[0];
  const computed = useMemo(
    () => computeAllThinkingTools(ledger, baseCashflow, locale),
    [ledger, baseCashflow, locale],
  );

  const money = (v: number) => formatMoney(v, currency, locale);
  const patchLedger = (patch: Partial<SingleLedgerState>) => {
    if (readOnly) return;
    onLedgerChange((prev) => ({ ...prev, ...patch }));
  };

  const renderToolBody = () => {
    switch (activeId) {
      case 'ev_tree': {
        const isOneWay =
          computed.evTree.decisionKindLabel === '退不回来的大决定' ||
          computed.evTree.decisionKindLabel === 'Hard-to-reverse decision';
        return (
          <div className="tt-body">
            <div className="tt-pill-row">
              <span className={`tt-tag ${isOneWay ? 'warn' : 'ok'}`}>
                {computed.evTree.decisionKindLabel}
              </span>
              <span className="tt-meta num">
                {t(
                  `留出安全余量后成算约 ${computed.evTree.adjustedProbPct}%`,
                  `After safety margin: ~${computed.evTree.adjustedProbPct}% odds`,
                )}
              </span>
            </div>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('你觉得做成的把握', 'Your estimated chance of success')}</span>
                <b className="num">{ledger.successProbPct}%</b>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                disabled={readOnly}
                value={ledger.successProbPct}
                onChange={(e) => patchLedger({ successProbPct: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('单客价格', 'Price per order')}</span>
                <b className="num">{money(ledger.unitPriceCny)}</b>
              </div>
              <input
                type="range"
                min={20}
                max={2000}
                step={10}
                disabled={readOnly}
                value={ledger.unitPriceCny}
                onChange={(e) => patchLedger({ unitPriceCny: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>{t('平均能赚', 'Expected net')}</span>
                <strong className="num">{money(computed.evTree.expectedValueCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('做顺一年赚', 'Good-year upside')}</span>
                <strong className="num">{money(computed.evTree.upsideAnnualNetCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('做砸最多亏', 'Worst-case loss')}</span>
                <strong className="num">{money(computed.evTree.downsideLossCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">{computed.evTree.verdictHint}</p>
          </div>
        );
      }

      case 'seven_hats': {
        const cur = computed.sevenSteps[ledger.sevenStepIndex] ?? computed.sevenSteps[0];
        return (
          <div className="tt-body">
            <div className="tt-steps-bar">
              {computed.sevenSteps.map((st, idx) => (
                <button
                  key={st.label}
                  type="button"
                  disabled={readOnly}
                  className={`tt-step-chip${idx === ledger.sevenStepIndex ? ' on' : ''}`}
                  onClick={() => patchLedger({ sevenStepIndex: idx })}
                >
                  {idx + 1}. {st.label}
                </button>
              ))}
            </div>
            <div className="tt-focus-card">
              <div className="tt-focus-title">
                {t(`第 ${cur.step} 步：${cur.label}`, `Step ${cur.step}: ${cur.label}`)}
              </div>
              <p className="tt-meta">{cur.prompt}</p>
              <p className="tt-live-text">{cur.livePoint}</p>
              <div className="tt-row-end">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={readOnly || ledger.sevenStepIndex <= 0}
                  onClick={() => patchLedger({ sevenStepIndex: Math.max(0, ledger.sevenStepIndex - 1) })}
                >
                  {t('上一步', 'Previous')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={readOnly || ledger.sevenStepIndex >= computed.sevenSteps.length - 1}
                  onClick={() =>
                    patchLedger({ sevenStepIndex: Math.min(computed.sevenSteps.length - 1, ledger.sevenStepIndex + 1) })
                  }
                >
                  {t('下一个角度', 'Next angle')}
                </button>
              </div>
            </div>
          </div>
        );
      }

      case 'ccc_cash':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('客户多久给你回款', 'Days until customers pay you')}</span>
                <b className="num">{t(`${ledger.receivableDays} 天`, `${ledger.receivableDays} days`)}</b>
              </div>
              <input
                type="range"
                min={0}
                max={120}
                step={5}
                disabled={readOnly}
                value={ledger.receivableDays}
                onChange={(e) => patchLedger({ receivableDays: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('货压在手里的天数', 'Days inventory sits on hand')}</span>
                <b className="num">{t(`${ledger.inventoryDays} 天`, `${ledger.inventoryDays} days`)}</b>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                disabled={readOnly}
                value={ledger.inventoryDays}
                onChange={(e) => patchLedger({ inventoryDays: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('供应商给你的账期', 'Days suppliers let you wait')}</span>
                <b className="num">{t(`${ledger.payableDays} 天`, `${ledger.payableDays} days`)}</b>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                disabled={readOnly}
                value={ledger.payableDays}
                onChange={(e) => patchLedger({ payableDays: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>{t('需要垫钱周期', 'Cash wait cycle')}</span>
                <strong className="num">{t(`${computed.cashCycle.cycleDays} 天`, `${computed.cashCycle.cycleDays}d`)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('大约要准备周转金', 'Working cash needed')}</span>
                <strong className="num">{money(computed.cashCycle.workingCapitalGapCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('现金最低点', 'Lowest cash month')}</span>
                <strong className="num">
                  {computed.cashCycle.worstCashMonth
                    ? t(`第 ${computed.cashCycle.worstCashMonth} 月`, `Month ${computed.cashCycle.worstCashMonth}`)
                    : '—'}
                </strong>
              </div>
            </div>
            <p className="tt-hint">{computed.cashCycle.warning}</p>
          </div>
        );

      case 'slicing_pie':
        return (
          <div className="tt-body">
            <div className="tt-partner-list">
              {ledger.partners.map((pt, idx) => {
                const split = computed.partnerSplit.find((s) => s.id === pt.id);
                return (
                  <div className="tt-partner-row" key={pt.id}>
                    <div className="tt-partner-top">
                      <strong>{pt.name}</strong>
                      <span className="tt-share num">{split?.sharePct ?? 0}%</span>
                    </div>
                    <div className="tt-inline-inputs">
                      <label>
                        <span>{t(`出钱（${currency}）`, `Cash put in (${currency})`)}</span>
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          disabled={readOnly}
                          value={pt.cashCny}
                          onChange={(e) => {
                            if (readOnly) return;
                            const val = Math.max(0, Number(e.target.value) || 0);
                            onLedgerChange((prev) => ({
                              ...prev,
                              partners: prev.partners.map((p, i) => (i === idx ? { ...p, cashCny: val } : p)),
                            }));
                          }}
                        />
                      </label>
                      <label>
                        <span>{t('每月出力（小时）', 'Monthly hours')}</span>
                        <input
                          type="number"
                          min={0}
                          max={300}
                          step={10}
                          disabled={readOnly}
                          value={pt.monthlyHours}
                          onChange={(e) => {
                            if (readOnly) return;
                            const val = Math.max(0, Number(e.target.value) || 0);
                            onLedgerChange((prev) => ({
                              ...prev,
                              partners: prev.partners.map((p, i) => (i === idx ? { ...p, monthlyHours: val } : p)),
                            }));
                          }}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="tt-hint">
              {t(
                '真金白银按 2 倍风险折算，出力按市场时薪折算，谁中途退出也算得清清楚楚。',
                'Cash counts at 2× risk weight and hours at market rate, so any split or exit stays fair and transparent.',
              )}
            </p>
          </div>
        );

      case 'pre_mortem':
        return (
          <div className="tt-body">
            <div className="tt-quad-grid">
              {computed.preMortemQuadrants.map((q) => (
                <div className={`tt-quad risk-${q.riskLevel}`} key={q.title}>
                  <div className="tt-quad-title">{q.title}</div>
                  <p>{q.reason}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'kano':
        return (
          <div className="tt-body">
            <div className="tt-feature-list">
              {ledger.features.map((f) => (
                <div className="tt-feature-row" key={f.id}>
                  <div className="tt-feature-main">
                    <span>{f.name}</span>
                    <span className="tt-meta num">{money(f.devCostCny)}</span>
                  </div>
                  <select
                    aria-label={t(`${f.name} 分类`, `${f.name} priority`)}
                    disabled={readOnly}
                    value={f.bucket}
                    onChange={(e) => {
                      if (readOnly) return;
                      const bucket = e.target.value as FeatureBucket;
                      onLedgerChange((prev) => ({
                        ...prev,
                        features: prev.features.map((item) => (item.id === f.id ? { ...item, bucket } : item)),
                      }));
                    }}
                  >
                    {(Object.keys(bucketLabels) as FeatureBucket[]).map((b) => (
                      <option key={b} value={b}>
                        {bucketLabels[b]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className="tt-hint num">
              {t(
                `先砍掉 ${computed.kanoSummary.cutCount} 项，能省下 ${money(computed.kanoSummary.savedCostCny)}，启动投入降到 ${money(computed.kanoSummary.effectiveInvestCny)}（已同步到全部算账工具）。`,
                `Cutting ${computed.kanoSummary.cutCount} item(s) saves ${money(computed.kanoSummary.savedCostCny)}, bringing upfront spend down to ${money(computed.kanoSummary.effectiveInvestCny)} (synced everywhere).`,
              )}
            </p>
          </div>
        );

      case 'seven_powers':
        return (
          <div className="tt-body">
            <div className="tt-check-list">
              {moatLabels.map((label, idx) => (
                <label className="tt-check-row" key={label}>
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={ledger.moatFlags[idx]}
                    onChange={(e) => {
                      if (readOnly) return;
                      const checked = e.target.checked;
                      onLedgerChange((prev) => {
                        const next = [...prev.moatFlags] as SingleLedgerState['moatFlags'];
                        next[idx] = checked;
                        return { ...prev, moatFlags: next };
                      });
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="tt-hint">
              {isEn ? (
                <>
                  Checked <b className="num">{computed.moatSummary.checkedCount}/7</b>: {computed.moatSummary.verdict}
                </>
              ) : (
                <>
                  占了 <b className="num">{computed.moatSummary.checkedCount}/7</b> 条：{computed.moatSummary.verdict}
                </>
              )}
            </p>
          </div>
        );

      case 'ansoff':
        return (
          <div className="tt-body">
            <div className="tt-check-list">
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={ledger.jumpFlags.newCustomer}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newCustomer: e.target.checked } })
                  }
                />
                <span>{t('换了一批全新的客户（之前没打过交道）', 'Brand-new customer group (never served before)')}</span>
              </label>
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={ledger.jumpFlags.newProduct}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newProduct: e.target.checked } })
                  }
                />
                <span>{t('换了一套全新的产品或服务（之前没做过）', 'Brand-new product or service (never built before)')}</span>
              </label>
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={ledger.jumpFlags.newRegion}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newRegion: e.target.checked } })
                  }
                />
                <span>{t('换了一个全新的地方或渠道（比如跨城或卖到国外）', 'Brand-new region or channel (e.g. new city or country)')}</span>
              </label>
            </div>
            <div className="tt-focus-card">
              <div className="tt-focus-title">{computed.jumpSummary.riskLabel}</div>
              <p className="tt-hint">{computed.jumpSummary.advice}</p>
            </div>
          </div>
        );

      case 'bmc':
        return (
          <div className="tt-body">
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>{t('每单毛利', 'Margin / order')}</span>
                <strong className="num">{money(ledger.unitPriceCny - ledger.unitCostCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('月固定开销', 'Monthly fixed cost')}</span>
                <strong className="num">{money(ledger.monthlyFixedCostCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('停手底线', 'Stop-loss limit')}</span>
                <strong className="num">{money(ledger.stopLossCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">
              {t(
                '九个格子有任何一格说不清楚，就先别急着砸钱。',
                'If any of the 9 boxes is still fuzzy, hold off on spending big money.',
              )}
            </p>
            {onOpenBmcCanvas && (
              <button type="button" className="btn ghost" onClick={onOpenBmcCanvas}>
                {t('打开完整生意九宫格 →', 'Open full 9-box business grid →')}
              </button>
            )}
          </div>
        );

      case 'negotiation':
        return (
          <div className="tt-body">
            <div className="tt-focus-card">
              <div className="tt-focus-title">
                {t('直接用真实的对方分身 1v1 练谈判', 'Practice 1-on-1 with a real counterpart twin')}
              </div>
              <p className="tt-hint">
                {t(
                  '我们已经把谈判练手统一升级为真实对话引擎：先导入聊天记录、文档或发 3 分钟手机问卷建成对方分身，再由他用真实脾气和底线跟你来回过招，随时能退回重说。',
                  'Negotiation practice now runs on our real counterpart engine: build a twin from chat logs, notes, or a 3-minute mobile survey, then rehearse back-and-forth with undo support.',
                )}
              </p>
              <div className="tt-row-end">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => onOpenNegotiationPractice?.()}
                >
                  {t('打开真实谈判练手室 →', 'Open real negotiation practice →')}
                </button>
              </div>
            </div>
          </div>
        );

      case 'base_zero':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('守好老本行，一年大概能赚', 'Expected yearly net if you stay put')}</span>
                <b className="num">{money(ledger.keepCurrentAnnualProfitCny)}</b>
              </div>
              <input
                type="range"
                min={0}
                max={600_000}
                step={10_000}
                disabled={readOnly}
                value={ledger.keepCurrentAnnualProfitCny}
                onChange={(e) => patchLedger({ keepCurrentAnnualProfitCny: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>{t('做这件新事', 'Do the new move')}</span>
                <strong className="num">{money(computed.keepCurrentCompare.doNewAnnualCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('守好老本行', 'Keep current path')}</span>
                <strong className="num">{money(computed.keepCurrentCompare.keepOldAnnualCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>{t('里外里差额', 'Net difference')}</span>
                <strong className="num">{money(computed.keepCurrentCompare.incrementalDiffCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">
              {computed.keepCurrentCompare.worthSwitching
                ? t(
                    '账面上比守老本行多赚，值得拿小钱试水验证。',
                    'On paper this beats staying put — worth a small paid pilot to verify.',
                  )
                : t(
                    '账面上还不如把精力放在老本行里，除非你能把新事的毛利或单量再拉高一档。',
                    'On paper your current work pays better unless you raise margin or order volume.',
                  )}
            </p>
          </div>
        );

      case 'calibration':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>{t('自动安全余量（防自己太乐观）', 'Safety buffer against over-optimism')}</span>
                <b className="num">{ledger.optimismMarginPct}%</b>
              </div>
              <input
                type="range"
                min={0}
                max={35}
                step={5}
                disabled={readOnly}
                value={ledger.optimismMarginPct}
                onChange={(e) => patchLedger({ optimismMarginPct: Number(e.target.value) })}
              />
            </label>
            <div className="tt-focus-card">
              <div className="tt-focus-title num">
                {t(
                  `你估 ${computed.calibrationNote.rawProbPct}% → 留余量后按 ${computed.calibrationNote.adjustedProbPct}% 算账`,
                  `Your ${computed.calibrationNote.rawProbPct}% → buffered to ${computed.calibrationNote.adjustedProbPct}%`,
                )}
              </div>
              <p className="tt-hint">{computed.calibrationNote.plainHint}</p>
            </div>
          </div>
        );
    }
  };

  return (
    <section className="tt-panel" aria-label={t('思考小工具', 'Thinking tools')}>
      {remoteUpdatedBy && (
        <div className="tt-sync-banner" role="status" data-ledger-sync-banner="true">
          <span className="tt-sync-dot" aria-hidden="true" />
          <span>{syncCopy.updatedBy.replace('{name}', remoteUpdatedBy)}</span>
        </div>
      )}

      {readOnly && (
        <div className="tt-readonly-banner" role="status" data-ledger-readonly="true">
          {syncCopy.readOnlyNotice}
        </div>
      )}

      <div className="tt-currency-bar">
        <span className="meta">
          {t('算账币种', 'Currency')}
          {liveSynced && <span className="tt-live-pill"> · {syncCopy.liveSyncedBadge}</span>}
        </span>
        <div className="tt-currency-pills" role="group" aria-label={t('切换算账币种', 'Switch currency')}>
          {CURRENCIES.map((c) => (
            <button
              key={c.code}
              type="button"
              className={`tt-cur-pill${currency === c.code ? ' on' : ''}`}
              onClick={() => setCurrency(c.code as CurrencyCode)}
            >
              {c.symbol} {c.code}
            </button>
          ))}
        </div>
      </div>

      {ledger.prefillNotes && ledger.prefillNotes.length > 0 && (
        <div className="tt-prefill-banner">
          {t('已自动预填：', 'Auto-prefilled: ')}
          {ledger.prefillNotes.join(' · ')}
        </div>
      )}

      <div className="tt-card">
        <div className="tt-card-head">
          <div>
            <h3 className="tt-title">{activeMeta.title}</h3>
            <p className="tt-sub">{activeMeta.subtitle}</p>
          </div>
          {activeId === recommendedId && (
            <span className="tt-rec-badge">{t('此刻最合用', 'Best fit now')}</span>
          )}
        </div>

        {renderToolBody()}

        <details className="tt-origin" data-audit-detail="true">
          <summary>{t('查看背后依据', 'View method source')}</summary>
          <p className="tt-origin-note">
            {t('下面是给较真的人看的原始数据和方法出处', 'Raw data and method origins for readers who want details')}
          </p>
          <p className="tt-origin-method">（{activeMeta.methodOrigin}）</p>
        </details>
      </div>

      <div className="tt-more-wrap">
        <button
          type="button"
          className="tt-more-btn"
          aria-expanded={showAllTools}
          onClick={() => setShowAllTools((v) => !v)}
        >
          {showAllTools
            ? t('收起其余小工具', 'Hide other tools')
            : t('还有 11 个小工具 ›', '11 more thinking tools ›')}
        </button>

        {showAllTools && (
          <div className="tt-grid" role="list" aria-label={t('全部思考小工具', 'All thinking tools')}>
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className={`tt-grid-item${tool.id === activeId ? ' active' : ''}`}
                onClick={() => {
                  setSelectedId(tool.id);
                  setShowAllTools(false);
                }}
              >
                <span className="tt-grid-title">{tool.title}</span>
                <span className="tt-grid-sub">{tool.subtitle}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
