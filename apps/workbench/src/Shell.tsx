import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isGuestSeat } from '@arkhe/shared-contracts';
import type { ErrorItem } from './thread';
import { AudienceCalibrationForm } from './AudienceCalibrationForm';
import { Composer } from './Composer';
import { MenuIcon, MoonIcon, PanelRightIcon, SlidersIcon, SunIcon } from './icons';
import { RightPanel, type RightPanelTab } from './RightPanel';
import { SeatsConfigPanel } from './SeatsConfigPanel';
import { Settings } from './Settings';
import { Sidebar } from './Sidebar';
import { ThreadView } from './ThreadView';
import { copy } from './shellCopy';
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
  const drawerOverlay = useMedia('(max-width: 1439px)');
  const [sidebarOpen, setSidebarOpen] = useState(() => !matchMedia('(max-width: 1023px)').matches);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<RightPanelTab>('seats');
  const [distillOpenTick, setDistillOpenTick] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [rerunFocusTick, setRerunFocusTick] = useState(0);
  const [hasNew, setHasNew] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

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

  // 断点跨过 1024 时回到各自的默认（design.md §3）
  useEffect(() => {
    setSidebarOpen(!narrow);
  }, [narrow]);

  // 换会话：回到顶部、恢复“跟随底部”，重置右侧栏为隐藏（已开跑会话会在事件到达后自动常驻）
  useEffect(() => {
    stickRef.current = true;
    setHasNew(false);
    setPanelOpen(false);
    setPanelTab('seats');
    prevHasProcessRef.current = false;
    prevHasAudienceRef.current = false;
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [wb.currentId]);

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
        if (settingsOpen) setSettingsOpen(false);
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
        current.newSession();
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
  }, [settingsOpen, narrow, sidebarOpen, drawerOverlay, panelOpen]);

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
          <span className="title">{wb.title}</span>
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
              <ThreadView
                thread={wb.thread}
                seats={wb.seats}
                answersCount={wb.answersCount}
                audienceDraft={wb.audienceDraft}
                savingSeats={wb.savingSeats}
                savingAudience={wb.savingAudience}
                onSaveSeats={wb.saveSeats}
                onOpenSeatsDrawer={handleOpenSeatsDrawer}
                onConfigureAudience={wb.configureAudience}
                onStartRun={wb.startRun}
                ownerRetryReason={wb.ownerRetryReason}
                clarity={wb.clarity}
                elapsedMs={wb.elapsedMs}
                selectedUtteranceId={wb.seatDetail?.utterance.id ?? null}
                resuming={wb.resuming}
                exporting={wb.exporting}
                challenges={wb.challenges}
                challengingId={wb.challengingId}
                onChallenge={wb.challengeAdvisor}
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
            )}
          </div>
        </div>

        {isEmpty && <div className="empty-spacer" />}
        {isEmpty && <h1 className="empty-title">{copy.empty.title}</h1>}
        {isEmpty && <p className="empty-subtitle">{copy.empty.subtitle}</p>}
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
              />
            </div>
          </div>
        )}
        {isEmpty && (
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

      <RightPanel
        open={effectivePanelOpen}
        overlay={drawerOverlay}
        activeTab={panelTab}
        onTabChange={setPanelTab}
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
        humanOpinions={wb.humanOpinions}
        onAddHumanOpinion={wb.addHumanOpinion}
        onRemoveHumanOpinion={wb.removeHumanOpinion}
        challenges={wb.challenges}
        challengingId={wb.challengingId}
        onChallenge={wb.challengeAdvisor}
        audienceDraft={wb.audienceDraft}
        calibrationOverride={wb.calibrationOverride}
        calibrationHistory={wb.calibrationHistory}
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
        audienceFooterSlot={
          audiencePanel ? (
            <AudienceCalibrationForm panel={audiencePanel} onCalibrate={wb.calibrateAudience} />
          ) : undefined
        }
      />
      {scrimOpen && (
        <div
          className="scrim"
          onClick={() => {
            if (effectivePanelOpen && drawerOverlay) handleClosePanel();
            else setSidebarOpen(false);
          }}
        />
      )}
      {settingsOpen && (
        <Settings
          bindings={wb.bindings}
          onChange={wb.updateBinding}
          onReset={wb.resetBindings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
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
