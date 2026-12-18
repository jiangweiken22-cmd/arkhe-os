import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  isGuestSeat,
  type CoreSeat,
  type DataFeedAttachment,
  type PersonaCard,
  type RoomStateSnapshot,
} from '@arkhe/shared-contracts';
import type { ErrorItem } from './thread';
import { AudienceCalibrationForm } from './AudienceCalibrationForm';
import { BlindVotePanel } from './BlindVotePanel';
import { Composer } from './Composer';
import { CloseIcon, MenuIcon, MoonIcon, PanelRightIcon, SlidersIcon, SunIcon } from './icons';
import { InvitePanel } from './InvitePanel';
import { JumpPalette } from './JumpPalette';
import { PartnerDistillPanel } from './PartnerDistillPanel';
import { RightPanel, type RightPanelTab } from './RightPanel';
import { SeatsConfigPanel, type GuestDraft } from './SeatsConfigPanel';
import { Settings } from './Settings';
import { Sidebar } from './Sidebar';
import { ThreadView } from './ThreadView';
import { copy } from './shellCopy';
import {
  deleteSessionFile,
  getRoomState,
  listSessionFiles,
  uploadSessionFile,
} from './collabApi';
import {
  appendUndecidedPremise,
  applyBaselineHoldToDraft,
  BASELINE_HOLD_STARTER,
  distillShortTitle,
  loadUndecidedPremises,
  OPEN_INQUIRY_STARTERS,
  saveUndecidedPremises,
  UndecidedPremisesContext,
} from './m19Helpers';
import type { ParsedSlashCommand } from './orcaWorkbench';
import { useTheme } from './theme';
import type { Workbench } from './useWorkbench';

const NEAR_BOTTOM = 120; // design.md §5：距底小于这么多才算“在底部附近”

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mql = matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function Toast({ text, onDismiss }: { text: string; onDismiss(): void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = setTimeout(onDismiss, 5000);
    return () => clearTimeout(timer);
  }, [onDismiss]);
  return (
    <div className="toast" role="status">
      <span className="msg-text">{text}</span>
      <button
        className="copy"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? copy.toast.copied : copy.toast.copy}
      </button>
    </div>
  );
}

export function Shell({ wb }: { wb: Workbench }) {
  const [theme, toggleTheme] = useTheme();
  const narrow = useMedia('(max-width: 1023px)');
  const drawerOverlay = useMedia('(max-width: 1179px)');
  const [sidebarOpen, setSidebarOpen] = useState(() => !matchMedia('(max-width: 1023px)').matches);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<RightPanelTab>('tools');
  const [mapSubView, setMapSubView] = useState<'mindmap' | 'canvas'>('mindmap');
  const [mapSubViewTick, setMapSubViewTick] = useState(0);
  const [distillOpenTick, setDistillOpenTick] = useState(0);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<'invite' | 'vote'>('invite');
  const [roomState, setRoomState] = useState<RoomStateSnapshot | null>(null);
  const [sessionFiles, setSessionFiles] = useState<DataFeedAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [enginePopoverOpen, setEnginePopoverOpen] = useState(false);
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [rerunFocusTick, setRerunFocusTick] = useState(0);
  const [hasNew, setHasNew] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [undecidedPremises, setUndecidedPremises] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const flipFrom = useRef<{ rect: DOMRect; at: number } | null>(null);
  const prevHasProcessRef = useRef(false);
  const prevHasAudienceRef = useRef(false);
  const prevOverlayRef = useRef(drawerOverlay);

  const isEmpty = wb.view === 'empty';
  const composerVisible = wb.composer.visible;
  const hasProcess = Boolean(wb.thread?.items.some((item) => item.kind === 'process'));
  const verdictItem = wb.thread?.items.find((item) => item.kind === 'verdict') ?? null;
  const audiencePanel = wb.thread?.audience ?? (verdictItem?.kind === 'verdict' ? verdictItem.order.audience ?? null : null);
  const hasAudience = audiencePanel !== null;
  const guestCount = wb.seats.filter((s) => isGuestSeat(s.id)).length;
  const sessionMode = wb.snapshot?.mode ?? wb.newSessionMode;
  const runtimeInfo = wb.snapshot?.runtimeInfo ?? null;
  const shortTitle = isEmpty ? copy.topbar.newTitle : distillShortTitle(wb.title, 24);
  const activeEngineLabel = runtimeInfo
    ? runtimeInfo.isOfflineReplay
      ? `离线回放模式 · ${runtimeInfo.defaultModel}`
      : `${runtimeInfo.defaultModel}${runtimeInfo.liveChannels[0] ? ` · ${runtimeInfo.liveChannels[0].id}` : ''}`
    : `${wb.bindings[0]?.primaryModel ?? 'claude-opus-5-5'}`;

  // 断点跨过 1024 时回到各自的默认（design.md §3）
  useEffect(() => {
    setSidebarOpen(!narrow);
  }, [narrow]);

  // 换会话：回到顶部、恢复“跟随底部”；首屏未开口前绝不挂载右栏，开口后只亮 1 个当前最合用的小工具
  useEffect(() => {
    stickRef.current = true;
    setHasNew(false);
    setTitleExpanded(false);
    setEnginePopoverOpen(false);
    setPanelTab('tools');
    setPanelOpen(wb.currentId !== null && !drawerOverlay);
    prevHasProcessRef.current = false;
    prevHasAudienceRef.current = false;
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [wb.currentId, drawerOverlay]);

  // 会话切换时同步该会话记录的未定前提（刷新页面或出结论后仍保留）
  useEffect(() => {
    setUndecidedPremises(wb.currentId ? loadUndecidedPremises(wb.currentId) : []);
  }, [wb.currentId]);

  // 切换会话时加载房间真人成员与已喂入本地文件（离线或无权时静默回退为空）
  useEffect(() => {
    const sid = wb.currentId;
    setCollabOpen(false);
    if (!sid) {
      setRoomState(null);
      setSessionFiles([]);
      return;
    }
    let cancelled = false;
    void getRoomState(sid)
      .then((room) => {
        if (!cancelled) setRoomState(room);
      })
      .catch(() => {
        if (!cancelled) setRoomState(null);
      });
    void listSessionFiles(sid)
      .then((res) => {
        if (!cancelled) setSessionFiles(res.files);
      })
      .catch(() => {
        if (!cancelled) setSessionFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [wb.currentId]);

  const handleUploadFile = useCallback(
    async (file: File) => {
      const sid = wb.currentId;
      if (!sid) throw new Error('请先开始一场讨论后再传文件');
      setUploadingFile(true);
      try {
        const res = await uploadSessionFile(sid, file);
        setSessionFiles(res.files);
      } finally {
        setUploadingFile(false);
      }
    },
    [wb.currentId],
  );

  const handleRemoveAttachment = useCallback(
    (fileId: string) => {
      const sid = wb.currentId;
      if (!sid) return;
      void deleteSessionFile(sid, fileId)
        .then((res) => setSessionFiles(res.files))
        .catch(() => {});
    },
    [wb.currentId],
  );

  const handleInviteTwinToSession = useCallback(
    (payload: { name: string; slug: string; personaId: string; card: PersonaCard }) => {
      const coreFocus: Partial<Record<CoreSeat, string>> = {};
      const guests: GuestDraft[] = [];
      for (const s of wb.seats) {
        if (isGuestSeat(s.id)) {
          guests.push({
            id: s.id,
            slug: s.id.slice('guest:'.length),
            name: s.name,
            focus: s.focus,
            persona: s.persona ? { ...s.persona } : { ...payload.card },
          });
        } else if (s.focus) {
          coreFocus[s.id] = s.focus;
        }
      }
      const existsIdx = guests.findIndex((g) => g.slug === payload.slug || g.name === payload.name);
      const draft: GuestDraft = {
        slug: payload.slug,
        name: payload.name,
        persona: { ...payload.card, simulatedDisclaimer: true },
      };
      if (existsIdx >= 0) guests[existsIdx] = { ...guests[existsIdx], ...draft };
      else guests.push(draft);
      void wb.saveSeats({ coreFocus, guests });
    },
    [wb],
  );

  const handleDeferPremise = useCallback(
    (premiseLabel: string, _questionText: string) => {
      const cleanLabel = premiseLabel.trim();
      const sid = wb.currentId;
      if (cleanLabel) {
        setUndecidedPremises((prev) => {
          const next = appendUndecidedPremise(prev, cleanLabel);
          if (sid) saveUndecidedPremises(sid, next);
          return next;
        });
      }
      if (!wb.composer.busy) {
        // 走跳过与未知风险语义推进，不把零压力出口按钮原文当作普通回答
        const deferMsg = cleanLabel
          ? `跳过「${cleanLabel}」：暂时不清楚，先当未知风险换个角度往下聊`
          : '跳过这一题：暂时不清楚，先当未知风险换个角度往下聊';
        void wb.send(deferMsg);
      }
    },
    [wb],
  );

  const undecidedPremisesCtx = useMemo(
    () => ({
      premises: undecidedPremises,
      deferPremise: handleDeferPremise,
    }),
    [undecidedPremises, handleDeferPremise],
  );

  // 一开跑（或打开已开跑/已完结会话）：≥ 1440px 下自动展开常驻并默认激活「席位」页签
  useEffect(() => {
    const prev = prevHasProcessRef.current;
    prevHasProcessRef.current = hasProcess;
    if (!isEmpty && !prev && hasProcess && !drawerOverlay) {
      setPanelTab(hasAudience ? 'audience' : 'seats');
      setPanelOpen(true);
    }
  }, [hasProcess, hasAudience, isEmpty, drawerOverlay]);

  // 收到 audience.panel 事件时，自动点亮右侧栏「人群」页签
  useEffect(() => {
    const prev = prevHasAudienceRef.current;
    prevHasAudienceRef.current = hasAudience;
    if (!isEmpty && !prev && hasAudience && !drawerOverlay) {
      setPanelTab('audience');
      setPanelOpen(true);
    }
  }, [hasAudience, isEmpty, drawerOverlay]);

  // 视口宽度跨过 1440px 断点时平滑同步：缩窄进入浮层时收起无详情的常驻栏
  useEffect(() => {
    const wasOverlay = prevOverlayRef.current;
    prevOverlayRef.current = drawerOverlay;
    if (!wasOverlay && drawerOverlay && !wb.seatDetail) {
      setPanelOpen(false);
    }
  }, [drawerOverlay, wb.seatDetail]);

  const handleOpenSeat = useCallback(
    (utteranceId: string) => {
      wb.openSeat(utteranceId);
      setPanelOpen(true);
    },
    [wb],
  );

  const handleOpenAudit = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('audit');
    setPanelOpen(true);
  }, [wb]);

  const handleOpenMap = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('map');
    setMapSubView('mindmap');
    setMapSubViewTick((n) => n + 1);
    setPanelOpen(true);
  }, [wb]);

  const handleOpenCanvas = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('map');
    setMapSubView('canvas');
    setMapSubViewTick((n) => n + 1);
    setPanelOpen(true);
  }, [wb]);

  const handleOpenLedger = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('ledger');
    setPanelOpen(true);
  }, [wb]);

  const handleOpenSeatsDrawer = useCallback(
    (openDistill = false) => {
      wb.clearSeatDetail();
      setPanelTab('seats');
      if (openDistill) setDistillOpenTick((n) => n + 1);
      setPanelOpen(true);
    },
    [wb],
  );

  const handleClosePanel = useCallback(() => {
    wb.clearSeatDetail();
    setPanelOpen(false);
  }, [wb]);

  const handleTogglePanel = useCallback(() => {
    if (isEmpty) return;
    setPanelOpen((open) => {
      if (open) wb.clearSeatDetail();
      return !open;
    });
  }, [isEmpty, wb]);

  // 只有本来就在底部时才跟随（design.md §5）。内容变高包括新消息和流式文字。
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      const el = scrollRef.current;
      if (el && stickRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // 不在底部时来了新内容：出现“↓ 有新进展”
  const progressKey = progressSignature(wb.thread?.items);
  useEffect(() => {
    if (!stickRef.current) setHasNew(true);
  }, [progressKey]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
    stickRef.current = atBottom;
    if (atBottom) setHasNew(false);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    stickRef.current = true;
    setHasNew(false);
  };

  // 空状态 → 会话：同一个 Composer 节点从居中落到底部（design.md §4.9）
  useLayoutEffect(() => {
    const from = flipFrom.current;
    flipFrom.current = null;
    const node = wrapRef.current;
    if (!from || !node || performance.now() - from.at > 2000) return;
    const to = node.getBoundingClientRect();
    const dx = from.rect.left - to.left;
    const dy = from.rect.top - to.top;
    if (!dx && !dy) return;
    node.style.transition = 'none';
    node.style.transform = `translate(${dx}px, ${dy}px)`;
    void node.offsetWidth;
    node.style.transition = 'transform var(--dur-3) var(--ease-out)';
    node.style.transform = '';
  }, [wb.view]);

  const handleRerun = useCallback(() => {
    setDraft(copy.composer.rerunPrefill);
    setRerunFocusTick((n) => n + 1);
  }, []);

  /** 从九宫格盲区或跨格冲突告警一键聚焦底部常驻输入框，带入引导提示词 */
  const handleSupplementToComposer = useCallback(
    (promptText: string) => {
      setDraft(promptText);
      setRerunFocusTick((n) => n + 1);
      if (drawerOverlay) setPanelOpen(false);
    },
    [drawerOverlay],
  );

  /** 点击专家气泡的「@追问TA」或侧栏专家芯片：在输入框填入 @专家名 并自动聚焦 */
  const handleMentionSeat = useCallback(
    (seatDisplayName: string) => {
      const prefix = `@${seatDisplayName} `;
      setDraft((prev) => {
        const clean = prev.trim();
        if (!clean) return prefix;
        if (clean.startsWith(prefix.trim())) return prev;
        return `${prefix}${clean}`;
      });
      setRerunFocusTick((n) => n + 1);
      if (narrow) setSidebarOpen(false);
    },
    [narrow],
  );

  /** 执行底部输入框的 `/` 斜杠快捷指令 */
  const handleSlashCommand = useCallback(
    (cmd: ParsedSlashCommand) => {
      switch (cmd.id) {
        case 'start':
          wb.startRun(true);
          break;
        case 'ground':
          void wb.groundCurrentSession(cmd.arg || undefined);
          break;
        case 'fork':
          if (cmd.arg) {
            void wb.forkWithPremise({ kind: 'assumption', text: cmd.arg });
          } else {
            setDraft('/fork ');
            setRerunFocusTick((n) => n + 1);
          }
          break;
        case 'canvas':
          handleOpenCanvas();
          break;
        case 'ledger':
          handleOpenLedger();
          break;
        case 'invite':
          handleOpenSeatsDrawer(true);
          break;
        case 'orcad':
          void wb.syncWithOrcad('sync_gate');
          break;
        case 'export':
          wb.exportAudit();
          break;
      }
    },
    [wb, handleOpenCanvas, handleOpenLedger, handleOpenSeatsDrawer],
  );

  useLayoutEffect(() => {
    if (!rerunFocusTick) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [rerunFocusTick]);

  const handleSend = () => {
    const text = draft.trim();
    if (!text) return;
    const node = wrapRef.current;
    if (isEmpty && node) flipFrom.current = { rect: node.getBoundingClientRect(), at: performance.now() };
    void wb.send(text).then((sent) => {
      if (sent) setDraft('');
    });
  };

  useEffect(() => {
    if (isEmpty) inputRef.current?.focus();
  }, [isEmpty, wb.currentId]);

  const wbRef = useRef(wb);
  wbRef.current = wb;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const current = wbRef.current;
      if (e.key === 'Escape') {
        if (jumpOpen) setJumpOpen(false);
        else if (collabOpen) setCollabOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (enginePopoverOpen) setEnginePopoverOpen(false);
        else if (current.seatDetail) {
          current.clearSeatDetail();
          if (drawerOverlay) setPanelOpen(false);
        } else if (drawerOverlay && panelOpen) setPanelOpen(false);
        else if (narrow && sidebarOpen) setSidebarOpen(false);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setJumpOpen((open) => !open);
      } else if (e.key === '\\') {
        e.preventDefault();
        setSidebarOpen((open) => !open);
      } else if (e.key === '.') {
        if (current.view !== 'empty') {
          e.preventDefault();
          setPanelOpen((open) => {
            if (open) current.clearSeatDetail();
            return !open;
          });
        }
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [jumpOpen, collabOpen, settingsOpen, enginePopoverOpen, narrow, sidebarOpen, drawerOverlay, panelOpen]);

  const dismissError = useCallback((id: string) => {
    setDismissed((prev) => new Set(prev).add(id));
  }, []);
  const errorToasts = (wb.thread?.items.filter((item): item is ErrorItem => item.kind === 'error') ?? []).filter(
    (item) => !dismissed.has(item.id),
  );

  const effectivePanelOpen = !isEmpty && panelOpen;
  const scrimOpen = (effectivePanelOpen && drawerOverlay) || (narrow && sidebarOpen);

  return (
    <div className="app" data-sidebar={sidebarOpen ? 'open' : 'closed'}>
      <Sidebar
        sessions={wb.sessions}
        currentId={wb.currentId}
        currentSnapshot={wb.snapshot}
        seats={wb.seats}
        bindings={wb.bindings}
        orcadStatus={wb.orcadStatus}
        localRadar={wb.localRadar}
        privacyMode={wb.privacyMode}
        onTogglePrivacyMode={(mode) => void wb.togglePrivacyMode(mode)}
        grounding={wb.grounding}
        mentioning={wb.mentioning}
        acknowledgedNeedsYou={wb.acknowledgedNeedsYou}
        timerMs={wb.elapsedMs}
        overlay={narrow && sidebarOpen}
        onOpen={(id) => {
          wb.openSession(id);
          if (narrow) setSidebarOpen(false);
        }}
        onNew={() => {
          wb.newSession();
          if (narrow) setSidebarOpen(false);
        }}
        onOpenJump={() => setJumpOpen(true)}
        onMentionSeat={handleMentionSeat}
        onInspectOrcad={() => {
          void wb.refreshOrcadStatus();
          setEnginePopoverOpen(true);
          if (narrow) setSidebarOpen(false);
        }}
      />

      <main className="main" data-empty={isEmpty} data-composer={composerVisible ? 'on' : 'off'}>
        <div className="topbar">
          <button
            className="icon-btn menu-btn"
            aria-label={sidebarOpen ? copy.topbar.menuClose : copy.topbar.menu}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <MenuIcon />
          </button>
          <div className="topbar-title-wrap">
            {isEmpty ? (
              <span className="title">{shortTitle}</span>
            ) : (
              <button
                type="button"
                className="title title-btn"
                title={wb.title}
                aria-expanded={titleExpanded}
                onClick={() => setTitleExpanded((v) => !v)}
              >
                {shortTitle}
              </button>
            )}
            {!isEmpty && wb.snapshot?.premise && (
              <span className="topbar-fork-pill" title={wb.snapshot.premise.text}>
                ↳ 假设：{distillShortTitle(wb.snapshot.premise.text, 14)}
              </span>
            )}
            {!isEmpty && (
              <span className={`topbar-mode-pill ${sessionMode}`}>
                {sessionMode === 'open_inquiry' ? '开放式专家思考' : '立项深度评估'}
              </span>
            )}
            {titleExpanded && !isEmpty && (
              <div className="topbar-full-popover" role="region" aria-label="完整原话">
                <div className="meta">完整原始议题</div>
                <p>{wb.title}</p>
              </div>
            )}
          </div>

          {/* 实时 AI 引擎透明徽章（点击展开通道健康与模型绑定浮层） */}
          <div className="engine-wrap">
            <button
              type="button"
              className={`engine-badge${runtimeInfo?.isOfflineReplay ? ' replay' : ' live'}`}
              aria-expanded={enginePopoverOpen}
              onClick={() => setEnginePopoverOpen((v) => !v)}
            >
              <span className={`engine-dot${runtimeInfo?.isOfflineReplay ? ' replay' : ' live'}`} />
              <span className="engine-txt">{activeEngineLabel}</span>
            </button>
            {enginePopoverOpen && (
              <div className="engine-popover" role="region" aria-label="AI 引擎通道状态">
                <div className="engine-pop-head">
                  <b>后台 AI 引擎与通道</b>
                  <span className="meta">
                    {runtimeInfo?.isOfflineReplay ? '离线回放（Cassette）' : '本地实时通道'}
                  </span>
                </div>
                {runtimeInfo && runtimeInfo.liveChannels.length > 0 ? (
                  <div className="engine-ch-list">
                    {runtimeInfo.liveChannels.map((ch) => (
                      <div className="engine-ch-row" key={ch.id}>
                        <span className={`engine-dot ${ch.isReplay ? 'replay' : ch.state === 'closed' ? 'live' : 'down'}`} />
                        <span className="engine-ch-name">{ch.model}</span>
                        <span className="meta">{ch.isReplay ? '离线回放' : ch.id}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="meta">默认主模型：{wb.bindings[0]?.primaryModel ?? 'claude-opus-5-5'}</div>
                )}
                <div className="engine-orcad-sec">
                  <div className="engine-pop-head">
                    <span>本机 AI 帮手</span>
                    <span className="meta">
                      {wb.orcadStatus.state === 'ready'
                        ? `已接入 ${Math.max(1, wb.localRadar?.agents.length ?? wb.orcadStatus.agents.length)} 个`
                        : wb.orcadStatus.state === 'replay'
                          ? '离线回看'
                          : '纯本机模式'}
                    </span>
                  </div>
                  {!isEmpty && (
                    <button
                      type="button"
                      className="rp-link-btn"
                      disabled={wb.syncingOrcad}
                      onClick={() => void wb.syncWithOrcad('sync_gate')}
                    >
                      {wb.orcadLink
                        ? `已挂到待办清单（${wb.orcadLink.gateStatus === 'pending' ? '等你拍板' : wb.orcadLink.gateStatus === 'resolved' ? '已结案' : '已记下'}）· 再挂一次`
                        : '把这件事挂进我的待办清单 →'}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="rp-link-btn"
                  onClick={() => {
                    setEnginePopoverOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  换顾问背后用哪个 AI →
                </button>
              </div>
            )}
          </div>

          {!isEmpty && wb.currentId && (
            <button
              type="button"
              className={`btn ghost rp-topbar-collab${collabOpen ? ' active' : ''}`}
              data-collab-trigger="true"
              onClick={() => {
                setCollabTab('invite');
                setCollabOpen(true);
              }}
            >
              邀请真人一起聊{roomState && roomState.participants.length > 1 ? ` · ${roomState.participants.length}人` : ''}
            </button>
          )}
          {!isEmpty && !hasProcess && (
            <button
              type="button"
              className={`btn ghost rp-topbar-seats${effectivePanelOpen && panelTab === 'seats' ? ' active' : ''}`}
              onClick={() => {
                wb.clearSeatDetail();
                setPanelTab('seats');
                setPanelOpen(true);
              }}
            >
              班子与列席{guestCount > 0 ? ` · +${guestCount}` : ''}
            </button>
          )}
          <button className="icon-btn" aria-label={theme === 'dark' ? copy.topbar.toLight : copy.topbar.toDark} onClick={toggleTheme}>
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
          <button className="icon-btn" aria-label={copy.topbar.settings} onClick={() => setSettingsOpen(true)}>
            <SlidersIcon />
          </button>
          {!isEmpty && (
            <button
              className={`icon-btn rp-toggle-btn${effectivePanelOpen ? ' active' : ''}`}
              aria-label={effectivePanelOpen ? '收起右侧栏（⌘.）' : '展开右侧栏（⌘.）'}
              aria-pressed={effectivePanelOpen}
              title="右侧上下文栏（⌘.）"
              onClick={handleTogglePanel}
            >
              <PanelRightIcon />
            </button>
          )}
        </div>

        <div className="scroll" ref={scrollRef} hidden={isEmpty} onScroll={onScroll}>
          <div className="col" ref={contentRef}>
            {!isEmpty && wb.thread && (
              <UndecidedPremisesContext.Provider value={undecidedPremisesCtx}>
                <ThreadView
                  thread={wb.thread}
                  mode={sessionMode}
                  snapshot={wb.snapshot}
                  runtimeInfo={runtimeInfo}
                  guideStreamText={wb.guideStreamText}
                  busy={wb.composer.busy}
                  grounding={wb.grounding}
                  localKnowledge={wb.localKnowledge}
                  onGround={() => void wb.groundCurrentSession()}
                  seats={wb.seats}
                  answersCount={wb.answersCount}
                  audienceDraft={wb.audienceDraft}
                  savingSeats={wb.savingSeats}
                  savingAudience={wb.savingAudience}
                  onSaveSeats={wb.saveSeats}
                  onOpenSeatsDrawer={handleOpenSeatsDrawer}
                  onConfigureAudience={wb.configureAudience}
                  onStartRun={wb.startRun}
                  onQuickGuideReply={(text) => void wb.send(text)}
                  onFork={(premise) => void wb.forkWithPremise(premise)}
                  onExcerpt={wb.excerptToNote}
                  ownerRetryReason={wb.ownerRetryReason}
                  clarity={wb.clarity}
                  elapsedMs={wb.elapsedMs}
                  selectedUtteranceId={wb.seatDetail?.utterance.id ?? null}
                  resuming={wb.resuming}
                  exporting={wb.exporting}
                  challenges={wb.challenges}
                  challengingId={wb.challengingId}
                  onChallenge={wb.challengeAdvisor}
                  chatReplies={wb.chatReplies}
                  chatStreams={wb.chatStreams}
                  onMentionSeat={handleMentionSeat}
                  orcadLink={wb.orcadLink}
                  syncingOrcad={wb.syncingOrcad}
                  onSyncOrcad={() => void wb.syncWithOrcad('sync_gate')}
                  coachNotes={wb.coachNotes}
                  onDismissCoach={() => void wb.dismissCoachNote()}
                  onConfirmStopLoss={wb.confirmStopLoss}
                  onQuickOwner={() => void wb.send(copy.thread.ownerMe).then((sent) => sent && setDraft(''))}
                  onRestart={wb.restartWithSameIdea}
                  onResume={wb.resume}
                  onOpenSeat={handleOpenSeat}
                  onOpenMap={handleOpenMap}
                  onOpenLedger={handleOpenLedger}
                  onOpenAudit={handleOpenAudit}
                  onRerun={handleRerun}
                  onExport={wb.exportAudit}
                />
              </UndecidedPremisesContext.Provider>
            )}
          </div>
        </div>

        {isEmpty && <div className="empty-spacer" />}
        {isEmpty && (
          <div className="empty-mode-switch" role="tablist" aria-label="思考模式选择">
            <button
              type="button"
              role="tab"
              data-mode="open_inquiry"
              aria-selected={wb.newSessionMode === 'open_inquiry'}
              className={`mode-seg-btn${wb.newSessionMode === 'open_inquiry' ? ' on' : ''}`}
              onClick={() => wb.setNewSessionMode('open_inquiry')}
            >
              开放式专家思考
            </button>
            <button
              type="button"
              role="tab"
              data-mode="business_pitch"
              aria-selected={wb.newSessionMode === 'business_pitch'}
              className={`mode-seg-btn${wb.newSessionMode === 'business_pitch' ? ' on' : ''}`}
              onClick={() => wb.setNewSessionMode('business_pitch')}
            >
              立项深度评估
            </button>
          </div>
        )}
        {isEmpty && <h1 className="empty-title">{copy.empty.title}</h1>}
        {isEmpty && (
          <p className="empty-subtitle">
            {wb.newSessionMode === 'open_inquiry'
              ? '先给初步看法与 2 个盲点，动态挑对口专家上桌，不套固定卖货问卷，随时一键开辩'
              : copy.empty.subtitle}
          </p>
        )}
        {composerVisible && (
          <div className="composer-wrap" ref={wrapRef}>
            <div className="inner">
              <Composer
                value={draft}
                onChange={setDraft}
                onSend={handleSend}
                placeholder={wb.composer.placeholder}
                disabled={wb.composer.disabled}
                busy={wb.composer.busy}
                inputRef={inputRef}
                inSession={!isEmpty}
                seats={wb.seats}
                bindings={wb.bindings}
                onSlashCommand={handleSlashCommand}
                participants={roomState?.participants}
                attachments={sessionFiles}
                onUploadFile={wb.currentId ? handleUploadFile : undefined}
                onRemoveAttachment={wb.currentId ? handleRemoveAttachment : undefined}
                uploadingFile={uploadingFile}
              />
            </div>
          </div>
        )}
        {isEmpty && wb.newSessionMode === 'open_inquiry' && (
          <div className="starter-stage">
            <div className="starter-grid starter-grid-5" aria-label="白话切入方式">
              {OPEN_INQUIRY_STARTERS.map((card) => (
                <button
                  type="button"
                  className="starter-card"
                  key={card.id}
                  onClick={() => {
                    setDraft(card.prompt);
                    inputRef.current?.focus();
                  }}
                >
                  <span className="starter-tag">{card.tag}</span>
                  <b className="starter-title">{card.title}</b>
                  <span className="starter-desc">{card.desc}</span>
                </button>
              ))}
            </div>

            <div className="baseline-hold-bar" role="region" aria-label="默认对照基准">
              <button
                type="button"
                className={`baseline-hold-pill${draft.includes(BASELINE_HOLD_STARTER.title) ? ' on' : ''}`}
                data-baseline-hold="true"
                onClick={() => {
                  setDraft((prev) => applyBaselineHoldToDraft(prev));
                  inputRef.current?.focus();
                }}
              >
                <span className="baseline-hold-badge">{BASELINE_HOLD_STARTER.badge}</span>
                <span className="baseline-hold-main">
                  <b className="baseline-hold-title">{BASELINE_HOLD_STARTER.title}</b>
                  <span className="baseline-hold-desc">{BASELINE_HOLD_STARTER.desc}</span>
                </span>
                <span className="baseline-hold-action">
                  {draft.includes(BASELINE_HOLD_STARTER.title) ? '已加入对照' : '拿它当对照'}
                </span>
              </button>
            </div>
          </div>
        )}
        {isEmpty && wb.newSessionMode === 'business_pitch' && (
          <div className="examples">
            {copy.empty.examples.map((example) => (
              <button
                className="ex"
                key={example}
                onClick={() => {
                  setDraft(example);
                  inputRef.current?.focus();
                }}
              >
                {example}
              </button>
            ))}
          </div>
        )}
        {isEmpty && <div className="empty-spacer" />}
        {!isEmpty && hasNew && (
          <button className="new-pill" onClick={scrollToBottom}>
            {copy.composer.newProgress}
          </button>
        )}
      </main>

      {!isEmpty && (
      <RightPanel
        open={effectivePanelOpen}
        overlay={drawerOverlay}
        activeTab={panelTab}
        onTabChange={setPanelTab}
        mapSubView={mapSubView}
        mapSubViewTick={mapSubViewTick}
        onClose={handleClosePanel}
        detail={wb.seatDetail}
        onBackFromDetail={wb.clearSeatDetail}
        onOpenSeat={handleOpenSeat}
        onExport={wb.exportAudit}
        exporting={wb.exporting}
        seats={wb.seats}
        bindings={wb.bindings}
        thread={wb.thread}
        snapshot={wb.snapshot}
        idea={wb.title}
        thinkingNote={wb.thinkingNote}
        onThinkingNoteChange={wb.setThinkingNote}
        onExcerpt={wb.excerptToNote}
        onFork={(premise) => void wb.forkWithPremise(premise)}
        onSupplement={handleSupplementToComposer}
        localKnowledge={wb.localKnowledge}
        humanOpinions={wb.humanOpinions}
        onAddHumanOpinion={wb.addHumanOpinion}
        onRemoveHumanOpinion={wb.removeHumanOpinion}
        challenges={wb.challenges}
        challengingId={wb.challengingId}
        onChallenge={wb.challengeAdvisor}
        audienceDraft={wb.audienceDraft}
        calibrationOverride={wb.calibrationOverride}
        calibrationHistory={wb.calibrationHistory}
        onApplyBusinessTemplate={wb.applyBusinessTemplate}
        savingSeats={wb.savingSeats}
        seatsConfigSlot={
          !hasProcess && wb.thread ? (
            <SeatsConfigPanel
              seats={wb.seats}
              saving={wb.savingSeats}
              initialDistillOpen={distillOpenTick > 0}
              onSave={wb.saveSeats}
              onDistillPersona={wb.distillGuestPersona}
              onVerifyPersona={wb.verifyGuestPersona}
            />
          ) : undefined
        }
        partnerDistillSlot={
          <PartnerDistillPanel
            sessionId={wb.currentId}
            onInviteTwinToSession={handleInviteTwinToSession}
            onExcerptSummary={wb.excerptToNote}
          />
        }
        audienceFooterSlot={
          audiencePanel ? (
            <AudienceCalibrationForm panel={audiencePanel} onCalibrate={wb.calibrateAudience} />
          ) : undefined
        }
      />
      )}
      {scrimOpen && (
        <div
          className="scrim"
          onClick={() => {
            if (effectivePanelOpen && drawerOverlay) handleClosePanel();
            else setSidebarOpen(false);
          }}
        />
      )}
      {collabOpen && wb.currentId && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="邀请真人一起聊"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCollabOpen(false);
          }}
        >
          <div className="dialog m33-collab-dialog">
            <div className="dialog-head">
              <div className="m33-collab-tabs" role="tablist" aria-label="真人一起聊功能切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={collabTab === 'invite'}
                  className={`mode-seg-btn${collabTab === 'invite' ? ' on' : ''}`}
                  onClick={() => setCollabTab('invite')}
                >
                  拉真人入房
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={collabTab === 'vote'}
                  className={`mode-seg-btn${collabTab === 'vote' ? ' on' : ''}`}
                  onClick={() => setCollabTab('vote')}
                >
                  开聊前 30 秒盲投
                </button>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭窗口"
                onClick={() => setCollabOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>
            {collabTab === 'invite' ? (
              <InvitePanel
                sessionId={wb.currentId}
                initialRoom={roomState}
                onRoomChanged={setRoomState}
                onMentionHuman={(name) => {
                  setCollabOpen(false);
                  handleMentionSeat(name);
                }}
              />
            ) : (
              <BlindVotePanel
                sessionId={wb.currentId}
                isHost={(roomState?.viewerRole ?? 'host') === 'host'}
                defaultQuestion={wb.title}
                onDiscussDivergence={(prompt) => {
                  setCollabOpen(false);
                  handleSupplementToComposer(prompt);
                }}
              />
            )}
          </div>
        </div>
      )}
      {settingsOpen && (
        <Settings
          bindings={wb.bindings}
          localRadar={wb.localRadar}
          privacyMode={wb.privacyMode}
          coachPreference={wb.coachPreference}
          onChange={wb.updateBinding}
          onReset={wb.resetBindings}
          onRefreshRadar={() => void wb.refreshLocalRadar()}
          onTogglePrivacyMode={(mode) => void wb.togglePrivacyMode(mode)}
          onToggleCoachPreference={(enabled) => void wb.toggleCoachPreference(enabled)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      <JumpPalette
        open={jumpOpen}
        inSession={!isEmpty}
        hasVerdict={verdictItem !== null}
        hasCashflow={verdictItem?.kind === 'verdict' && verdictItem.order.cashflow != null}
        sessions={wb.sessions}
        currentId={wb.currentId}
        currentSnapshot={wb.snapshot}
        acknowledgedNeedsYou={wb.acknowledgedNeedsYou}
        seats={wb.seats}
        bindings={wb.bindings}
        onClose={() => setJumpOpen(false)}
        onNewOpenInquiry={() => {
          wb.setNewSessionMode('open_inquiry');
          wb.newSession();
        }}
        onNewBusinessPitch={() => {
          wb.setNewSessionMode('business_pitch');
          wb.newSession();
        }}
        onOpenSession={(id) => {
          wb.openSession(id);
          if (narrow) setSidebarOpen(false);
        }}
        onMentionSeat={handleMentionSeat}
        onGround={() => void wb.groundCurrentSession()}
        onOpenCanvas={handleOpenCanvas}
        onOpenLedger={handleOpenLedger}
        onSyncOrcad={() => void wb.syncWithOrcad('sync_gate')}
        onExport={wb.exportAudit}
      />
      {(wb.toast || errorToasts.length > 0) && (
        <div className="toasts">
          {wb.toast && <Toast key={`t:${wb.toast.id}`} text={wb.toast.text} onDismiss={wb.dismissToast} />}
          {errorToasts.map((item) => (
            <Toast key={item.id} text={item.message} onDismiss={() => dismissError(item.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** 条目集合或流式文字变了就变；只展开过程卡不会变。 */
function progressSignature(items: ThreadItems | undefined): string {
  if (!items) return '';
  return items
    .map((item) => {
      if (item.kind !== 'process') return item.id;
      return `${item.id}:${item.status}:${item.entries
        .map((entry) => (entry.type === 'seat' ? `${entry.id}:${entry.status}:${entry.preview?.length ?? 0}` : entry.id))
        .join(',')}`;
    })
    .join('|');
}

type ThreadItems = NonNullable<Workbench['thread']>['items'];
