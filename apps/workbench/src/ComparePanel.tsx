import { useCallback, useEffect, useState } from 'react';
import {
  M34_COMPARE_COLUMNS,
  M34_UNCOMPUTED_LABEL,
  type ForkPremise,
  type M34BranchCompareRow,
  type M34BranchCompareTable,
  type M34CalibrationReport,
  type SeatSpec,
} from '@arkhe/shared-contracts';
import { CURRENCIES, type CurrencyCode } from '@arkhe/i18n-locales';
import type { Thread } from './thread';
import type { ExtendedSessionSnapshot } from './m18Types';
import { buildLocalCompareRow } from './decisionMap';
import { seatName } from './shellCopy';
import { formatMoney } from './format';
import { useAppPrefs } from './i18n';
import {
  fetchM34Calibration,
  fetchM34CompareTable,
  resolveM34Prediction,
} from './m34Client';

export interface ComparePanelProps {
  sessionId?: string | null;
  snapshot?: ExtendedSessionSnapshot | null;
  thread?: Thread | null;
  seats?: readonly SeatSpec[];
  onFork?(premise: ForkPremise): void;
  onSelectBranch?(sessionId: string): void;
}

const COMPARE_COLUMNS_EN = [
  'Upfront spend',
  'Worst-case loss',
  'Payback time',
  'Who disagrees',
  'First 48h step',
] as const;

export function ComparePanel({
  sessionId,
  snapshot = null,
  thread = null,
  seats = [],
  onFork,
  onSelectBranch,
}: ComparePanelProps) {
  const { locale, isEn, currency, setCurrency, t } = useAppPrefs();
  const uncomputedLabel = t(M34_UNCOMPUTED_LABEL, 'Not calculated yet');
  const activeSessionId = sessionId ?? snapshot?.id ?? null;

  const [table, setTable] = useState<M34BranchCompareTable | null>(null);
  const [calibration, setCalibration] = useState<M34CalibrationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [forkOpen, setForkOpen] = useState(false);
  const [forkText, setForkText] = useState('');

  const isGuestViewer = snapshot?.capabilities?.rsi === false;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cmp, cal] = await Promise.all([
        activeSessionId ? fetchM34CompareTable(activeSessionId).catch(() => null) : Promise.resolve(null),
        isGuestViewer ? Promise.resolve(null) : fetchM34Calibration().catch(() => null),
      ]);
      if (cmp) setTable(cmp);
      if (cal) setCalibration(cal);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [activeSessionId, isGuestViewer]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const fallbackRow: M34BranchCompareRow | null =
    !table && activeSessionId
      ? buildLocalCompareRow({
          sessionId: activeSessionId,
          idea: snapshot?.idea ?? '',
          premise: snapshot?.premise ?? null,
          isBaseline: !snapshot?.parentId,
          thread,
          snapshot,
          seats,
        })
      : null;

  const rows: M34BranchCompareRow[] = table ? table.rows : fallbackRow ? [fallbackRow] : [];
  const columns = isEn ? COMPARE_COLUMNS_EN : (table?.columns ?? M34_COMPARE_COLUMNS);

  const handleCreateBranch = () => {
    const clean = forkText.trim();
    if (!clean || !onFork) return;
    onFork({ kind: 'assumption', text: clean });
    setForkText('');
    setForkOpen(false);
  };

  const handleResolvePrediction = async (predId: string, outcome: 0 | 1) => {
    if (resolvingId) return;
    setResolvingId(predId);
    setError(null);
    try {
      await resolveM34Prediction(predId, outcome);
      const nextCal = await fetchM34Calibration();
      setCalibration(nextCal);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResolvingId(null);
    }
  };

  const formatCellMoney = (amount: number | null, fallbackDisplay?: string) => {
    if (amount === null) return uncomputedLabel;
    if (currency === 'CNY' && !isEn && fallbackDisplay && fallbackDisplay !== M34_UNCOMPUTED_LABEL) {
      return fallbackDisplay;
    }
    return formatMoney(amount, currency, locale);
  };

  const localizeMaybeUncomputed = (display?: string | null) => {
    if (!display || display === M34_UNCOMPUTED_LABEL) return uncomputedLabel;
    return display;
  };

  return (
    <div className="m34-compare-panel" data-m34-compare="true">
      <section className="m34-section" aria-label={t('多方案并排比一比', 'Compare options side by side')}>
        <div className="m34-sec-head">
          <div>
            <h3 className="h" style={{ margin: 0 }}>
              {t('多方案并排比一比', 'Compare options side by side')}
            </h3>
            <div className="meta">
              {t(
                '数字全部来自真实账本，没算出来的地方直接留白不编数',
                'Every number comes from your real ledger — uncalculated cells stay honest instead of guessed',
              )}
            </div>
          </div>
          <div className="m34-head-actions">
            {onFork && (
              <button type="button" className="btn ghost rp-btn-sm" onClick={() => setForkOpen((v) => !v)}>
                {t('↳ 换个设想试试', '↳ Try a new angle')}
              </button>
            )}
            <button type="button" className="rp-link-btn" disabled={loading} onClick={() => void refresh()}>
              {loading ? t('刷新中…', 'Refreshing…') : t('刷新', 'Refresh')}
            </button>
          </div>
        </div>

        <div className="tt-currency-bar">
          <span className="meta">{t('显示币种', 'Currency')}</span>
          <div className="tt-currency-pills" role="group" aria-label={t('切换对比币种', 'Switch compare currency')}>
            {CURRENCIES.map((cur) => (
              <button
                key={cur.code}
                type="button"
                className={`tt-cur-pill${currency === cur.code ? ' on' : ''}`}
                onClick={() => setCurrency(cur.code as CurrencyCode)}
              >
                {cur.symbol} {cur.code}
              </button>
            ))}
          </div>
        </div>

        {forkOpen && onFork && (
          <div className="m34-fork-box">
            <input
              type="text"
              className="rp-input"
              maxLength={400}
              aria-label={t('新设想内容', 'New branch assumption')}
              placeholder={t(
                '比如：先收 50% 定金再开工、把房租砍一半、只卖给老客户…',
                'e.g. Take a 50% deposit upfront, cut rent in half, sell only to existing clients…',
              )}
              value={forkText}
              onChange={(e) => setForkText(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && forkText.trim()) {
                  e.preventDefault();
                  handleCreateBranch();
                }
              }}
            />
            <div className="row">
              <button type="button" className="btn primary rp-btn-sm" disabled={!forkText.trim()} onClick={handleCreateBranch}>
                {t('开新设想对比', 'Create branch')}
              </button>
              <button type="button" className="btn ghost rp-btn-sm" onClick={() => setForkOpen(false)}>
                {t('取消', 'Cancel')}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="m34-error-box" role="alert">
            {error}
          </div>
        )}

        {rows.length === 0 ? (
          <div className="meta">
            {t(
              '当前还没有可对比的方案，先聊聊你的想法，或点「↳ 换个设想试试」开出平行分支。',
              'No branches to compare yet. Start chatting or click "Try a new angle" to add a parallel option.',
            )}
          </div>
        ) : (
          <div className="m34-table-wrap">
            <table className="m34-compare-table" aria-label={t('多方案并排五列对照表', 'Side-by-side 5-column comparison')}>
              <thead>
                <tr>
                  <th>{t('方案', 'Option')}</th>
                  {columns.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isCurrent = row.sessionId === activeSessionId;
                  return (
                    <tr key={row.sessionId} className={isCurrent ? 'is-current' : ''}>
                      <td className="m34-col-plan">
                        <div className="m34-plan-name">
                          <b>{row.branchLabel}</b>
                          {isCurrent && <span className="m34-tag-cur">{t('当前', 'Current')}</span>}
                        </div>
                        <div className="meta">{row.premiseText}</div>
                        <div className="m34-plan-status">{row.verdictLabel}</div>
                        {!isCurrent && onSelectBranch && (
                          <button
                            type="button"
                            className="rp-link-btn"
                            onClick={() => onSelectBranch(row.sessionId)}
                          >
                            {t('切到这个设想 →', 'Open this option →')}
                          </button>
                        )}
                      </td>
                      <td className={`num${row.investCny === null ? ' is-uncomputed' : ''}`}>
                        {formatCellMoney(row.investCny, row.investDisplay)}
                      </td>
                      <td className={`num${row.worstLossCny === null ? ' is-uncomputed' : ''}`}>
                        {formatCellMoney(row.worstLossCny, row.worstLossDisplay)}
                      </td>
                      <td className={`num${row.paybackStatus === 'uncomputed' ? ' is-uncomputed' : ''}`}>
                        {localizeMaybeUncomputed(row.paybackDisplay)}
                      </td>
                      <td className={row.opponentsDisplay === M34_UNCOMPUTED_LABEL ? 'is-uncomputed' : ''}>
                        {localizeMaybeUncomputed(row.opponentsDisplay)}
                      </td>
                      <td className={row.firstStep48h === null ? 'is-uncomputed' : ''}>
                        {localizeMaybeUncomputed(row.firstStep48hDisplay)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isGuestViewer && (
      <section className="m34-section m34-cal-section" aria-label={t('跨项目历史预测准头校准', 'Past forecast accuracy')}>
        <div className="m34-sec-head">
          <h3 className="h" style={{ margin: 0 }}>
            {t('跨项目历史准头校准', 'Past forecast accuracy')}
          </h3>
          {calibration && (
            <span className="meta num">
              {t(
                `已核对 ${calibration.resolvedCount} 条 · 待核对 ${calibration.pendingCount} 条`,
                `${calibration.resolvedCount} checked · ${calibration.pendingCount} pending`,
              )}
            </span>
          )}
        </div>

        {!calibration ? (
          <div className="meta">{t('正在读取跨项目历史预测记录…', 'Loading past forecast records…')}</div>
        ) : !calibration.sufficient ? (
          <div className="m34-cal-insufficient" role="status">
            <b>{t('样本太少，暂不算准头', 'Too few checked items yet')}</b>
            <p>
              {isEn
                ? 'Check off at least 5 past forecasts below before we compute a personal accuracy buffer.'
                : calibration.plainHint}
            </p>
          </div>
        ) : (
          <div className="m34-cal-ready">
            <div className="m34-cal-kpis num">
              <div className="m34-cal-kpi">
                <span className="meta">{t('历史猜对比例', 'Hit rate')}</span>
                <b>{calibration.accuracyPct}%</b>
              </div>
              <div className="m34-cal-kpi">
                <span className="meta">{t('已核对条数', 'Checked')}</span>
                <b>
                  {calibration.hitCount}/{calibration.resolvedCount}
                </b>
              </div>
              <div className="m34-cal-kpi">
                <span className="meta">{t('建议自动留余量', 'Suggested buffer')}</span>
                <b>{calibration.recommendedSafetyMarginPct ?? 0}%</b>
              </div>
            </div>
            <p className="m34-cal-hint">{calibration.plainHint}</p>

            {calibration.seatStats.length > 0 && (
              <div className="m34-seat-stats">
                <div className="meta">{t('各位顾问的过往准头', 'Advisor track record')}</div>
                {calibration.seatStats.slice(0, 6).map((st) => (
                  <div className="m34-seat-stat-row" key={st.seatId}>
                    <span>{seatName(st.seatId, seats, locale)}</span>
                    <span className="meta num">{st.plainBadge}</span>
                  </div>
                ))}
              </div>
            )}

            <details className="rp-tech-details" data-audit-detail="true">
              <summary>{t('查看背后依据', 'View statistical details')}</summary>
              <p className="meta">
                {t('下面是给较真的人看的原始统计（Brier 均方误差与分段命中）', 'Raw Brier score and bucket calibration')}
              </p>
              {calibration.brierScore !== null && (
                <div className="meta num">
                  {t(`Brier 误差：${calibration.brierScore}（越接近 0 越准）`, `Brier score: ${calibration.brierScore} (lower is better)`)}
                </div>
              )}
              {calibration.buckets.map((bk) => (
                <div className="m34-seat-stat-row num" key={bk.rangeLabel}>
                  <span>
                    {t(`当时估 ${bk.rangeLabel}（${bk.count} 条）`, `Estimated ${bk.rangeLabel} (${bk.count})`)}
                  </span>
                  <span>
                    {t(
                      `平均估 ${bk.avgPredictedPct}% · 实际发生 ${bk.actualHitPct}%`,
                      `Avg ${bk.avgPredictedPct}% · Actual ${bk.actualHitPct}%`,
                    )}
                  </span>
                </div>
              ))}
            </details>
          </div>
        )}

        {calibration && calibration.pendingPredictions.length > 0 && (
          <div className="m34-pending-preds">
            <div className="meta">
              {t(
                '待核对的过往判断（勾一下真实结果，准头会自动重算）：',
                'Pending past forecasts (mark what actually happened to update your buffer):',
              )}
            </div>
            {calibration.pendingPredictions.slice(0, 5).map((p) => (
              <div className="m34-pred-row" key={p.id}>
                <div className="m34-pred-main">
                  <span>{p.statement}</span>
                  <span className="meta num">
                    {t(`当时估 ${Math.round(p.prob * 100)}%`, `Est. ${Math.round(p.prob * 100)}%`)}
                    {p.overdue ? t(' · 已到复盘日', ' · Due for review') : ''}
                  </span>
                </div>
                <div className="m34-pred-btns">
                  <button
                    type="button"
                    className="capsule-btn"
                    disabled={resolvingId === p.id}
                    onClick={() => void handleResolvePrediction(p.id, 1)}
                  >
                    {t('真的发生了', 'Happened')}
                  </button>
                  <button
                    type="button"
                    className="capsule-btn"
                    disabled={resolvingId === p.id}
                    onClick={() => void handleResolvePrediction(p.id, 0)}
                  >
                    {t('没发生', 'Did not')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}
    </div>
  );
}
