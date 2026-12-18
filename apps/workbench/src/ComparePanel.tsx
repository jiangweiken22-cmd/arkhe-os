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
import type { Thread } from './thread';
import type { ExtendedSessionSnapshot } from './m18Types';
import { buildLocalCompareRow } from './decisionMap';
import { seatName } from './shellCopy';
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

/**
 * M3.4「多方案并排比一比」+「跨项目历史准头校准」面板：
 * - 固定五列：投多少钱 / 最坏亏多少 / 多久回本 / 谁反对 / 48 小时第一步；
 * - 严格从真实账本与 derive48hAction 取数，算不出来显示「这项还没算出来」，绝不编造；
 * - 历史准头样本不足时明说样本太少，绝不吹出准确率。
 */
export function ComparePanel({
  sessionId,
  snapshot = null,
  thread = null,
  seats = [],
  onFork,
  onSelectBranch,
}: ComparePanelProps) {
  const activeSessionId = sessionId ?? snapshot?.id ?? null;
  const [table, setTable] = useState<M34BranchCompareTable | null>(null);
  const [calibration, setCalibration] = useState<M34CalibrationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [forkOpen, setForkOpen] = useState(false);
  const [forkText, setForkText] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cmp, cal] = await Promise.all([
        activeSessionId ? fetchM34CompareTable(activeSessionId).catch(() => null) : Promise.resolve(null),
        fetchM34Calibration().catch(() => null),
      ]);
      if (cmp) setTable(cmp);
      if (cal) setCalibration(cal);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [activeSessionId]);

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
  const columns = table?.columns ?? M34_COMPARE_COLUMNS;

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

  return (
    <div className="m34-compare-panel" data-m34-compare="true">
      {/* 1. 多方案并排比一比 */}
      <section className="m34-section" aria-label="多方案并排比一比">
        <div className="m34-sec-head">
          <div>
            <h3 className="h" style={{ margin: 0 }}>多方案并排比一比</h3>
            <div className="meta">数字全部来自真实账本，没算出来的地方直接留白不编数</div>
          </div>
          <div className="m34-head-actions">
            {onFork && (
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                onClick={() => setForkOpen((v) => !v)}
              >
                ↳ 换个设想试试
              </button>
            )}
            <button
              type="button"
              className="rp-link-btn"
              disabled={loading}
              onClick={() => void refresh()}
            >
              {loading ? '刷新中…' : '刷新'}
            </button>
          </div>
        </div>

        {forkOpen && onFork && (
          <div className="m34-fork-box">
            <input
              type="text"
              className="rp-input"
              maxLength={400}
              aria-label="新设想内容"
              placeholder="比如：先收 50% 定金再开工、把房租砍一半、只卖给老客户…"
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
              <button
                type="button"
                className="btn primary rp-btn-sm"
                disabled={!forkText.trim()}
                onClick={handleCreateBranch}
              >
                开新设想对比
              </button>
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                onClick={() => setForkOpen(false)}
              >
                取消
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
          <div className="meta">当前还没有可对比的方案，先聊聊你的想法，或点「↳ 换个设想试试」开出平行分支。</div>
        ) : (
          <div className="m34-table-wrap">
            <table className="m34-compare-table" aria-label="多方案并排五列对照表">
              <thead>
                <tr>
                  <th>方案</th>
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
                          {isCurrent && <span className="m34-tag-cur">当前</span>}
                        </div>
                        <div className="meta">{row.premiseText}</div>
                        <div className="m34-plan-status">{row.verdictLabel}</div>
                        {!isCurrent && onSelectBranch && (
                          <button
                            type="button"
                            className="rp-link-btn"
                            onClick={() => onSelectBranch(row.sessionId)}
                          >
                            切到这个设想 →
                          </button>
                        )}
                      </td>
                      <td className={`num${row.investCny === null ? ' is-uncomputed' : ''}`}>
                        {row.investDisplay || M34_UNCOMPUTED_LABEL}
                      </td>
                      <td className={`num${row.worstLossCny === null ? ' is-uncomputed' : ''}`}>
                        {row.worstLossDisplay || M34_UNCOMPUTED_LABEL}
                      </td>
                      <td className={`num${row.paybackStatus === 'uncomputed' ? ' is-uncomputed' : ''}`}>
                        {row.paybackDisplay || M34_UNCOMPUTED_LABEL}
                      </td>
                      <td className={row.opponentsDisplay === M34_UNCOMPUTED_LABEL ? 'is-uncomputed' : ''}>
                        {row.opponentsDisplay || M34_UNCOMPUTED_LABEL}
                      </td>
                      <td className={row.firstStep48h === null ? 'is-uncomputed' : ''}>
                        {row.firstStep48hDisplay || M34_UNCOMPUTED_LABEL}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. 跨项目历史预测准头自动校准 */}
      <section className="m34-section m34-cal-section" aria-label="跨项目历史预测准头校准">
        <div className="m34-sec-head">
          <h3 className="h" style={{ margin: 0 }}>跨项目历史准头校准</h3>
          {calibration && (
            <span className="meta num">
              已核对 {calibration.resolvedCount} 条 · 待核对 {calibration.pendingCount} 条
            </span>
          )}
        </div>

        {!calibration ? (
          <div className="meta">正在读取跨项目历史预测记录…</div>
        ) : !calibration.sufficient ? (
          <div className="m34-cal-insufficient" role="status">
            <b>样本太少，暂不算准头</b>
            <p>{calibration.plainHint}</p>
          </div>
        ) : (
          <div className="m34-cal-ready">
            <div className="m34-cal-kpis num">
              <div className="m34-cal-kpi">
                <span className="meta">历史猜对比例</span>
                <b>{calibration.accuracyPct}%</b>
              </div>
              <div className="m34-cal-kpi">
                <span className="meta">已核对条数</span>
                <b>{calibration.hitCount}/{calibration.resolvedCount}</b>
              </div>
              <div className="m34-cal-kpi">
                <span className="meta">建议自动留余量</span>
                <b>{calibration.recommendedSafetyMarginPct ?? 0}%</b>
              </div>
            </div>
            <p className="m34-cal-hint">{calibration.plainHint}</p>

            {calibration.seatStats.length > 0 && (
              <div className="m34-seat-stats">
                <div className="meta">各位顾问的过往准头</div>
                {calibration.seatStats.slice(0, 6).map((st) => (
                  <div className="m34-seat-stat-row" key={st.seatId}>
                    <span>{seatName(st.seatId, seats)}</span>
                    <span className="meta num">{st.plainBadge}</span>
                  </div>
                ))}
              </div>
            )}

            <details className="rp-tech-details" data-audit-detail="true">
              <summary>查看背后依据</summary>
              <p className="meta">下面是给较真的人看的原始统计（Brier 均方误差与分段命中）</p>
              {calibration.brierScore !== null && (
                <div className="meta num">Brier 误差：{calibration.brierScore}（越接近 0 越准）</div>
              )}
              {calibration.buckets.map((bk) => (
                <div className="m34-seat-stat-row num" key={bk.rangeLabel}>
                  <span>当时估 {bk.rangeLabel}（{bk.count} 条）</span>
                  <span>平均估 {bk.avgPredictedPct}% · 实际发生 {bk.actualHitPct}%</span>
                </div>
              ))}
            </details>
          </div>
        )}

        {calibration && calibration.pendingPredictions.length > 0 && (
          <div className="m34-pending-preds">
            <div className="meta">待核对的过往判断（勾一下真实结果，准头会自动重算）：</div>
            {calibration.pendingPredictions.slice(0, 5).map((p) => (
              <div className="m34-pred-row" key={p.id}>
                <div className="m34-pred-main">
                  <span>{p.statement}</span>
                  <span className="meta num">
                    当时估 {Math.round(p.prob * 100)}%
                    {p.overdue ? ' · 已到复盘日' : ''}
                  </span>
                </div>
                <div className="m34-pred-btns">
                  <button
                    type="button"
                    className="capsule-btn"
                    disabled={resolvingId === p.id}
                    onClick={() => void handleResolvePrediction(p.id, 1)}
                  >
                    真的发生了
                  </button>
                  <button
                    type="button"
                    className="capsule-btn"
                    disabled={resolvingId === p.id}
                    onClick={() => void handleResolvePrediction(p.id, 0)}
                  >
                    没发生
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
