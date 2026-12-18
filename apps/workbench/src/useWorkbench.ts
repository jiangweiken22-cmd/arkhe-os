import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudienceDraft,
  AudienceMode,
  BusinessTemplateId,
  CoachNote,
  CoachPreference,
  CoreSeat,
  ForkPremise,
  LocalAgentRadarReport,
  ModelChannelBinding,
  PersonaSample,
  PrivacyMode,
  SeatId,
  SeatRebuttalRecord,
  SeatSpec,
  SeatUtterance,
  SessionMode,
  StoredPersona,
} from '@arkhe/shared-contracts';
import {
  ApiError,
  applyBusinessTemplate as apiApplyBusinessTemplate,
  challengeSeat,
  createSession,
  dismissCoachNote as apiDismissCoachNote,
  distillPersona,
  forkSession,
  getAudienceCalibration,
  getCoachPreference,
  getLocalAgentRadar,
  getOrcadStatus,
  getSession,
  grill,
  groundSession,
  listSessions,
  mentionSeats,
  postMidRunNote,
  resume,
  run,
  saveSessionSeats,
  sendGuideMessage,
  setPrivacyMode as apiSetPrivacyMode,
  streamEvents,
  submitHumanOpinion,
  syncOrcadSession,
  updateAudience,
  updateAudienceCalibration,
  updateCoachPreference,
  verifyPersona,
  type AudienceCalibrationEntry,
  type SessionSummary,
} from './api';
import { buildThread, type Deltas, type EventRecord, type ProcessItem, type Thread, type VerdictItem } from './thread';
import type {
  CalibrationHistoryPoint,
  ChallengeRecord,
  ChatRoomReplyRecord,
  DecisionDimensionId,
  DistillPersonaResponse,
  ExtendedSessionSnapshot,
  GroundingBrief,
  HumanOpinion,
  HumanStance,
  MatchedFramework,
  OrcadRuntimeStatus,
  OrcadSessionLink,
  ReferenceCase,
} from './m18Types';
import { deriveSessionKnowledge } from './bmcCanvas';
import { distillPersonaLocal, evaluateLocalChallenge } from './challenge';
import { normalizeHumanOpinion } from './decisionMap';
import { extractStopLoss } from './stopLoss';
import { buildVerdictMarkdown } from './exportMarkdown';
import { appendSnippetToNote, loadThinkingNote, saveThinkingNote } from './m19Helpers';
import { deriveFallbackOrcadStatus, parseMentionCommand } from './orcaWorkbench';
import type { SeatDetailView } from './RightPanel';
import type { GuestDraft } from './SeatsConfigPanel';
import { loadSeatBindings, resetSeatBindings, toServerSeatModels, updateSeatBinding, type SeatModelChoice } from './seatModels';
import { readSessionId, writeSessionId } from './sessionHash';
import { copy, seatName } from './shellCopy';

function opinionsStorageKey(sessionId: string): string {
  return `arkhe.m18.opinions.${sessionId}`;
}

function loadLocalOpinions(sessionId: string): HumanOpinion[] {
  try {
    const raw = localStorage.getItem(opinionsStorageKey(sessionId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HumanOpinion[]) : [];
  } catch {
    return [];
  }
}

function saveLocalOpinions(sessionId: string, list: readonly HumanOpinion[]): void {
  try {
    localStorage.setItem(opinionsStorageKey(sessionId), JSON.stringify(list));
  } catch {
    /* ignore quota errors */
  }
}

function mapCalibrationHistory(entries?: readonly AudienceCalibrationEntry[]): CalibrationHistoryPoint[] {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({
    at: e.at,
    k: e.kAfter,
    n: e.n,
    observedRate: e.kObs,
  }));
}

function rebuttalToChallengeRecord(r: SeatRebuttalRecord<SeatId>, utteranceId: string): ChallengeRecord {
  const revised = r.finalStance !== r.originalStance || r.finalVeto !== r.originalVeto;
  return {
    id: r.id,
    utteranceId,
    seat: r.seatId,
    question: r.challenge,
    newEvidence: r.newEvidence ?? '',
    verdict: revised ? 'revised' : 'maintained',
    reply: r.claim,
    ...(revised ? { revisedStance: r.finalStance } : {}),
    originalStance: r.originalStance,
    finalStance: r.finalStance,
    originalVeto: r.originalVeto,
    finalVeto: r.finalVeto,
    evidence: r.evidence,
    flipCondition: r.flipCondition,
    attempts: r.attempts,
    blockedSycophancy: r.blockedSycophancy,
    lockedToOriginal: r.lockedToOriginal,
    source: 'server',
    createdAt: r.createdAt,
  };
}

export interface ComposerState {
  visible: boolean;
  disabled: boolean;
  placeholder: string;
  busy: boolean;
}

/** Shell 需要的全部数据与动作。演示视图用同一份结构喂写死的示例数据。 */
export interface Workbench {
  title: string;
  view: 'empty' | 'session';
  newSessionMode: SessionMode;
  setNewSessionMode(mode: SessionMode): void;
  guideStreamText: string;
  thinkingNote: string;
  setThinkingNote(next: string): void;
  excerptToNote(label: string, text: string): void;
  forkWithPremise(premise: ForkPremise): Promise<boolean>;
  grounding: boolean;
  localKnowledge: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
  groundCurrentSession(query?: string): Promise<boolean>;
  orcadStatus: OrcadRuntimeStatus;
  refreshOrcadStatus(): Promise<void>;
  localRadar: LocalAgentRadarReport | null;
  refreshLocalRadar(): Promise<void>;
  privacyMode: PrivacyMode;
  togglePrivacyMode(mode: PrivacyMode): Promise<void>;
  applyBusinessTemplate(templateId: BusinessTemplateId): Promise<boolean>;
  coachNotes: readonly CoachNote[];
  coachPreference: CoachPreference;
  dismissCoachNote(): Promise<void>;
  toggleCoachPreference(enabled: boolean): Promise<void>;
  orcadLink: OrcadSessionLink | null;
  syncingOrcad: boolean;
  syncWithOrcad(action?: 'sync_gate' | 'resolve_gate' | 'dispatch_plan', resolution?: string): Promise<OrcadSessionLink | null>;
  chatReplies: readonly ChatRoomReplyRecord[];
  chatStreams: Readonly<Partial<Record<SeatId, string>>>;
  mentioning: boolean;
  mentionInChat(message: string, targetSeats?: SeatId[], newEvidence?: string): Promise<boolean>;
  acknowledgedNeedsYou: ReadonlySet<string>;
  acknowledgeNeedsYou(sessionId: string): void;
  sessions: readonly SessionSummary[];
  currentId: string | null;
  seats: readonly SeatSpec[];
  audienceDraft: AudienceDraft | null;
  answersCount: number;
  savingSeats: boolean;
  savingAudience: boolean;
  calibrationOverride: { k: number; n: number } | null;
  calibrationHistory: readonly CalibrationHistoryPoint[];
  snapshot: ExtendedSessionSnapshot | null;
  humanOpinions: readonly HumanOpinion[];
  addHumanOpinion(payload: {
    author: string;
    stance: HumanStance;
    note: string;
    dimension?: DecisionDimensionId | 'overall';
  }): Promise<boolean>;
  removeHumanOpinion(id: string): void;
  challenges: Readonly<Record<string, ChallengeRecord[]>>;
  challengingId: string | null;
  challengeAdvisor(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
  distillGuestPersona(name: string, quotes: string): Promise<DistillPersonaResponse>;
  verifyGuestPersona(personaId: string, answers: Array<{ questionId: string; answer: 0 | 1 }>): Promise<StoredPersona | null>;
  thread: Thread | null;
  ownerRetryReason: string | null;
  /** 快照里的清晰度（0–1），给“信息齐了”那条的元信息行用 */
  clarity: number | null;
  elapsedMs: number;
  composer: ComposerState;
  /** 发送成功返回 true；没发出去（解析不出金额等）返回 false，草稿保留 */
  send(text: string): Promise<boolean>;
  newSession(): void;
  openSession(id: string): void;
  confirmStopLoss(amount: number): void;
  saveSeats(payload: { coreFocus: Partial<Record<CoreSeat, string>>; guests: GuestDraft[] }): Promise<boolean>;
  configureAudience(body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  }): Promise<boolean>;
  startRun(skipGrill?: boolean): void;
  calibrateAudience(payload: { observedRate: number; predictedUpper: number; n: number }): Promise<{ k: number; n: number } | null>;
  restartWithSameIdea(): void;
  resume(): void;
  resuming: boolean;
  openSeat(utteranceId: string): void;
  clearSeatDetail(): void;
  seatDetail: SeatDetailView | null;
  exportAudit(): void;
  exporting: boolean;
  bindings: readonly ModelChannelBinding[];
  updateBinding(seatId: string, patch: Partial<SeatModelChoice>): void;
  resetBindings(): void;
  toast: { id: number; text: string } | null;
  dismissToast(): void;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function askNotificationPermission(): void {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    void Notification.requestPermission().catch(() => {});
  }
}

function notifyVerdict(idea: string, verdictName: string): void {
  if (typeof Notification === 'undefined' || document.visibilityState === 'visible' || Notification.permission !== 'granted') return;
  try {
    new Notification(idea.slice(0, 20), { body: copy.notify(verdictName) });
  } catch {
    /* 有些环境不允许直接构造通知 */
  }
}

function composerState(
  inSession: boolean,
  mode: Thread['composer']['mode'] | undefined,
  busy: boolean,
  newSessionMode: SessionMode,
): ComposerState {
  if (!inSession) {
    return {
      visible: true,
      disabled: false,
      placeholder:
        newSessionMode === 'open_inquiry'
          ? '抛出你正在纠结的任何真实问题（战略、股权、定价、立项、团队）——专家团先帮你诊断盲点，不问废话'
          : copy.composer.newIdea,
      busy,
    };
  }
  switch (mode) {
    case undefined:
      // 快照还没到，先不让发
      return { visible: true, disabled: true, placeholder: '', busy: true };
    case 'guide':
      return {
        visible: true,
        disabled: false,
        placeholder: '补充背景、点上方快捷选项，或输入「直接开始」让专家团开辩',
        busy,
      };
    case 'answer':
      return { visible: true, disabled: false, placeholder: copy.composer.answering, busy };
    case 'stop_loss':
      return { visible: true, disabled: false, placeholder: copy.composer.stopLoss, busy };
    case 'owner':
      return { visible: true, disabled: false, placeholder: copy.composer.owner, busy };
    case 'running':
      // M1.9：推演进行中底部输入框保持可用，发出去走 POST /api/sessions/:id/notes 中途插话
      return {
        visible: true,
        disabled: false,
        placeholder: '想插一句？发出去后，顾问团下一轮会直接回应你',
        busy,
      };
    case 'suspended':
      return { visible: true, disabled: true, placeholder: copy.composer.suspended, busy: true };
    case 'blocked':
      return { visible: true, disabled: true, placeholder: copy.composer.blocked, busy: true };
    case 'rerun':
      return {
        visible: true,
        disabled: false,
        placeholder: '想换个假设验证？点任意一条改主意条件即可一键分叉，或直接输入新前提重推',
        busy,
      };
  }
}

export function useWorkbench(): Workbench {
  const [newSessionMode, setNewSessionMode] = useState<SessionMode>('open_inquiry');
  const [guideStreamText, setGuideStreamText] = useState('');
  const [thinkingNote, setThinkingNoteState] = useState('');
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ExtendedSessionSnapshot | null>(null);
  const [records, setRecords] = useState<EventRecord[]>([]);
  const [deltas, setDeltas] = useState<Deltas>({});
  const [busy, setBusy] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingSeats, setSavingSeats] = useState(false);
  const [savingAudience, setSavingAudience] = useState(false);
  const [calibrationOverride, setCalibrationOverride] = useState<{ k: number; n: number } | null>(null);
  const [calibrationHistory, setCalibrationHistory] = useState<CalibrationHistoryPoint[]>([]);
  const [localOpinions, setLocalOpinions] = useState<HumanOpinion[]>([]);
  const [localChallenges, setLocalChallenges] = useState<Record<string, ChallengeRecord[]>>({});
  const [challengingId, setChallengingId] = useState<string | null>(null);
  const [grounding, setGrounding] = useState(false);
  const [localKnowledge, setLocalKnowledge] = useState<{
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null>(null);
  const [orcadStatus, setOrcadStatus] = useState<OrcadRuntimeStatus>(() => deriveFallbackOrcadStatus(null, 0));
  const [localRadar, setLocalRadar] = useState<LocalAgentRadarReport | null>(null);
  const [privacyMode, setPrivacyModeState] = useState<PrivacyMode>('masked');
  const [liveCoachNotes, setLiveCoachNotes] = useState<CoachNote[]>([]);
  const [coachPreference, setCoachPreference] = useState<CoachPreference>({ enabled: true, dismissCount: 0 });
  const [localOrcadLink, setLocalOrcadLink] = useState<OrcadSessionLink | null>(null);
  const [syncingOrcad, setSyncingOrcad] = useState(false);
  const [localChatReplies, setLocalChatReplies] = useState<ChatRoomReplyRecord[]>([]);
  const [chatStreams, setChatStreams] = useState<Partial<Record<SeatId, string>>>({});
  const [mentioning, setMentioning] = useState(false);
  const [acknowledgedNeedsYou, setAcknowledgedNeedsYou] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = localStorage.getItem('arkhe.m22.ack');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const [detailUtteranceId, setDetailUtteranceId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [bindings, setBindings] = useState<ModelChannelBinding[]>(() => loadSeatBindings());
  const [now, setNow] = useState(() => Date.now());

  const currentRef = useRef<string | null>(null);
  const streamRef = useRef<AbortController | null>(null);
  const lastIdRef = useRef(0);
  const seenIdsRef = useRef(new Set<number>());
  const runAsked = useRef(new Set<string>());
  const busyRef = useRef(false);
  // 订阅回调里要用的点子原文。放 ref：subscribe 不能依赖 snapshot，否则 openSession 会跟着快照变化重建，
  // 挂载 effect 又依赖 openSession，快照一从 null 变成对象就重新 openSession，循环不止。
  const ideaRef = useRef('');

  useEffect(() => {
    ideaRef.current = snapshot?.idea ?? '';
  }, [snapshot]);

  const pushToast = useCallback((text: string) => setToast({ id: Date.now(), text }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  const refreshList = useCallback(async () => {
    try {
      setSessions(await listSessions());
    } catch {
      /* 列表刷新失败不打断当前会话 */
    }
  }, []);

  const refreshOrcadStatus = useCallback(async () => {
    const status = await getOrcadStatus(snapshot?.runtimeInfo ?? null);
    setOrcadStatus(status);
  }, [snapshot?.runtimeInfo]);

  const refreshLocalRadar = useCallback(async () => {
    const report = await getLocalAgentRadar(true);
    setLocalRadar(report);
    setPrivacyModeState(report.privacyMode);
  }, []);

  const togglePrivacyMode = useCallback(
    async (mode: PrivacyMode) => {
      try {
        const res = await apiSetPrivacyMode(mode, localRadar?.activeOfflineModel ?? undefined);
        setPrivacyModeState(res.privacyMode);
        pushToast(
          res.privacyMode === 'offline_confidential'
            ? '已切到纯本机模式（断网，谁也看不到）'
            : '已切回自动隐去真名真账模式',
        );
      } catch (e) {
        pushToast(errorText(e));
      }
    },
    [localRadar?.activeOfflineModel, pushToast],
  );

  const applyBusinessTemplate = useCallback(
    async (templateId: BusinessTemplateId): Promise<boolean> => {
      const id = currentRef.current;
      if (!id) return false;
      setSavingSeats(true);
      try {
        const res = await apiApplyBusinessTemplate(id, templateId);
        setSnapshot((prev) => (prev ? { ...prev, seats: res.seats, businessTemplateId: res.businessTemplateId } : prev));
        pushToast('已换成对应生意的顾问班子');
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        setSavingSeats(false);
      }
    },
    [pushToast],
  );

  const dismissCoachNote = useCallback(async () => {
    const id = currentRef.current;
    if (!id) return;
    setLiveCoachNotes([]);
    setSnapshot((prev) => (prev ? { ...prev, coachNotes: [] } : prev));
    try {
      const res = await apiDismissCoachNote(id);
      setCoachPreference(res.preference);
    } catch {
      /* 本地已收起，不打扰用户 */
    }
  }, []);

  const toggleCoachPreference = useCallback(
    async (enabled: boolean) => {
      try {
        const pref = await updateCoachPreference(enabled);
        setCoachPreference(pref);
      } catch (e) {
        pushToast(errorText(e));
      }
    },
    [pushToast],
  );

  useEffect(() => {
    void getLocalAgentRadar(false).then((r) => {
      setLocalRadar(r);
      setPrivacyModeState(r.privacyMode);
    });
    void getCoachPreference().then(setCoachPreference);
  }, []);

  useEffect(() => {
    setLiveCoachNotes(snapshot?.coachNotes ?? []);
  }, [snapshot?.id, snapshot?.coachNotes]);

  const acknowledgeNeedsYou = useCallback((sessionId: string) => {
    setAcknowledgedNeedsYou((prev) => {
      const next = new Set(prev);
      next.add(sessionId);
      try {
        localStorage.setItem('arkhe.m22.ack', JSON.stringify([...next]));
      } catch {
        /* ignore quota */
      }
      return next;
    });
  }, []);

  /** 订阅事件流。首次不带 last-event-id（服务端从 id 1 全量回放）；断线后带上继续。 */
  const subscribe = useCallback(
    async (id: string, ac: AbortController, attempt = 0): Promise<void> => {
      const signal = ac.signal;
      try {
        await streamEvents(id, {
          signal,
          ...(attempt > 0 && lastIdRef.current > 0 ? { lastEventId: lastIdRef.current } : {}),
          onEvent: (ev, evId) => {
            if (currentRef.current !== id) return;
            if (ev.type === 'seat.delta') {
              // seat.delta 没有 id，不进 records；按席位累积，收到 seat.done 时清掉
              setDeltas((prev) => ({ ...prev, [ev.seat]: ((prev[ev.seat] ?? '') + ev.text).slice(-600) }));
              return;
            }
            if (ev.type === 'guide.delta') {
              setGuideStreamText((prev) => prev + ev.text);
              return;
            }
            const evAny = ev as unknown as {
              type: string;
              seat?: SeatId;
              text?: string;
              reply?: ChatRoomReplyRecord;
              link?: OrcadSessionLink;
            };
            if (evAny.type === 'seat.chat.start' && evAny.seat) {
              const s = evAny.seat;
              setChatStreams((prev) => ({ ...prev, [s]: '' }));
              return;
            }
            if (evAny.type === 'seat.chat.delta' && evAny.seat && typeof evAny.text === 'string') {
              const s = evAny.seat;
              const chunk = evAny.text;
              setChatStreams((prev) => ({ ...prev, [s]: ((prev[s] ?? '') + chunk).slice(-800) }));
              return;
            }
            if (evAny.type === 'seat.chat.done' && evAny.reply) {
              const rep = evAny.reply;
              setChatStreams((prev) => {
                if (!(rep.seatId in prev)) return prev;
                const next = { ...prev };
                delete next[rep.seatId];
                return next;
              });
              setLocalChatReplies((prev) => (prev.some((x) => x.id === rep.id) ? prev : [...prev, rep]));
              setSnapshot((prev) => {
                if (!prev) return prev;
                const prevReplies = prev.chatReplies ?? [];
                if (prevReplies.some((x) => x.id === rep.id)) return prev;
                return { ...prev, chatReplies: [...prevReplies, rep] };
              });
              if (evId === null) return;
            }
            if (evAny.type === 'seat.chat.error' && evAny.seat) {
              const s = evAny.seat;
              setChatStreams((prev) => {
                if (!(s in prev)) return prev;
                const next = { ...prev };
                delete next[s];
                return next;
              });
              if (evId === null) return;
            }
            if (evAny.type === 'orcad.synced' && evAny.link) {
              const link = evAny.link;
              setLocalOrcadLink(link);
              setSnapshot((prev) => (prev ? { ...prev, orcadLink: link } : prev));
              if (evId === null) return;
            }
            if (ev.type === 'coach.note') {
              const coachNote = ev.note;
              setLiveCoachNotes((prev) => (prev.some((n) => n.id === coachNote.id) ? prev : [...prev, coachNote]));
              setSnapshot((prev) => {
                if (!prev) return prev;
                const prevNotes = prev.coachNotes ?? [];
                if (prevNotes.some((n) => n.id === coachNote.id)) return prev;
                return { ...prev, coachNotes: [...prevNotes, coachNote] };
              });
              if (evId === null) return;
            }
            if (evId === null) return;
            // 重连边界可能把同一条事件重放一遍：已经收过的 evId 不再追加也不重复触发副作用
            if (seenIdsRef.current.has(evId)) return;
            seenIdsRef.current.add(evId);
            lastIdRef.current = Math.max(lastIdRef.current, evId);
            setRecords((prev) => (prev.some((r) => r.id === evId) ? prev : [...prev, { id: evId, ev }]));
            if (ev.type === 'guide.turn') {
              setGuideStreamText('');
              void getSession(id).then((snap) => {
                if (currentRef.current === id) setSnapshot(snap);
              }).catch(() => {});
              void refreshList();
            } else if (ev.type === 'human.note') {
              const note = ev.note;
              setSnapshot((prev) => {
                if (!prev) return prev;
                const prevNotes = prev.humanNotes ?? [];
                if (prevNotes.some((n) => n.id === note.id)) return prev;
                return { ...prev, humanNotes: [...prevNotes, note] };
              });
            } else if (ev.type === 'seat.done') {
              const seat = ev.utterance.seat;
              setDeltas((prev) => {
                if (!(seat in prev)) return prev;
                const next = { ...prev };
                delete next[seat];
                return next;
              });
            } else if (ev.type === 'state') {
              // 挂起和恢复都要同步侧栏，否则会话状态停在旧值直到出裁决
              if (ev.to === 'suspended' || ev.from === 'suspended') void refreshList();
              if (ev.from === 'suspended') setResuming(false);
            } else if (ev.type === 'seat.rebuttal') {
              const reb = ev.rebuttal;
              setSnapshot((prev) => {
                if (!prev) return prev;
                const prevRebs = prev.rebuttals ?? [];
                if (prevRebs.some((x) => x.id === reb.id)) return prev;
                return { ...prev, rebuttals: [...prevRebs, reb] };
              });
            } else if ((ev as { type: string }).type === 'session.grounded') {
              const groundedEv = ev as unknown as { type: 'session.grounded'; groundingBrief?: GroundingBrief };
              if (groundedEv.groundingBrief) {
                setSnapshot((prev) => (prev ? { ...prev, groundingBrief: groundedEv.groundingBrief } : prev));
              }
              void getSession(id).then((snap) => {
                if (currentRef.current === id) setSnapshot(snap);
              }).catch(() => {});
            } else if (ev.type === 'verdict') {
              notifyVerdict(ideaRef.current, copy.verdict.names[ev.order.verdict]);
              void refreshList();
              void getSession(id).then((snap) => {
                if (currentRef.current === id) setSnapshot(snap);
              }).catch(() => {});
              ac.abort(); // 出结论后没有后续事件，关掉流
            }
          },
        });
      } catch {
        if (signal.aborted) return;
        if (attempt >= 4) {
          pushToast('事件流断开了，刷新页面可以重新接上');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        if (!signal.aborted && currentRef.current === id) await subscribe(id, ac, attempt + 1);
      }
    },
    [pushToast, refreshList],
  );

  const openSession = useCallback(
    (id: string) => {
      streamRef.current?.abort();
      const ac = new AbortController();
      streamRef.current = ac;
      currentRef.current = id;
      lastIdRef.current = 0;
      seenIdsRef.current = new Set();
      setCurrentId(id);
      setSnapshot(null);
      setRecords([]);
      setDeltas({});
      setGuideStreamText('');
      setThinkingNoteState(loadThinkingNote(id));
      setDetailUtteranceId(null);
      setCalibrationOverride(null);
      setCalibrationHistory([]);
      setLocalOpinions(loadLocalOpinions(id));
      setLocalChallenges({});
      setChallengingId(null);
      setGrounding(false);
      setLocalKnowledge(null);
      setLocalOrcadLink(null);
      setLocalChatReplies([]);
      setChatStreams({});
      setMentioning(false);
      setResuming(false);
      writeSessionId(id);
      void (async () => {
        try {
          const [snap, cal] = await Promise.all([
            getSession(id),
            getAudienceCalibration('global').catch(() => null),
          ]);
          if (currentRef.current === id) {
            setSnapshot(snap);
            if (cal?.history?.length) {
              setCalibrationHistory(mapCalibrationHistory(cal.history));
            }
          }
        } catch (e) {
          if (currentRef.current === id) pushToast(errorText(e));
        }
      })();
      void subscribe(id, ac);
    },
    [subscribe, pushToast],
  );

  const newSession = useCallback(() => {
    streamRef.current?.abort();
    streamRef.current = null;
    currentRef.current = null;
    lastIdRef.current = 0;
    seenIdsRef.current = new Set();
    setCurrentId(null);
    setSnapshot(null);
    setRecords([]);
    setDeltas({});
    setGuideStreamText('');
    setThinkingNoteState('');
    setDetailUtteranceId(null);
    setCalibrationOverride(null);
    setCalibrationHistory([]);
    setLocalOpinions([]);
    setLocalChallenges({});
    setChallengingId(null);
    setGrounding(false);
    setLocalKnowledge(null);
    setLocalOrcadLink(null);
    setLocalChatReplies([]);
    setChatStreams({});
    setMentioning(false);
    setResuming(false);
    writeSessionId(null);
  }, []);

  // 挂载：取会话列表；地址里有 #s=<id> 就直接恢复它（局域网受邀来宾仅持 participant token 时直接打开对应房间）
  useEffect(() => {
    let alive = true;
    void (async () => {
      const id = readSessionId();
      const isGuestOnly = !sessionStorage.getItem('arkhe.server.token') && Boolean(sessionStorage.getItem('arkhe.participant.token'));
      if (isGuestOnly) {
        if (id) openSession(id);
        return;
      }
      try {
        const list = await listSessions();
        if (!alive) return;
        setSessions(list);
        void getOrcadStatus(null).then((st) => {
          if (alive) setOrcadStatus(st);
        });
        if (id && list.some((s) => s.id === id)) openSession(id);
        else if (id) writeSessionId(null);
      } catch (e) {
        if (alive) {
          if (id && e instanceof ApiError && e.status === 403) {
            openSession(id);
          } else {
            pushToast(errorText(e));
          }
        }
      }
    })();
    return () => {
      alive = false;
      streamRef.current?.abort();
    };
  }, [openSession, pushToast]);

  // 对话流由纯函数推导：快照 + 事件 + 增量 → Thread（thread-spec.md §0）
  const thread = useMemo<Thread | null>(
    () => (snapshot ? buildThread(snapshot, records, deltas) : null),
    [snapshot, records, deltas],
  );

  const refreshSnapshot = useCallback(async (id: string) => {
    const snap = await getSession(id);
    if (currentRef.current === id) setSnapshot(snap);
  }, []);

  // autoRun：每个 sessionId 只发一次 POST /run（thread-spec.md §2）
  useEffect(() => {
    if (!thread?.autoRun || !currentId || runAsked.current.has(currentId)) return;
    runAsked.current.add(currentId);
    void (async () => {
      try {
        askNotificationPermission();
        await run(currentId);
        void refreshList();
      } catch (e) {
        pushToast(errorText(e));
      }
    })();
  }, [thread, currentId, refreshList, pushToast]);

  const process = useMemo(
    () => thread?.items.find((item): item is ProcessItem => item.kind === 'process'),
    [thread],
  );
  const running = process?.status === 'running';
  const pausedMs = useMemo(() => {
    let sum = 0;
    if (process) for (const e of process.entries) if (e.type === 'note' && e.code === 'resumed' && e.pausedMs) sum += e.pausedMs;
    return sum;
  }, [process]);
  const elapsedMs = process && process.startedAt !== null ? now - process.startedAt - pausedMs : 0;

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  /**
   * 换个前提再推一次（design.md §4.6）：点子和前 5 个回答原样带过去，新前提并进点子。
   * 现有接口只能在建会话时写 idea（没有改 idea 的端点），回答追加到第 5 个为止，
   * 所以新会话在发送时才建，而不是点按钮时建；止损线和责任人沿用原会话已确认的值。
   */
  const rerun = useCallback(
    async (premise: string): Promise<boolean> => {
      const from = snapshot;
      if (!from || busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      try {
        const created = await createSession({
          edition: from.edition,
          locale: from.locale,
          idea: `${from.idea}\n${premise}`.slice(0, 4000),
          seatModels: toServerSeatModels(bindings),
        });
        for (const answer of from.answers.slice(0, 5)) await grill(created.id, { answer });
        if (from.stopLossCny > 0) await grill(created.id, { stopLossCny: from.stopLossCny });
        if (from.owner) await grill(created.id, { owner: from.owner });
        // 新会话还没有事件：openSession 取到快照后 autoRun 会发 POST /run
        openSession(created.id);
        void refreshList();
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [snapshot, bindings, openSession, refreshList, pushToast],
  );

  const setThinkingNote = useCallback((next: string) => {
    setThinkingNoteState(next);
    const id = currentRef.current;
    if (id) saveThinkingNote(id, next);
  }, []);

  const excerptToNote = useCallback(
    (label: string, text: string) => {
      const id = currentRef.current;
      setThinkingNoteState((prev) => {
        const next = appendSnippetToNote(prev, label, text);
        if (id) saveThinkingNote(id, next);
        return next;
      });
      pushToast(`已摘录「${label}」进思考笔记`);
    },
    [pushToast],
  );

  const forkWithPremise = useCallback(
    async (premise: ForkPremise): Promise<boolean> => {
      const id = currentRef.current;
      if (!id || busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      try {
        const res = await forkSession(id, { premise, autoRun: true });
        openSession(res.id);
        void refreshList();
        pushToast('已按新假设分叉重推');
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [openSession, refreshList, pushToast],
  );

  const effectiveOrcadStatus = useMemo<OrcadRuntimeStatus>(() => {
    const activeRunning = sessions.filter(
      (s) => s.state !== 'draft' && s.state !== 'grilling' && s.state !== 'issued' && s.state !== 'suspended',
    ).length;
    if (orcadStatus.reachable) {
      return {
        ...orcadStatus,
        activeWorkersCount: Math.max(orcadStatus.activeWorkersCount, activeRunning + (grounding ? 1 : 0) + (mentioning ? 1 : 0)),
      };
    }
    const derived = deriveFallbackOrcadStatus(
      snapshot?.runtimeInfo ?? null,
      activeRunning + (grounding ? 1 : 0) + (mentioning ? 1 : 0),
    );
    return {
      ...derived,
      checkedAt: orcadStatus.checkedAt || derived.checkedAt,
    };
  }, [orcadStatus, snapshot?.runtimeInfo, sessions, grounding, mentioning]);

  const orcadLink = snapshot?.orcadLink ?? localOrcadLink;

  const chatReplies = useMemo<ChatRoomReplyRecord[]>(() => {
    const out: ChatRoomReplyRecord[] = [];
    const seen = new Set<string>();
    for (const r of [...(snapshot?.chatReplies ?? []), ...localChatReplies]) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
    return out;
  }, [snapshot?.chatReplies, localChatReplies]);

  const syncWithOrcad = useCallback(
    async (
      action: 'sync_gate' | 'resolve_gate' | 'dispatch_plan' = 'sync_gate',
      resolution?: string,
    ): Promise<OrcadSessionLink | null> => {
      const id = currentRef.current;
      if (!id || syncingOrcad) return null;
      setSyncingOrcad(true);
      try {
        const res = await syncOrcadSession(id, { action, ...(resolution ? { resolution } : {}) });
        if (currentRef.current !== id) return null;
        setLocalOrcadLink(res.link);
        setSnapshot((prev) => (prev ? { ...prev, orcadLink: res.link } : prev));
        if (action === 'resolve_gate') acknowledgeNeedsYou(id);
        pushToast(
          res.link.gateStatus === 'pending'
            ? '已同步至本机 orcad 编排底座（待拍板门禁已挂载）'
            : res.link.gateStatus === 'resolved'
              ? '已在 orcad 编排底座归档拍板结果'
              : '已挂载至本机 orcad 编排底座',
        );
        return res.link;
      } catch (e) {
        if (currentRef.current !== id) return null;
        if ((e instanceof ApiError && e.status === 404) || e instanceof TypeError) {
          const fallbackLink: OrcadSessionLink = {
            sessionId: id,
            mode: 'local_ledger',
            synced: false,
            runId: `local-run-${id.slice(0, 8)}`,
            taskId: `local-task-${id.slice(0, 8)}`,
            gateId: action === 'resolve_gate' ? null : `local-gate-${id.slice(0, 8)}`,
            gateStatus: action === 'resolve_gate' ? 'resolved' : 'pending',
            ...(resolution ? { resolution } : {}),
            summary: '已写入本地 Orca 门禁台账',
            updatedAt: Date.now(),
          };
          setLocalOrcadLink(fallbackLink);
          setSnapshot((prev) => (prev ? { ...prev, orcadLink: fallbackLink } : prev));
          if (action === 'resolve_gate') acknowledgeNeedsYou(id);
          pushToast('已写入本地 Orca 门禁台账（待接入本机 orcad 服务后自动同步）');
          return fallbackLink;
        }
        pushToast(errorText(e));
        return null;
      } finally {
        setSyncingOrcad(false);
      }
    },
    [syncingOrcad, acknowledgeNeedsYou, pushToast],
  );

  const mentionInChat = useCallback(
    async (message: string, targetSeats?: SeatId[], newEvidence?: string): Promise<boolean> => {
      const id = currentRef.current;
      const cleanMsg = message.trim();
      if (!id || !cleanMsg || mentioning) return false;
      const parsed = parseMentionCommand(cleanMsg, snapshot?.seats);
      const seatsToAsk = targetSeats && targetSeats.length > 0 ? targetSeats : parsed.targetSeats;
      setMentioning(true);
      setChatStreams((prev) => {
        const next = { ...prev };
        for (const s of seatsToAsk) next[s] = '';
        return next;
      });
      // 裁决后主 SSE 已主动 abort 以保证空闲态零挂起；@点名期间临时开启作用域绑定的 SSE 接收流式 delta，并在 finally 立即释放
      const needTempStream = streamRef.current === null || streamRef.current.signal.aborted;
      const tempAc = needTempStream ? new AbortController() : null;
      if (tempAc) {
        const startAfterId = lastIdRef.current > 0 ? lastIdRef.current : undefined;
        void streamEvents(id, {
          signal: tempAc.signal,
          ...(startAfterId ? { lastEventId: startAfterId } : {}),
          onEvent: (ev, evId) => {
            if (currentRef.current !== id || tempAc.signal.aborted) return;
            if (evId !== null && seenIdsRef.current.has(evId)) return;
            if (ev.type === 'seat.chat.start') {
              const s = ev.seat;
              setChatStreams((prev) => ({ ...prev, [s]: '' }));
            } else if (ev.type === 'seat.chat.delta') {
              const s = ev.seat;
              const chunk = ev.text;
              setChatStreams((prev) => ({ ...prev, [s]: ((prev[s] ?? '') + chunk).slice(-800) }));
            } else if (ev.type === 'seat.chat.done') {
              const rep = ev.reply;
              setChatStreams((prev) => {
                if (!(rep.seatId in prev)) return prev;
                const next = { ...prev };
                delete next[rep.seatId];
                return next;
              });
              setLocalChatReplies((prev) => (prev.some((x) => x.id === rep.id) ? prev : [...prev, rep]));
              setSnapshot((prev) => {
                if (!prev) return prev;
                const prevReplies = prev.chatReplies ?? [];
                if (prevReplies.some((x) => x.id === rep.id)) return prev;
                return { ...prev, chatReplies: [...prevReplies, rep] };
              });
            } else if (ev.type === 'seat.chat.error') {
              const s = ev.seat;
              setChatStreams((prev) => {
                if (!(s in prev)) return prev;
                const next = { ...prev };
                delete next[s];
                return next;
              });
            }
            if (evId !== null) {
              seenIdsRef.current.add(evId);
              lastIdRef.current = Math.max(lastIdRef.current, evId);
            }
          },
        }).catch(() => {
          /* 临时订阅在 finally abort 后静默退出 */
        });
      }
      try {
        let replies: ChatRoomReplyRecord[] = [];
        try {
          const res = await mentionSeats(id, {
            message: cleanMsg,
            targetSeats: seatsToAsk,
            ...(newEvidence?.trim() ? { newEvidence: newEvidence.trim() } : {}),
            author: '你',
          });
          if (currentRef.current !== id) return false;
          replies = res.replies ?? [];
          if (res.failedSeats && res.failedSeats.length > 0) {
            const failedNames = res.failedSeats.map((f) => seatName(f.seat as SeatId, snapshot?.seats)).join('、');
            pushToast(`部分专家回应失败（${failedNames}），其余席位已保留`);
          }
          if (res.userNote) {
            const note = res.userNote;
            setSnapshot((prev) => {
              if (!prev) return prev;
              const prevNotes = prev.humanNotes ?? [];
              if (prevNotes.some((n) => n.id === note.id)) return prev;
              return { ...prev, humanNotes: [...prevNotes, note] };
            });
          }
        } catch (e) {
          if (!((e instanceof ApiError && e.status === 404) || e instanceof TypeError)) {
            pushToast(errorText(e));
            return false;
          }
          // 单分支后端未合入 /mention 时自动回退：有已发言席位则直连既有 /challenge，未开辩则走本地反阿谀评估与插话记录
          const latestUtteranceBySeat = new Map<SeatId, SeatUtterance<SeatId>>();
          if (process) {
            for (const entry of process.entries) {
              if (entry.type === 'seat' && entry.utterance) {
                latestUtteranceBySeat.set(entry.seat, entry.utterance);
              }
            }
          }
          const qText = parsed.question || cleanMsg;
          for (const targetSeat of seatsToAsk) {
            const u = latestUtteranceBySeat.get(targetSeat);
            const displaySeat = seatName(targetSeat, snapshot?.seats);
            if (u) {
              try {
                const chRes = await challengeSeat(id, {
                  seatId: u.seat,
                  challenge: qText,
                  ...(newEvidence?.trim() ? { newEvidence: newEvidence.trim() } : {}),
                });
                const reb = chRes.rebuttal;
                if (chRes.snapshot && currentRef.current === id) {
                  setSnapshot(chRes.snapshot);
                }
                replies.push({
                  id: `chat:${reb.id}`,
                  sessionId: id,
                  userMessage: cleanMsg,
                  author: '你',
                  seatId: reb.seatId,
                  seatName: displaySeat,
                  stance: reb.finalStance,
                  claim: reb.claim,
                  evidence: reb.evidence.length > 0 ? reb.evidence : u.evidence.slice(0, 2),
                  flipCondition: reb.flipCondition || u.flipCondition,
                  model: u.model,
                  channel: u.channel,
                  blockedSycophancy: reb.blockedSycophancy,
                  createdAt: reb.createdAt || Date.now(),
                });
              } catch {
                const local = evaluateLocalChallenge({
                  utterance: u,
                  question: qText,
                  newEvidence: newEvidence?.trim() ?? '',
                });
                replies.push({
                  id: `chat:${local.id}`,
                  sessionId: id,
                  userMessage: cleanMsg,
                  author: '你',
                  seatId: u.seat,
                  seatName: displaySeat,
                  stance: local.revisedStance ?? u.stance,
                  claim: local.reply,
                  evidence: u.evidence.slice(0, 2),
                  flipCondition: u.flipCondition,
                  model: u.model,
                  channel: u.channel,
                  blockedSycophancy: local.verdict === 'maintained',
                  createdAt: local.createdAt,
                });
              }
            } else {
              void postMidRunNote(id, { text: cleanMsg.slice(0, 300), author: '你' }).catch(() => {});
              const syntheticUtterance: SeatUtterance<SeatId> = {
                id: `${targetSeat}@pre`,
                sessionId: id,
                seq: 0,
                seat: targetSeat,
                round: 1,
                attempt: 1,
                stance: 'conditional',
                claim: `我会从「${displaySeat}」的视角重点核验你提出的条件。`,
                evidence: ['当前尚未完成多席正式交锋，已记录该追问待开辩核验'],
                flipCondition: '拿到可验证的一手客户付费与成本测算数字',
                confidence: 0.65,
                gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
                model: snapshot?.runtimeInfo?.defaultModel ?? bindings[0]?.primaryModel ?? 'claude-opus-5-5',
                channel: 'claude-cli',
                createdAt: Date.now(),
              };
              const local = evaluateLocalChallenge({
                utterance: syntheticUtterance,
                question: qText,
                newEvidence: newEvidence?.trim() ?? '',
              });
              replies.push({
                id: `chat:pre:${targetSeat}:${Date.now()}`,
                sessionId: id,
                userMessage: cleanMsg,
                author: '你',
                seatId: targetSeat,
                seatName: displaySeat,
                stance: 'conditional',
                claim: `收到点名追问「${qText.slice(0, 48)}」。${local.reply}`,
                evidence: syntheticUtterance.evidence,
                flipCondition: syntheticUtterance.flipCondition,
                model: syntheticUtterance.model,
                channel: syntheticUtterance.channel,
                blockedSycophancy: local.verdict === 'maintained',
                createdAt: Date.now(),
              });
            }
          }
        }
        if (currentRef.current !== id) return false;
        if (replies.length > 0) {
          setLocalChatReplies((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            return [...prev, ...replies.filter((r) => !seen.has(r.id))];
          });
          setSnapshot((prev) => {
            if (!prev) return prev;
            const prevReplies = prev.chatReplies ?? [];
            const seen = new Set(prevReplies.map((x) => x.id));
            return { ...prev, chatReplies: [...prevReplies, ...replies.filter((r) => !seen.has(r.id))] };
          });
        }
        return true;
      } finally {
        tempAc?.abort();
        setMentioning(false);
        setChatStreams((prev) => {
          const next = { ...prev };
          for (const s of seatsToAsk) delete next[s];
          return next;
        });
      }
    },
    [mentioning, snapshot, process, bindings, pushToast],
  );

  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const text = raw.trim();
      if (!text || busyRef.current) return false;
      const id = currentRef.current;
      const mode = thread?.composer.mode;
      if (id && mode !== undefined && mode !== 'suspended') {
        const parsedMention = parseMentionCommand(text, snapshot?.seats);
        if (parsedMention.isMention) {
          return mentionInChat(text, parsedMention.targetSeats);
        }
      }
      if (id && mode === 'rerun') return rerun(text);
      if (id && mode === 'running') {
        busyRef.current = true;
        setBusy(true);
        try {
          const res = await postMidRunNote(id, { text: text.slice(0, 300) });
          setSnapshot((prev) => (prev ? { ...prev, humanNotes: res.humanNotes } : prev));
          pushToast('已插话，顾问团将在下一轮正面回应');
          return true;
        } catch (e) {
          pushToast(errorText(e));
          return false;
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      }
      if (id && mode === 'guide') {
        busyRef.current = true;
        setBusy(true);
        setGuideStreamText('');
        try {
          const res = await sendGuideMessage(id, { message: text });
          await refreshSnapshot(id);
          if (res.autoStarted) {
            pushToast('信息已足够，顾问团已开始讨论');
          }
          void refreshList();
          return true;
        } catch (e) {
          pushToast(errorText(e));
          return false;
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      }
      if (id && mode !== 'answer' && mode !== 'stop_loss' && mode !== 'owner') return false;
      // 立项模式下用户主动输入「直接开始」也可放行跳过剩余固定问答，避免死锁
      if (id && /^(直接开始|直接开辩|跳过追问)[!！。.\s]*$/.test(text)) {
        busyRef.current = true;
        setBusy(true);
        try {
          await run(id, { skipGrill: true });
          void refreshList();
          return true;
        } catch (e) {
          pushToast(errorText(e));
          return false;
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      }
      let stopLossCny: number | null = null;
      if (mode === 'stop_loss') {
        const guess = extractStopLoss(text);
        if (!guess) {
          pushToast(copy.thread.notANumber);
          return false;
        }
        stopLossCny = guess.amount;
      }
      busyRef.current = true;
      setBusy(true);
      try {
        if (!id) {
          const created = await createSession({
            edition: 'executive',
            locale: 'zh-CN',
            idea: text,
            seatModels: toServerSeatModels(bindings),
            mode: newSessionMode,
            ...(newSessionMode === 'open_inquiry' ? { asyncGuide: true } : {}),
          });
          openSession(created.id);
          void refreshList();
          return true;
        }
        if (mode === 'answer') await grill(id, { answer: text });
        else if (mode === 'stop_loss') await grill(id, { stopLossCny: stopLossCny ?? undefined });
        else await grill(id, { owner: text });
        // 每次 /grill 返回后重新取快照再重算，不在前端拼回答（thread-spec.md §3.1）
        await refreshSnapshot(id);
        void refreshList();
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [thread, snapshot?.seats, bindings, newSessionMode, openSession, refreshList, refreshSnapshot, pushToast, rerun, mentionInChat],
  );

  const confirmStopLoss = useCallback(
    (amount: number) => {
      const id = currentRef.current;
      if (!id || busyRef.current || !Number.isFinite(amount) || amount <= 0) return;
      busyRef.current = true;
      setBusy(true);
      void (async () => {
        try {
          await grill(id, { stopLossCny: Math.round(amount) });
          await refreshSnapshot(id);
          void refreshList();
        } catch (e) {
          pushToast(errorText(e));
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      })();
    },
    [refreshList, refreshSnapshot, pushToast],
  );

  /** blocked 的出路：同一个点子新建会话，从头再答（thread-spec.md §6.3）。 */
  const restartWithSameIdea = useCallback(() => {
    const idea = snapshot?.idea;
    if (!idea || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    void (async () => {
      try {
        const created = await createSession({ edition: 'executive', locale: 'zh-CN', idea, seatModels: toServerSeatModels(bindings) });
        openSession(created.id);
        void refreshList();
      } catch (e) {
        pushToast(errorText(e));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    })();
  }, [snapshot, bindings, openSession, refreshList, pushToast]);

  const saveSeats = useCallback(
    async (payload: { coreFocus: Partial<Record<CoreSeat, string>>; guests: GuestDraft[] }): Promise<boolean> => {
      const id = currentRef.current;
      if (!id || savingSeats) return false;
      setSavingSeats(true);
      try {
        await saveSessionSeats(id, {
          coreFocus: payload.coreFocus,
          guests: payload.guests.map((g) => ({
            name: g.name.trim(),
            ...(g.slug ? { slug: g.slug } : {}),
            ...(g.focus?.trim() ? { focus: g.focus.trim() } : {}),
            persona: g.persona,
          })),
        });
        await refreshSnapshot(id);
        pushToast('已保存班子与列席配置');
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        setSavingSeats(false);
      }
    },
    [savingSeats, refreshSnapshot, pushToast],
  );

  const configureAudience = useCallback(
    async (body: {
      mode: AudienceMode;
      draft?: Partial<AudienceDraft>;
      importedSamples?: Array<Partial<PersonaSample>>;
    }): Promise<boolean> => {
      const id = currentRef.current;
      if (!id || savingAudience) return false;
      setSavingAudience(true);
      try {
        await updateAudience(id, body);
        await refreshSnapshot(id);
        return true;
      } catch (e) {
        pushToast(errorText(e));
        return false;
      } finally {
        setSavingAudience(false);
      }
    },
    [savingAudience, refreshSnapshot, pushToast],
  );

  const startRun = useCallback((skipGrill = false) => {
    const id = currentRef.current;
    if (!id || runAsked.current.has(id)) return;
    runAsked.current.add(id);
    void (async () => {
      try {
        askNotificationPermission();
        await run(id, { skipGrill });
        void refreshList();
      } catch (e) {
        runAsked.current.delete(id);
        pushToast(errorText(e));
      }
    })();
  }, [refreshList, pushToast]);

  const calibrateAudience = useCallback(
    async (payload: { observedRate: number; predictedUpper: number; n: number }): Promise<{ k: number; n: number } | null> => {
      try {
        const res = await updateAudienceCalibration(payload);
        setCalibrationOverride({ k: res.k, n: res.n });
        if (res.history && res.history.length > 0) {
          setCalibrationHistory(mapCalibrationHistory(res.history));
        } else {
          setCalibrationHistory((prev) => [
            ...prev,
            { at: Date.now(), k: res.k, n: res.n, observedRate: payload.observedRate },
          ]);
        }
        pushToast(`校准参考已更新（累计实测 ${res.n} 次）`);
        return { k: res.k, n: res.n };
      } catch (e) {
        pushToast(errorText(e));
        return null;
      }
    },
    [pushToast],
  );

  const humanOpinions = useMemo<HumanOpinion[]>(() => {
    const out: HumanOpinion[] = [];
    const seen = new Set<string>();
    for (const rawOp of [...(snapshot?.humanOpinions ?? []), ...localOpinions]) {
      const op = normalizeHumanOpinion(rawOp);
      if (seen.has(op.id)) continue;
      seen.add(op.id);
      out.push(op);
    }
    return out;
  }, [snapshot, localOpinions]);

  const addHumanOpinion = useCallback(
    async (payload: {
      author: string;
      stance: HumanStance;
      note: string;
      dimension?: DecisionDimensionId | 'overall';
    }): Promise<boolean> => {
      const id = currentRef.current;
      const author = payload.author.trim();
      const note = payload.note.trim();
      if (!id || !author || !note) return false;
      try {
        const res = await submitHumanOpinion(id, {
          authorName: author,
          stance: payload.stance === 'watch' ? 'caution' : payload.stance,
          claim: note,
          dimension: payload.dimension ?? 'overall',
        });
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                humanOpinions: res.humanOpinions,
                ...(res.decisionMap ? { decisionMap: res.decisionMap } : {}),
              }
            : prev,
        );
        pushToast(`已记入「${author}」的盲投看法`);
        return true;
      } catch (e) {
        // 仅在网络断开等离线场景兜底缓存，服务端校验错误直接提示
        if (e instanceof TypeError) {
          const fallbackOp: HumanOpinion = {
            id: `hop:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
            author,
            stance: payload.stance,
            note,
            dimension: payload.dimension ?? 'overall',
            createdAt: Date.now(),
          };
          setLocalOpinions((prev) => {
            const next = [...prev, fallbackOp];
            saveLocalOpinions(id, next);
            return next;
          });
          pushToast(`已离线暂存「${author}」的盲投看法`);
          return true;
        }
        pushToast(errorText(e));
        return false;
      }
    },
    [pushToast],
  );

  const removeHumanOpinion = useCallback((opinionId: string) => {
    const id = currentRef.current;
    setLocalOpinions((prev) => {
      const next = prev.filter((o) => o.id !== opinionId);
      if (id) saveLocalOpinions(id, next);
      return next;
    });
    setSnapshot((prev) => {
      if (!prev?.humanOpinions) return prev;
      return {
        ...prev,
        humanOpinions: prev.humanOpinions.filter((o) => o.id !== opinionId),
      };
    });
  }, []);

  const challenges = useMemo<Record<string, ChallengeRecord[]>>(() => {
    const map: Record<string, ChallengeRecord[]> = {};
    const seenByKey = new Map<string, Set<string>>();
    const pushItem = (key: string, rec: ChallengeRecord) => {
      let seen = seenByKey.get(key);
      if (!seen) {
        seen = new Set();
        seenByKey.set(key, seen);
      }
      if (seen.has(rec.id)) return;
      seen.add(rec.id);
      if (!map[key]) map[key] = [];
      map[key].push(rec);
    };

    // 将服务端持久化的 rebuttals 映射到每个席位的最新发言 utteranceId 及 seat:<seatId> 键
    const latestUtteranceBySeat = new Map<SeatId, string>();
    const proc = thread?.items.find((item): item is ProcessItem => item.kind === 'process');
    if (proc) {
      for (const entry of proc.entries) {
        if (entry.type === 'seat' && entry.utterance) {
          latestUtteranceBySeat.set(entry.seat, entry.utterance.id);
        }
      }
    }

    for (const r of snapshot?.rebuttals ?? []) {
      const targetUid = latestUtteranceBySeat.get(r.seatId) ?? `seat:${r.seatId}`;
      const rec = rebuttalToChallengeRecord(r, targetUid);
      pushItem(targetUid, rec);
      pushItem(`seat:${r.seatId}`, rec);
    }

    for (const [key, list] of Object.entries(localChallenges)) {
      for (const rec of list) {
        pushItem(key, rec);
        pushItem(`seat:${rec.seat}`, rec);
      }
    }
    return map;
  }, [snapshot?.rebuttals, localChallenges, thread]);

  const challengeAdvisor = useCallback(
    async (
      utterance: SeatUtterance<SeatId>,
      question: string,
      newEvidence: string,
    ): Promise<ChallengeRecord | null> => {
      const id = currentRef.current;
      const cleanQ = question.trim();
      const cleanEv = newEvidence.trim();
      if (!id || !cleanQ) return null;
      setChallengingId(utterance.id);
      try {
        let record: ChallengeRecord;
        try {
          const res = await challengeSeat(id, {
            seatId: utterance.seat,
            challenge: cleanQ,
            ...(cleanEv ? { newEvidence: cleanEv } : {}),
          });
          record = rebuttalToChallengeRecord(res.rebuttal, utterance.id);
          if (res.snapshot && currentRef.current === id) {
            setSnapshot(res.snapshot);
          }
        } catch (e) {
          if (e instanceof TypeError) {
            record = evaluateLocalChallenge({ utterance, question: cleanQ, newEvidence: cleanEv });
          } else {
            pushToast(errorText(e));
            return null;
          }
        }
        setLocalChallenges((prev) => ({
          ...prev,
          [utterance.id]: [...(prev[utterance.id] ?? []), record],
        }));
        return record;
      } finally {
        setChallengingId(null);
      }
    },
    [pushToast],
  );

  const distillGuestPersona = useCallback(
    async (name: string, quotes: string): Promise<DistillPersonaResponse> => {
      const cleanName = name.trim() || '团队实战顾问';
      const cleanRaw = quotes.trim();
      const quoteList = cleanRaw
        .split(/[\n。！？；;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .slice(0, 10);
      try {
        const res = await distillPersona({
          name: cleanName,
          notes: cleanRaw,
          quotes: quoteList,
          consentConfirmed: true,
        });
        return {
          id: res.id,
          slug: res.slug,
          name: res.name,
          persona: {
            ...res.card,
            personaId: res.id,
            ...(res.fidelityPct !== undefined ? { fidelityPct: res.fidelityPct } : {}),
            ...(res.lowFidelityWarning !== undefined ? { lowFidelityWarning: res.lowFidelityWarning } : {}),
            ...(res.disclaimer ? { disclaimer: res.disclaimer } : {}),
          },
          holdoutQuestions: res.holdoutQuestions,
          fidelityPct: res.fidelityPct,
          lowFidelityWarning: res.lowFidelityWarning,
          disclaimer: res.disclaimer,
          consentConfirmed: res.consentConfirmed,
          source: 'server',
        };
      } catch (e) {
        if (e instanceof TypeError) {
          return distillPersonaLocal(cleanName, cleanRaw);
        }
        pushToast(errorText(e));
        return distillPersonaLocal(cleanName, cleanRaw);
      }
    },
    [pushToast],
  );

  const verifyGuestPersona = useCallback(
    async (
      personaId: string,
      answers: Array<{ questionId: string; answer: 0 | 1 }>,
    ): Promise<StoredPersona | null> => {
      try {
        const updated = await verifyPersona(personaId, { answers });
        if (updated.fidelityPct !== undefined) {
          pushToast(
            updated.lowFidelityWarning
              ? `一致率校验完成：${updated.fidelityPct}%（<70%，仅供参考，仅限无否决权列席）`
              : `一致率校验通过：与本人一致率 ${updated.fidelityPct}%`,
          );
        }
        return updated;
      } catch (e) {
        pushToast(errorText(e));
        return null;
      }
    },
    [pushToast],
  );

  const resumeRun = useCallback(() => {
    const id = currentRef.current;
    if (!id || resuming) return;
    setResuming(true);
    void (async () => {
      try {
        await resume(id);
      } catch (e) {
        setResuming(false);
        pushToast(errorText(e));
      }
    })();
  }, [resuming, pushToast]);

  /** 导出：前端直接拼裁决卡与完整审计的 Markdown 下载，不经过服务端（design.md §4.6）。 */
  const groundCurrentSession = useCallback(async (customQuery?: string): Promise<boolean> => {
    const id = currentRef.current;
    if (!id || grounding) return false;
    setGrounding(true);
    try {
      const res = await groundSession(id, { query: customQuery?.trim() || ideaRef.current });
      if (currentRef.current !== id) return false;
      if (res.snapshot) {
        setSnapshot(res.snapshot);
      } else {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                ...(res.groundingBrief ? { groundingBrief: res.groundingBrief } : {}),
                ...(res.matchedFrameworks ? { matchedFrameworks: res.matchedFrameworks } : {}),
                ...(res.referenceCases ? { referenceCases: res.referenceCases } : {}),
              }
            : prev,
        );
        void refreshSnapshot(id).catch(() => {});
      }
      setLocalKnowledge({
        frameworks: res.matchedFrameworks,
        cases: res.referenceCases,
        groundingBrief: res.groundingBrief ?? null,
      });
      const added = res.addedCount
        ?? res.groundingBrief?.items?.length
        ?? res.groundingBrief?.evidence?.length
        ?? res.groundingBrief?.sources?.length
        ?? 0;
      pushToast(added > 0 ? `已补齐 ${added} 条外部证据与经管案例参考` : '已完成全网与经管案例补数');
      return true;
    } catch {
      if (currentRef.current !== id) return false;
      // 后端尚未挂载 /ground 路由或离线时，优雅切换到本地经管基准语料库兜底，绝不崩页
      const fallback = deriveSessionKnowledge({
        idea: ideaRef.current,
        snapshot,
      });
      setLocalKnowledge({
        frameworks: fallback.frameworks,
        cases: fallback.cases,
        groundingBrief: {
          updatedAt: Date.now(),
          mode: 'benchmark_corpus',
          summary: '已从经管基准语料库匹配定量红线与真实商业正反案例（当前后端实时检索通道未挂载）。',
          items: fallback.evidence,
        },
      });
      pushToast(`已从经管基准语料库补齐 ${fallback.frameworks.length} 项框架与 ${fallback.cases.length} 条案例参考`);
      return true;
    } finally {
      setGrounding(false);
    }
  }, [grounding, snapshot, refreshSnapshot, pushToast]);

  const exportAudit = useCallback(() => {
    const id = currentRef.current;
    const verdict = thread?.items.find((item): item is VerdictItem => item.kind === 'verdict');
    if (!id || !verdict || exporting) return;
    setExporting(true);
    try {
      const idea = snapshot?.idea ?? ideaRef.current;
      const md = buildVerdictMarkdown(verdict, idea, snapshot?.seats, {
        thread,
        snapshot,
        humanOpinions,
        thinkingNote,
        localKnowledge,
      });
      const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `arkhe-verdict-${id}.md`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      pushToast(errorText(e));
    } finally {
      setExporting(false);
    }
  }, [thread, snapshot, humanOpinions, thinkingNote, localKnowledge, exporting, pushToast]);

  const seatDetail = useMemo<SeatDetailView | null>(() => {
    if (!thread || !detailUtteranceId) return null;
    const verdict = thread.items.find((item): item is VerdictItem => item.kind === 'verdict');
    const proc = thread.items.find((item): item is ProcessItem => item.kind === 'process');
    if (!proc) return null;
    // rewrite 备注归属它之前最近一条同席位行（buildThread 在 gate.reject 时把备注排在当前行之后）。
    // 不按席位过滤会把备注串给排在后面的席位；遇到目标行就 return 会漏掉这条行自己的备注。
    const rejectsByRow = new Map<string, string[][]>();
    const lastRowBySeat = new Map<SeatId, string>();
    for (const entry of proc.entries) {
      if (entry.type === 'seat') {
        lastRowBySeat.set(entry.seat, entry.id);
      } else if (entry.code === 'rewrite' && entry.seat && entry.reasons) {
        const rowId = lastRowBySeat.get(entry.seat);
        if (!rowId) continue;
        const list = rejectsByRow.get(rowId);
        if (list) list.push(entry.reasons);
        else rejectsByRow.set(rowId, [entry.reasons]);
      }
    }
    for (const entry of proc.entries) {
      if (entry.type !== 'seat' || entry.utterance?.id !== detailUtteranceId) continue;
      const seat = entry.utterance.seat;
      const tokens = verdict
        ? verdict.audit.channels.filter((c) => c.seat === seat).reduce((sum, c) => sum + (c.tokens ?? 0), 0)
        : null;
      return {
        kind: 'seat',
        utterance: entry.utterance,
        latencyMs: entry.latencyMs,
        tokens,
        degradedFrom: entry.degradedFrom,
        rejects: rejectsByRow.get(entry.id) ?? [],
      };
    }
    return null;
  }, [thread, detailUtteranceId]);

  const title = sessions.find((s) => s.id === currentId)?.idea ?? snapshot?.idea ?? copy.topbar.newTitle;
  const ownerIndex = snapshot ? snapshot.grill.blockerCodes.indexOf('owner') : -1;
  const ownerRetryReason = snapshot && ownerIndex >= 0 ? (snapshot.grill.blockers[ownerIndex] ?? null) : null;

  return {
    title,
    view: currentId ? 'session' : 'empty',
    newSessionMode,
    setNewSessionMode,
    guideStreamText,
    thinkingNote,
    setThinkingNote,
    excerptToNote,
    forkWithPremise,
    grounding,
    localKnowledge,
    groundCurrentSession,
    orcadStatus: effectiveOrcadStatus,
    refreshOrcadStatus,
    localRadar,
    refreshLocalRadar,
    privacyMode,
    togglePrivacyMode,
    applyBusinessTemplate,
    coachNotes: liveCoachNotes,
    coachPreference,
    dismissCoachNote,
    toggleCoachPreference,
    orcadLink,
    syncingOrcad,
    syncWithOrcad,
    chatReplies,
    chatStreams,
    mentioning,
    mentionInChat,
    acknowledgedNeedsYou,
    acknowledgeNeedsYou,
    sessions,
    currentId,
    seats: snapshot?.seats ?? [],
    audienceDraft: snapshot?.audience ?? null,
    answersCount: snapshot?.answers.length ?? 0,
    savingSeats,
    savingAudience,
    calibrationOverride,
    calibrationHistory,
    snapshot,
    humanOpinions,
    addHumanOpinion,
    removeHumanOpinion,
    challenges,
    challengingId,
    challengeAdvisor,
    distillGuestPersona,
    verifyGuestPersona,
    thread,
    ownerRetryReason,
    clarity: snapshot ? snapshot.grill.clarity : null,
    elapsedMs,
    composer: composerState(currentId !== null, currentId ? thread?.composer.mode : undefined, busy, newSessionMode),
    send,
    newSession,
    openSession,
    confirmStopLoss,
    saveSeats,
    configureAudience,
    startRun,
    calibrateAudience,
    restartWithSameIdea,
    resume: resumeRun,
    resuming,
    openSeat: setDetailUtteranceId,
    clearSeatDetail: () => setDetailUtteranceId(null),
    seatDetail,
    exportAudit,
    exporting,
    bindings,
    updateBinding: (seatId, patch) => setBindings((prev) => updateSeatBinding(prev, seatId, patch)),
    resetBindings: () => setBindings(resetSeatBindings()),
    toast,
    dismissToast,
  };
}
