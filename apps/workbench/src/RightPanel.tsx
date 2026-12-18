import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CORE_SEATS,
  isCoreSeat,
  isGuestSeat,
  type AudienceDraft,
  type BusinessTemplateId,
  type CashflowProjection,
  type CoreSeat,
  type DecisionMap as SharedDecisionMap,
  type ForkPremise,
  type ModelChannelBinding,
  type PurchaseIntent,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatSpec,
  type SeatUtterance,
} from '@arkhe/shared-contracts';
import { BUSINESS_TEMPLATES, getAdvisorTagline } from '@arkhe/core-engine';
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
import { getRsiStatus, iterateRsi } from './api';
import {
  buildBmcNineGrid,
  computeLocalRsiStatus,
  deriveSessionKnowledge,
  normalizeRsiStatus,
  type BmcNineGridDiagnosis,
  type NormalizedRsiStatus,
} from './bmcCanvas';
import { applyWhatIfCashflow, computeCashflowSummary, formatAxisCny } from './cashflow';
import { buildClientDecisionMap } from './decisionMap';
import { copy, regimeName, seatName } from './shellCopy';
import { formatCny, formatMonthDay, formatMonthDayOf, formatSeconds } from './format';
import { formatModelBadge } from './m19Helpers';
import { toServerSeatModels } from './seatModels';
import { ChevronLeftIcon, CloseIcon } from './icons';
import { RichText } from './RichText';
import { ChallengePanel } from './ChallengePanel';
import { DecisionMapTab } from './DecisionMapTab';
import { NotesTab } from './NotesTab';
import { ThinkingToolsPanel } from './ThinkingToolsPanel';
import { buildLinkedCashflow, createInitialLedgerState, type SingleLedgerState } from './thinkingTools';

export type RightPanelTab = 'tools' | 'seats' | 'map' | 'notes' | 'ledger' | 'audience' | 'audit';

export interface SeatDetailView {
  kind: 'seat';
  utterance: SeatUtterance<SeatId>;
  latencyMs: number | null;
  tokens: number | null;
  degradedFrom: string | null;
  /** 这个席位被打回重写的各次原因原文（保留技术原文供审计），按先后顺序 */
  rejects: string[][];
}

export interface RightPanelProps {
  open: boolean;
  overlay: boolean;
  activeTab: RightPanelTab;
  onTabChange(tab: RightPanelTab): void;
  mapSubView?: 'mindmap' | 'canvas';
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
  idea?: string;
  thinkingNote?: string;
  onThinkingNoteChange?(next: string): void;
  onExcerpt?(label: string, text: string): void;
  onFork?(premise: ForkPremise): void;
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
  /** 开跑前班子配置或校准入口 */
  seatsConfigSlot?: ReactNode;
  /** 合伙人分身三源提炼与 1v1 谈判练手入口 */
  partnerDistillSlot?: ReactNode;
  audienceFooterSlot?: ReactNode;
  onApplyBusinessTemplate?(templateId: BusinessTemplateId): Promise<boolean>;
  savingSeats?: boolean;
}

const TAB_LABELS: Record<RightPanelTab, string> = {
  tools: '帮我想',
  seats: '在场班子',
  map: '脑图与九宫格',
  notes: '笔记',
  ledger: '算细账',
  audience: '买家测价',
  audit: '背后依据',
};

const INTENT_LABELS: Record<PurchaseIntent, string> = {
  certain: '肯定买',
  probable: '大概率买',
  maybe: '看情况',
  unlikely: '不太会买',
  never: '不会买',
};

const DEEP_DIVE_GROUP_LABELS = {
  oppose: '最反对',
  hesitant: '犹豫中',
  instant_buy: '秒买',
} as const;

const CREDIBILITY_LABELS = {
  high: '高可信',
  medium: '中可信',
  low: '低可信',
} as const;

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
  idea = '',
  thinkingNote = '',
  onThinkingNoteChange,
  onExcerpt,
  onFork,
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
  audienceFooterSlot,
  onApplyBusinessTemplate,
  savingSeats = false,
}: RightPanelProps) {
  const verdict = thread?.items.find((i): i is VerdictItem => i.kind === 'verdict') ?? null;
  const process = thread?.items.find((i): i is ProcessItem => i.kind === 'process') ?? null;
  const [ledgerState, setLedgerState] = useState<SingleLedgerState>(() =>
    createInitialLedgerState({
      stopLossCny: snapshot?.stopLossCny,
      cashflow: verdict?.order.cashflow ?? null,
      calibrationK: calibrationOverride?.k ?? null,
    }),
  );
  useEffect(() => {
    setLedgerState(
      createInitialLedgerState({
        stopLossCny: snapshot?.stopLossCny,
        cashflow: verdict?.order.cashflow ?? null,
        calibrationK: calibrationOverride?.k ?? null,
      }),
    );
  }, [snapshot?.id, snapshot?.stopLossCny, calibrationOverride?.k]);
  const rawAudience = (thread?.audience ?? verdict?.order.audience ?? null) as ExtendedAudiencePanelSummary | null;
  const audience: ExtendedAudiencePanelSummary | null =
    rawAudience && calibrationOverride
      ? {
          ...rawAudience,
          willingness: {
            ...rawAudience.willingness,
            k: calibrationOverride.k,
            calibrationN: calibrationOverride.n,
            calibratedLabel: `已用真实数据校准 ${calibrationOverride.n} 次`,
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
  const detailTitle = detail ? seatName(detail.utterance.seat, seats) : '';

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
      aria-label="上下文面板"
      aria-hidden={!open}
    >
      <div className="d-grab" />
      {detail ? (
        <div className="d-head rp-detail-head">
          <button
            className="rp-back"
            type="button"
            onClick={onBackFromDetail}
            aria-label="返回页签"
          >
            <ChevronLeftIcon />
            <span>返回</span>
          </button>
          <span className="t">{detailTitle}</span>
          <button className="icon-btn" type="button" aria-label={copy.drawer.close} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      ) : (
        <div className="rp-tabs" role="tablist" aria-label="右侧面板页签">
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
                  <span>{TAB_LABELS[tab]}</span>
                  {badge !== null && badge > 0 && <span className="rp-tab-cnt num">{badge}</span>}
                </button>
              );
            })}
          </div>
          <button className="icon-btn" type="button" aria-label="收起右侧栏（⌘.）" title="收起右侧栏（⌘.）" onClick={onClose}>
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
            onLedgerChange={setLedgerState}
            baseCashflow={cashflow}
            onOpenBmcCanvas={() => onTabChange('map')}
          />
        ) : effectiveTab === 'seats' ? (
          <SeatsTab
            process={process}
            verdict={verdict}
            seats={seats}
            bindings={bindings}
            isOfflineReplay={isOfflineReplay}
            isOpenInquiry={snapshot?.mode === 'open_inquiry'}
            activeTemplateId={snapshot?.businessTemplateId}
            canSwitchTemplate={!process && Boolean(onApplyBusinessTemplate)}
            savingTemplate={savingSeats}
            onApplyBusinessTemplate={onApplyBusinessTemplate}
            onOpenSeat={onOpenSeat}
            configSlot={seatsConfigSlot}
            partnerDistillSlot={partnerDistillSlot}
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
            onRevDeltaChange={(v) => setLedgerState((prev) => ({ ...prev, revenueDeltaPct: v }))}
            onCostDeltaChange={(v) => setLedgerState((prev) => ({ ...prev, costDeltaPct: v }))}
            onResetDeltas={() => setLedgerState((prev) => ({ ...prev, revenueDeltaPct: 0, costDeltaPct: 0 }))}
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
              <span className="rp-notice-strong">讨论前质量自检</span>
              <span className="rp-notice-sep">·</span>
              <span>顾问团正式出结论后，这里会自动补全每位顾问在什么情况下会改口，以及他们的依据</span>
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
  const u = view.utterance;
  const extPersona = seatSpec?.persona as ExtendedPersonaCard | undefined;
  return (
    <>
      <div className="row">
        {u.veto ? (
          <span className="stance s-veto">{copy.process.veto}</span>
        ) : (
          <span className={`stance s-${u.stance}`}>{copy.process.stance[u.stance]}</span>
        )}
        <span className="meta">{copy.drawer.round(u.round, u.attempt + 1)}</span>
        {extPersona?.simulatedDisclaimer && (
          <span className="rp-disclaimer-tag">风格模拟，非本人观点</span>
        )}
        {extPersona?.fidelityPct !== undefined && (
          <span
            className={`rp-fidelity-tag num${
              extPersona.lowFidelityWarning || extPersona.fidelityPct < 70 ? ' low' : ''
            }`}
          >
            与本人一致率 {extPersona.fidelityPct}%
            {extPersona.lowFidelityWarning || extPersona.fidelityPct < 70 ? '（<70% 仅供参考）' : ''}
          </span>
        )}
      </div>
      {(extPersona?.lowFidelityWarning || (extPersona?.fidelityPct !== undefined && extPersona.fidelityPct < 70)) && (
        <div className="rp-fidelity-warn">
          {extPersona.disclaimer ?? `与本人一致率 ${extPersona.fidelityPct}%（<70%），仅供参考，仅限无否决权列席`}
        </div>
      )}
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

      <dl className="kv">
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
        {u.veto && <Row label={copy.drawer.ruleIds}>{u.veto.ruleIds.join('、')}</Row>}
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
}: {
  process: ProcessItem | null;
  verdict: VerdictItem | null;
  seats: readonly SeatSpec[];
  bindings: readonly ModelChannelBinding[];
  isOfflineReplay?: boolean;
  isOpenInquiry?: boolean;
  activeTemplateId?: BusinessTemplateId;
  canSwitchTemplate?: boolean;
  savingTemplate?: boolean;
  onApplyBusinessTemplate?(templateId: BusinessTemplateId): Promise<boolean>;
  onOpenSeat(utteranceId: string): void;
  configSlot?: ReactNode;
  partnerDistillSlot?: ReactNode;
}) {
  const [tplOpen, setTplOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState(false);
  const partnerSection = partnerDistillSlot ? (
    <div className="rp-partner-section">
      <button
        type="button"
        className={`btn ghost rp-partner-toggle${partnerOpen ? ' active' : ''}`}
        aria-expanded={partnerOpen}
        onClick={() => setPartnerOpen((v) => !v)}
      >
        <span>{partnerOpen ? '收起合伙人分身与谈判练手' : '建合伙人分身 / 提前练谈判 →'}</span>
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
    for (const c of verdict.audit.channels) {
      channelModelBySeat.set(c.seat, c.model);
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

  const activeCoreSeats: CoreSeat[] = isOpenInquiry && seats.length > 0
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
        <span className="stance s-veto">{copy.process.veto}</span>
      ) : (
        <span className={`stance s-${u.stance}`}>{copy.process.stance[u.stance]}</span>
      )
    ) : speaking ? (
      <span className="dots" aria-label={copy.process.speaking}>
        <i />
        <i />
        <i />
      </span>
    ) : row?.status === 'waiting' ? (
      <span className="stance s-none">{copy.process.waiting}</span>
    ) : row?.status === 'absent' ? (
      <span className="stance s-none">缺席</span>
    ) : (
      <span className="stance s-none">—</span>
    );

    const content = (
      <>
        <span className="rp-seat-name">
          <span className="rp-seat-title">{seatName(id, seats)}</span>
          {rewrites > 0 && (
            <span className="rp-rewrite-tag" title={`曾被要求重写 ${rewrites} 次`}>
              重写×{rewrites}
            </span>
          )}
        </span>
        {tag}
        <span className="rp-seat-model" title={model}>
          {model}
        </span>
      </>
    );

    const tagline = getAdvisorTagline(id);
    return (
      <div key={id} className="rp-seat-wrap" title={tagline}>
        {u ? (
          <button type="button" className="rp-seat-row clickable" title={tagline} onClick={() => onOpenSeat(u.id)}>
            {content}
          </button>
        ) : (
          <div className="rp-seat-row" title={tagline}>{content}</div>
        )}
        <div className="rp-seat-sub">{tagline}</div>
        {(extPersona?.simulatedDisclaimer || extPersona?.fidelityPct !== undefined) && (
          <div className="rp-seat-sub">
            {extPersona?.simulatedDisclaimer && <span>风格模拟，非本人观点</span>}
            {extPersona?.fidelityPct !== undefined && (
              <span className="rp-fidelity-tag num">与本人一致率 {extPersona.fidelityPct}%</span>
            )}
          </div>
        )}
        {spec?.focus && <div className="rp-seat-sub">本场关注：{spec.focus}</div>}
      </div>
    );
  };

  const activeTpl = BUSINESS_TEMPLATES.find((t) => t.id === activeTemplateId) ?? BUSINESS_TEMPLATES[0];

  return (
    <div className="rp-seats">
      <div className="rp-tpl-bar">
        <div className="rp-tpl-head">
          <span>当前配的班子：{activeTpl.label}</span>
          {canSwitchTemplate && (
            <button
              type="button"
              className="rp-link-btn"
              onClick={() => setTplOpen((v) => !v)}
            >
              {tplOpen ? '收起' : '班子不对口？换一套 →'}
            </button>
          )}
        </div>
        {tplOpen && canSwitchTemplate && onApplyBusinessTemplate && (
          <div className="rp-tpl-grid">
            {BUSINESS_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`capsule-btn${tpl.id === activeTpl.id ? ' on' : ''}`}
                disabled={savingTemplate}
                title={tpl.summary}
                onClick={() => {
                  void onApplyBusinessTemplate(tpl.id);
                  setTplOpen(false);
                }}
              >
                {tpl.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {isOpenInquiry && (
        <div className="rp-notice">
          <span className="rp-notice-strong">按你的事自动配的班子</span>
          <span className="rp-notice-sep">·</span>
          <span>已挑出 {activeCoreSeats.length} 位主顾问 + {guestIds.length} 位特邀顾问</span>
        </div>
      )}
      <div className="rp-group-title">在场顾问（{activeCoreSeats.length}）</div>
      <div className="rp-seat-list">{activeCoreSeats.map((id) => renderSeatRow(id))}</div>

      {guestIds.length > 0 && (
        <>
          <div className="rp-group-title rp-group-guest">特邀顾问（{guestIds.length}）</div>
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
  onRevDeltaChange,
  onCostDeltaChange,
  onResetDeltas,
}: {
  cashflow: CashflowProjection;
  revDelta: number;
  costDelta: number;
  onRevDeltaChange(v: number): void;
  onCostDeltaChange(v: number): void;
  onResetDeltas(): void;
}) {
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
      {/* M1.8 What-If 财务假设滑块沙盘 */}
      <div className="rp-sandbox">
        <div className="rp-sandbox-head">
          <span className="h">假设沙盘 · 拨一拨看账本抗压度</span>
          <button
            type="button"
            className="rp-link-btn"
            disabled={!isModified}
            onClick={onResetDeltas}
          >
            恢复默认
          </button>
        </div>

        <label className="rp-slider-row">
          <div className="rp-slider-top">
            <span>如果实际收入变化</span>
            <span className={`num rp-slider-val${revDelta < 0 ? ' neg' : revDelta > 0 ? ' pos' : ''}`}>
              {fmtSignedPct(revDelta)}
            </span>
          </div>
          <input
            type="range"
            className="rp-range"
            aria-label="如果实际收入变化"
            min={-40}
            max={40}
            step={5}
            value={revDelta}
            onChange={(e) => onRevDeltaChange(Number(e.target.value))}
          />
        </label>

        <label className="rp-slider-row">
          <div className="rp-slider-top">
            <span>如果成本超出/节约</span>
            <span className={`num rp-slider-val${costDelta > 0 ? ' neg' : costDelta < 0 ? ' pos' : ''}`}>
              {fmtSignedPct(costDelta)}
            </span>
          </div>
          <input
            type="range"
            className="rp-range"
            aria-label="如果成本超出/节约"
            min={-30}
            max={30}
            step={5}
            value={costDelta}
            onChange={(e) => onCostDeltaChange(Number(e.target.value))}
          />
        </label>

        <div className={`rp-sandbox-status num${s.pessimisticBreachMonth !== null ? ' breached' : ' safe'}`}>
          {s.pessimisticBreachMonth !== null
            ? `按此假设，悲观情况将在第 ${s.pessimisticBreachMonth} 个月触及止损线`
            : '按此假设，悲观情况全程未触及止损线'}
        </div>
      </div>

      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="n-label">12 月累计（基准）</div>
          <div className="rp-kpi-val num">{formatCny(s.baseTotal)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">最差回撤点</div>
          <div className={`rp-kpi-val num${s.worstDrawdown < 0 ? ' neg' : ''}`}>{formatCny(s.worstDrawdown)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">止损上限</div>
          <div className="rp-kpi-val num">{formatCny(s.stopLossCny)}</div>
        </div>
      </div>

      <div className="rp-chart-box">
        <div className="rp-chart-head">
          <span className="h">12 个月累计税后净现金</span>
          {primaryBreachMonth !== null && (
            <span className="rp-breach-badge num">第 {primaryBreachMonth} 个月触及止损</span>
          )}
        </div>
        <svg className="ledger-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="12 个月累计税后净现金曲线图">
          {yTicks.map((val, idx) => (
            <text
              key={idx}
              x={padL - 6}
              y={yOf(val) + 3}
              textAnchor="end"
              className="ledger-axis num"
            >
              {formatAxisCny(val)}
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
            <circle
              cx={xOf(primaryBreachMonth - 1)}
              cy={yOf(breachVal)}
              r={3.5}
              fill="var(--v-veto)"
            />
          )}

          {xTicks.map((idx) => (
            <text
              key={idx}
              x={xOf(idx)}
              y={H - 6}
              textAnchor="middle"
              className="ledger-axis num"
            >
              {idx + 1}月
            </text>
          ))}
        </svg>

        <div className="rp-legend">
          <span>
            <i className="lg-band" />
            乐观–悲观区间
          </span>
          <span>
            <i className="lg-base" />
            基准累计
          </span>
          {s.stopLossCny > 0 && (
            <span>
              <i className="lg-stop" />
              止损线（-{formatCny(s.stopLossCny)}）
            </span>
          )}
        </div>
      </div>

      <h3 className="h">季度累计节点（基准 / 悲观）</h3>
      <table className="audit-table">
        <thead>
          <tr>
            <th>月份</th>
            <th>基准累计</th>
            <th>悲观累计</th>
          </tr>
        </thead>
        <tbody>
          {[2, 5, 8, 11].map((idx) => (
            <tr key={idx}>
              <td className="num">第 {idx + 1} 个月</td>
              <td className="num">{formatCny(s.cumBase[idx])}</td>
              <td className="num">{formatCny(s.cumPessimistic[idx])}</td>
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
  const lowPct = Math.round(panel.willingness.lower * 100);
  const highPct = Math.round(panel.willingness.upper * 100);
  const calLabel =
    panel.willingness.calibrationN > 0
      ? `已用真实数据校准 ${panel.willingness.calibrationN} 次`
      : panel.willingness.calibratedLabel || '经验初值（未校准）';

  const groups: Array<'oppose' | 'hesitant' | 'instant_buy'> = ['oppose', 'hesitant', 'instant_buy'];
  const mergedHistory = [...(panel.calibrationHistory ?? []), ...calibrationHistory];
  const scoringMethodLabel =
    panel.scoringMethod === 'ssr-embedding'
      ? 'SSR 语义向量评分'
      : panel.scoringMethod === 'ssr-lexical'
        ? 'SSR 语义锚点评分'
        : panel.scoringMethod === 'direct-enum'
          ? '直选意向评分'
          : null;

  return (
    <div className="rp-audience">
      <div className="rp-notice">
        <span className="rp-notice-strong">{panel.label || '模拟，非实证'}</span>
        <span className="rp-notice-sep">·</span>
        <span className="num">{calLabel}</span>
        {scoringMethodLabel && (
          <>
            <span className="rp-notice-sep">·</span>
            <span className="rp-method-tag">{scoringMethodLabel}</span>
          </>
        )}
      </div>

      {/* 模拟进行中进度提示（若后端下发 progress） */}
      {panel.progress && panel.progress.total > 0 && (panel.progress.done ?? panel.progress.completed ?? 0) < panel.progress.total && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span>{panel.progress.stage || '正在访谈模拟客户…'}</span>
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
          <span className="n-label">折算购买意愿区间</span>
          <span className="rp-aud-range num">
            {lowPct}% – {highPct}%
          </span>
        </div>
        <div className="rp-bar-track" aria-label={`购买意愿区间 ${lowPct}% 到 ${highPct}%`}>
          <div
            className="rp-bar-fill"
            style={{
              left: `${Math.max(0, Math.min(100, lowPct))}%`,
              width: `${Math.max(2, Math.min(100 - lowPct, highPct - lowPct))}%`,
            }}
          />
        </div>
        <div className="meta num">
          模拟样本 {panel.sampleSize} 位 · 匹配目标客户 {panel.inMarketCount} 位 · 已按真实转化折算
        </div>
      </div>

      {/* 双模型购买率分歧对照条 */}
      {panel.channelComparison && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span className="n-label">双模型购买意愿对照</span>
            <span className="meta num">相差 {panel.channelComparison.diffPctPoints.toFixed(1)} 个百分点</span>
          </div>
          <div className="rp-dual-bars">
            <div className="rp-dual-row">
              <span className="meta">模型通道 A</span>
              <div className="rp-bar-track sm">
                <div className="rp-bar-fill solid" style={{ left: 0, width: `${Math.min(100, Math.round(panel.channelComparison.dshRate * 100))}%` }} />
              </div>
              <span className="num meta">{Math.round(panel.channelComparison.dshRate * 100)}%</span>
            </div>
            <div className="rp-dual-row">
              <span className="meta">模型通道 B</span>
              <div className="rp-bar-track sm">
                <div className="rp-bar-fill" style={{ left: 0, width: `${Math.min(100, Math.round(panel.channelComparison.claudeRate * 100))}%` }} />
              </div>
              <span className="num meta">{Math.round(panel.channelComparison.claudeRate * 100)}%</span>
            </div>
          </div>
        </div>
      )}

      {/* 焦点小组二轮泼冷水劝退率卡片 */}
      {panel.focusGroup && (
        <div className="rp-aud-card">
          <div className="rp-aud-row">
            <span className="n-label">焦点小组二轮泼冷水劝退率</span>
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
              意愿上界变化：讨论前 {Math.round(panel.focusGroup.preUpper * 100)}% → 讨论后 {Math.round(panel.focusGroup.postUpper * 100)}%
            </div>
          )}
          {(panel.focusGroup.topObjection || panel.focusGroup.summary) && (
            <div className="meta">
              {panel.focusGroup.topObjection ? `最致命劝退点：${panel.focusGroup.topObjection}` : panel.focusGroup.summary}
            </div>
          )}
          {(() => {
            const items =
              panel.focusGroup.quotes ??
              panel.focusGroup.transcript?.map((t) => ({
                speaker: t.role === 'skeptic' ? '泼冷水代表' : t.role === 'buyer' ? '原本想买' : '犹豫代表',
                quote: t.quote,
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
          <h3 className="h">人群分段占比</h3>
          <div className="rp-seg-list">
            {draft.segments.map((seg) => {
              const pct = Math.round(seg.share * 100);
              return (
                <div className="rp-seg-item" key={seg.id}>
                  <div className="rp-aud-row">
                    <span>
                      {seg.label}
                      {seg.estimated && <span className="rp-est-tag">估算</span>}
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
          <div className="n-label">客户觉得划算的价格带</div>
          <div className="rp-price-grid num">
            <div>
              <span className="meta">偏便宜下限</span>
              <b>{formatCny(panel.priceRange.pmc)}</b>
            </div>
            <div>
              <span className="meta">最优价格点</span>
              <b>{formatCny(panel.priceRange.opp)}</b>
            </div>
            <div>
              <span className="meta">偏贵上限</span>
              <b>{formatCny(panel.priceRange.pme)}</b>
            </div>
          </div>
        </div>
      )}

      {/* 价格—营收双曲线峰值提示 */}
      {panel.priceCurve && panel.priceCurve.points.length >= 2 && (
        <PriceCurveMiniCard
          points={panel.priceCurve.points}
          peakPrice={panel.priceCurve.maxRevenuePrice ?? panel.priceCurve.peakPrice}
          maxTrialPrice={panel.priceCurve.maxTrialPrice}
        />
      )}

      {panel.warnings.length > 0 && (
        <div className="rp-warnings">
          <div className="h">样本一致性提醒</div>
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
            <Row label="主要顾虑">{panel.topTrustBlockers.slice(0, 3).join('、')}</Row>
          )}
          {panel.topAlternatives.length > 0 && (
            <Row label="现有替代">{panel.topAlternatives.slice(0, 3).join('、')}</Row>
          )}
        </dl>
      )}

      {panel.deepDives.length > 0 && (
        <>
          <h3 className="h">受访者深访引语（{panel.deepDives.length} 条）</h3>
          {groups.map((g) => {
            const list = panel.deepDives.filter((d) => d.group === g);
            if (!list.length) return null;
            return (
              <div className="rp-dd-group" key={g}>
                <div className="rp-group-title">{DEEP_DIVE_GROUP_LABELS[g]}</div>
                {list.map((d) => (
                  <div className="flipbox rp-quote" key={d.sampleId}>
                    <div className="meta">
                      {d.profile} · {INTENT_LABELS[d.intent]}
                    </div>
                    <div>“{d.reason}”</div>
                    {d.trustBlocker && <div className="meta">顾虑：{d.trustBlocker}</div>}
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      {panel.sources.length > 0 && (
        <>
          <h3 className="h">公开检索来源</h3>
          <ul className="rp-sources">
            {panel.sources.map((src, i) => {
              const safeHref = /^https?:\/\//i.test(src.url) ? src.url : undefined;
              return (
                <li key={i}>
                  <span className="rp-cred-tag">{CREDIBILITY_LABELS[src.credibility]}</span>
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
          <div className="meta">48 小时最小验证建议</div>
          <div>{panel.test48h.action}</div>
          <div className="meta">观测指标：{panel.test48h.metric}</div>
        </div>
      )}

      {/* 校准轨迹 */}
      {mergedHistory.length > 0 && (
        <div className="rp-aud-card">
          <div className="n-label">真实数据校准变化轨迹</div>
          <div className="rp-cal-history num">
            {mergedHistory.slice(-5).map((pt, idx) => (
              <div className="rp-aud-row" key={`${pt.at}:${idx}`}>
                <span className="meta">第 {pt.n} 次实测</span>
                <span>折算系数 {pt.k.toFixed(2)}</span>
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

  const peakPoint =
    points.reduce((best, cur) => (cur.revenueIndex > best.revenueIndex ? cur : best), points[0]);
  const peakLabel = peakPrice ?? peakPoint?.price;

  return (
    <div className="rp-aud-card">
      <div className="rp-aud-row">
        <span className="n-label">价格与模拟营收曲线</span>
        {peakLabel !== undefined && <b className="num">预期营收峰值 {formatCny(peakLabel)}</b>}
      </div>
      {maxTrialPrice !== undefined && (
        <div className="meta num">最高试用率价位约 {formatCny(maxTrialPrice)}</div>
      )}
      <svg className="ledger-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="价格与营收双曲线">
        <path d={buyPath} fill="none" stroke="var(--line-strong)" strokeWidth={1.3} strokeDasharray="3 2" />
        <path d={revPath} fill="none" stroke="var(--accent)" strokeWidth={1.8} />
      </svg>
      <div className="rp-legend">
        <span><i className="lg-base" />预期营收指数</span>
        <span><i className="lg-band" />试用率曲线</span>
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
  const { order, audit } = item;
  const q = order.quant;
  const earliest = order.predictions.length ? Math.min(...order.predictions.map((p) => p.dueAt)) : null;
  const rewriteNotes = (process?.entries.filter((e): e is NoteEntry => e.type === 'note' && e.code === 'rewrite') ?? []);
  const rebuttalBlocks = Math.max(
    audit.rebuttalBlocks ?? 0,
    rebuttals.filter((r) => r.blockedSycophancy || r.lockedToOriginal).length,
  );
  const totalRebuttals = Math.max(audit.rebuttals?.length ?? 0, rebuttals.length);

  return (
    <div data-audit-detail="true">
      <div className="meta">下面是给较真的人看的原始数据和方法出处</div>
      <div className="rp-audit-actions">
        <span className="meta">
          复盘日：{formatMonthDay(order.reviewDates.t30)}、{formatMonthDay(order.reviewDates.t90)}
        </span>
        <button type="button" className="btn ghost" onClick={onExport} disabled={exporting}>
          {exporting ? copy.verdict.exporting : '导出 Markdown'}
        </button>
      </div>

      {/* 审计页只留止损与投入上限，界面不再出现任何评分数字 */}
      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="n-label">{copy.verdict.stopLoss}</div>
          <div className="rp-kpi-val num">{formatCny(item.stopLossCny)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">{copy.verdict.allocation}</div>
          <div className="rp-kpi-val num">
            {item.verdict === 'blocked' || item.investPct === null ? '—' : `${item.investPct}%`}
          </div>
        </div>
      </div>

      <h3 className="h">什么情况下结论会变（{audit.flipThresholds.length} 条）</h3>
      {audit.flipThresholds.map((f, i) => (
        <div className="flipbox" key={`${f.utteranceId}:${i}`}>
          <b>{seatName(f.seat, seats)}</b>：<RichText text={f.condition} />
        </div>
      ))}

      <h3 className="h">讨论质量把关记录</h3>
      <p className="audit-path">{audit.path.map((s) => copy.process.phases[s]).join(' → ')}</p>
      <dl className="kv audit-kv">
        <Row label={copy.drawer.labelRounds}>{copy.drawer.rounds(audit.rounds)}</Row>
        <Row label={copy.drawer.labelRewrites}>{copy.drawer.rewrites(audit.rewrites)}</Row>
        <Row label="观点雷同重审">{audit.echoBlocks > 0 ? `顾问观点高度雷同已重审 ${audit.echoBlocks} 次` : '0 次'}</Row>
        <Row label="反滑跪证据锁">
          {rebuttalBlocks > 0
            ? `已拦截 ${rebuttalBlocks} 次无证据改口（共追问 ${totalRebuttals} 次）`
            : totalRebuttals > 0
              ? `0 次拦截（共追问 ${totalRebuttals} 次）`
              : '0 次'}
        </Row>
        <Row label={copy.drawer.labelVetoes}>{copy.drawer.vetoes(audit.vetoes.length)}</Row>
        <Row label={copy.drawer.labelPredictions}>
          {earliest === null ? copy.drawer.predictions(0, '—') : copy.drawer.predictions(order.predictions.length, formatMonthDayOf(earliest))}
        </Row>
      </dl>

      {/* M2.1 RSI 自迭代与 5 维质量体检面板 */}
      <RsiAuditPanel snapshot={snapshot} thread={thread} bmc={bmc} />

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

      {/* 专业/学术术语与原始底层明细：严格收在背后依据折叠区 */}
      <details className="rp-tech-details" data-audit-detail="true">
        <summary>查看背后依据</summary>
        <p className="meta">下面是给较真的人看的原始数据和方法出处</p>
        <dl className="kv audit-kv">
          <Row label="观点太雷同、打回重说">{audit.echoBlocks} 次</Row>
          {q && <Row label={copy.drawer.regime}>{regimeName(q.regime)}</Row>}
        </dl>
        {rewriteNotes.length > 0 && (
          <>
            <h3 className="h">打回重说的原话</h3>
            {rewriteNotes.map((n) => (
              <div className="flipbox" key={n.id}>
                <b>{n.seat ? seatName(n.seat, seats) : '顾问'}</b>：{(n.reasons ?? []).join('；')}
              </div>
            ))}
          </>
        )}
        <p className="snap">{copy.drawer.snapshot(order.snapshotHash.slice(0, 12))}</p>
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
  const localBaseline = useMemo(
    () => computeLocalRsiStatus({ snapshot, thread, bmc }),
    [snapshot, thread, bmc],
  );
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
        // 离线或后端 /api/rsi/status 尚未挂载（404）时优雅使用本地实时 5 维质量体检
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
        res.message
          || (res.promotedCount && res.promotedCount > 0
            ? `留出集校验通过，已晋升 ${res.promotedCount} 条演进规则`
            : 'RSI 自迭代校验完成，状态已刷新'),
      );
    } catch {
      const recomputed = computeLocalRsiStatus({ snapshot, thread, bmc, now: Date.now() });
      setServerStatus(recomputed);
      setFeedback('已完成本机会话 5 维质量复检（后端自迭代接口暂未挂载）');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rsi-panel" aria-label="决策质量自检与系统演进">
      <div className="rsi-head">
        <div>
          <h3 className="h" style={{ margin: 0 }}>决策质量自检与系统演进</h3>
          <span className="meta">
            {active.source === 'server' ? '已连接本机自检引擎' : '本机会话实时核算'}
          </span>
        </div>
        <button
          type="button"
          className="btn ghost rp-btn-sm"
          disabled={running}
          onClick={() => void handleRunIterate()}
        >
          {running && <span className="spin" />}
          {running ? '复检中…' : '立即运行质量复检'}
        </button>
      </div>

      {/* 历史盲测门禁状态（主审计区不裸露打分条，只给清晰结论与通过用例数） */}
      <div className={`rsi-holdout ${active.holdoutGate.passed ? 'pass' : 'warn'}`}>
        <div className="rsi-holdout-top">
          <b>拿过去的真实案例考过它：{active.holdoutGate.passed ? '通过' : '还不够稳'}</b>
          {active.holdoutGate.passedCases !== undefined && active.holdoutGate.totalCases !== undefined && (
            <span className="num">
              {active.holdoutGate.passedCases}/{active.holdoutGate.totalCases} 项通过
            </span>
          )}
        </div>
        {active.holdoutGate.summary && <div className="rsi-holdout-desc">{active.holdoutGate.summary}</div>}
      </div>

      {feedback && <div className="rsi-msg" role="status">{feedback}</div>}

      {/* 最近晋升的知识与规则演进条目 */}
      {active.evolutions.length > 0 && (
        <div className="rsi-evo-sec">
          <div className="rsi-evo-head">已生效的规则演进</div>
          <div className="rsi-evo-list">
            {active.evolutions.slice(0, 4).map((evo, idx) => (
              <div className="rsi-evo-item" key={evo.id ?? idx}>
                <div className="rsi-evo-top">
                  <b>{evo.title ?? `演进规则 ${idx + 1}`}</b>
                  {evo.targetModule && <span className="guide-k-tag">{evo.targetModule}</span>}
                </div>
                <div className="rsi-evo-summary">{evo.summary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5 维详细指标收进默认折叠区，遵守主审计区零打分数字条审美红线 */}
      <details className="rp-tech-details rsi-dim-details">
        <summary>底层质量自检明细与 5 维指标（默认折叠）</summary>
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
