import { useState } from 'react';
import type { CanvasCellStatus, ForkPremise } from '@arkhe/shared-contracts';
import {
  BMC_CELL_STATUS_LABELS,
  type BmcCell,
  type BmcCellId,
  type BmcCrossCellConflict,
  type BmcNineGridDiagnosis,
} from './bmcCanvas';
import { CloseIcon } from './icons';
import { useAppPrefs } from './i18n';

export interface CanvasViewProps {
  bmc: BmcNineGridDiagnosis;
  onOpenSeat?(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onSupplement?(promptText: string): void;
  onExcerpt?(label: string, text: string): void;
}

const STATUS_META_ZH: Record<CanvasCellStatus, { dot: string; label: string; cls: string }> = {
  green: { dot: '🟢', label: BMC_CELL_STATUS_LABELS.green, cls: 'st-green' },
  yellow: { dot: '🟡', label: BMC_CELL_STATUS_LABELS.yellow, cls: 'st-yellow' },
  red: { dot: '🔴', label: BMC_CELL_STATUS_LABELS.red, cls: 'st-red' },
  blindspot: { dot: '⚪', label: BMC_CELL_STATUS_LABELS.blindspot, cls: 'st-blind' },
};

const STATUS_META_EN: Record<CanvasCellStatus, { dot: string; label: string; cls: string }> = {
  green: { dot: '🟢', label: 'Solid', cls: 'st-green' },
  yellow: { dot: '🟡', label: 'Needs proof', cls: 'st-yellow' },
  red: { dot: '🔴', label: 'Risky', cls: 'st-red' },
  blindspot: { dot: '⚪', label: 'Blind spot', cls: 'st-blind' },
};

export function CanvasView({ bmc, onOpenSeat, onFork, onSupplement, onExcerpt }: CanvasViewProps) {
  const { t } = useAppPrefs();
  const [modalOpen, setModalOpen] = useState(false);
  const [activeConflictId, setActiveConflictId] = useState<string | null>(null);

  const activeConflict = bmc.conflicts.find((c) => c.id === activeConflictId) ?? null;
  const highlightedCells = new Set<BmcCellId>(
    activeConflict ? [activeConflict.fromCellId, activeConflict.toCellId] : [],
  );

  const renderConflictBanner = () => {
    if (bmc.conflicts.length === 0) return null;
    return (
      <div className="canvas-conflicts-card" role="region" aria-label={t('两格打架提醒', 'Conflicting boxes')}>
        <div className="canvas-conflicts-head">
          <span className="canvas-conflicts-title">
            {t(`⚡ 两格前后矛盾（${bmc.conflicts.length} 处）`, `⚡ ${bmc.conflicts.length} box conflicts`)}
          </span>
          <span className="meta">{t('点击告警高亮对应两格', 'Click to highlight both boxes')}</span>
        </div>
        <div className="canvas-conflicts">
          {bmc.conflicts.map((conflict) => {
            const isSelected = conflict.id === activeConflictId;
            return (
              <ConflictAlertRow
                key={conflict.id}
                conflict={conflict}
                selected={isSelected}
                onSelect={() => setActiveConflictId((prev) => (prev === conflict.id ? null : conflict.id))}
                onFork={onFork}
                onSupplement={onSupplement}
              />
            );
          })}
        </div>
      </div>
    );
  };

  const renderCells = (fullGrid: boolean) => (
    <div className={`canvas-grid ${fullGrid ? 'grid-3' : 'grid-1'}`} data-template="fusion_bmc_9">
      {bmc.cells.map((cell) => {
        const hasAnyConflict = cell.conflictIds.length > 0;
        const isLinkedHighlight = highlightedCells.has(cell.id);
        return (
          <BmcCellCard
            key={cell.id}
            cell={cell}
            hasConflict={hasAnyConflict}
            linkedHighlight={isLinkedHighlight}
            onOpenSeat={onOpenSeat}
            onFork={onFork}
            onSupplement={onSupplement}
            onExcerpt={onExcerpt}
          />
        );
      })}
    </div>
  );

  return (
    <div className="rp-canvas" data-canvas-template="fusion_bmc_9">
      <div className="canvas-head">
        <div>
          <div className="h">{t(bmc.title, '9-Box Business Check')}</div>
          <div className="meta num">
            {t(
              `已覆盖 ${bmc.coveredCount}/9 格 · ${bmc.blindSpotCount} 处思考盲区 · ${bmc.conflicts.length} 处跨格冲突`,
              `Covered ${bmc.coveredCount}/9 · ${bmc.blindSpotCount} blind spots · ${bmc.conflicts.length} conflicts`,
            )}
          </div>
        </div>
        <button type="button" className="btn ghost rp-btn-sm" onClick={() => setModalOpen(true)}>
          {t('九宫格全幅总览', 'Full 9-box view')}
        </button>
      </div>

      {renderConflictBanner()}
      {renderCells(false)}

      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <div className="dialog canvas-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t(bmc.title, '9-Box Business Check')}>
            <div className="dialog-head">
              <div>
                <span className="t">{t(bmc.title, '9-Box Business Check')}</span>
                <span className="meta num" style={{ marginLeft: 10 }}>
                  {t('9 格融合体检 · 零重复归槽', '9-box full overview')}
                </span>
              </div>
              <button type="button" className="icon-btn" aria-label={t('关闭全幅画布', 'Close full grid')} onClick={() => setModalOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            {renderConflictBanner()}
            {renderCells(true)}
          </div>
        </div>
      )}
    </div>
  );
}

function ConflictAlertRow({
  conflict,
  selected,
  onSelect,
  onFork,
  onSupplement,
}: {
  conflict: BmcCrossCellConflict;
  selected: boolean;
  onSelect(): void;
  onFork?(premise: ForkPremise): void;
  onSupplement?(promptText: string): void;
}) {
  const { t } = useAppPrefs();
  return (
    <div
      className={`canvas-conflict-bar${conflict.severity === 'high' ? ' sev-high' : ''}${selected ? ' active' : ''}`}
      data-conflict-rule={conflict.ruleId}
    >
      <button type="button" className="canvas-conflict-toggle" onClick={onSelect}>
        <span className="canvas-conflict-pair">
          <b>⚡ {conflict.headline}</b>
          <span className={`canvas-sev-tag ${conflict.severity}`}>
            {conflict.severity === 'high' ? t('明显前后矛盾', 'Major conflict') : t('两头有点打架', 'Tension')}
          </span>
        </span>
        <span className="canvas-conflict-summary">{conflict.summary}</span>
      </button>
      <div className="canvas-conflict-actions">
        {onFork && (
          <button
            type="button"
            className="canvas-act-btn primary-tint"
            onClick={() =>
              onFork({
                kind: 'assumption',
                text: conflict.forkSuggestion,
              })
            }
          >
            {t('换个设想试试', 'Try a new angle')}
          </button>
        )}
        {onSupplement && (
          <button
            type="button"
            className="canvas-act-btn"
            onClick={() => onSupplement(conflict.supplementPrompt)}
          >
            {t('补充这一点', 'Fill this gap')}
          </button>
        )}
      </div>
    </div>
  );
}

function BmcCellCard({
  cell,
  hasConflict,
  linkedHighlight,
  onOpenSeat,
  onFork,
  onSupplement,
  onExcerpt,
}: {
  cell: BmcCell;
  hasConflict: boolean;
  linkedHighlight: boolean;
  onOpenSeat?(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onSupplement?(promptText: string): void;
  onExcerpt?(label: string, text: string): void;
}) {
  const { isEn, t } = useAppPrefs();
  const st = (isEn ? STATUS_META_EN : STATUS_META_ZH)[cell.status];
  const isBlindspot = cell.status === 'blindspot';

  return (
    <div
      className={`canvas-cell ${st.cls}${hasConflict ? ' has-conflict' : ''}${linkedHighlight ? ' conflict-linked' : ''}`}
      data-cell-id={cell.id}
      data-cell-status={cell.status}
    >
      <div className="canvas-cell-head">
        <div className="canvas-cell-title">
          <span aria-hidden="true">{st.dot}</span>
          <b>{cell.title}</b>
        </div>
        <div className="canvas-cell-tags">
          {hasConflict && (
            <span className="canvas-conflict-edge-tag" title={t('这格跟别的格子前后对不上', 'Conflicts with another box')}>
              {t('⚡ 跨格冲突', '⚡ Conflict')}
            </span>
          )}
          <span className={`canvas-status-tag ${st.cls}`}>{st.label}</span>
        </div>
      </div>

      <div className="canvas-cell-sub">
        <span>{cell.subtitle}</span>
        <span className="canvas-discipline-pill">{cell.disciplineTag}</span>
      </div>

      {isBlindspot ? (
        <div className="canvas-blindspot-box">
          <p className="canvas-blindspot-q">
            {t('追问启发：', 'Question to answer: ')}
            {cell.blindspotPrompt}
          </p>
          {cell.points.length > 0 && (
            <ul className="canvas-cell-pts">
              {cell.points.map((pt, i) => (
                <li key={i}>{pt}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <ul className="canvas-cell-pts">
          {cell.points.map((pt, i) => (
            <li key={i}>{pt}</li>
          ))}
        </ul>
      )}

      <div className="canvas-cell-actions">
        {cell.utteranceIds[0] && onOpenSeat && (
          <button type="button" className="rp-link-btn" onClick={() => onOpenSeat(cell.utteranceIds[0])}>
            {t('看原话', 'See quote')}
          </button>
        )}
        {onFork && (
          <button
            type="button"
            className="rp-link-btn"
            onClick={() =>
              onFork({
                kind: 'assumption',
                text: cell.forkSuggestion,
              })
            }
          >
            {t('换个设想试试', 'Try a new angle')}
          </button>
        )}
        {onSupplement && (isBlindspot || hasConflict) && (
          <button
            type="button"
            className="rp-link-btn accent-link"
            onClick={() => onSupplement(cell.supplementPrompt)}
          >
            {t('补充这一点', 'Fill this gap')}
          </button>
        )}
        {onExcerpt && !isBlindspot && cell.points[0] && (
          <button
            type="button"
            className="rp-link-btn"
            onClick={() => onExcerpt(t(`九宫格·${cell.title}`, `Grid · ${cell.title}`), cell.points[0])}
          >
            {t('摘录', 'Clip')}
          </button>
        )}
      </div>
    </div>
  );
}
