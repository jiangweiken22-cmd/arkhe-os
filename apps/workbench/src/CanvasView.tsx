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

export interface CanvasViewProps {
  bmc: BmcNineGridDiagnosis;
  onOpenSeat?(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onSupplement?(promptText: string): void;
  onExcerpt?(label: string, text: string): void;
}

const STATUS_META: Record<CanvasCellStatus, { dot: string; label: string; cls: string }> = {
  green: { dot: '🟢', label: BMC_CELL_STATUS_LABELS.green, cls: 'st-green' },
  yellow: { dot: '🟡', label: BMC_CELL_STATUS_LABELS.yellow, cls: 'st-yellow' },
  red: { dot: '🔴', label: BMC_CELL_STATUS_LABELS.red, cls: 'st-red' },
  blindspot: { dot: '⚪', label: BMC_CELL_STATUS_LABELS.blindspot, cls: 'st-blind' },
};

export function CanvasView({ bmc, onOpenSeat, onFork, onSupplement, onExcerpt }: CanvasViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [activeConflictId, setActiveConflictId] = useState<string | null>(null);

  const activeConflict = bmc.conflicts.find((c) => c.id === activeConflictId) ?? null;
  const highlightedCells = new Set<BmcCellId>(
    activeConflict ? [activeConflict.fromCellId, activeConflict.toCellId] : [],
  );

  const renderConflictBanner = () => {
    if (bmc.conflicts.length === 0) return null;
    return (
      <div className="canvas-conflicts-card" role="region" aria-label="跨格商业闭环告警">
        <div className="canvas-conflicts-head">
          <span className="canvas-conflicts-title">⚡ 跨格商业闭环告警（{bmc.conflicts.length} 处）</span>
          <span className="meta">点击告警高亮对应两格</span>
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
          <div className="h">{bmc.title}</div>
          <div className="meta num">
            已覆盖 {bmc.coveredCount}/9 格 · {bmc.blindSpotCount} 处思考盲区 · {bmc.conflicts.length} 处跨格冲突
          </div>
        </div>
        <button type="button" className="btn ghost rp-btn-sm" onClick={() => setModalOpen(true)}>
          九宫格全幅总览
        </button>
      </div>

      {renderConflictBanner()}
      {renderCells(false)}

      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <div className="dialog canvas-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={bmc.title}>
            <div className="dialog-head">
              <div>
                <span className="t">{bmc.title}</span>
                <span className="meta num" style={{ marginLeft: 10 }}>
                  9 格融合体检 · 零重复归槽
                </span>
              </div>
              <button type="button" className="icon-btn" aria-label="关闭全幅画布" onClick={() => setModalOpen(false)}>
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
  return (
    <div
      className={`canvas-conflict-bar${conflict.severity === 'high' ? ' sev-high' : ''}${selected ? ' active' : ''}`}
      data-conflict-rule={conflict.ruleId}
    >
      <button type="button" className="canvas-conflict-toggle" onClick={onSelect}>
        <span className="canvas-conflict-pair">
          <b>⚡ {conflict.headline}</b>
          <span className={`canvas-sev-tag ${conflict.severity}`}>
            {conflict.severity === 'high' ? '高危闭环冲突' : '闭环张力'}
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
            换个假设重推
          </button>
        )}
        {onSupplement && (
          <button
            type="button"
            className="canvas-act-btn"
            onClick={() => onSupplement(conflict.supplementPrompt)}
          >
            补充这一点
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
  const st = STATUS_META[cell.status];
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
            <span className="canvas-conflict-edge-tag" title="该格涉及跨格商业闭环冲突">
              ⚡ 跨格冲突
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
          <p className="canvas-blindspot-q">追问启发：{cell.blindspotPrompt}</p>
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
            溯源原话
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
            换个假设重推
          </button>
        )}
        {onSupplement && (isBlindspot || hasConflict) && (
          <button
            type="button"
            className="rp-link-btn accent-link"
            onClick={() => onSupplement(cell.supplementPrompt)}
          >
            补充这一点
          </button>
        )}
        {onExcerpt && !isBlindspot && cell.points[0] && (
          <button type="button" className="rp-link-btn" onClick={() => onExcerpt(`九宫格·${cell.title}`, cell.points[0])}>
            摘录
          </button>
        )}
      </div>
    </div>
  );
}
