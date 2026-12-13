import { useState } from 'react';
import type { SeatId, SeatSpec } from '@arkhe/shared-contracts';
import type { VerdictItem } from './thread';
import { copy, seatName } from './shellCopy';
import { formatCny, formatMonthDay } from './format';
import { ChevronRightIcon } from './icons';
import { RichText } from './RichText';
import { plainVerdictHeadline } from './plainCopy';

export interface VerdictCardProps {
  item: VerdictItem;
  seats?: readonly SeatSpec[];
  onOpenSeat(utteranceId: string): void;
  onOpenAudit(): void;
  /** 页脚“换个前提再推一次”：预填输入框，光标放末尾（design.md §4.6） */
  onRerun(): void;
  onExport(): void;
  exporting: boolean;
}

/** 句末的溯源角标：hover 看出自哪些席位，点击在抽屉打开第一条发言。 */
function Ref({ ids, n, seats, onOpenSeat }: { ids: string[]; n: number; seats?: readonly SeatSpec[]; onOpenSeat(id: string): void }) {
  const first = ids[0];
  if (!first) return null;
  const seatLabels = [...new Set(ids.map((id) => id.split('@')[0] as SeatId))].map((seat) => seatName(seat, seats));
  return (
    <button className="ref" title={copy.verdict.refFrom(seatLabels.join('、'))} onClick={() => onOpenSeat(first)}>
      {n}
    </button>
  );
}

function Numbers({ item }: { item: VerdictItem }) {
  if (item.verdict === 'blocked') return <div className="nums-none">{copy.verdict.noScoreBlocked}</div>;
  if (item.score === null || item.investPct === null || item.investCny === null) {
    return <div className="nums-none">{copy.verdict.noScore}</div>;
  }
  return (
    <div className="nums">
      <div>
        <div className="n-label">{copy.verdict.score}</div>
        <div className="n-val num">
          {item.score}
          <small>/ 100</small>
        </div>
      </div>
      <div>
        <div className="n-label">{copy.verdict.stopLoss}</div>
        <div className="n-val num">{formatCny(item.stopLossCny)}</div>
      </div>
      <div className="kelly">
        <div className="n-label">{copy.verdict.allocation}</div>
        <div className="n-val num">{item.investPct}%</div>
        <div className="n-sub num">{copy.verdict.allocationAmount(formatCny(item.investCny))}</div>
      </div>
    </div>
  );
}

export function VerdictCard({ item, seats, onOpenSeat, onOpenAudit, onRerun, onExport, exporting }: VerdictCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [flipsOpen, setFlipsOpen] = useState(false);
  const blocked = item.verdict === 'blocked';
  const veto = item.veto;
  const rest = item.audit.conclusion.slice(4);
  const shown = expanded ? [...item.reasons, ...rest] : item.reasons;
  const headline =
    blocked && veto ? copy.verdict.blockedWhy(seatName(veto.seat, seats), veto.reason) : plainVerdictHeadline(item.headline);
  const flipSeats = new Set(item.flips.map((f) => f.seat)).size;

  return (
    <article className={`card verdict${blocked ? ' blocked' : ''}`}>
      <div className="v-line">
        <span className={`v-word v-${item.verdict}`}>{copy.verdict.names[item.verdict]}</span>
        <span className="v-why">
          <RichText text={headline} />
        </span>
      </div>
      {blocked && veto && (
        <div className="veto-box">
          <b>{seatName(veto.seat, seats)}</b>：<RichText text={veto.reason} />
        </div>
      )}

      {(shown.length > 0 || rest.length > 0) && (
        <div className="reason">
          {shown.map((sentence, i) => (
            <p key={i}>
              <RichText text={sentence.sentence} />
              <Ref ids={sentence.utteranceIds} n={i + 1} seats={seats} onOpenSeat={onOpenSeat} />
            </p>
          ))}
          {rest.length > 0 && (
            <button className="more" onClick={() => setExpanded((e) => !e)}>
              {expanded ? copy.verdict.less : copy.verdict.more(rest.length)}
            </button>
          )}
        </div>
      )}

      <Numbers item={item} />

      <h3 className="h">{copy.verdict.dissents}</h3>
      <div className="dissent">
        {item.dissents.length === 0
          ? copy.verdict.noDissents
          : item.dissents.slice(0, 2).map((d) => (
              <p key={d.utteranceId}>
                <button type="button" className="dissent-btn" onClick={() => onOpenSeat(d.utteranceId)}>
                  <b>{seatName(d.seat, seats)}</b>：<RichText text={d.claim} />
                </button>
              </p>
            ))}
      </div>

      <button className="flip-toggle" aria-expanded={flipsOpen} onClick={() => setFlipsOpen((o) => !o)}>
        <span>{copy.verdict.flips(flipSeats)}</span>
        <span className="chev">
          <ChevronRightIcon />
        </span>
      </button>
      {flipsOpen && (
        <div className="flips">
          {item.flips.map((f, i) => (
            <div className="dissent" key={`${f.utteranceId}:${i}`}>
              <b>{seatName(f.seat, seats)}</b>：<RichText text={f.condition} />
            </div>
          ))}
        </div>
      )}

      <div className="v-foot">
        <span className="who">
          {copy.verdict.owner(item.owner)} · {copy.verdict.review(formatMonthDay(item.reviewDates.t30), formatMonthDay(item.reviewDates.t90))}
        </span>
        <div className="row">
          <button className="btn ghost" onClick={onOpenAudit}>
            {copy.verdict.fullAudit}
          </button>
          <button className="btn ghost" onClick={onRerun}>
            {copy.verdict.rerun}
          </button>
          <button className="btn ghost" onClick={onExport} disabled={exporting}>
            {exporting ? copy.verdict.exporting : copy.verdict.export}
          </button>
        </div>
      </div>
    </article>
  );
}
