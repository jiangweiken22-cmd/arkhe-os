import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SeatId, SeatSpec } from '@arkhe/shared-contracts';
import type { UiLocale } from '@arkhe/i18n-locales';
import type { NoteEntry, ProcessItem, SeatEntry } from './thread';
import { getCopy, seatName } from './shellCopy';
import { formatDuration, formatSecondsShort, formatTimer } from './format';
import { formatModelBadge } from './m19Helpers';
import { CheckIcon, ChevronRightIcon } from './icons';
import { RichText } from './RichText';
import { plainMissingFactors } from './plainCopy';
import { useAppPrefs } from './i18n';

export interface ProcessCardProps {
  item: ProcessItem;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
  elapsedMs: number;
  selectedUtteranceId: string | null;
  onSelect(utteranceId: string): void;
}

function pausedTotal(item: ProcessItem): number {
  let sum = 0;
  for (const e of item.entries) if (e.type === 'note' && e.code === 'resumed' && e.pausedMs) sum += e.pausedMs;
  return sum;
}

function stepText(item: ProcessItem, locale: UiLocale, seats?: readonly SeatSpec[]): string {
  const c = getCopy(locale);
  const current = item.current;
  if (!current) return '';
  if (current.kind === 'phase') return c.process.phases[current.state];
  return c.process.speakingNow(seatName(current.seats[0], seats, locale), current.seats.length);
}

function noteText(note: NoteEntry, locale: UiLocale, seats?: readonly SeatSpec[]): string {
  const c = getCopy(locale);
  switch (note.code) {
    case 'degraded':
      return note.seat ? c.process.degraded(seatName(note.seat, seats, locale)) : '';
    case 'resumed':
      return c.process.resumed(formatDuration(note.pausedMs ?? 0));
    case 'round2':
      return c.process.round2;
    case 'absent':
      return note.seat ? c.process.absentNote(seatName(note.seat, seats, locale)) : '';
    case 'missing_factors':
      return note.message ? plainMissingFactors(note.message) : '';
    default:
      return '';
  }
}

export function ProcessCard({ item, seats, isOfflineReplay, elapsedMs, selectedUtteranceId, onSelect }: ProcessCardProps) {
  const { locale } = useAppPrefs();
  const c = getCopy(locale);
  const [open, setOpen] = useState(false);
  const prevStatus = useRef(item.status);
  useEffect(() => {
    if (prevStatus.current === 'running' && item.status === 'done') setOpen(false);
    prevStatus.current = item.status;
  }, [item.status]);

  const done = item.status === 'done';
  const duration = item.startedAt !== null && item.endedAt !== null ? item.endedAt - item.startedAt - pausedTotal(item) : 0;
  const members = Math.max(0, item.seatsDone - 1);
  const rewrites = new Map<SeatId, number>();

  return (
    <div className={`card process${open ? ' open' : ''}${item.status === 'suspended' ? ' suspended' : ''}`}>
      <button className="p-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {done ? (
          <>
            <span className="check">
              <CheckIcon />
            </span>
            <span className="grow">
              {c.process.summary(item.rounds, item.seatsDone)} · <span className="num">{formatDuration(duration)}</span>
            </span>
          </>
        ) : (
          <>
            <span className="spin" />
            <span className="grow">
              {stepText(item, locale, seats)} · {c.process.progress(item.rounds, item.seatsDone, item.seatTotal)}
            </span>
            {item.status === 'running' && <span className="num">{formatTimer(elapsedMs)}</span>}
          </>
        )}
        <span className="chev">
          <ChevronRightIcon />
        </span>
      </button>
      <div className="p-body">
        <div>
          <div className="p-list">
            {item.entries.map((entry) => {
              if (entry.type === 'seat') {
                return (
                  <SeatRow
                    key={entry.id}
                    entry={entry}
                    seats={seats}
                    isOfflineReplay={isOfflineReplay}
                    members={members}
                    selected={entry.utterance !== null && entry.utterance.id === selectedUtteranceId}
                    onSelect={onSelect}
                  />
                );
              }
              if (entry.code === 'rewrite' && entry.seat) {
                const n = (rewrites.get(entry.seat) ?? 0) + 1;
                rewrites.set(entry.seat, n);
                const plainHint =
                  entry.uiReasons?.length && entry.uiReasons[0] !== entry.reasons?.[0] ? `（${entry.uiReasons[0]}）` : '';
                return (
                  <div className="sys" key={entry.id}>
                    {c.process.rewrite(seatName(entry.seat, seats, locale), n)}
                    {plainHint}
                  </div>
                );
              }
              const text = noteText(entry, locale, seats);
              return text ? (
                <div className="sys" key={entry.id}>
                  <RichText text={text} />
                </div>
              ) : null;
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SeatRowProps {
  entry: SeatEntry;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
  members: number;
  selected: boolean;
  onSelect(utteranceId: string): void;
}

function SeatRow({ entry, seats, isOfflineReplay, members, selected, onSelect }: SeatRowProps) {
  const { locale } = useAppPrefs();
  const c = getCopy(locale);
  const u = entry.utterance;
  const speaking = entry.status === 'running' || entry.status === 'rewriting';
  const tag = u ? (
    u.veto ? (
      <span className="stance s-veto">{c.process.veto}</span>
    ) : (
      <span className={`stance s-${u.stance}`}>{c.process.stance[u.stance]}</span>
    )
  ) : speaking ? (
    <span className="dots" aria-label={c.process.speaking}>
      <i />
      <i />
      <i />
    </span>
  ) : (
    <span className="stance s-none">—</span>
  );

  let claim: ReactNode;
  let cls = 'claim';
  if (u) {
    claim = <RichText text={u.claim} />;
  } else if (entry.status === 'running') {
    claim = entry.preview ? <RichText text={entry.preview} /> : c.process.speaking;
    cls += ' live';
  } else if (entry.status === 'rewriting') {
    claim = c.process.rewriting;
    cls += ' none';
  } else if (entry.status === 'waiting') {
    claim = c.process.waiting;
    cls += ' none';
  } else if (entry.status === 'absent') {
    claim = c.process.absent;
    cls += ' none';
  } else {
    claim = entry.seat === 'steward' ? c.process.stewardRow(members) : '—';
  }

  const ms = entry.latencyMs !== null ? <span className="ms num">{formatSecondsShort(entry.latencyMs)}</span> : <span className="ms" />;
  const name = seatName(entry.seat, seats, locale);
  const modelHint = u ? formatModelBadge(u.model, { isOfflineReplay }) : null;
  const seatLabel = (
    <span className="seat-name-col">
      <span className="seat-name-txt">{name}</span>
      {modelHint && (
        <span className="seat-model-sub" title={`${u!.model} · ${u!.channel}`}>
          {modelHint}
        </span>
      )}
    </span>
  );
  return u ? (
    <button className={`seat${selected ? ' sel' : ''}`} onClick={() => onSelect(u.id)}>
      {seatLabel}
      {tag}
      <span className={cls}>{claim}</span>
      {ms}
    </button>
  ) : (
    <div className="seat">
      {seatLabel}
      {tag}
      <span className={cls}>{claim}</span>
      {ms}
    </div>
  );
}
