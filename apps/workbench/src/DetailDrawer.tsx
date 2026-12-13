import { useEffect, useState, type ReactNode } from 'react';
import type { SeatId, SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { VerdictItem } from './thread';
import { copy, regimeName, seatName } from './shellCopy';
import { formatMonthDayOf, formatSeconds } from './format';
import { CloseIcon } from './icons';
import { RichText } from './RichText';

export type DrawerView =
  | {
      kind: 'seat';
      utterance: SeatUtterance<SeatId>;
      latencyMs: number | null;
      tokens: number | null;
      degradedFrom: string | null;
      /** 这个席位被打回重写的各次原因原文，按先后顺序 */
      rejects: string[][];
    }
  | { kind: 'audit'; item: VerdictItem };

export interface DetailDrawerProps {
  view: DrawerView | null;
  seats?: readonly SeatSpec[];
  onClose(): void;
}

export function DetailDrawer({ view, seats, onClose }: DetailDrawerProps) {
  // 关闭时保留上一份内容，滑出动画里不闪空
  const [last, setLast] = useState<DrawerView | null>(view);
  useEffect(() => {
    if (view) setLast(view);
  }, [view]);
  const shown = view ?? last;
  const title = shown?.kind === 'audit' ? copy.drawer.auditTitle : shown ? seatName(shown.utterance.seat, seats) : '';

  return (
    <aside className={`drawer${view ? '' : ' closed'}`} aria-label="详情" aria-hidden={!view}>
      <div className="d-grab" />
      <div className="d-head">
        <span className="t">{title}</span>
        <button className="icon-btn" aria-label={copy.drawer.close} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="d-body">
        {shown?.kind === 'seat' ? <SeatView view={shown} /> : shown?.kind === 'audit' ? <AuditView item={shown.item} seats={seats} /> : null}
      </div>
    </aside>
  );
}

function SeatView({ view }: { view: Extract<DrawerView, { kind: 'seat' }> }) {
  const u = view.utterance;
  return (
    <>
      <div className="row">
        {u.veto ? (
          <span className="stance s-veto">{copy.process.veto}</span>
        ) : (
          <span className={`stance s-${u.stance}`}>{copy.process.stance[u.stance]}</span>
        )}
        <span className="meta">{copy.drawer.round(u.round, u.attempt + 1)}</span>
      </div>
      <p className="claimfull">
        <RichText text={u.claim} />
      </p>
      {u.veto && (
        <>
          <h3 className="h">{copy.drawer.vetoReason}</h3>
          <div className="flipbox">
            <RichText text={u.veto.reason} />
          </div>
        </>
      )}
      {u.evidence.length > 0 && (
        <>
          <h3 className="h">{copy.drawer.evidence}</h3>
          <ol>
            {u.evidence.map((e, i) => (
              <li key={i}>
                <RichText text={e} />
              </li>
            ))}
          </ol>
        </>
      )}
      {u.flipCondition && (
        <>
          <h3 className="h">{copy.drawer.flip}</h3>
          <div className="flipbox">
            <RichText text={u.flipCondition} />
          </div>
        </>
      )}
      <dl className="kv">
        <dt>{copy.drawer.confidence}</dt>
        <dd className="num">{Math.round(u.confidence * 100)}%</dd>
        <dt>{copy.drawer.model}</dt>
        <dd>{u.model}</dd>
        <dt>{copy.drawer.channel}</dt>
        <dd>{u.channel}</dd>
        <dt>{copy.drawer.latency}</dt>
        <dd className="num">
          {view.latencyMs !== null ? formatSeconds(view.latencyMs) : '—'}
          {view.tokens !== null ? ` · ${copy.drawer.tokens(view.tokens)}` : ''}
        </dd>
        {view.degradedFrom && (
          <>
            <dt>{copy.drawer.degraded}</dt>
            <dd>{copy.drawer.degradedNote(view.degradedFrom, u.channel)}</dd>
          </>
        )}
        {view.rejects.map((reasons, i) => (
          <Row key={i} label={copy.drawer.note}>
            {copy.drawer.gateNote(i + 1, reasons.join('；'))}
          </Row>
        ))}
        {u.veto && (
          <Row label={copy.drawer.ruleIds}>{u.veto.ruleIds.join('、')}</Row>
        )}
      </dl>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function AuditView({ item, seats }: { item: VerdictItem; seats?: readonly SeatSpec[] }) {
  const { order, audit } = item;
  const q = order.quant;
  const earliest = order.predictions.length ? Math.min(...order.predictions.map((p) => p.dueAt)) : null;
  return (
    <>
      <p className="audit-path">{audit.path.map((s) => copy.process.phases[s]).join(' → ')}</p>
      <dl className="kv audit-kv">
        <Row label={copy.drawer.labelRounds}>{copy.drawer.rounds(audit.rounds)}</Row>
        <Row label={copy.drawer.labelRewrites}>{copy.drawer.rewrites(audit.rewrites)}</Row>
        <Row label={copy.drawer.labelVetoes}>{copy.drawer.vetoes(audit.vetoes.length)}</Row>
        {q && (
          <>
            <Row label={copy.drawer.regime}>{regimeName(q.regime)}</Row>
            <Row label={`${copy.drawer.sharpe}（${copy.drawer.sharpePlain}）`}>
              {q.strategicSharpe === null ? '—' : q.strategicSharpe.toFixed(2)}
            </Row>
            <Row label={`${copy.drawer.kelly}（${copy.drawer.kellyPlain}）`}>
              {`${Math.round(q.kelly.fraction * 100)}% · ${copy.drawer.kellyDetail(q.kelly.pLow, q.kelly.pHigh, q.kelly.b)}`}
            </Row>
          </>
        )}
        <Row label={copy.drawer.labelPredictions}>
          {earliest === null ? copy.drawer.predictions(0, '—') : copy.drawer.predictions(order.predictions.length, formatMonthDayOf(earliest))}
        </Row>
      </dl>

      <h3 className="h">{copy.drawer.seatTable}</h3>
      <table className="audit-table">
        <thead>
          <tr>
            {copy.drawer.seatTableHead.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {audit.channels.map((c, i) => (
            <tr key={i}>
              <td>{seatName(c.seat, seats)}</td>
              <td>
                {c.model} · {c.channel}
                {c.degradedFrom ? `（${copy.drawer.degradedNote(String(c.degradedFrom), c.channel)}）` : ''}
              </td>
              <td className="num">{formatSeconds(c.latencyMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="h">{copy.drawer.allFlips}</h3>
      {audit.flipThresholds.map((f, i) => (
        <div className="flipbox" key={`${f.utteranceId}:${i}`}>
          <b>{seatName(f.seat, seats)}</b>：<RichText text={f.condition} />
        </div>
      ))}

      <h3 className="h">{copy.drawer.allConclusion}</h3>
      {audit.conclusion.map((c, i) => (
        <div className="flipbox" key={i}>
          <RichText text={c.sentence} />
          <span className="meta block">
            {copy.verdict.refFrom([...new Set(c.utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats)))].join('、'))}
          </span>
        </div>
      ))}

      <h3 className="h">{copy.drawer.allPredictions}</h3>
      {order.predictions.map((p) => (
        <div className="flipbox" key={p.id}>
          <RichText text={p.statement} />
          <span className="meta block num">
            {copy.drawer.predictionMeta(p.seat ? seatName(p.seat, seats) : '—', p.prob, formatMonthDayOf(p.dueAt))}
          </span>
        </div>
      ))}

      <p className="snap">{copy.drawer.snapshot(order.snapshotHash.slice(0, 12))}</p>
    </>
  );
}
