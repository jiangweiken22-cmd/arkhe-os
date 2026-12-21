import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  isGuestSeat,
  type CoreSeat,
  type PersonaCard,
} from '@arkhe/shared-contracts';
import type { ErrorItem } from './thread';
import { AudienceCalibrationForm } from './AudienceCalibrationForm';
import { BlindVotePanel, isAsyncManualVote } from './BlindVotePanel';
import { CollabWhiteboardPanel } from './CollabWhiteboardPanel';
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
import { VoiceMeetingBar } from './VoiceMeetingBar';
import { getCopy } from './shellCopy';
import {
  appendUndecidedPremise,
  applyBaselineHoldToDraft,
  distillShortTitle,
  getBaselineHoldStarter,
  getOpenInquiryStarters,
  loadUndecidedPremises,
  saveUndecidedPremises,
  UndecidedPremisesContext,
} from './m19Helpers';
import type { ParsedSlashCommand } from './orcaWorkbench';
import { useTheme } from './theme';
import type { Workbench } from './useWorkbench';
import { useAppPrefs } from './i18n';

const NEAR_BOTTOM = 120;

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
  const { locale } = useAppPrefs();
  const c = getCopy(locale);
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
        {copied ? c.toast.copied : c.toast.copy}
      </button>
    </div>
  );
}

export function Shell({ wb }: { wb: Workbench }) {
  const { locale, toggleLocale, edition, setEdition, t } = useAppPrefs();
  const c = getCopy(locale);

  const [theme, toggleTheme] = useTheme();
  const narrow = useMedia('(max-width: 1023px)');
  const drawerOverlay = useMedia('(max-width: 1179px)');
  const [sidebarOpen, setSidebarOpen] = useState(() => !matchMedia('(max-width: 1023px)').matches);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<RightPanelTab>('tools');
  const [mapSubView, setMapSubView] = useState<'mindmap' | 'canvas' | 'compare'>('mindmap');
  const [mapSubViewTick, setMapSubViewTick] = useState(0);
  const [partnerOpenTick, setPartnerOpenTick] = useState(0);
  const [partnerInitialTab, setPartnerInitialTab] = useState<'chat' | 'survey' | 'rehearse'>('chat');
  const [partnerTabTick, setPartnerTabTick] = useState(0);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<'invite' | 'vote'>('invite');
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [whiteboardWide, setWhiteboardWide] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [enginePopoverOpen, setEnginePopoverOpen] = useState(false);
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [rerunFocusTick, setRerunFocusTick] = useState(0);
  const [hasNew, setHasNew] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [undecidedPremises, setUndecidedPremises] = useState<string[]>([]);
  const [nowSec, setNowSec] = useState(() => Date.now());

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
  const shortTitle = isEmpty ? c.topbar.newTitle : distillShortTitle(wb.title, 24);
  const liveVote = wb.liveBlindVote;
  const liveVoteOpen = Boolean(!isEmpty && liveVote && liveVote.status === 'open');

  // Tick 1s timer only while a timed blind vote is open
  const liveVoteAsync = isAsyncManualVote(liveVote);
  useEffect(() => {
    if (!liveVoteOpen || !liveVote?.endsAt || liveVoteAsync) return;
    const id = setInterval(() => setNowSec(Date.now()), 1000);
    return () => clearInterval(id);
  }, [liveVoteOpen, liveVote?.endsAt, liveVoteAsync]);

  const liveVoteRemainSec =
    liveVoteOpen && liveVote?.endsAt && !liveVoteAsync
      ? Math.max(0, Math.ceil((liveVote.endsAt - nowSec) / 1000))
      : null;

  const starters = useMemo(() => getOpenInquiryStarters(locale, edition), [locale, edition]);
  const baselineHold = useMemo(() => getBaselineHoldStarter(locale), [locale]);

  useEffect(() => {
    setSidebarOpen(!narrow);
  }, [narrow]);

  useEffect(() => {
    stickRef.current = true;
    setHasNew(false);
    setTitleExpanded(false);
    setEnginePopoverOpen(false);
    setMoreMenuOpen(false);
    setCollabOpen(false);
    setWhiteboardOpen(false);
    setWhiteboardWide(false);
    setPanelTab('tools');
    setPanelOpen(wb.currentId !== null && !drawerOverlay);
    prevHasProcessRef.current = false;
    prevHasAudienceRef.current = false;
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [wb.currentId, drawerOverlay]);

  useEffect(() => {
    setUndecidedPremises(wb.currentId ? loadUndecidedPremises(wb.currentId) : []);
  }, [wb.currentId]);

  const handleInviteTwinToSession = useCallback(
    (payload: { name: string; slug: string; personaId: string; card: PersonaCard }) => {
      if (hasProcess) return;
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
      const draftGuest: GuestDraft = {
        slug: payload.slug,
        name: payload.name,
        persona: { ...payload.card, simulatedDisclaimer: true },
      };
      if (existsIdx >= 0) guests[existsIdx] = { ...guests[existsIdx], ...draftGuest };
      else guests.push(draftGuest);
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
        const deferMsg = cleanLabel
          ? t(
              `跳过「${cleanLabel}」：暂时不清楚，先当未知风险换个角度往下聊`,
              `Skip "${cleanLabel}": not sure yet, keep it as an open risk and move on`,
            )
          : t(
              '跳过这一题：暂时不清楚，先当未知风险换个角度往下聊',
              'Skip this question: not sure yet, keep it as an open risk and move on',
            );
        void wb.send(deferMsg);
      }
    },
    [wb, t],
  );

  const undecidedPremisesCtx = useMemo(
    () => ({
      premises: undecidedPremises,
      deferPremise: handleDeferPremise,
    }),
    [undecidedPremises, handleDeferPremise],
  );

  useEffect(() => {
    const prev = prevHasProcessRef.current;
    prevHasProcessRef.current = hasProcess;
    if (!isEmpty && !prev && hasProcess && !drawerOverlay) {
      setPanelTab(hasAudience ? 'audience' : 'seats');
      setPanelOpen(true);
    }
  }, [hasProcess, hasAudience, isEmpty, drawerOverlay]);

  useEffect(() => {
    const prev = prevHasAudienceRef.current;
    prevHasAudienceRef.current = hasAudience;
    if (!isEmpty && !prev && hasAudience && !drawerOverlay) {
      setPanelTab('audience');
      setPanelOpen(true);
    }
  }, [hasAudience, isEmpty, drawerOverlay]);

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

  const handleOpenCompare = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('map');
    setMapSubView('compare');
    setMapSubViewTick((n) => n + 1);
    setPanelOpen(true);
    if (narrow) setSidebarOpen(false);
  }, [wb, narrow]);

  const handleOpenLedger = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('ledger');
    setPanelOpen(true);
  }, [wb]);

  const handleOpenSeatsDrawer = useCallback(
    (openDistill = false) => {
      wb.clearSeatDetail();
      setPanelTab('seats');
      if (openDistill) {
        setPartnerInitialTab('chat');
        setPartnerOpenTick((n) => n + 1);
        setPartnerTabTick((n) => n + 1);
      }
      setPanelOpen(true);
    },
    [wb],
  );

  const handleOpenNegotiationPractice = useCallback(() => {
    wb.clearSeatDetail();
    setPanelTab('seats');
    setPartnerInitialTab('rehearse');
    setPartnerOpenTick((n) => n + 1);
    setPartnerTabTick((n) => n + 1);
    setPanelOpen(true);
  }, [wb]);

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
    setDraft(c.composer.rerunPrefill);
    setRerunFocusTick((n) => n + 1);
  }, [c.composer.rerunPrefill]);

  const handleSupplementToComposer = useCallback(
    (promptText: string) => {
      setDraft(promptText);
      setRerunFocusTick((n) => n + 1);
      if (drawerOverlay) setPanelOpen(false);
    },
    [drawerOverlay],
  );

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
        case 'todo':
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
        else if (whiteboardOpen) setWhiteboardOpen(false);
        else if (collabOpen) setCollabOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (moreMenuOpen) setMoreMenuOpen(false);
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
  }, [jumpOpen, whiteboardOpen, collabOpen, settingsOpen, moreMenuOpen, enginePopoverOpen, narrow, sidebarOpen, drawerOverlay, panelOpen]);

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
        isGuest={wb.isGuestViewer}
        onOpen={(id) => {
          wb.openSession(id);
          if (narrow) setSidebarOpen(false);
        }}
        onNew={() => {
          wb.newSession();
          if (narrow) setSidebarOpen(false);
        }}
        onOpenCompare={handleOpenCompare}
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
            aria-label={sidebarOpen ? c.topbar.menuClose : c.topbar.menu}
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
                {t(`↳ 假设：${distillShortTitle(wb.snapshot.premise.text, 14)}`, `↳ If: ${distillShortTitle(wb.snapshot.premise.text, 14)}`)}
              </span>
            )}
            {!isEmpty && (
              <span className={`topbar-mode-pill ${sessionMode}`}>
                {edition === 'spark'
                  ? t('少年思考', 'Youth Spark')
                  : sessionMode === 'open_inquiry'
                    ? t('开放讨论', 'Open talk')
                    : t('深度评估', 'Deep check')}
              </span>
            )}
            {titleExpanded && !isEmpty && (
              <div className="topbar-full-popover" role="region" aria-label={t('完整原话', 'Full topic')}>
                <div className="meta">{t('完整原始议题', 'Full original topic')}</div>
                <p>{wb.title}</p>
              </div>
            )}
          </div>

          {/* Primary topbar controls: strictly <= 3 visible controls on session screen */}
          {!isEmpty && wb.currentId ? (
            <div className="topbar-actions">
              <button
                type="button"
                className={`btn ghost rp-topbar-collab${collabOpen ? ' active' : ''}`}
                data-collab-trigger="true"
                onClick={() => {
                  setCollabTab('invite');
                  setCollabOpen(true);
                }}
              >
                {t('邀请一起聊', 'Invite')}
                {wb.roomState && wb.roomState.participants.length > 1 ? ` · ${wb.roomState.participants.length}` : ''}
              </button>

              <button
                type="button"
                className="lang-pill"
                aria-label={t('切换中英文界面', 'Switch language')}
                onClick={toggleLocale}
              >
                {locale === 'zh-CN' ? 'EN' : '中文'}
              </button>

              <div className="topbar-more-wrap">
                <button
                  type="button"
                  className={`icon-btn${moreMenuOpen ? ' active' : ''}`}
                  aria-expanded={moreMenuOpen}
                  aria-label={t('更多选项', 'More options')}
                  title={t('更多选项', 'More options')}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                >
                  ⋯
                </button>
                {moreMenuOpen && (
                  <div className="topbar-more-popover" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleTogglePanel();
                      }}
                    >
                      <PanelRightIcon width={14} height={14} />
                      <span>{effectivePanelOpen ? t('收起右侧栏（⌘.）', 'Hide side panel (⌘.)') : t('展开右侧栏（⌘.）', 'Show side panel (⌘.)')}</span>
                    </button>
                    {!hasProcess && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          handleOpenSeatsDrawer(false);
                        }}
                      >
                        <span>
                          {t('调整在场顾问', 'Advisor lineup')}
                          {guestCount > 0 ? ` (+${guestCount})` : ''}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setWhiteboardOpen((v) => !v);
                      }}
                    >
                      <span>{whiteboardOpen ? t('收起协同白板', 'Close whiteboard') : t('打开协同白板', 'Open whiteboard')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleOpenCompare();
                      }}
                    >
                      <span>{t('多方案并排比一比', 'Compare options side by side')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setCollabTab('vote');
                        setCollabOpen(true);
                      }}
                    >
                      <span>{t('发起盲投表态', 'Start blind vote')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        toggleTheme();
                      }}
                    >
                      {theme === 'dark' ? <SunIcon width={14} height={14} /> : <MoonIcon width={14} height={14} />}
                      <span>{theme === 'dark' ? c.topbar.toLight : c.topbar.toDark}</span>
                    </button>
                    {!wb.isGuestViewer && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setSettingsOpen(true);
                        }}
                      >
                        <SlidersIcon width={14} height={14} />
                        <span>{c.topbar.settings}</span>
                      </button>
                    )}
                    {!wb.isGuestViewer && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setEnginePopoverOpen(true);
                        }}
                      >
                        <span>
                          {runtimeInfo?.isOfflineReplay
                            ? t('查看连接状态（离线回看）', 'Connection status (Offline)')
                            : t('查看连接与本机助手状态', 'Connection & local helpers')}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="topbar-actions">
              <button
                type="button"
                className="lang-pill"
                aria-label={t('切换中英文界面', 'Switch language')}
                onClick={toggleLocale}
              >
                {locale === 'zh-CN' ? 'EN' : '中文'}
              </button>
              <button className="icon-btn" aria-label={theme === 'dark' ? c.topbar.toLight : c.topbar.toDark} onClick={toggleTheme}>
                {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
              </button>
              <button className="icon-btn" aria-label={c.topbar.settings} onClick={() => setSettingsOpen(true)}>
                <SlidersIcon />
              </button>
            </div>
          )}

          {enginePopoverOpen && (
            <div className="engine-popover" role="region" aria-label={t('连接与本机助手状态', 'Connection & local helpers')}>
              <div className="engine-pop-head">
                <b>{t('运行状态与本机助手', 'Connection & local helpers')}</b>
                <button type="button" className="icon-btn" aria-label={t('关闭', 'Close')} onClick={() => setEnginePopoverOpen(false)}>
                  <CloseIcon width={13} height={13} />
                </button>
              </div>
              <div className="meta">
                {runtimeInfo?.isOfflineReplay
                  ? t('当前处于离线回看模式', 'Currently in offline replay mode')
                  : t('本地实时连接正常', 'Live local connection active')}
              </div>
              <div className="engine-orcad-sec">
                <div className="engine-pop-head">
                  <span>{t('本机帮手', 'Local helpers')}</span>
                  <span className="meta">
                    {wb.orcadStatus.state === 'ready'
                      ? t(
                          `已接入 ${Math.max(1, wb.localRadar?.agents.length ?? wb.orcadStatus.agents.length)} 个`,
                          `${Math.max(1, wb.localRadar?.agents.length ?? wb.orcadStatus.agents.length)} connected`,
                        )
                      : wb.orcadStatus.state === 'replay'
                        ? t('离线回看', 'Offline')
                        : t('纯本机模式', 'Local-only')}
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
                      ? t('已挂到待办清单 · 再同步一次', 'Saved to action list · Sync again')
                      : t('把这件事挂进我的待办清单 →', 'Add to my action list →')}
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
                {t('换顾问背后用哪个 AI →', 'Change advisor models →')}
              </button>
            </div>
          )}
        </div>

        {/* M4.0 Session Live Collaboration Sub-bar: Voice Call + Shared Whiteboard */}
        {!isEmpty && wb.currentId && (
          <div className="collab-subbar" role="region" aria-label={t('实时协同工具条', 'Live collaboration bar')}>
            <VoiceMeetingBar
              sessionId={wb.currentId}
              collabClient={wb.collabClient}
              peers={wb.collabPeers}
              selfPeer={wb.selfPeer}
            />
            <div className="collab-subbar-right">
              <button
                type="button"
                className={`wb-entry-btn${whiteboardOpen ? ' active' : ''}`}
                aria-pressed={whiteboardOpen}
                data-whiteboard-trigger="true"
                onClick={() => setWhiteboardOpen((v) => !v)}
              >
                <span className={`wb-entry-dot${wb.collabPeers.some((p) => p.onWhiteboard) ? ' live' : ''}`} aria-hidden="true" />
                <span>{t('协同白板', 'Whiteboard')}</span>
                {wb.collabPeers.filter((p) => p.onWhiteboard).length > 0 && (
                  <span className="wb-entry-cnt num">· {wb.collabPeers.filter((p) => p.onWhiteboard).length}</span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* M4.0 Lazy-loaded Collaborative Whiteboard Workspace */}
        {!isEmpty && wb.currentId && whiteboardOpen && (
          <CollabWhiteboardPanel
            open={whiteboardOpen}
            sessionId={wb.currentId}
            collabClient={wb.collabClient}
            collabStatus={wb.collabStatus}
            peers={wb.collabPeers}
            readOnly={wb.isReadOnlyGuest}
            theme={theme}
            wide={whiteboardWide}
            onToggleWide={() => setWhiteboardWide((v) => !v)}
            onClose={() => setWhiteboardOpen(false)}
            onAnalyzed={() => void wb.refreshCurrentSession()}
            onFallbackDiscuss={(promptText) => {
              setWhiteboardOpen(false);
              handleSupplementToComposer(promptText);
            }}
            onNotify={wb.notify}
          />
        )}

        {/* Live Blind Vote Banner right below topbar so guests can vote in one click */}
        {liveVoteOpen && liveVote && (
          <div className="live-vote-banner" role="status" data-live-blind-vote="true">
            <div className="live-vote-banner-text">
              <span className="live-vote-dot" aria-hidden="true" />
              <b>
                {t(
                  `盲投进行中（已投 ${liveVote.submittedCount} 人）`,
                  `Blind vote live (${liveVote.submittedCount} voted)`,
                )}
              </b>
              {liveVoteRemainSec !== null ? (
                <span className="meta num">
                  {t(`剩余 ${liveVoteRemainSec} 秒`, `${liveVoteRemainSec}s left`)}
                </span>
              ) : (
                <span className="meta">{t('跨时区异步 · 房主手动开票', 'Async · Host reveals')}</span>
              )}
            </div>
            <button
              type="button"
              className="btn primary rp-btn-sm"
              onClick={() => {
                setCollabTab('vote');
                setCollabOpen(true);
              }}
            >
              {t('去投票 →', 'Vote now →')}
            </button>
          </div>
        )}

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
                  onSelectBranch={wb.openSession}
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
                  roomMessages={wb.roomMessages}
                  onMentionSeat={handleMentionSeat}
                  orcadLink={wb.orcadLink}
                  syncingOrcad={wb.syncingOrcad}
                  onSyncOrcad={() => void wb.syncWithOrcad('sync_gate')}
                  coachNotes={wb.coachNotes}
                  onDismissCoach={() => void wb.dismissCoachNote()}
                  onConfirmStopLoss={wb.confirmStopLoss}
                  onQuickOwner={() => void wb.send(c.thread.ownerMe).then((sent) => sent && setDraft(''))}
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
          <div className="empty-edition-bar" role="tablist" aria-label={t('选择成人或少年入口', 'Choose Adult or Youth mode')}>
            <button
              type="button"
              role="tab"
              data-edition="executive"
              aria-selected={edition === 'executive'}
              className={`edition-pill${edition === 'executive' ? ' on' : ''}`}
              onClick={() => setEdition('executive')}
            >
              <b>{t('成人决策', 'Adult Pro')}</b>
              <span>{t('做生意 · 定方案 · 算细账', 'Business, team & money decisions')}</span>
            </button>
            <button
              type="button"
              role="tab"
              data-edition="spark"
              aria-selected={edition === 'spark'}
              className={`edition-pill${edition === 'spark' ? ' on' : ''}`}
              onClick={() => setEdition('spark')}
            >
              <b>{t('少年思考', 'Youth Spark')}</b>
              <span>{t('选方向 · 练思辨 · 防冲动', 'Study, choices & clear thinking')}</span>
            </button>
          </div>
        )}
        {isEmpty && (
          <div className="empty-mode-switch" role="tablist" aria-label={t('思考方式选择', 'Discussion style')}>
            <button
              type="button"
              role="tab"
              data-mode="open_inquiry"
              aria-selected={wb.newSessionMode === 'open_inquiry'}
              className={`mode-seg-btn${wb.newSessionMode === 'open_inquiry' ? ' on' : ''}`}
              onClick={() => wb.setNewSessionMode('open_inquiry')}
            >
              {t('开放式思考', 'Open discussion')}
            </button>
            <button
              type="button"
              role="tab"
              data-mode="business_pitch"
              aria-selected={wb.newSessionMode === 'business_pitch'}
              className={`mode-seg-btn${wb.newSessionMode === 'business_pitch' ? ' on' : ''}`}
              onClick={() => wb.setNewSessionMode('business_pitch')}
            >
              {t('深度把关评估', 'Deep decision check')}
            </button>
          </div>
        )}
        {isEmpty && (
          <h1 className="empty-title">
            {edition === 'spark'
              ? t('说说你在纠结什么，我们一起把思路想透', 'What are you deciding? Let’s think it through clearly')
              : c.empty.title}
          </h1>
        )}
        {isEmpty && (
          <p className="empty-subtitle">
            {edition === 'spark'
              ? t(
                  '多位不同角度的思考伙伴陪你拆解问题、挑出容易漏掉的坑，不替你做决定，帮你自己想明白',
                  'Friendly thinking partners help you spot blind spots and trade-offs — you always make the final call',
                )
              : wb.newSessionMode === 'open_inquiry'
                ? t(
                    '先给初步看法与 2 个盲点，自动配对口顾问上桌，随时一键全员开聊',
                    'Get an initial read and 2 blind spots right away, with advisors matched to your topic',
                  )
                : c.empty.subtitle}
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
                readOnlyNotice={
                  wb.isReadOnlyGuest
                    ? t('旁听中，等房主点放行发言', 'Viewing only — waiting for host to enable chat')
                    : null
                }
                seats={wb.seats}
                bindings={wb.bindings}
                onSlashCommand={handleSlashCommand}
                participants={wb.roomState?.participants}
                attachments={wb.sessionFiles}
                onUploadFile={wb.currentId && !wb.isReadOnlyGuest ? wb.uploadFile : undefined}
                onRemoveAttachment={wb.currentId && !wb.isReadOnlyGuest ? wb.removeAttachment : undefined}
                uploadingFile={wb.uploadingFile}
              />
            </div>
          </div>
        )}
        {isEmpty && wb.newSessionMode === 'open_inquiry' && (
          <div className="starter-stage">
            <div className="starter-grid starter-grid-5" aria-label={t('白话切入方式', 'Quick ways to start')}>
              {starters.map((card) => (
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

            <div className="baseline-hold-bar" role="region" aria-label={t('默认对照基准', 'Default baseline')}>
              <button
                type="button"
                className={`baseline-hold-pill${draft.includes(baselineHold.title) ? ' on' : ''}`}
                data-baseline-hold="true"
                onClick={() => {
                  setDraft((prev) => applyBaselineHoldToDraft(prev, locale));
                  inputRef.current?.focus();
                }}
              >
                <span className="baseline-hold-badge">{baselineHold.badge}</span>
                <span className="baseline-hold-main">
                  <b className="baseline-hold-title">{baselineHold.title}</b>
                  <span className="baseline-hold-desc">{baselineHold.desc}</span>
                </span>
                <span className="baseline-hold-action">
                  {draft.includes(baselineHold.title) ? t('已加入对照', 'Added') : t('拿它当对照', 'Use as baseline')}
                </span>
              </button>
            </div>
          </div>
        )}
        {isEmpty && wb.newSessionMode === 'business_pitch' && (
          <div className="examples">
            {c.empty.examples.map((example: string) => (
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
            {c.composer.newProgress}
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
          sessionFiles={wb.sessionFiles}
          idea={wb.title}
          thinkingNote={wb.thinkingNote}
          onThinkingNoteChange={wb.setThinkingNote}
          onExcerpt={wb.excerptToNote}
          onFork={(premise) => void wb.forkWithPremise(premise)}
          onSelectBranch={wb.openSession}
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
          isReadOnlyGuest={wb.isReadOnlyGuest}
          collabConnected={wb.collabStatus === 'connected'}
          remoteLedgerPatch={wb.remoteLedgerPatch}
          onBroadcastLedgerPatch={wb.broadcastLedgerPatch}
          partnerAutoOpenTick={partnerOpenTick}
          onOpenNegotiationPractice={handleOpenNegotiationPractice}
          seatsConfigSlot={
            !hasProcess && wb.thread ? (
              <SeatsConfigPanel
                seats={wb.seats}
                saving={wb.savingSeats}
                onSave={wb.saveSeats}
                onOpenPartnerDistill={() => {
                  setPartnerInitialTab('chat');
                  setPartnerOpenTick((n) => n + 1);
                  setPartnerTabTick((n) => n + 1);
                }}
              />
            ) : undefined
          }
          partnerDistillSlot={
            <PartnerDistillPanel
              sessionId={wb.currentId}
              initialTab={partnerInitialTab}
              initialTabTick={partnerTabTick}
              onInviteTwinToSession={!hasProcess && wb.currentId ? handleInviteTwinToSession : undefined}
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
          aria-label={t('邀请真人一起聊', 'Invite & blind vote')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCollabOpen(false);
          }}
        >
          <div className="dialog m33-collab-dialog">
            <div className="dialog-head">
              <div className="m33-collab-tabs" role="tablist" aria-label={t('真人一起聊功能切换', 'Team tools')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={collabTab === 'invite'}
                  className={`mode-seg-btn${collabTab === 'invite' ? ' on' : ''}`}
                  onClick={() => setCollabTab('invite')}
                >
                  {t('拉真人入房', 'Invite teammates')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={collabTab === 'vote'}
                  className={`mode-seg-btn${collabTab === 'vote' ? ' on' : ''}`}
                  onClick={() => setCollabTab('vote')}
                >
                  {t('开聊前盲投表态', 'Blind vote')}
                  {liveVoteOpen && <span className="tab-badge num">{liveVote?.submittedCount}</span>}
                </button>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('关闭窗口', 'Close dialog')}
                onClick={() => setCollabOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>
            {collabTab === 'invite' ? (
              <InvitePanel
                sessionId={wb.currentId}
                initialRoom={wb.roomState}
                onRoomChanged={wb.setRoomState}
                onMentionHuman={(name) => {
                  setCollabOpen(false);
                  handleMentionSeat(name);
                }}
              />
            ) : (
              <BlindVotePanel
                sessionId={wb.currentId}
                isHost={(wb.roomState?.viewerRole ?? 'host') === 'host'}
                defaultQuestion={wb.title}
                liveRound={wb.liveBlindVote}
                onRoundChange={wb.setLiveBlindVote}
                onRevealed={() => void wb.refreshCurrentSession()}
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
          onApplyRecommendedBindings={wb.applyRecommendedBindings}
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
