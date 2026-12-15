import { useState } from 'react';
import type { CanvasCell, CanvasCellStatus, CanvasDiagnosis, ForkPremise } from '@arkhe/shared-contracts';
import { CloseIcon } from './icons';

export interface CanvasViewProps {
  canvas: CanvasDiagnosis;
  onOpenSeat?(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
}

const STATUS_META: Record<CanvasCellStatus, { dot: string; label: string; cls: string }> = {
  green: { dot: '🟢', label: '稳固', cls: 'st-green' },
  yellow: { dot: '🟡', label: '存疑', cls: 'st-yellow' },
  red: { dot: '🔴', label: '红线', cls: 'st-red' },
  blindspot: { dot: '⚪', label: '思考盲区', cls: 'st-blind' },
};

export function CanvasView({ canvas, onOpenSeat, onFork, onExcerpt }: CanvasViewProps) {
  const [modalOpen, setModalOpen] = useState(false);

  const renderCells = (fullGrid: boolean) => (
    <div className={`canvas-grid ${fullGrid ? (canvas.template === 'business_model_9' ? 'grid-3' : 'grid-2') : 'grid-1'}`}>
      {canvas.cells.map((cell) => (
        <CanvasCellCard
          key={cell.id}
          cell={cell}
          onOpenSeat={onOpenSeat}
          onFork={onFork}
          onExcerpt={onExcerpt}
        />
      ))}
    </div>
  );

  return (
    <div className="rp-canvas">
      <div className="canvas-head">
        <div>
          <div className="h">{canvas.title}</div>
          <div className="meta num">
            {canvas.cells.length} 个维度 · {canvas.blindSpotCount} 处盲区 · {canvas.conflicts.length} 处跨格冲突
          </div>
        </div>
        <button type="button" className="btn ghost rp-btn-sm" onClick={() => setModalOpen(true)}>
          全幅总览
        </button>
      </div>

      {canvas.conflicts.length > 0 && (
        <div className="canvas-conflicts" role="region" aria-label="跨格冲突警示">
          {canvas.conflicts.map((c, idx) => (
            <div className="canvas-conflict-bar" key={idx}>
              <b>⚡ {c.from} × {c.to}</b>：{c.summary}
            </div>
          ))}
        </div>
      )}

      {renderCells(false)}

      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <div className="dialog canvas-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={canvas.title}>
            <div className="dialog-head">
              <span className="t">{canvas.title}</span>
              <button type="button" className="icon-btn" aria-label="关闭全幅画布" onClick={() => setModalOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            {canvas.conflicts.length > 0 && (
              <div className="canvas-conflicts">
                {canvas.conflicts.map((c, idx) => (
                  <div className="canvas-conflict-bar" key={idx}>
                    <b>⚡ {c.from} × {c.to}</b>：{c.summary}
                  </div>
                ))}
              </div>
            )}
            {renderCells(true)}
          </div>
        </div>
      )}
    </div>
  );
}

function CanvasCellCard({
  cell,
  onOpenSeat,
  onFork,
  onExcerpt,
}: {
  cell: CanvasCell;
  onOpenSeat?(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
}) {
  const st = STATUS_META[cell.status];
  return (
    <div className={`canvas-cell ${st.cls}`} data-cell-id={cell.id}>
      <div className="canvas-cell-head">
        <div className="canvas-cell-title">
          <span aria-hidden="true">{st.dot}</span>
          <b>{cell.title}</b>
        </div>
        <span className={`canvas-status-tag ${st.cls}`}>{st.label}</span>
      </div>
      <div className="canvas-cell-sub">{cell.subtitle}</div>
      {cell.points.length > 0 ? (
        <ul className="canvas-cell-pts">
          {cell.points.map((pt, i) => (
            <li key={i}>{pt}</li>
          ))}
        </ul>
      ) : (
        <p className="canvas-cell-empty">{cell.summary}</p>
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
                text: `假设在「${cell.title}」维度做出关键调整：先补齐当前薄弱环节并验证边界`,
              })
            }
          >
            假设调整，分叉重推
          </button>
        )}
        {onExcerpt && cell.points[0] && (
          <button type="button" className="rp-link-btn" onClick={() => onExcerpt(`画布·${cell.title}`, cell.points[0])}>
            摘录
          </button>
        )}
      </div>
    </div>
  );
}
