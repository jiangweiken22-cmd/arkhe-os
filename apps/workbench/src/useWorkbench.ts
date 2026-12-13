import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ModelChannelBinding } from '@arkhe/shared-contracts';
import { audit, createSession, getSession, grill, listSessions, resume, run, streamEvents, type SessionSummary } from './api';
import { buildThread, type Deltas, type EventRecord, type ProcessItem, type SessionSnapshot, type Thread, type VerdictItem } from './thread';
import { extractStopLoss } from './stopLoss';
import type { DrawerView } from './DetailDrawer';
import { loadSeatBindings, resetSeatBindings, toServerSeatModels, updateSeatBinding, type SeatModelChoice } from './seatModels';
import { readSessionId, writeSessionId } from './sessionHash';
import { copy } from './shellCopy';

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
  sessions: readonly SessionSummary[];
  currentId: string | null;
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
  restartWithSameIdea(): void;
  resume(): void;
  resuming: boolean;
  openSeat(utteranceId: string): void;
  openAudit(): void;
  exportAudit(): void;
  exporting: boolean;
  drawer: DrawerView | null;
  closeDrawer(): void;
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

function composerState(inSession: boolean, mode: Thread['composer']['mode'] | undefined, busy: boolean): ComposerState {
  if (!inSession) return { visible: true, disabled: false, placeholder: copy.composer.newIdea, busy };
  switch (mode) {
    case undefined:
      // 快照还没到，先不让发
      return { visible: true, disabled: true, placeholder: '', busy: true };
    case 'answer':
      return { visible: true, disabled: false, placeholder: copy.composer.answering, busy };
    case 'stop_loss':
      return { visible: true, disabled: false, placeholder: copy.composer.stopLoss, busy };
    case 'owner':
      return { visible: true, disabled: false, placeholder: copy.composer.owner, busy };
    case 'running':
      return { visible: true, disabled: true, placeholder: copy.composer.running, busy: true };
    case 'suspended':
      return { visible: true, disabled: true, placeholder: copy.composer.suspended, busy: true };
    case 'blocked':
      // 本期没有“修改第 k 问回答”的接口，输入框不假装能补充（thread-spec.md §6.3）
      return { visible: true, disabled: true, placeholder: copy.composer.blocked, busy: true };
    case 'rerun':
      // 发送 = 换个前提再推一次，服务端还没有对应字段，本期不出现，见报告
      return { visible: false, disabled: true, placeholder: '', busy: true };
  }
}

export function useWorkbench(): Workbench {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [records, setRecords] = useState<EventRecord[]>([]);
  const [deltas, setDeltas] = useState<Deltas>({});
  const [busy, setBusy] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [bindings, setBindings] = useState<ModelChannelBinding[]>(() => loadSeatBindings());
  const [now, setNow] = useState(() => Date.now());

  const currentRef = useRef<string | null>(null);
  const streamRef = useRef<AbortController | null>(null);
  const lastIdRef = useRef(0);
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
            if (evId === null) return;
            lastIdRef.current = evId;
            setRecords((prev) => [...prev, { id: evId, ev }]);
            if (ev.type === 'seat.done') {
              const seat = ev.utterance.seat;
              setDeltas((prev) => {
                if (!(seat in prev)) return prev;
                const next = { ...prev };
                delete next[seat];
                return next;
              });
            } else if (ev.type === 'state') {
              if (ev.from === 'suspended') setResuming(false);
            } else if (ev.type === 'verdict') {
              notifyVerdict(ideaRef.current, copy.verdict.names[ev.order.verdict]);
              void refreshList();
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
      setCurrentId(id);
      setSnapshot(null);
      setRecords([]);
      setDeltas({});
      setDrawerKey(null);
      setResuming(false);
      writeSessionId(id);
      void (async () => {
        try {
          const snap = await getSession(id);
          if (currentRef.current === id) setSnapshot(snap);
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
    setCurrentId(null);
    setSnapshot(null);
    setRecords([]);
    setDeltas({});
    setDrawerKey(null);
    setResuming(false);
    writeSessionId(null);
  }, []);

  // 挂载：取会话列表；地址里有 #s=<id> 就直接恢复它（不带 last-event-id 重新订阅）
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await listSessions();
        if (!alive) return;
        setSessions(list);
        const id = readSessionId();
        if (id && list.some((s) => s.id === id)) openSession(id);
        else if (id) writeSessionId(null);
      } catch (e) {
        if (alive) pushToast(errorText(e));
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

  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const text = raw.trim();
      if (!text || busyRef.current) return false;
      const id = currentRef.current;
      const mode = thread?.composer.mode;
      if (id && mode !== 'answer' && mode !== 'stop_loss' && mode !== 'owner') return false;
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
    [thread, bindings, openSession, refreshList, refreshSnapshot, pushToast],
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

  /** 导出：只下载 GET /api/sessions/:id/audit 返回的 JSON。 */
  const exportAudit = useCallback(() => {
    const id = currentRef.current;
    if (!id || exporting) return;
    setExporting(true);
    void (async () => {
      try {
        const report = await audit(id);
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `arkhe-audit-${id}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      } catch (e) {
        pushToast(errorText(e));
      } finally {
        setExporting(false);
      }
    })();
  }, [exporting, pushToast]);

  const drawer = useMemo<DrawerView | null>(() => {
    if (!thread || !drawerKey) return null;
    const verdict = thread.items.find((item): item is VerdictItem => item.kind === 'verdict');
    if (drawerKey === 'audit') return verdict ? { kind: 'audit', item: verdict } : null;
    const proc = thread.items.find((item): item is ProcessItem => item.kind === 'process');
    if (!proc) return null;
    const rejects: string[][] = [];
    for (const entry of proc.entries) {
      if (entry.type === 'note' && entry.code === 'rewrite' && entry.seat && entry.reasons) rejects.push(entry.reasons);
      if (entry.type === 'seat' && entry.utterance?.id === drawerKey) {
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
          rejects,
        };
      }
    }
    return null;
  }, [thread, drawerKey]);

  const title = sessions.find((s) => s.id === currentId)?.idea ?? snapshot?.idea ?? copy.topbar.newTitle;
  const ownerIndex = snapshot ? snapshot.grill.blockerCodes.indexOf('owner') : -1;
  const ownerRetryReason = snapshot && ownerIndex >= 0 ? (snapshot.grill.blockers[ownerIndex] ?? null) : null;

  return {
    title,
    view: currentId ? 'session' : 'empty',
    sessions,
    currentId,
    thread,
    ownerRetryReason,
    clarity: snapshot ? snapshot.grill.clarity : null,
    elapsedMs,
    composer: composerState(currentId !== null, currentId ? thread?.composer.mode : undefined, busy),
    send,
    newSession,
    openSession,
    confirmStopLoss,
    restartWithSameIdea,
    resume: resumeRun,
    resuming,
    openSeat: setDrawerKey,
    openAudit: () => setDrawerKey('audit'),
    exportAudit,
    exporting,
    drawer,
    closeDrawer: () => setDrawerKey(null),
    bindings,
    updateBinding: (seatId, patch) => setBindings((prev) => updateSeatBinding(prev, seatId, patch)),
    resetBindings: () => setBindings(resetSeatBindings()),
    toast,
    dismissToast,
  };
}
