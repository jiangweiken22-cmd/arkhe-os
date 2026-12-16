import type {
  AudienceDraft,
  AudiencePanelSummary,
  AuditReport,
  ChatRoomReplyRecord,
  Edition,
  ForkPremise,
  GuideTurn,
  Locale,
  MidRunNote,
  OrcadSessionLink,
  SeatId,
  SeatSpec,
  SeatUtterance,
  ServerEvent,
  SessionMode,
  SessionSource,
  SessionState,
  Verdict,
  VerdictOrder,
} from '@arkhe/shared-contracts';
import { extractStopLoss } from './stopLoss.js';

export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

export interface SessionSnapshot {
  id: string;
  edition: Edition;
  locale: Locale;
  idea: string;
  questions: readonly string[];
  answers: readonly string[];
  stopLossCny: number;
  owner: string;
  state: SessionState;
  source?: SessionSource;
  seats?: readonly SeatSpec[];
  audience?: AudienceDraft | null;
  mode?: SessionMode;
  guide?: readonly GuideTurn[];
  parentId?: string;
  premise?: ForkPremise;
  humanNotes?: readonly MidRunNote[];
  chatReplies?: readonly ChatRoomReplyRecord<SeatId>[];
  orcadLink?: OrcadSessionLink | null;
  grill: {
    clarity: number;
    nextQuestion: string | null;
    blockers: readonly string[];
    blockerCodes: readonly BlockerCode[];
  };
}

export interface EventRecord {
  id: number;
  ev: ServerEvent<SeatId>;
}

export type Deltas = Partial<Record<SeatId, string>>;

export interface Thread {
  items: ThreadItem[];
  composer: ComposerMode;
  autoRun: boolean;
  audience: AudiencePanelSummary | null;
}

export type ThreadModel = Thread;

export type ThreadItem =
  | UserItem
  | GuideTurnItem
  | HumanNoteItem
  | GrillQuestionItem
  | StopLossItem
  | OwnerAskItem
  | ReadyItem
  | BlockedItem
  | SuspendedItem
  | ProcessItem
  | VerdictItem
  | ErrorItem;

export interface UserItem {
  kind: 'user';
  id: 'u:idea' | `u:a${number}` | `u:g${number}` | 'u:owner';
  role: 'idea' | 'answer' | 'owner';
  text: string;
}

export interface GuideTurnItem {
  kind: 'guide';
  id: `guide:${string}`;
  turn: GuideTurn;
}

export interface HumanNoteItem {
  kind: 'human_note';
  id: `hnote:${string}`;
  note: MidRunNote;
}

export interface GrillQuestionItem {
  kind: 'grill_q';
  id: `q:${number}`;
  index: 1 | 2 | 3 | 4 | 5;
  total: 5;
  text: string;
  clarity: number | null;
}

export interface StopLossItem {
  kind: 'stop_loss';
  id: 'stop_loss';
  status: 'proposed' | 'ask' | 'confirmed';
  amount: number | null;
  source: string | null;
  candidates: number;
}

export interface OwnerAskItem {
  kind: 'owner_ask';
  id: 'owner' | 'owner:retry';
  retry: boolean;
  reason: string | null;
}

export interface ReadyItem {
  kind: 'ready';
  id: 'ready';
  seatTotal: number;
  clarity: number;
}

export interface BlockedItem {
  kind: 'blocked';
  id: 'blocked';
  reasons: string[];
}

export interface SuspendedItem {
  kind: 'suspended';
  id: `suspended:${number}`;
  reason: string;
}

export interface ProcessItem {
  kind: 'process';
  id: 'process';
  status: 'running' | 'suspended' | 'done';
  state: SessionState;
  startedAt: number | null;
  endedAt: number | null;
  pausedAt: number | null;
  rounds: 1 | 2;
  entries: ProcessEntry[];
  seatsDone: number;
  seatTotal: number;
  current:
    | null
    | { kind: 'seats'; seats: SeatId[] }
    | { kind: 'phase'; state: SessionState };
}

export type ProcessEntry = SeatEntry | NoteEntry;

export interface SeatEntry {
  type: 'seat';
  id: `s:${SeatId}@${1 | 2}`;
  seat: SeatId;
  round: 1 | 2;
  status: 'running' | 'rewriting' | 'waiting' | 'done' | 'absent';
  utterance: SeatUtterance<SeatId> | null;
  preview: string | null;
  degradedFrom: string | null;
  latencyMs: number | null;
}

export interface NoteEntry {
  type: 'note';
  id: `n:${number}`;
  code: 'rewrite' | 'degraded' | 'resumed' | 'round2' | 'absent' | 'missing_factors';
  seat?: SeatId;
  reasons?: string[];
  uiReasons?: string[];
  from?: string;
  to?: string;
  pausedMs?: number;
  message?: string;
}

export interface VerdictItem {
  kind: 'verdict';
  id: 'verdict';
  verdict: Verdict;
  veto: AuditReport<SeatId>['vetoes'][number] | null;
  headline: string;
  reasons: AuditReport<SeatId>['conclusion'];
  moreCount: number;
  score: number | null;
  stopLossCny: number;
  investPct: number | null;
  investCny: number | null;
  dissents: VerdictOrder<SeatId>['dissents'];
  flips: AuditReport<SeatId>['flipThresholds'];
  owner: string;
  reviewDates: VerdictOrder<SeatId>['reviewDates'];
  predictionCount: number;
  snapshotHash: string;
  order: VerdictOrder<SeatId>;
  audit: AuditReport<SeatId>;
}

export interface ErrorItem {
  kind: 'error';
  id: `e:${number}`;
  code: string;
  message: string;
}

export type ComposerMode =
  | { mode: 'guide' }
  | { mode: 'answer'; index: number }
  | { mode: 'stop_loss' }
  | { mode: 'owner' }
  | { mode: 'blocked' }
  | { mode: 'running' }
  | { mode: 'suspended' }
  | { mode: 'rerun' };

export type TextSegment = { t: 'mask' } | { t: 'text'; v: string };

export const SEAT_TOTAL = 9; // 4 链式 + 4 并行专席 + 总管

const PLACEHOLDER_EXACT = /^\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]$/;
const PLACEHOLDER_SPLIT = /(\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\])/;

export function segments(text: string): TextSegment[] {
  return text
    .split(PLACEHOLDER_SPLIT)
    .filter(Boolean)
    .map((v): TextSegment => (PLACEHOLDER_EXACT.test(v) ? { t: 'mask' } : { t: 'text', v }));
}

const DELIBERATION_RUN_EVENT_TYPES = new Set<string>([
  'state',
  'audience.progress',
  'audience.panel',
  'seat.start',
  'seat.delta',
  'seat.done',
  'gate.reject',
  'channel.degraded',
  'verdict',
  'error',
]);

/** 仅正式多席位交锋生命周期事件才判定为已进入推演，防止开辩前 @专家点名、orcad 同步或补数事件触发幽灵 ProcessItem。 */
export function isDeliberationRunEvent(ev: { type: string }): boolean {
  return DELIBERATION_RUN_EVENT_TYPES.has(ev.type);
}

export function buildThread(
  snap: Readonly<SessionSnapshot>,
  recs: readonly EventRecord[],
  deltas: Readonly<Deltas> = {}
): Thread {
  const items: ThreadItem[] = [];
  const codes = snap.grill.blockerCodes;
  const isOpenInquiry = snap.mode === 'open_inquiry';
  items.push({ kind: 'user', id: 'u:idea', role: 'idea', text: snap.idea });

  const seatTotal = snap.seats?.length ? snap.seats.length : SEAT_TOTAL;
  let composer: ComposerMode | null = null;

  if (isOpenInquiry) {
    // 合并快照里的 guide 与 SSE 新到的 guide.turn（按 id 去重）
    const guideTurns: GuideTurn[] = [];
    const seenGuide = new Set<string>();
    for (const t of snap.guide ?? []) {
      if (!seenGuide.has(t.id)) {
        seenGuide.add(t.id);
        guideTurns.push(t);
      }
    }
    for (const { ev } of recs) {
      if (ev.type === 'guide.turn' && !seenGuide.has(ev.turn.id)) {
        seenGuide.add(ev.turn.id);
        guideTurns.push(ev.turn);
      }
    }
    for (const turn of guideTurns) {
      if (turn.userInput) {
        items.push({ kind: 'user', id: `u:g${turn.turn}`, role: 'answer', text: turn.userInput });
      }
      items.push({ kind: 'guide', id: `guide:${turn.id}`, turn });
    }
    composer = { mode: 'guide' };
  } else {
    const n = snap.answers.length;
    for (let i = 0; i < Math.min(n + 1, 5); i++) {
      items.push({
        kind: 'grill_q',
        id: `q:${i}`,
        index: (i + 1) as 1 | 2 | 3 | 4 | 5,
        total: 5,
        text: snap.questions[i],
        clarity: i === n && n > 0 ? snap.grill.clarity : null,
      });
      if (i < n) items.push({ kind: 'user', id: `u:a${i}`, role: 'answer', text: snap.answers[i] });
    }
    composer = n < 5 ? { mode: 'answer', index: n } : null;
    if (n === 5) {
      const guess = extractStopLoss(snap.answers[4]);
      const confirmed = snap.stopLossCny > 0;
      items.push({
        kind: 'stop_loss',
        id: 'stop_loss',
        status: confirmed ? 'confirmed' : guess ? 'proposed' : 'ask',
        amount: confirmed ? snap.stopLossCny : guess?.amount ?? null,
        source: guess?.source ?? null,
        candidates: guess?.candidates ?? 0,
      });
      if (!confirmed) {
        composer = { mode: 'stop_loss' };
      } else {
        const ownerIdx = codes.indexOf('owner');
        const bad = ownerIdx >= 0;
        const ownerReason = bad ? (snap.grill.blockers[ownerIdx] ?? null) : null;
        items.push({ kind: 'owner_ask', id: 'owner', retry: false, reason: null });
        if (snap.owner) items.push({ kind: 'user', id: 'u:owner', role: 'owner', text: snap.owner });
        if (snap.owner && bad) items.push({ kind: 'owner_ask', id: 'owner:retry', retry: true, reason: ownerReason });
        if (!snap.owner || bad) {
          composer = { mode: 'owner' };
        } else if (codes.length) {
          items.push({ kind: 'blocked', id: 'blocked', reasons: [...snap.grill.blockers] });
          composer = { mode: 'blocked' };
        } else {
          items.push({ kind: 'ready', id: 'ready', seatTotal, clarity: snap.grill.clarity });
        }
      }
    }
  }

  // 合并快照和 SSE 里的中途插话
  const humanNotes: MidRunNote[] = [];
  const seenNoteIds = new Set<string>();
  for (const note of snap.humanNotes ?? []) {
    if (!seenNoteIds.has(note.id)) {
      seenNoteIds.add(note.id);
      humanNotes.push(note);
    }
  }
  for (const { ev } of recs) {
    if (ev.type === 'human.note' && !seenNoteIds.has(ev.note.id)) {
      seenNoteIds.add(ev.note.id);
      humanNotes.push(ev.note);
    }
  }

  const hasRunEvents = recs.some(({ ev }) => isDeliberationRunEvent(ev));
  const audienceMode = snap.audience?.mode ?? 'off';
  const autoRun = !isOpenInquiry && !hasRunEvents && snap.state === 'grilling' && items.at(-1)?.kind === 'ready' && audienceMode === 'off';
  if (!hasRunEvents) {
    for (const note of humanNotes) items.push({ kind: 'human_note', id: `hnote:${note.id}`, note });
    return { items, composer: composer ?? { mode: 'running' }, autoRun, audience: null };
  }

  const p: ProcessItem = {
    kind: 'process',
    id: 'process',
    status: 'running',
    state: 'grilling',
    startedAt: null,
    endedAt: null,
    pausedAt: null,
    rounds: 1,
    entries: [],
    seatsDone: 0,
    seatTotal,
    current: null,
  };
  const rows = new Map<string, SeatEntry>();
  const last: Partial<Record<SeatId, SeatEntry>> = {};
  const results: Partial<Record<SeatId, SeatEntry[]>> = {};
  const errors: ErrorItem[] = [];
  let suspended: SuspendedItem | null = null;
  let pausedAt = 0;
  let downReason = '';
  let verdict: VerdictItem | null = null;
  let audience: AudiencePanelSummary | null = null;

  const note = (id: number, code: NoteEntry['code'], extra: Omit<NoteEntry, 'type' | 'id' | 'code'> = {}) => {
    p.entries.push({ type: 'note', id: `n:${id}`, code, ...extra });
  };
  const result = (seat: SeatId, row: SeatEntry) => {
    (results[seat] ??= []).push(row);
  };

  for (const { id, ev } of recs) {
    switch (ev.type) {
      case 'audience.panel':
        audience = ev.panel;
        break;
      case 'state':
        p.startedAt ??= ev.at;
        p.state = ev.to;
        if (ev.to === 'suspended') {
          p.status = 'suspended';
          pausedAt = ev.at;
          p.pausedAt = ev.at;
          suspended = { kind: 'suspended', id: `suspended:${id}`, reason: downReason };
        }
        if (ev.from === 'suspended') {
          p.status = 'running';
          p.pausedAt = null;
          suspended = null;
          downReason = '';
          note(id, 'resumed', { pausedMs: ev.at - pausedAt });
        }
        if (ev.from === 'veto_review' && ev.to === 'deliberating') {
          p.rounds = 2;
          note(id, 'round2');
        }
        if (ev.to === 'issued') {
          p.status = 'done';
          p.endedAt = ev.at;
          p.pausedAt = null;
        }
        break;
      case 'seat.start': {
        const round: 1 | 2 = ev.round === 2 ? 2 : 1;
        const key = `${ev.seat}@${round}` as const;
        let r = rows.get(key);
        if (!r) {
          r = {
            type: 'seat',
            id: `s:${key}`,
            seat: ev.seat,
            round,
            status: 'running',
            utterance: null,
            preview: null,
            degradedFrom: null,
            latencyMs: null,
          };
          rows.set(key, r);
          p.entries.push(r);
        }
        r.status = 'running';
        last[ev.seat] = r;
        break;
      }
      case 'gate.reject': {
        const row = last[ev.seat];
        if (row) {
          row.status = 'rewriting';
          result(ev.seat, row);
        }
        note(id, 'rewrite', {
          seat: ev.seat,
          reasons: [...ev.reasons],
          uiReasons: [...(ev.uiReasons ?? ev.reasons)],
        });
        break;
      }
      case 'channel.degraded': {
        const row = last[ev.seat];
        const displayReason = ev.userReason ?? ev.reason;
        if (ev.to) {
          if (row) row.degradedFrom = ev.from;
          note(id, 'degraded', { seat: ev.seat, from: ev.from, to: ev.to, message: displayReason });
        } else {
          if (row) row.status = 'waiting';
          downReason = displayReason;
        }
        break;
      }
      case 'seat.done': {
        const row = last[ev.utterance.seat];
        if (row) {
          row.status = 'done';
          row.utterance = ev.utterance;
          result(ev.utterance.seat, row);
        }
        break;
      }
      case 'verdict': {
        const o = ev.order;
        const a = ev.audit;
        const q = o.quant;
        if (o.audience) audience = o.audience;
        if (last.steward) {
          last.steward.status = 'done';
          result('steward', last.steward);
        }
        const seen: Partial<Record<SeatId, number>> = {};
        for (const c of a.channels) {
          const idx = (seen[c.seat] ?? -1) + 1;
          seen[c.seat] = idx;
          const row = results[c.seat]?.[idx];
          if (row) row.latencyMs = (row.latencyMs ?? 0) + c.latencyMs;
        }
        verdict = {
          kind: 'verdict',
          id: 'verdict',
          verdict: o.verdict,
          veto: o.verdict === 'blocked' ? a.vetoes[0] ?? null : null,
          headline: a.conclusion[0]?.sentence ?? '',
          reasons: a.conclusion.slice(1, 4),
          moreCount: Math.max(0, a.conclusion.length - 4),
          score: q ? Math.round(q.score) : null,
          stopLossCny: o.stopLossCny,
          investPct: q ? Math.round(q.kelly.fraction * 100) : null,
          investCny: q ? Math.round(o.stopLossCny * q.kelly.fraction) : null,
          dissents: o.dissents,
          flips: a.flipThresholds,
          owner: o.owner,
          reviewDates: o.reviewDates,
          predictionCount: o.predictions.length,
          snapshotHash: o.snapshotHash,
          order: o,
          audit: a,
        };
        break;
      }
      case 'error': {
        if (ev.code === 'bad_input' || ev.code === 'stale_input') break; // 编排器内部错误，调用方 console.warn
        // ponytail: error 事件没有 seat 字段，按消息前缀取席位名
        const seat = ev.code === 'seat_failed' ? (ev.message.split(' ')[0] as SeatId) : null;
        if (seat && last[seat]) {
          last[seat]!.status = 'absent';
          note(id, 'absent', { seat });
        } else if (ev.code === 'missing_factors') {
          note(id, 'missing_factors', { message: ev.message });
        } else {
          errors.push({ kind: 'error', id: `e:${id}`, code: ev.code, message: ev.message });
        }
        break;
      }
    }
  }

  for (const r of rows.values()) {
    const delta = deltas[r.seat];
    r.preview = r.status === 'running' && delta ? delta.slice(-60) : null;
  }
  const uniqueSeatsInRun = new Set([...rows.values()].map((r) => r.seat)).size;
  if (uniqueSeatsInRun > p.seatTotal) p.seatTotal = uniqueSeatsInRun;
  p.seatsDone = [...rows.values()].filter((r) => r.round === p.rounds && r.status === 'done').length;
  const busy = [...rows.values()].filter((r) => r.status === 'running' || r.status === 'rewriting');
  p.current =
    p.status === 'done'
      ? null
      : p.status === 'suspended'
        ? { kind: 'phase', state: 'suspended' }
        : busy.length
          ? { kind: 'seats', seats: busy.map((r) => r.seat) }
          : { kind: 'phase', state: p.state };

  if (suspended) items.push(suspended);
  items.push(p);
  for (const note of humanNotes) items.push({ kind: 'human_note', id: `hnote:${note.id}`, note });
  if (verdict) items.push(verdict);
  for (const err of errors) items.push(err);

  return {
    items,
    autoRun: false,
    audience,
    composer: verdict ? { mode: 'rerun' } : p.status === 'suspended' ? { mode: 'suspended' } : { mode: 'running' },
  };
}
