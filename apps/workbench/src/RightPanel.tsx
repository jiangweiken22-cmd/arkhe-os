import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CORE_SEATS,
  isCoreSeat,
  isGuestSeat,
  type AudienceDraft,
  type CashflowProjection,
  type CoreSeat,
  type DataFeedAttachment,
  type DecisionMap as SharedDecisionMap,
  type ForkPremise,
  type ModelChannelBinding,
  type PurchaseIntent,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatSpec,
  type SeatUtterance,
} from '@arkhe/shared-contracts';
import {
  BILINGUAL_BUSINESS_TEMPLATES,
  CURRENCIES,
  type CurrencyCode,
  type ExtendedBusinessTemplateId,
} from '@arkhe/i18n-locales';
import type { NoteEntry, ProcessItem, SeatEntry, Thread, VerdictItem } from './thread';
import type {
  CalibrationHistoryPoint,
  ChallengeRecord,
  DecisionDimensionId,
  ExtendedAudiencePanelSummary,
  ExtendedPersonaCard,
  ExtendedSessionSnapshot,
  GroundingBrief,
  HumanOpinion,
  HumanStance,
  MatchedFramework,
  ReferenceCase,
} from './m18Types';
import { getRsiStatus, iterateRsi, saveServerLedger, type ServerLedgerUpdatePayload } from './api';
import {
  applyLedgerPatchToState,
  extractLedgerSyncPatch,
  type CollabLedgerSyncEvent,
} from './collabWsClient';
import { fetchM34Calibration } from './m34Client';
import {
  buildBmcNineGrid,
  computeLocalRsiStatus,
  deriveSessionKnowledge,
  normalizeRsiStatus,
  type BmcNineGridDiagnosis,
  type NormalizedRsiStatus,
} from './bmcCanvas';
import { computeCashflowSummary } from './cashflow';
import { buildClientDecisionMap } from './decisionMap';
import { getCopy, regimeName, seatName } from './shellCopy';
import { formatAxisMoney, formatMoney, formatMonthDay, formatMonthDayOf, formatSeconds } from './format';
import { formatModelBadge } from './m19Helpers';
import { toServerSeatModels } from './seatModels';
import { ChevronLeftIcon, CloseIcon } from './icons';
import { RichText } from './RichText';
import { ChallengePanel } from './ChallengePanel';
import { DecisionMapTab } from './DecisionMapTab';
import { NotesTab } from './NotesTab';
import { ThinkingToolsPanel } from './ThinkingToolsPanel';
import {
  buildLinkedCashflow,
  createInitialLedgerState,
  loadSessionLedger,
  saveSessionLedger,
  type SingleLedgerState,
} from './thinkingTools';
import { plainAdvisorTagline, useAppPrefs } from './i18n';

export type RightPanelTab = 'tools' | 'seats' | 'map' | 'notes' | 'ledger' | 'audience' | 'audit';

export interface SeatDetailView {
  kind: 'seat';
  utterance: SeatUtterance<SeatId>;
  latencyMs: number | null;
  tokens: number | null;
  degradedFrom: string | null;
  rejects: string[][];
}

export interface RightPanelProps {
  open: boolean;
  overlay: boolean;
  activeTab: RightPanelTab;
  onTabChange(tab: RightPanelTab): void;
  mapSubView?: 'mindmap' | 'canvas' | 'compare';
  mapSubViewTick?: number;
  onClose(): void;
  detail: SeatDetailView | null;
  onBackFromDetail(): void;
  onOpenSeat(utteranceId: string): void;
  onExport(): void;
  exporting: boolean;
  seats: readonly SeatSpec[];
  bindings: readonly ModelChannelBinding[];
  thread: Thread | null;
  snapshot?: ExtendedSessionSnapshot | null;
  sessionFiles?: readonly DataFeedAttachment[];
  idea?: string;
  thinkingNote?: string;
  onThinkingNoteChange?(next: string): void;
  onExcerpt?(label: string, text: string): void;
  onFork?(premise: ForkPremise): void;
  onSelectBranch?(sessionId: string): void;
  onSupplement?(promptText: string): void;
  localKnowledge?: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
  humanOpinions?: readonly HumanOpinion[];
  onAddHumanOpinion?(payload: {
    author: string;
    stance: HumanStance;
    note: string;
    dimension?: DecisionDimensionId | 'overall';
  }): Promise<boolean>;
  onRemoveHumanOpinion?(id: string): void;
  challenges?: Readonly<Record<string, ChallengeRecord[]>>;
  challengingId?: string | null;
  onChallenge?(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
  audienceDraft?: AudienceDraft | null;
  calibrationOverride?: { k: number; n: number } | null;
  calibrationHistory?: readonly CalibrationHistoryPoint[];
  seatsConfigSlot?: ReactNode;
  partnerDistillSlot?: ReactNode;
  partnerAutoOpenTick?: number;
  onOpenNegotiationPractice?(): void;
  audienceFooterSlot?: ReactNode;
  onApplyBusinessTemplate?(templateId: ExtendedBusinessTemplateId): Promise<boolean>;
  savingSeats?: boolean;
  isReadOnlyGuest?: boolean;
  collabConnected?: boolean;
  remoteLedgerPatch?: CollabLedgerSyncEvent | null;
  onBroadcastLedgerPatch?(patch: Partial<SingleLedgerState>): void;
}

const TAB_LABELS_ZH: Record<RightPanelTab, string> = {
  tools: '帮我想',
  seats: '在场班子',
  map: '脑图与九宫格',
  notes: '笔记',
  ledger: '算细账',
  audience: '买家测价',
  audit: '背后依据',
};

const TAB_LABELS_EN: Record<RightPanelTab, string> = {
  tools: 'Tools',
  seats: 'Advisors',
  map: 'Map & Grid',
  notes: 'Notes',
  ledger: 'Cashflow',
  audience: 'Buyer Test',
  audit: 'Details',
};

const INTENT_LABELS_ZH: Record<PurchaseIntent, string> = {
  certain: '肯定买',
  probable: '大概率买',
  maybe: '看情况',
  unlikely: '不太会买',
  never: '不会买',
};

const INTENT_LABELS_EN: Record<PurchaseIntent, string> = {
  certain: 'Will buy',
  probable: 'Likely',
  maybe: 'Maybe',
  unlikely: 'Unlikely',
  never: 'No',
};

const DEEP_DIVE_GROUP_LABELS_ZH = {
  oppose: '最反对',
  hesitant: '犹豫中',
  instant_buy: '秒买',
} as const;

const DEEP_DIVE_GROUP_LABELS_EN = {
  oppose: 'Strongest pushback',
  hesitant: 'On the fence',
  instant_buy: 'Ready to buy',
} as const;

const CREDIBILITY_LABELS_ZH = {
  high: '高可信',
  medium: '中可信',
  low: '低可信',
} as const;

const CREDIBILITY_LABELS_EN = {
  high: 'High trust',
  medium: 'Medium',
  low: 'Low',
} as const;

const LEDGER_FX_RATES: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  GBP: 9.1,
  SGD: 5.4,
};

function mergeServerLedgerIntoLocal(
  base: SingleLedgerState,
  serverLedger: ExtendedSessionSnapshot['ledgerState'],
  recommendedSafetyMarginPct?: number | null,
): SingleLedgerState {
  let merged: SingleLedgerState = base;
  const savedCustom = serverLedger?.customTools?.workbenchLedger as Partial<SingleLedgerState> | undefined;
  if (savedCustom && typeof savedCustom === 'object') {
    merged = { ...merged, ...savedCustom };
  }
  if (serverLedger) {
    if (typeof serverLedger.initialInvest === 'number' && Number.isFinite(serverLedger.initialInvest)) {
      merged = { ...merged, initialInvestCny: serverLedger.initialInvest };
    }
    if (typeof serverLedger.monthlyCost === 'number' && Number.isFinite(serverLedger.monthlyCost)) {
      merged = { ...merged, monthlyFixedCostCny: serverLedger.monthlyCost };
    }
    if (typeof serverLedger.unitPrice === 'number' && Number.isFinite(serverLedger.unitPrice)) {
      merged = { ...merged, unitPriceCny: serverLedger.unitPrice };
    }
    if (typeof serverLedger.unitCost === 'number' && Number.isFinite(serverLedger.unitCost)) {
      merged = { ...merged, unitCostCny: serverLedger.unitCost };
    }
    if (typeof serverLedger.stopLossAmount === 'number' && Number.isFinite(serverLedger.stopLossAmount)) {
      merged = { ...merged, stopLossCny: serverLedger.stopLossAmount };
    }
    if (typeof serverLedger.safetyMarginPct === 'number' && Number.isFinite(serverLedger.safetyMarginPct)) {
      merged = { ...merged, optimismMarginPct: serverLedger.safetyMarginPct };
    }
  }
  if (typeof recommendedSafetyMarginPct === 'number' && Number.isFinite(recommendedSafetyMarginPct) && merged.optimismMarginPct === 15) {
    merged = { ...merged, optimismMarginPct: recommendedSafetyMarginPct };
  }
  return merged;
}

function toServerLedgerPayload(ledger: SingleLedgerState, cur: CurrencyCode): ServerLedgerUpdatePayload {
  return {
    currency: cur,
    fxRate: LEDGER_FX_RATES[cur] ?? 1,
    initialInvest: ledger.initialInvestCny,
    monthlyCost: ledger.monthlyFixedCostCny,
    unitPrice: ledger.unitPriceCny,
    unitCost: ledger.unitCostCny,
    stopLossAmount: ledger.stopLossCny,
    safetyMarginPct: ledger.optimismMarginPct,
    customTools: {
      workbenchLedger: ledger as unknown as Record<string, unknown>,
    },
  };
}

export function getAvailableTabs(
  thread: Thread | null,
  snapshot?: ExtendedSessionSnapshot | null,
): RightPanelTab[] {
  if (!thread) return [];
  const verdict = thread.items.find((i): i is VerdictItem => i.kind === 'verdict');
  const process = thread.items.find((i): i is ProcessItem => i.kind === 'process');
  const hasUtterance = Boolean(process?.entries.some((e) => e.type === 'seat' && e.utterance !== null));
  const hasOpenMap = Boolean(snapshot?.mode === 'open_inquiry' || snapshot?.canvas || snapshot?.decisionMap);
  const audience = thread.audience ?? verdict?.order.audience ?? null;
  const tabs: RightPanelTab[] = ['tools', 'seats'];
  if (hasUtterance || verdict != null || hasOpenMap) tabs.push('map');
  tabs.push('notes');
  if (verdict?.order.cashflow != null) tabs.push('ledger');
  if (audience != null) tabs.push('audience');
  if (verdict != null || snapshot?.mode === 'open_inquiry') tabs.push('audit');
  return tabs;
}

export function RightPanel({
  open,
  overlay,
  activeTab,
  onTabChange,
  mapSubView = 'mindmap',
  mapSubViewTick = 0,
  onClose,
  detail,
  onBackFromDetail,
  onOpenSeat,
  onExport,
  exporting,
  seats,
  bindings,
  thread,
  snapshot = null,
  sessionFiles = [],
  idea = '',
  thinkingNote = '',
  onThinkingNoteChange,
  onExcerpt,
  onFork,
  onSelectBranch,
  onSupplement,
  localKnowledge = null,
  humanOpinions = [],
  onAddHumanOpinion,
  onRemoveHumanOpinion,
  challenges = {},
  challengingId = null,
  onChallenge,
  audienceDraft,
  calibrationOverride,
  calibrationHistory = [],
  seatsConfigSlot,
  partnerDistillSlot,
  partnerAutoOpenTick = 0,
  onOpenNegotiationPractice,
  audienceFooterSlot,
  onApplyBusinessTemplate,
  savingSeats = false,
  isReadOnlyGuest = false,
  collabConnected = false,
  remoteLedgerPatch = null,
  onBroadcastLedgerPatch,
}: RightPanelProps) {
  const { locale, isEn, currency, setCurrency, t } = useAppPrefs();
  const c = getCopy(locale);
  const tabLabels = isEn ? TAB_LABELS_EN : TAB_LABELS_ZH;

  const verdict = thread?.items.find((i): i is VerdictItem => i.kind === 'verdict') ?? null;
  const process = thread?.items.find((i): i is ProcessItem => i.kind === 'process') ?? null;
  const [crossProjectSafetyPct, setCrossProjectSafetyPct] = useState<number | null>(
    snapshot?.recommendedSafetyMarginPct ?? null,
  );
  const [localPartnerTick, setLocalPartnerTick] = useState(0);

  useEffect(() => {
    if (typeof snapshot?.recommendedSafetyMarginPct === 'number') {
      setCrossProjectSafetyPct(snapshot.recommendedSafetyMarginPct);
      return;
    }
    if (snapshot?.capabilities?.rsi === false) return;
    try {
      if (!sessionStorage.getItem('arkhe.server.token') && Boolean(sessionStorage.getItem('arkhe.participant.token'))) {
        return;
      }
    } catch {
      /* ignore */
    }
    let alive = true;
    void fetchM34Calibration()
      .then((res) => {
        if (!alive) return;
        if (res && typeof res.recommendedSafetyMarginPct === 'number') {
          setCrossProjectSafetyPct(res.recommendedSafetyMarginPct);
        }
      })
      .catch(() => {
        // Offline or guest viewer; keep default
      });
    return () => {
      alive = false;
    };
  }, [snapshot?.recommendedSafetyMarginPct, snapshot?.capabilities?.rsi]);

  const filePrefillKey = useMemo(
    () => sessionFiles.map((f) => `${f.id}:${f.byteSize}`).join('|'),
    [sessionFiles],
  );
  const serverLedgerKey = snapshot?.ledgerState?.updatedAt ?? 0;

  const [ledgerState, setLedgerState] = useState<SingleLedgerState>(() => {
    const saved = snapshot?.id ? loadSessionLedger(snapshot.id) : null;
    const base =
      saved
      ?? createInitialLedgerState({
        idea: idea || snapshot?.idea || '',
        stopLossCny: snapshot?.stopLossCny,
        cashflow: verdict?.order.cashflow ?? null,
        calibrationK: calibrationOverride?.k ?? null,
        calibrationSafetyMarginPct: snapshot?.recommendedSafetyMarginPct ?? crossProjectSafetyPct,
        files: sessionFiles,
        locale,
      });
    return mergeServerLedgerIntoLocal(base, snapshot?.ledgerState, snapshot?.recommendedSafetyMarginPct ?? crossProjectSafetyPct);
  });

  useEffect(() => {
    const saved = snapshot?.id ? loadSessionLedger(snapshot.id) : null;
    const effectiveMargin = snapshot?.recommendedSafetyMarginPct ?? crossProjectSafetyPct;
    const base =
      saved
      ?? createInitialLedgerState({
        idea: idea || snapshot?.idea || '',
        stopLossCny: snapshot?.stopLossCny,
        cashflow: verdict?.order.cashflow ?? null,
        calibrationK: calibrationOverride?.k ?? null,
        calibrationSafetyMarginPct: effectiveMargin,
        files: sessionFiles,
        locale,
      });
    setLedgerState(mergeServerLedgerIntoLocal(base, snapshot?.ledgerState, effectiveMargin));
  }, [snapshot?.id, snapshot?.stopLossCny, snapshot?.recommendedSafetyMarginPct, serverLedgerKey, calibrationOverride?.k, crossProjectSafetyPct, filePrefillKey]);

  const prevCurrencyRef = useRef<CurrencyCode>(currency);
  useEffect(() => {
    if (prevCurrencyRef.current === currency) return;
    prevCurrencyRef.current = currency;
    if (snapshot?.id && snapshot.capabilities?.rsi !== false) {
      void saveServerLedger(snapshot.id, toServerLedgerPayload(ledgerState, currency));
    }
  }, [currency, snapshot?.id, snapshot?.capabilities?.rsi, ledgerState]);

  const [remoteLedgerAuthor, setRemoteLedgerAuthor] = useState<string | null>(null);
  const remoteAuthorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!remoteLedgerPatch) return;
    setLedgerState((prev) => {
      const merged = applyLedgerPatchToState(prev, remoteLedgerPatch.patch);
      if (snapshot?.id) {
        saveSessionLedger(snapshot.id, merged);
      }
      return merged;
    });
    setRemoteLedgerAuthor(remoteLedgerPatch.senderName);
    if (remoteAuthorTimerRef.current) clearTimeout(remoteAuthorTimerRef.current);
    remoteAuthorTimerRef.current = setTimeout(() => {
      remoteAuthorTimerRef.current = null;
      setRemoteLedgerAuthor(null);
    }, 4500);
  }, [remoteLedgerPatch, snapshot?.id]);

  useEffect(() => {
    return () => {
      if (remoteAuthorTimerRef.current) clearTimeout(remoteAuthorTimerRef.current);
    };
  }, []);

  const handleLedgerChange = (updater: (prev: SingleLedgerState) => SingleLedgerState) => {
    if (isReadOnlyGuest) return;
    setLedgerState((prev) => {
      const next = updater(prev);
      const diff = extractLedgerSyncPatch(prev, next);
      if (diff && collabConnected && onBroadcastLedgerPatch) {
        onBroadcastLedgerPatch(diff);
      }
      if (snapshot?.id) {
        saveSessionLedger(snapshot.id, next);
        if (!collabConnected) {
          void saveServerLedger(snapshot.id, toServerLedgerPayload(next, currency));
        }
      }
      return next;
    });
  };

  const handleOpenNegotiationPractice = () => {
    onTabChange('seats');
    setLocalPartnerTick((n) => n + 1);
    onOpenNegotiationPractice?.();
  };

  const rawAudience = (thread?.audience ?? verdict?.order.audience ?? null) as ExtendedAudiencePanelSummary | null;
  const audience: ExtendedAudiencePanelSummary | null =
    rawAudience && calibrationOverride
      ? {
          ...rawAudience,
          willingness: {
            ...rawAudience.willingness,
            k: calibrationOverride.k,
            calibrationN: calibrationOverride.n,
            calibratedLabel: t(
              `已用真实数据校准 ${calibrationOverride.n} 次`,
              `Calibrated with real tests (${calibrationOverride.n}×)`,
            ),
          },
        }
      : rawAudience;
  const cashflow = verdict?.order.cashflow ?? null;
  const tabs = getAvailableTabs(thread, snapshot);
  const effectiveTab: RightPanelTab = tabs.includes(activeTab) ? activeTab : (tabs[0] ?? 'seats');
  const isOfflineReplay = Boolean(snapshot?.runtimeInfo?.isOfflineReplay);
  const serverDecisionMap: SharedDecisionMap | null =
    snapshot?.decisionMap && 'root' in snapshot.decisionMap && snapshot.decisionMap.root
      ? snapshot.decisionMap
      : null;
  const bmc = useMemo(
    () =>
      buildBmcNineGrid({
        idea: idea || snapshot?.idea || '',
        snapshot,
        thread,
        audience,
        cashflow,
      }),
    [idea, snapshot, thread, audience, cashflow],
  );
  const knowledge = useMemo(
    () =>
      deriveSessionKnowledge({
        idea: idea || snapshot?.idea || '',
        snapshot,
        localOverride: localKnowledge,
      }),
    [idea, snapshot, localKnowledge],
  );
  const tabCount = (tab: RightPanelTab): number | null => {
    if (tab === 'seats') return seats.length || null;
    if (tab === 'notes') return thinkingNote.trim() ? thinkingNote.trim().split('\n').filter(Boolean).length : null;
    if (tab === 'map') return bmc.cells.length;
    return null;
  };

  const seatSpec = detail ? seats.find((s) => s.id === detail.utterance.seat) : undefined;
  const detailTitle = detail ? seatName(detail.utterance.seat, seats, locale) : '';

  const mapData =
    effectiveTab === 'map'
      ? buildClientDecisionMap({
          idea: idea || snapshot?.idea || '',
          thread,
          snapshot,
          seats,
          humanOpinions,
        })
      : null;

  return (
    <aside
      className={`drawer right-panel${open ? '' : ' closed'}${overlay ? ' is-overlay' : ''}`}
      aria-label={t('上下文面板', 'Side panel')}
      aria-hidden={!open}
    >
      <div className="d-grab" />
      {detail ? (
        <div className="d-head rp-detail-head">
          <button
            className="rp-back"
            type="button"
            onClick={onBackFromDetail}
            aria-label={t('返回页签', 'Back to tabs')}
          >
            <ChevronLeftIcon />
            <span>{t('返回', 'Back')}</span>
          </button>
          <span className="t">{detailTitle}</span>
          <button className="icon-btn" type="button" aria-label={c.drawer.close} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      ) : (
        <div className="rp-tabs" role="tablist" aria-label={t('右侧面板页签', 'Panel tabs')}>
          <div className="rp-tab-list">
            {tabs.map((tab) => {
              const selected = tab === effectiveTab;
              const badge = tabCount(tab);
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  data-tab={tab}
                  aria-selected={selected}
                  className={`rp-tab${selected ? ' on' : ''}`}
                  onClick={() => onTabChange(tab)}
                >
                  <span>{tabLabels[tab]}</span>
                  {badge !== null && badge > 0 && <span className="rp-tab-cnt num">{badge}</span>}
                </button>
              );
            })}
          </div>
          <button
            className="icon-btn"
            type="button"
            aria-label={t('收起右侧栏（⌘.）', 'Close panel (⌘.)')}
            title={t('收起右侧栏（⌘.）', 'Close panel (⌘.)')}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
      )}

      <div className="d-body rp-body">
        {detail ? (
          <SeatDetailContent
            view={detail}
            seatSpec={seatSpec}
            seats={seats}
            challenges={challenges[detail.utterance.id] ?? challenges[`seat:${detail.utterance.seat}`] ?? []}
            challenging={challengingId === detail.utterance.id}
            onChallenge={onChallenge}
          />
        ) : effectiveTab === 'tools' ? (
          <ThinkingToolsPanel
            idea={idea || snapshot?.idea || ''}
            kind={snapshot?.guide?.at(-1)?.kind ?? null}
            ledger={ledgerState}
            onLedgerChange={handleLedgerChange}
            baseCashflow={cashflow}
            readOnly={isReadOnlyGuest}
            remoteUpdatedBy={remoteLedgerAuthor}
            liveSynced={collabConnected}
            onOpenBmcCanvas={() => onTabChange('map')}
            onOpenNegotiationPractice={handleOpenNegotiationPractice}
          />
        ) : effectiveTab === 'seats' ? (
          <SeatsTab
            process={process}
            verdict={verdict}
            seats={seats}
            bindings={bindings}
            isOfflineReplay={isOfflineReplay}
            isOpenInquiry={snapshot?.mode === 'open_inquiry'}
            activeTemplateId={snapshot?.businessTemplateId as ExtendedBusinessTemplateId | undefined}
            canSwitchTemplate={!process && Boolean(onApplyBusinessTemplate)}
            savingTemplate={savingSeats}
            onApplyBusinessTemplate={onApplyBusinessTemplate}
            onOpenSeat={onOpenSeat}
            configSlot={seatsConfigSlot}
            partnerDistillSlot={partnerDistillSlot}
            partnerAutoOpenTick={partnerAutoOpenTick + localPartnerTick}
          />
        ) : effectiveTab === 'map' && mapData ? (
          <DecisionMapTab
            mapData={mapData}
            serverMap={serverDecisionMap}
            bmc={bmc}
            preferredSubView={mapSubView}
            preferredSubViewTick={mapSubViewTick}
            sessionId={snapshot?.id ?? null}
            humanOpinions={humanOpinions}
            onOpenSeat={onOpenSeat}
            onFork={onFork}
            onSelectBranch={onSelectBranch}
            onSupplement={onSupplement}
            onExcerpt={onExcerpt}
            onAddHumanOpinion={onAddHumanOpinion ?? (async () => false)}
            onRemoveHumanOpinion={onRemoveHumanOpinion ?? (() => {})}
          />
        ) : effectiveTab === 'notes' ? (
          <NotesTab
            idea={idea || snapshot?.idea || ''}
            note={thinkingNote}
            onChange={(next) => onThinkingNoteChange?.(next)}
            bmc={bmc}
            knowledge={knowledge}
            hasVerdict={verdict !== null}
            onExportFull={onExport}
            exporting={exporting}
          />
        ) : effectiveTab === 'ledger' && cashflow ? (
          <LedgerTab
            cashflow={buildLinkedCashflow(ledgerState, cashflow)}
            revDelta={ledgerState.revenueDeltaPct}
            costDelta={ledgerState.costDeltaPct}
            currency={currency}
            readOnly={isReadOnlyGuest}
            onCurrencyChange={setCurrency}
            onRevDeltaChange={(v) => handleLedgerChange((prev) => ({ ...prev, revenueDeltaPct: v }))}
            onCostDeltaChange={(v) => handleLedgerChange((prev) => ({ ...prev, costDeltaPct: v }))}
            onResetDeltas={() => handleLedgerChange((prev) => ({ ...prev, revenueDeltaPct: 0, costDeltaPct: 0 }))}
          />
        ) : effectiveTab === 'audience' && audience ? (
          <AudienceTab
            panel={audience}
            draft={audienceDraft ?? null}
            calibrationHistory={calibrationHistory}
            footerSlot={audienceFooterSlot}
          />
        ) : effectiveTab === 'audit' && verdict ? (
          <AuditTab
            item={verdict}
            process={process}
            thread={thread}
            snapshot={snapshot}
            bmc={bmc}
            seats={seats}
            rebuttals={snapshot?.rebuttals ?? verdict.audit.rebuttals ?? []}
            onExport={onExport}
            exporting={exporting}
          />
        ) : effectiveTab === 'audit' ? (
          <div className="rp-preverdict-audit" data-audit-detail="true">
            <div className="rp-notice">
              <span className="rp-notice-strong">{t('讨论前质量自检', 'Pre-discussion quality check')}</span>
              <span className="rp-notice-sep">·</span>
              <span>
                {t(
                  '顾问团正式出结论后，这里会自动补全每位顾问在什么情况下会改口，以及他们的依据',
                  'Once advisors reach a verdict, flip conditions and full sources appear here.',
                )}
              </span>
            </div>
            <RsiAuditPanel snapshot={snapshot} thread={thread} bmc={bmc} />
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function SeatDetailContent({
  view,
  seatSpec,
  seats,
  challenges,
  challenging,
  onChallenge,
}: {
  view: SeatDetailView;
  seatSpec?: SeatSpec;
  seats: readonly SeatSpec[];
  challenges: readonly ChallengeRecord[];
  challenging: boolean;
  onChallenge?(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
}) {
  const { locale, t } = useAppPrefs();
  const c = getCopy(locale);
  const u = view.utterance;
  const extPersona = seatSpec?.persona as ExtendedPersonaCard | undefined;
  return (
    <>
      <div className="row">
        {u.veto ? (
          <span className="stance s-veto">{c.process.veto}</span>
        ) : (
          <span className={`stance s-${u.stance}`}>{c.process.stance[u.stance]}</span>
        )}
        <span className="meta">{c.drawer.round(u.round, u.attempt + 1)}</span>
        {extPersona?.simulatedDisclaimer && (
          <span className="rp-disclaimer-tag">{t('风格模拟，非本人观点', 'Style simulation, not the real person')}</span>
        )}
        {extPersona?.fidelityPct !== undefined && (
          <span
            className={`rp-fidelity-tag num${
              extPersona.lowFidelityWarning || extPersona.fidelityPct < 70 ? ' low' : ''
            }`}
          >
            {t(`与本人一致率 ${extPersona.fidelityPct}%`, `Match rate ${extPersona.fidelityPct}%`)}
            {extPersona.lowFidelityWarning || extPersona.fidelityPct < 70
              ? t('（<70% 仅供参考）', ' (<70%, reference only)')
              : ''}
          </span>
        )}
      </div>
      {(extPersona?.lowFidelityWarning || (extPersona?.fidelityPct !== undefined && extPersona.fidelityPct < 70)) && (
        <div className="rp-fidelity-warn">
          {extPersona.disclaimer ??
            t(
              `与本人一致率 ${extPersona.fidelityPct}%（<70%），仅供参考，仅限无否决权列席`,
              `Match rate ${extPersona.fidelityPct}% (<70%): advisory reference only, no block power.`,
            )}
        </div>
      )}
      <p className="claimfull">
        <RichText text={u.claim} />
      </p>
      {u.veto && (
        <>
          <h3 className="h">{c.drawer.vetoReason}</h3>
          <div className="flipbox">
            <RichText text={u.veto.reason} />
          </div>
        </>
      )}
      {u.evidence.length > 0 && (
        <>
          <h3 className="h">{c.drawer.evidence}</h3>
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
          <h3 className="h">{c.drawer.flip}</h3>
          <div className="flipbox">
            <RichText text={u.flipCondition} />
          </div>
        </>
      )}

      {onChallenge && (
        <div className="rp-detail-challenge">
          <ChallengePanel
            utterance={u}
            seats={seats}
            history={challenges}
            busy={challenging}
            onSubmit={onChallenge}
          />
        </div>
      )}

      <details className="rp-tech-details" data-audit-detail="true">
        <summary>{t('查看背后依据', 'Technical details')}</summary>
        <dl className="kv">
          <dt>{c.drawer.model}</dt>
          <dd>{u.model}</dd>
          <dt>{c.drawer.channel}</dt>
          <dd>{u.channel}</dd>
          <dt>{c.drawer.latency}</dt>
          <dd className="num">
            {view.latencyMs !== null ? formatSeconds(view.latencyMs, locale) : '—'}
            {view.tokens !== null ? ` · ${c.drawer.tokens(view.tokens)}` : ''}
          </dd>
          {view.degradedFrom && (
            <>
              <dt>{c.drawer.degraded}</dt>
              <dd>{c.drawer.degradedNote(view.degradedFrom, u.channel)}</dd>
            </>
          )}
          {view.rejects.map((reasons, i) => (
            <Row key={i} label={c.drawer.note}>
              {c.drawer.gateNote(i + 1, reasons.join('；'))}
            </Row>
          ))}
          {u.veto && <Row label={c.drawer.ruleIds}>{u.veto.ruleIds.join('、')}</Row>}
        </dl>
      </details>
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

function SeatsTab({
  process,
  verdict,
  seats,
  bindings,
  isOfflineReplay = false,
  isOpenInquiry = false,
  activeTemplateId,
  canSwitchTemplate = false,
  savingTemplate = false,
  onApplyBusinessTemplate,
  onOpenSeat,
  configSlot,
  partnerDistillSlot,
  partnerAutoOpenTick = 0,
}: {
  process: ProcessItem | null;
  verdict: VerdictItem | null;
  seats: readonly SeatSpec[];
  bindings: readonly ModelChannelBinding[];
  isOfflineReplay?: boolean;
  isOpenInquiry?: boolean;
  activeTemplateId?: ExtendedBusinessTemplateId;
  canSwitchTemplate?: boolean;
  savingTemplate?: boolean;
  onApplyBusinessTemplate?(templateId: ExtendedBusinessTemplateId): Promise<boolean>;
  onOpenSeat(utteranceId: string): void;
  configSlot?: ReactNode;
  partnerDistillSlot?: ReactNode;
  partnerAutoOpenTick?: number;
}) {
  const { locale, t } = useAppPrefs();
  const c = getCopy(locale);
  const [tplOpen, setTplOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState(false);

  useEffect(() => {
    if (partnerAutoOpenTick > 0) setPartnerOpen(true);
  }, [partnerAutoOpenTick]);

  const partnerSection = partnerDistillSlot ? (
    <div className="rp-partner-section">
      <button
        type="button"
        className={`btn ghost rp-partner-toggle${partnerOpen ? ' active' : ''}`}
        aria-expanded={partnerOpen}
        onClick={() => setPartnerOpen((v) => !v)}
      >
        <span>
          {partnerOpen
            ? t('收起合伙人分身与谈判练手', 'Hide partner twin & practice')
            : t('建合伙人分身 / 提前练谈判 →', 'Build partner twin / practice negotiation →')}
        </span>
      </button>
      {partnerOpen && <div className="rp-partner-body">{partnerDistillSlot}</div>}
    </div>
  ) : null;

  if (!process && configSlot && !isOpenInquiry) {
    return (
      <>
        {configSlot}
        {partnerSection}
      </>
    );
  }

  const latestRow = new Map<SeatId, SeatEntry>();
  const rewriteCounts = new Map<SeatId, number>();
  if (process) {
    for (const entry of process.entries) {
      if (entry.type === 'seat') {
        latestRow.set(entry.seat, entry);
      } else if (entry.code === 'rewrite' && entry.seat) {
        rewriteCounts.set(entry.seat, (rewriteCounts.get(entry.seat) ?? 0) + 1);
      }
    }
  }

  const channelModelBySeat = new Map<SeatId, string>();
  if (verdict) {
    for (const ch of verdict.audit.channels) {
      channelModelBySeat.set(ch.seat, ch.model);
    }
  }
  const serverModels = toServerSeatModels(bindings);

  const specById = new Map<SeatId, SeatSpec>();
  for (const s of seats) specById.set(s.id, s);

  const guestIds: SeatId[] = [];
  for (const s of seats) {
    if (isGuestSeat(s.id) && !guestIds.includes(s.id)) guestIds.push(s.id);
  }
  for (const id of latestRow.keys()) {
    if (isGuestSeat(id) && !guestIds.includes(id)) guestIds.push(id);
  }

  const activeCoreSeats: CoreSeat[] =
    isOpenInquiry && seats.length > 0
      ? seats.filter((s): s is SeatSpec & { id: CoreSeat } => isCoreSeat(s.id)).map((s) => s.id)
      : [...CORE_SEATS];

  const resolveModel = (id: SeatId): string => {
    const row = latestRow.get(id);
    if (row?.utterance?.model) return formatModelBadge(row.utterance.model, { isOfflineReplay });
    const ch = channelModelBySeat.get(id);
    if (ch) return formatModelBadge(ch, { isOfflineReplay });
    const specModel = specById.get(id)?.model?.primaryModel;
    if (specModel) return formatModelBadge(specModel, { isOfflineReplay });
    if (id in serverModels) {
      const m = serverModels[id as keyof typeof serverModels]?.primaryModel ?? 'claude-opus-5-5';
      return formatModelBadge(m, { isOfflineReplay });
    }
    return formatModelBadge('claude-opus-5-5', { isOfflineReplay });
  };

  const renderSeatRow = (id: SeatId) => {
    const row = latestRow.get(id);
    const u = row?.utterance ?? null;
    const rewrites = rewriteCounts.get(id) ?? 0;
    const spec = specById.get(id);
    const extPersona = spec?.persona as ExtendedPersonaCard | undefined;
    const model = resolveModel(id);
    const speaking = row?.status === 'running' || row?.status === 'rewriting';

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
    ) : row?.status === 'waiting' ? (
      <span className="stance s-none">{c.process.waiting}</span>
    ) : row?.status === 'absent' ? (
      <span className="stance s-none">{t('缺席', 'Away')}</span>
    ) : (
      <span className="stance s-none">—</span>
    );

    const content = (
      <>
        <span className="rp-seat-name">
          <span className="rp-seat-title">{seatName(id, seats, locale)}</span>
          {rewrites > 0 && (
            <span className="rp-rewrite-tag" title={t(`曾被要求重写 ${rewrites} 次`, `Revised ${rewrites}×`)}>
              {t(`重写×${rewrites}`, `Rev×${rewrites}`)}
            </span>
          )}
        </span>
        {tag}
        <span className="rp-seat-model" title={model}>
          {model}
        </span>
      </>
    );

    const tagline = plainAdvisorTagline(id, locale);
    return (
      <div key={id} className="rp-seat-wrap" title={tagline}>
        {u ? (
          <button type="button" className="rp-seat-row clickable" title={tagline} onClick={() => onOpenSeat(u.id)}>
            {content}
          </button>
        ) : (
          <div className="rp-seat-row" title={tagline}>
            {content}
          </div>
        )}
        <div className="rp-seat-sub">{tagline}</div>
        {(extPersona?.simulatedDisclaimer || extPersona?.fidelityPct !== undefined) && (
          <div className="rp-seat-sub">
            {extPersona?.simulatedDisclaimer && <span>{t('风格模拟，非本人观点', 'Style simulation, not real person')}</span>}
            {extPersona?.fidelityPct !== undefined && (
              <span className="rp-fidelity-tag num">
                {t(`与本人一致率 ${extPersona.fidelityPct}%`, `Match ${extPersona.fidelityPct}%`)}
              </span>
            )}
          </div>
        )}
        {spec?.focus && (
          <div className="rp-seat-sub">
            {t('本场关注：', 'Focus: ')}
            {spec.focus}
          </div>
        )}
      </div>
    );
  };

  const activeTpl =
    BILINGUAL_BUSINESS_TEMPLATES.find((tpl) => tpl.id === activeTemplateId) ?? BILINGUAL_BUSINESS_TEMPLATES[0];

  return (
    <div className="rp-seats">
      <div className="rp-tpl-bar">
        <div className="rp-tpl-head">
          <span>
            {t('当前配的班子：', 'Advisor setup: ')}
            {activeTpl.label[locale]}
          </span>
          {canSwitchTemplate && (
            <button type="button" className="rp-link-btn" onClick={() => setTplOpen((v) => !v)}>
              {tplOpen ? t('收起', 'Hide') : t('班子不对口？换一套 →', 'Switch setup →')}
            </button>
          )}
        </div>
        {tplOpen && canSwitchTemplate && onApplyBusinessTemplate && (
          <div className="rp-tpl-grid">
            {BILINGUAL_BUSINESS_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`capsule-btn${tpl.id === activeTpl.id ? ' on' : ''}`}
                disabled={savingTemplate}
                title={tpl.summary[locale]}
                onClick={() => {
                  void onApplyBusinessTemplate(tpl.id);
                  setTplOpen(false);
                }}
              >
                {tpl.label[locale]}
              </button>
            ))}
          </div>
        )}
      </div>

      {isOpenInquiry && (
        <div className="rp-notice">
          <span className="rp-notice-strong">{t('按你的事自动配的班子', 'Matched to your topic')}</span>
          <span className="rp-notice-sep">·</span>
          <span>
            {t(
              `已挑出 ${activeCoreSeats.length} 位主顾问 + ${guestIds.length} 位特邀顾问`,
              `${activeCoreSeats.length} core + ${guestIds.length} guest advisors`,
            )}
          </span>
        </div>
      )}
      <div className="rp-group-title">{t(`在场顾问（${activeCoreSeats.length}）`, `Core advisors (${activeCoreSeats.length})`)}</div>
      <div className="rp-seat-list">{activeCoreSeats.map((id) => renderSeatRow(id))}</div>

      {guestIds.length > 0 && (
        <>
          <div className="rp-group-title rp-group-guest">
            {t(`特邀顾问（${guestIds.length}）`, `Guest advisors (${guestIds.length})`)}
          </div>
          <div className="rp-seat-list">{guestIds.map((id) => renderSeatRow(id))}</div>
        </>
      )}

      {configSlot}
      {partnerSection}
    </div>
  );
}

function fmtSignedPct(val: number): string {
  if (val > 0) return `+${val}%`;
  return `${val}%`;
}

function LedgerTab({
  cashflow,
  revDelta,
  costDelta,
  currency,
  readOnly = false,
  onCurrencyChange,
  onRevDeltaChange,
  onCostDeltaChange,
  onResetDeltas,
}: {
  cashflow: CashflowProjection;
  revDelta: number;
  costDelta: number;
  currency: CurrencyCode;
  readOnly?: boolean;
  onCurrencyChange(c: CurrencyCode): void;
  onRevDeltaChange(v: number): void;
  onCostDeltaChange(v: number): void;
  onResetDeltas(): void;
}) {
  const { locale, t } = useAppPrefs();
  const money = (v: number) => formatMoney(v, currency, locale);
  const isModified = revDelta !== 0 || costDelta !== 0;
  const s = computeCashflowSummary(cashflow);

  const W = 372;
  const H = 196;
  const padL = 46;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx: number) => padL + (idx / 11) * plotW;
  const yOf = (val: number) => padT + ((s.yMax - val) / (s.yMax - s.yMin)) * plotH;

  const linePath = (arr: readonly number[]) =>
    arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const bandPath = [
    ...s.cumOptimistic.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`),
    ...[...s.cumPessimistic]
      .reverse()
      .map((v, ri) => {
        const i = 11 - ri;
        return `L${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`;
      }),
    'Z',
  ].join(' ');

  const zeroY = yOf(0);
  const stopY = s.stopLossCny > 0 ? yOf(-s.stopLossCny) : null;
  const xTicks = [0, 2, 5, 8, 11];
  const yTicks = [s.yMax, 0, s.yMin];
  const primaryBreachMonth = s.baseBreachMonth ?? s.pessimisticBreachMonth;
  const breachVal =
    s.baseBreachMonth !== null
      ? s.cumBase[s.baseBreachMonth - 1]
      : s.pessimisticBreachMonth !== null
        ? s.cumPessimistic[s.pessimisticBreachMonth - 1]
        : null;

  return (
    <div className="rp-ledger">
      <div className="tt-currency-bar">
        <span className="meta">{t('显示币种', 'Currency')}</span>
        <div className="tt-currency-pills" role="group" aria-label={t('切换账本币种', 'Switch currency')}>
          {CURRENCIES.map((cur) => (
            <button
              key={cur.code}
              type="button"
              className={`tt-cur-pill${currency === cur.code ? ' on' : ''}`}
              onClick={() => onCurrencyChange(cur.code)}
            >
              {cur.symbol} {cur.code}
            </button>
          ))}
        </div>
      </div>

      <div className="rp-sandbox">
        <div className="rp-sandbox-head">
          <span className="h">{t('假设沙盘 · 拨一拨看账本抗压度', 'Stress-test your numbers')}</span>
          <button type="button" className="rp-link-btn" disabled={readOnly || !isModified} onClick={onResetDeltas}>
            {t('恢复默认', 'Reset')}
          </button>
        </div>

        <label className="rp-slider-row">
          <div className="rp-slider-top">
            <span>{t('如果实际收入变化', 'If actual revenue changes')}</span>
            <span className={`num rp-slider-val${revDelta < 0 ? ' neg' : revDelta > 0 ? ' pos' : ''}`}>
              {fmtSignedPct(revDelta)}
            </span>
          </div>
          <input
            type="range"
            className="rp-range"
            aria-label={t('如果实际收入变化', 'Revenue change')}
            min={-40}
            max={40}
            step={5}
            disabled={readOnly}
            value={revDelta}
            onChange={(e) => onRevDeltaChange(Number(e.target.value))}
          />
        </label>

        <label className="rp-slider-row">
          <div className="rp-slider-top">
            <span>{t('如果成本超出/节约', 'If costs go up or down')}</span>
            <span className={`num rp-slider-val${costDelta > 0 ? ' neg' : costDelta < 0 ? ' pos' : ''}`}>
              {fmtSignedPct(costDelta)}
            </span>
          </div>
          <input
            type="range"
            className="rp-range"
            aria-label={t('如果成本超出/节约', 'Cost change')}
            min={-30}
            max={30}
            step={5}
            disabled={readOnly}
            value={costDelta}
            onChange={(e) => onCostDeltaChange(Number(e.target.value))}
          />
        </label>

        <div className={`rp-sandbox-status num${s.pessimisticBreachMonth !== null ? ' breached' : ' safe'}`}>
          {s.pessimisticBreachMonth !== null
            ? t(
                `按此假设，悲观情况将在第 ${s.pessimisticBreachMonth} 个月触及止损线`,
                `Under this stress test, worst case hits stop-loss in Month ${s.pessimisticBreachMonth}`,
              )
            : t('按此假设，悲观情况全程未触及止损线', 'Under this stress test, worst case stays above stop-loss all year')}
        </div>
      </div>

      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="n-label">{t('12 月累计（基准）', '12-mo net (base)')}</div>
          <div className="rp-kpi-val num">{money(s.baseTotal)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">{t('最差回撤点', 'Lowest dip')}</div>
          <div className={`rp-kpi-val num${s.worstDrawdown < 0 ? ' neg' : ''}`}>{money(s.worstDrawdown)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">{t('止损上限', 'Stop-loss cap')}</div>
          <div className="rp-kpi-val num">{money(s.stopLossCny)}</div>
        </div>
      </div>

      <div className="rp-chart-box">
        <div className="rp-chart-head">
          <span className="h">{t('12 个月累计税后净现金', '12-month cumulative net cash')}</span>
          {primaryBreachMonth !== null && (
            <span className="rp-breach-badge num">
              {t(`第 ${primaryBreachMonth} 个月触及止损`, `Breach at Mo ${primaryBreachMonth}`)}
            </span>
          )}
        </div>
        <svg className="ledger-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('12 个月累计税后净现金曲线图', '12-month cashflow chart')}>
          {yTicks.map((val, idx) => (
            <text key={idx} x={padL - 6} y={yOf(val) + 3} textAnchor="end" className="ledger-axis num">
              {formatAxisMoney(val, currency, locale)}
            </text>
          ))}

          <path d={bandPath} className="ledger-band" />
          <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="var(--line)" strokeWidth={1} />

          {stopY !== null && (
            <line
              x1={padL}
              x2={W - padR}
              y1={stopY}
              y2={stopY}
              stroke="var(--v-veto)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          )}

          <path d={linePath(s.cumOptimistic)} fill="none" stroke="var(--line-strong)" strokeWidth={1} />
          <path d={linePath(s.cumPessimistic)} fill="none" stroke="var(--line-strong)" strokeWidth={1} />
          <path d={linePath(s.cumBase)} fill="none" stroke="var(--fg-1)" strokeWidth={1.5} />

          {primaryBreachMonth !== null && breachVal !== null && (
            <circle cx={xOf(primaryBreachMonth - 1)} cy={yOf(breachVal)} r={3.5} fill="var(--v-veto)" />
          )}

          {xTicks.map((idx) => (
            <text key={idx} x={xOf(idx)} y={H - 6} textAnchor="middle" className="ledger-axis num">
              {t(`${idx + 1}月`, `M${idx + 1}`)}
            </text>
          ))}
        </svg>

        <div className="rp-legend">
          <span>
            <i className="lg-band" />
            {t('乐观–悲观区间', 'Best–worst range')}
          </span>
          <span>
            <i className="lg-base" />
            {t('基准累计', 'Base case')}
          </span>
          {s.stopLossCny > 0 && (
            <span>
              <i className="lg-stop" />
              {t(`止损线（-${money(s.stopLossCny)}）`, `Stop-loss (-${money(s.stopLossCny)})`)}
            </span>
          )}
        </div>
      </div>

      <h3 className="h">{t('季度累计节点（基准 / 悲观）', 'Quarterly checkpoints (base / downside)')}</h3>
      <table className="audit-table">
        <thead>
          <tr>
            <th>{t('月份', 'Month')}</th>
            <th>{t('基准累计', 'Base')}</th>
            <th>{t('悲观累计', 'Downside')}</th>
          </tr>
        </thead>
        <tbody>
          {[2, 5, 8, 11].map((idx) => (
            <tr key={idx}>
              <td className="num">{t(`第 ${idx + 1} 个月`, `Month ${idx + 1}`)}</td>
              <td className="num">{money(s.cumBase[idx])}</td>
              <td className="num">{money(s.cumPessimistic[idx])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AudienceTab({
  panel,
  draft,
  calibrationHistory,
  footerSlot,
}: {
  panel: ExtendedAudiencePanelSummary;
  draft: AudienceDraft | null;
  calibrationHistory: readonly CalibrationHistoryPoint[];
  footerSlot?: ReactNode;
}) {
  const { locale, isEn, currency, t } = useAppPrefs();
  const money = (v: number) => formatMoney(v, currency, locale);
  const intentLabels = isEn ? INTENT_LABELS_EN : INTENT_LABELS_ZH;
  const groupLabels = isEn ? DEEP_DIVE_GROUP_LABELS_EN : DEEP_DIVE_GROUP_LABELS_ZH;
  const credLabels = isEn ? CREDIBILITY_LABELS_EN : CREDIBILITY_LABELS_ZH;

  const lowPct = Math.round(panel.willingness.lower * 100);
  const highPct = Math.round(panel.willingness.upper * 100);
  const rawCalLabel = panel.willingness.calibratedLabel;
  const calLabel =
    panel.willingness.calibrationN > 0
      ? t(`已用真实数据校准 ${panel.willingness.calibrationN} 次`, `Calibrated ${panel.willingness.calibrationN}× with real tests`)
      : isEn && (!rawCalLabel || rawCalLabel.includes('未校准') || rawCalLabel.includes('经验初值'))
        ? 'Initial estimate (uncalibrated)'
        : rawCalLabel || t('经验初值（未校准）', 'Initial estimate (uncalibrated)');
  const simulationBadgeLabel =
    isEn && (!panel.label || panel.label.includes('模拟'))
      ? 'Simulation, not real proof'
      : panel.label || t('模拟，非实证', 'Simulation, not real proof');

  const groups: Array<'oppose' | 'hesitant' | 'instant_buy'> = ['oppose', 'hesitant', 'instant_buy'];
  const mergedHistory = [...(panel.calibrationHistory ?? []), ...calibrationHistory];
  const scoringMethodLabel =
    panel.scoringMethod === 'ssr-embedding' || panel.scoringMethod === 'ssr-lexical'
      ? t('语义贴合评分', 'Semantic Match Score')
      : panel.scoringMethod === 'direct-enum'
        ? t('直选意向评分', 'Direct Intent Score')
        : null;

  return (
    <div className="rp-audience">
      <div className="rp-notice">
        <span className="rp-notice-strong">{simulationBadgeLabel}</span>
        <span className="rp-notice-sep">·</span>
        <span className="num">{calLabel}</span>
        {scoringMethodLabel && (
          <>
            <span className="rp-notice-sep">·</span>
            <span className="rp-method-tag">{scoringMethodLabel}</span>
          </>
        )}
      </div>

      {panel.progress && panel.progress.total > 0 && (panel.progress.done ?? panel.progress.completed ?? 0) < panel.progress.total && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span>{panel.progress.stage || t('正在访谈模拟客户…', 'Interviewing simulated buyers…')}</span>
            <span className="num meta">
              {panel.progress.done ?? panel.progress.completed ?? 0} / {panel.progress.total}
            </span>
          </div>
          <div className="rp-bar-track sm">
            <div
              className="rp-bar-fill solid"
              style={{
                left: 0,
                width: `${Math.min(100, Math.round(((panel.progress.done ?? panel.progress.completed ?? 0) / panel.progress.total) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="rp-aud-card">
        <div className="rp-aud-row">
          <span className="n-label">{t('折算购买意愿区间', 'Adjusted buying intent range')}</span>
          <span className="rp-aud-range num">
            {lowPct}% – {highPct}%
          </span>
        </div>
        <div className="rp-bar-track" aria-label={t(`购买意愿区间 ${lowPct}% 到 ${highPct}%`, `Intent ${lowPct}% to ${highPct}%`)}>
          <div
            className="rp-bar-fill"
            style={{
              left: `${Math.max(0, Math.min(100, lowPct))}%`,
              width: `${Math.max(2, Math.min(100 - lowPct, highPct - lowPct))}%`,
            }}
          />
        </div>
        <div className="meta num">
          {t(
            `模拟样本 ${panel.sampleSize} 位 · 匹配目标客户 ${panel.inMarketCount} 位 · 已按真实转化折算`,
            `${panel.sampleSize} simulated · ${panel.inMarketCount} in-market · adjusted for real conversion`,
          )}
        </div>
      </div>

      {panel.channelComparison && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span className="n-label">{t('双模型购买意愿对照', 'Two-model intent check')}</span>
            <span className="meta num">
              {t(
                `相差 ${panel.channelComparison.diffPctPoints.toFixed(1)} 个百分点`,
                `${panel.channelComparison.diffPctPoints.toFixed(1)} pts apart`,
              )}
            </span>
          </div>
          <div className="rp-dual-bars">
            <div className="rp-dual-row">
              <span className="meta">{t('模型通道 A', 'Model A')}</span>
              <div className="rp-bar-track sm">
                <div className="rp-bar-fill solid" style={{ left: 0, width: `${Math.min(100, Math.round(panel.channelComparison.dshRate * 100))}%` }} />
              </div>
              <span className="num meta">{Math.round(panel.channelComparison.dshRate * 100)}%</span>
            </div>
            <div className="rp-dual-row">
              <span className="meta">{t('模型通道 B', 'Model B')}</span>
              <div className="rp-bar-track sm">
                <div className="rp-bar-fill" style={{ left: 0, width: `${Math.min(100, Math.round(panel.channelComparison.claudeRate * 100))}%` }} />
              </div>
              <span className="num meta">{Math.round(panel.channelComparison.claudeRate * 100)}%</span>
            </div>
          </div>
        </div>
      )}

      {panel.focusGroup && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span className="n-label">{t('焦点小组二轮泼冷水劝退率', 'Second-round pushback drop-off')}</span>
            <b className="num">
              {panel.focusGroup.persuasionDropPct !== undefined
                ? `${Math.round(panel.focusGroup.persuasionDropPct)}%`
                : panel.focusGroup.deterrentRate !== undefined
                  ? `${Math.round(panel.focusGroup.deterrentRate * 100)}%`
                  : panel.focusGroup.deterredCount !== undefined && panel.focusGroup.totalCount
                    ? `${Math.round((panel.focusGroup.deterredCount / panel.focusGroup.totalCount) * 100)}%`
                    : '—'}
            </b>
          </div>
          {panel.focusGroup.preUpper !== undefined && panel.focusGroup.postUpper !== undefined && (
            <div className="meta num">
              {t(
                `意愿上界变化：讨论前 ${Math.round(panel.focusGroup.preUpper * 100)}% → 讨论后 ${Math.round(panel.focusGroup.postUpper * 100)}%`,
                `Upper intent: ${Math.round(panel.focusGroup.preUpper * 100)}% → ${Math.round(panel.focusGroup.postUpper * 100)}% after critique`,
              )}
            </div>
          )}
          {(panel.focusGroup.topObjection || panel.focusGroup.summary) && (
            <div className="meta">
              {panel.focusGroup.topObjection
                ? t(`最致命劝退点：${panel.focusGroup.topObjection}`, `Top dealbreaker: ${panel.focusGroup.topObjection}`)
                : panel.focusGroup.summary}
            </div>
          )}
          {(() => {
            const items =
              panel.focusGroup.quotes ??
              panel.focusGroup.transcript?.map((tr) => ({
                speaker:
                  tr.role === 'skeptic'
                    ? t('泼冷水代表', 'Skeptic')
                    : tr.role === 'buyer'
                      ? t('原本想买', 'Early buyer')
                      : t('犹豫代表', 'Undecided'),
                quote: tr.quote,
              })) ??
              [];
            if (!items.length) return null;
            return (
              <div className="rp-fg-quotes">
                {items.slice(0, 3).map((q, i) => (
                  <div className="flipbox rp-quote" key={i}>
                    <div className="meta">{q.speaker}</div>
                    <div>“{q.quote}”</div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {draft && draft.segments.length > 0 && (
        <>
          <h3 className="h">{t('人群分段占比', 'Buyer mix')}</h3>
          <div className="rp-seg-list">
            {draft.segments.map((seg) => {
              const pct = Math.round(seg.share * 100);
              return (
                <div className="rp-seg-item" key={seg.id}>
                  <div className="rp-aud-row">
                    <span>
                      {seg.label}
                      {seg.estimated && <span className="rp-est-tag">{t('估算', 'Est.')}</span>}
                    </span>
                    <span className="num meta">{pct}%</span>
                  </div>
                  <div className="rp-bar-track sm">
                    <div className="rp-bar-fill solid" style={{ left: 0, width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {panel.priceRange && (
        <div className="rp-aud-card">
          <div className="n-label">{t('客户觉得划算的价格带', 'Price band buyers find fair')}</div>
          <div className="rp-price-grid num">
            <div>
              <span className="meta">{t('偏便宜下限', 'Too cheap below')}</span>
              <b>{money(panel.priceRange.pmc)}</b>
            </div>
            <div>
              <span className="meta">{t('最优价格点', 'Sweet spot')}</span>
              <b>{money(panel.priceRange.opp)}</b>
            </div>
            <div>
              <span className="meta">{t('偏贵上限', 'Too pricey above')}</span>
              <b>{money(panel.priceRange.pme)}</b>
            </div>
          </div>
        </div>
      )}

      {panel.priceCurve && panel.priceCurve.points.length >= 2 && (
        <PriceCurveMiniCard
          points={panel.priceCurve.points}
          peakPrice={panel.priceCurve.maxRevenuePrice ?? panel.priceCurve.peakPrice}
          maxTrialPrice={panel.priceCurve.maxTrialPrice}
        />
      )}

      {panel.warnings.length > 0 && (
        <div className="rp-warnings">
          <div className="h">{t('样本一致性提醒', 'Sample consistency notes')}</div>
          {panel.warnings.map((w, i) => (
            <div className="rp-warning-item" key={`${w.code}:${i}`}>
              {w.message}
            </div>
          ))}
        </div>
      )}

      {(panel.topTrustBlockers.length > 0 || panel.topAlternatives.length > 0) && (
        <dl className="kv">
          {panel.topTrustBlockers.length > 0 && (
            <Row label={t('主要顾虑', 'Top worries')}>{panel.topTrustBlockers.slice(0, 3).join(' / ')}</Row>
          )}
          {panel.topAlternatives.length > 0 && (
            <Row label={t('现有替代', 'Current alternatives')}>{panel.topAlternatives.slice(0, 3).join(' / ')}</Row>
          )}
        </dl>
      )}

      {panel.deepDives.length > 0 && (
        <>
          <h3 className="h">{t(`受访者深访引语（${panel.deepDives.length} 条）`, `Buyer quotes (${panel.deepDives.length})`)}</h3>
          {groups.map((g) => {
            const list = panel.deepDives.filter((d) => d.group === g);
            if (!list.length) return null;
            return (
              <div className="rp-dd-group" key={g}>
                <div className="rp-group-title">{groupLabels[g]}</div>
                {list.map((d) => (
                  <div className="flipbox rp-quote" key={d.sampleId}>
                    <div className="meta">
                      {d.profile} · {intentLabels[d.intent]}
                    </div>
                    <div>“{d.reason}”</div>
                    {d.trustBlocker && (
                      <div className="meta">
                        {t('顾虑：', 'Concern: ')}
                        {d.trustBlocker}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      {panel.sources.length > 0 && (
        <>
          <h3 className="h">{t('公开检索来源', 'Public references')}</h3>
          <ul className="rp-sources">
            {panel.sources.map((src, i) => {
              const safeHref = /^https?:\/\//i.test(src.url) ? src.url : undefined;
              return (
                <li key={i}>
                  <span className="rp-cred-tag">{credLabels[src.credibility]}</span>
                  {safeHref ? (
                    <a href={safeHref} target="_blank" rel="noreferrer">
                      {src.title}
                    </a>
                  ) : (
                    <span>{src.title}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {panel.test48h && (
        <div className="flipbox">
          <div className="meta">{t('48 小时最小验证建议', '48-hour quick test')}</div>
          <div>{panel.test48h.action}</div>
          <div className="meta">
            {t('观测指标：', 'Watch for: ')}
            {panel.test48h.metric}
          </div>
        </div>
      )}

      {mergedHistory.length > 0 && (
        <div className="rp-aud-card">
          <div className="n-label">{t('真实数据校准变化轨迹', 'Calibration history')}</div>
          <div className="rp-cal-history num">
            {mergedHistory.slice(-5).map((pt, idx) => (
              <div className="rp-aud-row" key={`${pt.at}:${idx}`}>
                <span className="meta">{t(`第 ${pt.n} 次实测`, `Test #${pt.n}`)}</span>
                <span>{t(`折算系数 ${pt.k.toFixed(2)}`, `Factor ${pt.k.toFixed(2)}`)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {footerSlot}
    </div>
  );
}

function PriceCurveMiniCard({
  points,
  peakPrice,
  maxTrialPrice,
}: {
  points: readonly { price: number; buyRate?: number; trialRate?: number; revenueIndex: number }[];
  peakPrice?: number;
  maxTrialPrice?: number;
}) {
  const { locale, currency, t } = useAppPrefs();
  const money = (v: number) => formatMoney(v, currency, locale);
  const W = 340;
  const H = 104;
  const padX = 20;
  const padY = 14;
  const maxRev = Math.max(1, ...points.map((p) => p.revenueIndex));
  const xOf = (i: number) => padX + (i / Math.max(1, points.length - 1)) * (W - padX * 2);
  const yBuy = (r: number) => H - padY - Math.max(0, Math.min(1, r)) * (H - padY * 2);
  const yRev = (v: number) => H - padY - (v / maxRev) * (H - padY * 2);

  const buyPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yBuy(p.trialRate ?? p.buyRate ?? 0).toFixed(1)}`)
    .join(' ');
  const revPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yRev(p.revenueIndex).toFixed(1)}`).join(' ');

  const peakPoint = points.reduce((best, cur) => (cur.revenueIndex > best.revenueIndex ? cur : best), points[0]);
  const peakLabel = peakPrice ?? peakPoint?.price;

  return (
    <div className="rp-aud-card">
      <div className="rp-aud-row">
        <span className="n-label">{t('价格与模拟营收曲线', 'Price vs. revenue curve')}</span>
        {peakLabel !== undefined && (
          <b className="num">{t(`预期营收峰值 ${money(peakLabel)}`, `Peak revenue at ${money(peakLabel)}`)}</b>
        )}
      </div>
      {maxTrialPrice !== undefined && (
        <div className="meta num">{t(`最高试用率价位约 ${money(maxTrialPrice)}`, `Highest trial rate near ${money(maxTrialPrice)}`)}</div>
      )}
      <svg className="ledger-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('价格与营收双曲线', 'Price and revenue chart')}>
        <path d={buyPath} fill="none" stroke="var(--line-strong)" strokeWidth={1.3} strokeDasharray="3 2" />
        <path d={revPath} fill="none" stroke="var(--accent)" strokeWidth={1.8} />
      </svg>
      <div className="rp-legend">
        <span>
          <i className="lg-base" />
          {t('预期营收指数', 'Revenue index')}
        </span>
        <span>
          <i className="lg-band" />
          {t('试用率曲线', 'Trial curve')}
        </span>
      </div>
    </div>
  );
}

function AuditTab({
  item,
  process,
  thread,
  snapshot,
  bmc,
  seats,
  rebuttals = [],
  onExport,
  exporting,
}: {
  item: VerdictItem;
  process: ProcessItem | null;
  thread: Thread | null;
  snapshot: ExtendedSessionSnapshot | null;
  bmc: BmcNineGridDiagnosis;
  seats: readonly SeatSpec[];
  rebuttals?: readonly SeatRebuttalRecord<SeatId>[];
  onExport(): void;
  exporting: boolean;
}) {
  const { locale, currency, t } = useAppPrefs();
  const c = getCopy(locale);
  const money = (v: number) => formatMoney(v, currency, locale);
  const { order, audit } = item;
  const q = order.quant;
  const earliest = order.predictions.length ? Math.min(...order.predictions.map((p) => p.dueAt)) : null;
  const rewriteNotes = process?.entries.filter((e): e is NoteEntry => e.type === 'note' && e.code === 'rewrite') ?? [];
  const rebuttalBlocks = Math.max(
    audit.rebuttalBlocks ?? 0,
    rebuttals.filter((r) => r.blockedSycophancy || r.lockedToOriginal).length,
  );
  const totalRebuttals = Math.max(audit.rebuttals?.length ?? 0, rebuttals.length);

  return (
    <div data-audit-detail="true">
      <div className="meta">
        {t('下面是给较真的人看的原始数据和方法出处', 'Raw data and method origins for readers who want full traceability')}
      </div>
      <div className="rp-audit-actions">
        <span className="meta">
          {t('复盘日：', 'Review dates: ')}
          {formatMonthDay(order.reviewDates.t30)} / {formatMonthDay(order.reviewDates.t90)}
        </span>
        <button type="button" className="btn ghost" onClick={onExport} disabled={exporting}>
          {exporting ? c.verdict.exporting : t('导出 Markdown', 'Export Markdown')}
        </button>
      </div>

      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="n-label">{c.verdict.stopLoss}</div>
          <div className="rp-kpi-val num">{money(item.stopLossCny)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">{c.verdict.allocation}</div>
          <div className="rp-kpi-val num">
            {item.verdict === 'blocked' || item.investPct === null ? '—' : `${item.investPct}%`}
          </div>
        </div>
      </div>

      <h3 className="h">
        {t(`什么情况下结论会变（${audit.flipThresholds.length} 条）`, `What would change this call (${audit.flipThresholds.length})`)}
      </h3>
      {audit.flipThresholds.map((f, i) => (
        <div className="flipbox" key={`${f.utteranceId}:${i}`}>
          <b>{seatName(f.seat, seats, locale)}</b>：<RichText text={f.condition} />
        </div>
      ))}

      <h3 className="h">{t('讨论质量把关记录', 'Quality checks')}</h3>
      <p className="audit-path">{audit.path.map((s) => c.process.phases[s]).join(' → ')}</p>
      <dl className="kv audit-kv">
        <Row label={c.drawer.labelRounds}>{c.drawer.rounds(audit.rounds)}</Row>
        <Row label={c.drawer.labelRewrites}>{c.drawer.rewrites(audit.rewrites)}</Row>
        <Row label={t('观点雷同重审', 'Duplicate-view checks')}>
          {audit.echoBlocks > 0
            ? t(`顾问观点高度雷同已重审 ${audit.echoBlocks} 次`, `Re-checked ${audit.echoBlocks}× for echoing`)
            : t('0 次', '0')}
        </Row>
        <Row label={t('无证据不改口校验', 'Evidence-required flips')}>
          {rebuttalBlocks > 0
            ? t(`已拦截 ${rebuttalBlocks} 次无证据改口（共追问 ${totalRebuttals} 次）`, `Held stance ${rebuttalBlocks}× out of ${totalRebuttals} pushbacks`)
            : totalRebuttals > 0
              ? t(`0 次拦截（共追问 ${totalRebuttals} 次）`, `0 held (${totalRebuttals} pushbacks)`)
              : t('0 次', '0')}
        </Row>
        <Row label={c.drawer.labelVetoes}>{c.drawer.vetoes(audit.vetoes.length)}</Row>
        <Row label={c.drawer.labelPredictions}>
          {earliest === null
            ? c.drawer.predictions(0, '—')
            : c.drawer.predictions(order.predictions.length, formatMonthDayOf(earliest))}
        </Row>
      </dl>

      <RsiAuditPanel snapshot={snapshot} thread={thread} bmc={bmc} />

      <h3 className="h">{c.drawer.seatTable}</h3>
      <table className="audit-table">
        <thead>
          <tr>
            {c.drawer.seatTableHead.map((h: string) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {audit.channels.map((ch, i) => (
            <tr key={i}>
              <td>{seatName(ch.seat, seats, locale)}</td>
              <td>
                {ch.model} · {ch.channel}
                {ch.degradedFrom ? ` (${c.drawer.degradedNote(String(ch.degradedFrom), ch.channel)})` : ''}
              </td>
              <td className="num">{formatSeconds(ch.latencyMs, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="h">{c.drawer.allConclusion}</h3>
      {audit.conclusion.map((line, i) => (
        <div className="flipbox" key={i}>
          <RichText text={line.sentence} />
          <span className="meta block">
            {c.verdict.refFrom(
              [...new Set(line.utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats, locale)))].join(
                locale === 'en-US' ? ', ' : '、',
              ),
            )}
          </span>
        </div>
      ))}

      <h3 className="h">{c.drawer.allPredictions}</h3>
      {order.predictions.map((p) => (
        <div className="flipbox" key={p.id}>
          <RichText text={p.statement} />
          <span className="meta block num">
            {c.drawer.predictionMeta(p.seat ? seatName(p.seat, seats, locale) : '—', p.prob, formatMonthDayOf(p.dueAt))}
          </span>
        </div>
      ))}

      <details className="rp-tech-details" data-audit-detail="true">
        <summary>{t('查看背后依据', 'Technical details')}</summary>
        <p className="meta">{t('下面是给较真的人看的原始数据和方法出处', 'Raw diagnostics and system snapshot')}</p>
        <dl className="kv audit-kv">
          <Row label={t('观点太雷同、打回重说', 'Echo rewrites')}>{t(`${audit.echoBlocks} 次`, `${audit.echoBlocks}×`)}</Row>
          {q && <Row label={c.drawer.regime}>{regimeName(q.regime, locale)}</Row>}
        </dl>
        {rewriteNotes.length > 0 && (
          <>
            <h3 className="h">{t('打回重说的原话', 'Revision notes')}</h3>
            {rewriteNotes.map((n) => (
              <div className="flipbox" key={n.id}>
                <b>{n.seat ? seatName(n.seat, seats, locale) : t('顾问', 'Advisor')}</b>：{(n.reasons ?? []).join('；')}
              </div>
            ))}
          </>
        )}
        <p className="snap">{c.drawer.snapshot(order.snapshotHash.slice(0, 12))}</p>
      </details>
    </div>
  );
}

function RsiAuditPanel({
  snapshot,
  thread,
  bmc,
}: {
  snapshot: ExtendedSessionSnapshot | null;
  thread: Thread | null;
  bmc: BmcNineGridDiagnosis;
}) {
  const { t } = useAppPrefs();
  const localBaseline = useMemo(() => computeLocalRsiStatus({ snapshot, thread, bmc }), [snapshot, thread, bmc]);
  const localBaselineRef = useRef(localBaseline);
  localBaselineRef.current = localBaseline;
  const [serverStatus, setServerStatus] = useState<NormalizedRsiStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getRsiStatus()
      .then((res) => {
        if (!alive) return;
        setServerStatus(normalizeRsiStatus(res, localBaselineRef.current));
      })
      .catch(() => {
        if (alive) setServerStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [snapshot?.id]);

  const active = serverStatus ?? localBaseline;

  const handleRunIterate = async () => {
    if (running) return;
    setRunning(true);
    setFeedback(null);
    try {
      const res = await iterateRsi(snapshot?.id ? { sessionId: snapshot.id } : {});
      const normalized = normalizeRsiStatus(res, localBaseline);
      setServerStatus(normalized);
      setFeedback(
        res.message ||
          (res.promotedCount && res.promotedCount > 0
            ? t(`历史案例校验通过，已启用 ${res.promotedCount} 条改进规则`, `Checks passed — enabled ${res.promotedCount} improvements`)
            : t('质量自检完成，状态已刷新', 'Quality check complete — status refreshed')),
      );
    } catch {
      const recomputed = computeLocalRsiStatus({ snapshot, thread, bmc, now: Date.now() });
      setServerStatus(recomputed);
      setFeedback(t('已完成本机会话 5 项质量复检', 'Completed local 5-point quality check'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rsi-panel" aria-label={t('决策质量自检', 'Quality self-check')}>
      <div className="rsi-head">
        <div>
          <h3 className="h" style={{ margin: 0 }}>
            {t('决策质量自检', 'Quality self-check')}
          </h3>
          <span className="meta">
            {active.source === 'server' ? t('已连接本机自检', 'Connected to local check') : t('本机会话实时核算', 'Computed locally')}
          </span>
        </div>
        <button type="button" className="btn ghost rp-btn-sm" disabled={running} onClick={() => void handleRunIterate()}>
          {running && <span className="spin" />}
          {running ? t('复检中…', 'Checking…') : t('立即运行质量复检', 'Run quality check')}
        </button>
      </div>

      <div className={`rsi-holdout ${active.holdoutGate.passed ? 'pass' : 'warn'}`}>
        <div className="rsi-holdout-top">
          <b>
            {t('拿过去的真实案例考过它：', 'Tested against past real cases: ')}
            {active.holdoutGate.passed ? t('通过', 'Passed') : t('还不够稳', 'Needs work')}
          </b>
          {active.holdoutGate.passedCases !== undefined && active.holdoutGate.totalCases !== undefined && (
            <span className="num">
              {active.holdoutGate.passedCases}/{active.holdoutGate.totalCases} {t('项通过', 'passed')}
            </span>
          )}
        </div>
        {active.holdoutGate.summary && <div className="rsi-holdout-desc">{active.holdoutGate.summary}</div>}
      </div>

      {feedback && (
        <div className="rsi-msg" role="status">
          {feedback}
        </div>
      )}

      {active.evolutions.length > 0 && (
        <div className="rsi-evo-sec">
          <div className="rsi-evo-head">{t('已生效的改进项', 'Active improvements')}</div>
          <div className="rsi-evo-list">
            {active.evolutions.slice(0, 4).map((evo, idx) => (
              <div className="rsi-evo-item" key={evo.id ?? idx}>
                <div className="rsi-evo-top">
                  <b>{evo.title ?? t(`改进规则 ${idx + 1}`, `Rule ${idx + 1}`)}</b>
                  {evo.targetModule && <span className="guide-k-tag">{evo.targetModule}</span>}
                </div>
                <div className="rsi-evo-summary">{evo.summary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <details className="rp-tech-details rsi-dim-details">
        <summary>{t('底层质量自检明细与 5 维指标（默认折叠）', '5-dimension diagnostics (collapsed)')}</summary>
        <div className="rsi-dim-list">
          {active.dimensions.map((dim) => (
            <div className="rsi-dim-row" key={dim.id}>
              <div className="rsi-dim-top">
                <span className="rsi-dim-label">{dim.label}</span>
                <span className={`rsi-dim-pct num st-${dim.status}`}>{Math.round(dim.score)}%</span>
              </div>
              <div className="rsi-bar-track" aria-hidden="true">
                <div className={`rsi-bar-fill st-${dim.status}`} style={{ width: `${Math.max(4, Math.min(100, dim.score))}%` }} />
              </div>
              <div className="rsi-dim-detail">{dim.detail}</div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
