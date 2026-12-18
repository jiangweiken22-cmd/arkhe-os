// ArkheOS M1 runtime contract. Source: docs/M1_BLUEPRINT_OPUS.md §三[2]. Locked at tag contracts-m1; read-only afterwards.
import type { EffortLevel, SeatModelId } from './index.js';
export type Edition = 'executive' | 'spark';
export type Locale = 'zh-CN' | 'zh-TW' | 'en-US';
export type SessionSource = 'web' | 'mcp';
export type SessionMode = 'open_inquiry' | 'business_pitch';
export type InquiryKind =
  | 'venture'
  | 'equity'
  | 'hire'
  | 'pricing'
  | 'strategy'
  | 'personal'
  | 'other';
export type InquiryTopicType = InquiryKind;

export interface GuideQuestion {
  id: string;
  seatLabel: string;
  question: string;
  whyItMatters: string;
  quickOptions: string[];
}

export type MaturityStage = 'spark_0_to_01' | 'validate_01_to_1' | 'scale_1_to_10';
export type CurrencyCode = 'CNY' | 'USD' | 'EUR' | 'GBP' | 'SGD';

export interface HoldBaseline {
  summary: string;
  monthlyCashCny?: number | null;
  opportunityCostNote?: string;
}

export interface SessionLedgerState {
  currency: CurrencyCode;
  fxRate: number;
  initialInvest?: number | null;
  monthlyRevenue?: number | null;
  monthlyCost?: number | null;
  grossMarginPct?: number | null;
  unitPrice?: number | null;
  unitCost?: number | null;
  cac?: number | null;
  paybackMonths?: number | null;
  stopLossAmount?: number | null;
  safetyMarginPct?: number | null;
  weeklyHoursCap?: number | null;
  customTools?: Record<string, Record<string, unknown>>;
  extractedFromFileId?: string;
  updatedAt: number;
}

export interface GuideTurn {
  id: string;
  turn: number;
  kind: InquiryKind;
  topicLabel: string;
  maturityStage?: MaturityStage;
  holdBaseline?: HoldBaseline;
  restated: string;
  preliminaryTake?: string;
  diagnosis: string;
  assumptions: string[];
  blindSpots: string[];
  nextQuestion: GuideQuestion | null;
  requiredElements: string[];
  filled: string[];
  missing: string[];
  premiseGaps?: string[];
  skipStreak: number;
  selectedSeats: SeatId[];
  suggestedGuests?: SeatSpec[];
  recommendedRoleSummary: string;
  autoStart?: boolean;
  userInput?: string;
  modelUsed: string;
  channelUsed: string;
  latencyMs?: number;
  liveModel: boolean;
  createdAt: number;
}

export interface ForkPremise {
  kind: 'flip' | 'assumption';
  fromSeat?: SeatId;
  text: string;
  revenueDeltaPct?: number;
  costDeltaPct?: number;
}

export interface MidRunNote {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export type CanvasCellStatus = 'green' | 'yellow' | 'red' | 'blindspot';

export interface CanvasCell {
  id: string;
  title: string;
  subtitle: string;
  status: CanvasCellStatus;
  summary: string;
  points: string[];
  utteranceIds: string[];
}

export interface CanvasConflict {
  from: string;
  to: string;
  summary: string;
}

export interface CanvasDiagnosis {
  template: 'business_model_9' | 'decision_6';
  title: string;
  topicType: InquiryTopicType;
  cells: CanvasCell[];
  conflicts: CanvasConflict[];
  blindSpotCount: number;
}

export interface RuntimeChannelInfo {
  id: ChannelId;
  model: string;
  state: BreakerState;
  isReplay: boolean;
}

export interface RuntimeInfo {
  liveChannels: RuntimeChannelInfo[];
  defaultModel: string;
  isOfflineReplay: boolean;
}
export type ChannelId =
  | 'claude-cli'
  | 'dsh'
  | 'minimax-api'
  | 'gemini-web'
  | 'orcad'
  | 'ollama'
  | 'codex-cli';

export type PrivacyMode = 'masked' | 'offline_confidential';

export type BusinessTemplateId =
  | 'software_ai'
  | 'tob_enterprise'
  | 'ecommerce_consumer'
  | 'offline_store'
  | 'education_training'
  | 'hardware_overseas'
  | 'solo_crossborder';

export type LocalAgentSourceKind =
  | 'orca_bot'
  | 'claude_agent'
  | 'codex_cli'
  | 'dsh_gateway'
  | 'doubao_minimax'
  | 'ollama_local';

export type LocalAgentSpecialty =
  | 'math_finance'
  | 'mind_coach'
  | 'high_concurrency'
  | 'strategy_deep'
  | 'coding_execution'
  | 'general';

export interface DiscoveredLocalAgent {
  id: string;
  name: string;
  modelId: string;
  channelId: ChannelId;
  source: LocalAgentSourceKind;
  summary: string;
  specialty: LocalAgentSpecialty;
  recommendedSeats: string[];
  isOfflineLocal: boolean;
  available: boolean;
}

export interface LocalAgentRadarReport {
  scannedAt: number;
  privacyMode: PrivacyMode;
  offlineConfidentialMode: boolean;
  activeOfflineModel: string | null;
  agents: DiscoveredLocalAgent[];
  countsBySource: Record<LocalAgentSourceKind, number>;
  ollamaReachable: boolean;
  ollamaModels: string[];
  recommendedSeatBindings: Record<string, { primaryModel: string; fallbackModel: string; channelId?: ChannelId; reason: string }>;
}

export type CoachTriggerReason =
  | 'verdict_rejected'
  | 'sunk_cost'
  | 'fomo_rush'
  | 'repeated_setback'
  | 'late_night_irreversible';

export interface CoachNote {
  id: string;
  sessionId: string;
  initiatorId: string;
  triggers: CoachTriggerReason[];
  body: string;
  model: string;
  channel: string;
  round: number;
  createdAt: number;
  dismissed?: boolean;
}

export interface CoachPreference {
  enabled: boolean;
  dismissCount: number;
}

export interface OrcadAgentSummary {
  id: string;
  name: string;
  default?: boolean;
}

export interface OrcadBotSummary {
  id: string;
  name: string;
  agent: string;
  roleSummary: string;
  paused?: boolean;
}

export interface OrcadRuntimeStatus {
  reachable: boolean;
  state: 'ready' | 'offline' | 'replay';
  runtimeId: string | null;
  appVersion: string | null;
  agents: OrcadAgentSummary[];
  bots: OrcadBotSummary[];
  mcpServers: string[];
  arkheMcpRegistered: boolean;
  activeWorkersCount: number;
  channels: RuntimeChannelInfo[];
  checkedAt: number;
}

export interface OrcadSessionLink {
  sessionId: string;
  mode: 'orcad_live' | 'local_ledger';
  synced: boolean;
  runId: string;
  taskId: string;
  gateId: string | null;
  gateStatus: 'none' | 'pending' | 'resolved';
  resolution?: string;
  summary: string;
  updatedAt: number;
}

export interface ChatRoomReplyRecord<S extends SeatId = SeatId> {
  id: string;
  sessionId: string;
  userMessage: string;
  author: string;
  seatId: S;
  seatName: string;
  stance: Stance;
  claim: string;
  evidence: string[];
  flipCondition: string;
  model: string;
  channel: string;
  blockedSycophancy?: boolean;
  createdAt: number;
}

export interface SessionSnapshot<S extends SeatId = SeatId> {
  id: string;
  edition: Edition;
  locale: Locale;
  idea: string;
  mode?: SessionMode;
  guide?: readonly GuideTurn[];
  parentId?: string;
  premise?: ForkPremise;
  humanNotes?: readonly MidRunNote[];
  questions: readonly string[];
  answers: readonly string[];
  stopLossCny: number;
  owner: string;
  state: SessionState;
  source?: SessionSource;
  seats?: readonly SeatSpec[];
  audience?: AudienceDraft | null;
  grill: {
    clarity: number;
    nextQuestion: string | null;
    blockers: readonly string[];
    blockerCodes: readonly ('owner' | 'stop_loss' | 'clarity')[];
  };
  rebuttals?: SeatRebuttalRecord<S>[];
  humanOpinions?: HumanOpinion[];
  canvas?: CanvasDiagnosis;
  runtimeInfo?: RuntimeInfo;
  decisionMap?: DecisionMap;
  chatReplies?: ChatRoomReplyRecord<S>[];
  orcadLink?: OrcadSessionLink | null;
  /** M3.2 发起人私密心智锦囊：服务端按发起人身份过滤，非发起人绝不下发。 */
  coachNotes?: CoachNote[];
  /** M3.2 自动匹配或用户切换的白话生意模板 ID */
  businessTemplateId?: BusinessTemplateId;
  /** M3.2 当前隐私保护模式 */
  privacyMode?: PrivacyMode;
  /** M3.5 自动推断的阶段深度（0->0.1 / 0.1->1 / 1->10） */
  maturityStage?: MaturityStage;
  /** M3.5 「如果不做这事，守好老本行」对照基准 */
  holdBaseline?: HoldBaseline | null;
  /** M3.5 12 小工具持久化单账本（含多币种与汇率） */
  ledgerState?: SessionLedgerState | null;
  /** M3.5 跨项目校准建议安全余量百分比（供前端自动回灌账本） */
  recommendedSafetyMarginPct?: number | null;
  /** M3.5 所属隔离工作区 ID */
  workspaceId?: string;
}
export const CORE_SEATS = [
  'steward', 'ceo', 'hrd', 'cost_analyst',
  'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto',
] as const;
export type CoreSeat = (typeof CORE_SEATS)[number];
/** 向后兼容别名：严格保留为 9 个核心席位（CoreSeat）。 */
export type SeatRole = CoreSeat;
export type GuestId = `guest:${string}`;
export type SeatId = CoreSeat | GuestId;

export const GUEST_ID_RE = /^guest:[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_GUEST_SEATS = 3;
export const MAX_SEAT_FOCUS_LEN = 200;
export const MAX_PERSONA_TOTAL_LEN = 800;

export function isCoreSeat(id: string): id is CoreSeat {
  return (CORE_SEATS as readonly string[]).includes(id);
}
export function isGuestSeat(id: string): id is GuestId {
  return GUEST_ID_RE.test(id);
}

export interface Duty {
  readonly fields: readonly string[];
  readonly veto: boolean;
  readonly phase: 'chain' | 'parallel' | 'summary';
}
export const DUTIES: Record<CoreSeat, Duty> = {
  steward: { fields: ['conclusion'], veto: false, phase: 'summary' },
  ceo: { fields: ['demand', 'moat', 'regime', 'subQuestions'], veto: false, phase: 'chain' },
  hrd: { fields: ['org_fit'], veto: false, phase: 'chain' },
  cost_analyst: { fields: ['cash_safety', 'odds', 'kelly', 'cash'], veto: false, phase: 'chain' },
  cpa: { fields: [], veto: true, phase: 'chain' },
  legal_ip: { fields: [], veto: true, phase: 'parallel' },
  industry_compliance: { fields: [], veto: true, phase: 'parallel' },
  intl_trade_legal: { fields: [], veto: true, phase: 'parallel' },
  cto: { fields: [], veto: true, phase: 'parallel' },
};
export const GUEST_DUTY: Duty = { fields: [], veto: false, phase: 'parallel' };
export function dutyOf(id: SeatId): Duty {
  return isCoreSeat(id) ? DUTIES[id] : GUEST_DUTY;
}

export interface PersonaCard {
  mentalModel: string;          // 心智模型
  heuristics: string;           // 决策启发式
  redLines: string;             // 底线
  tone: string;                 // 表达方式
  blindSpots: string;           // 盲区
  simulatedDisclaimer?: boolean;
}
export interface SeatSpecModelChoice {
  primaryModel: SeatModelId;
  fallbackModel: SeatModelId;
  effort: EffortLevel;
}
export interface SeatSpec {
  id: SeatId;
  name: string;
  focus?: string;
  persona?: PersonaCard;
  model?: SeatSpecModelChoice;
  personaId?: string;
}

export const CHAIN_ORDER = ['ceo', 'hrd', 'cost_analyst', 'cpa'] as const satisfies readonly SeatRole[];
export const VETO_SEATS = ['legal_ip', 'cpa', 'industry_compliance', 'intl_trade_legal', 'cto'] as const satisfies readonly SeatRole[];

export interface ChannelBinding { role: SeatRole; primary: ChannelId; fallbacks: ChannelId[]; model: string; timeoutMs: number }
export type BreakerState = 'closed' | 'open' | 'half_open';
export interface ChannelHealth { id: ChannelId; state: BreakerState; failures: number; since: number; lastError?: string }

export interface SeatCallRequest<S extends SeatId = SeatId> {
  sessionId: string; seat: S; anonProposalId: `ANON-PROP-${string}`;
  system: string; prompt: string; /* 已脱敏 */ round: 1 | 2; attempt: 0 | 1 | 2;
}
export interface SeatCallResult {
  channel: ChannelId; model: string; text: string; latencyMs: number;
  usage?: { inputTokens: number; outputTokens: number };
}
export interface SeatChannel {
  readonly id: ChannelId;
  call(req: SeatCallRequest, model: string, signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult>;
}

export type Stance = 'support' | 'oppose' | 'conditional';
export interface GateReport {
  schemaOk: boolean; echo: { max: number; againstId?: string };
  jargonHits: string[]; passed: boolean; reasons: string[];
  uiReasons?: string[];
}
export interface SeatUtterance<S extends SeatId = SeatRole> {
  id: string; sessionId: string; seq: number; // 会话内单调递增，零前视的唯一时钟
  round: 1 | 2; seat: S; attempt: 0 | 1 | 2;
  stance: Stance; claim: string; evidence: string[]; flipCondition: string; // 四字段
  confidence: number; veto?: { ruleIds: string[]; reason: string };         // 仅 dutyOf(seat).veto 为真时可以填
  gate: GateReport; channel: ChannelId; model: string; createdAt: number;
}

export type Regime = 'cash_cow' | 'power_law' | 'blitz' | 'internal_efficiency';
export type Verdict = 'go' | 'pilot' | 'watch' | 'graveyard' | 'blocked';
export interface Factor {
  key: string; value: number; /* 0–100 */ asOfSeq: number; sourceUtteranceIds: string[];
  humanEdited?: { from: number; reason: string };
}
export interface CashScenario { label: 'optimistic' | 'base' | 'pessimistic'; monthlyNetAfterTax: number[] /* 12 个月 */ }
export interface CashflowProjection {
  optimistic: number[];   // 12 个月税后净现金流
  base: number[];         // 12 个月税后净现金流
  pessimistic: number[];  // 12 个月税后净现金流
  stopLossCny: number;    // 止损线
  sourceUtteranceId: string;
}
export interface QuantResult {
  regime: Regime; score: number; factors: Factor[]; strategicSharpe: number | null;
  kelly: { pLow: number; pHigh: number; b: number; fraction: number };
  disclaimer: 'not_investment_advice';
}
export interface Prediction<S extends SeatId = SeatRole> {
  id: string; sessionId: string; seat?: S; statement: string; prob: number;
  lockedAt: number; dueAt: number; outcome?: 0 | 1; resolvedAt?: number;
}
export type AudienceMode = 'off' | 'draft' | 'simulate';

export interface SourceRef {
  title: string;
  url: string;
  publishedAt?: string;
  credibility: 'high' | 'medium' | 'low';
  snapshotPath?: string;
}

export interface FermiStep {
  label: string;
  low: number;
  high: number;
  unit?: string;
  source?: SourceRef;
  estimated?: boolean;
}

export interface AudienceSegment {
  id: string;
  label: string;
  share: number;
  inMarket: boolean;
  ageGroup: string;
  cityTier: string;
  incomeBand: string;
  currentAlternative: string;
  priceSensitivity: 'low' | 'medium' | 'high';
  estimated?: boolean;
}

export interface AudiencePanelSpec {
  sessionId?: string;
  proposal: string;
  locale: Locale;
  edition: Edition;
  sampleSize: number;
  seed: number;
  segments: AudienceSegment[];
  fermi?: FermiStep[];
  sources?: SourceRef[];
  calibrationK?: number;
  calibrationN?: number;
  importedSamples?: PersonaSample[];
  preferSsr?: boolean;
}

export type PurchaseIntent = 'certain' | 'probable' | 'maybe' | 'unlikely' | 'never';

export interface PersonaSample {
  id: string;
  segmentId: string;
  inMarket: boolean;
  ageGroup: string;
  cityTier: string;
  incomeBand: string;
  currentAlternative: string;
  priceSensitivity: 'low' | 'medium' | 'high';
  channel?: 'dsh' | 'claude-cli';
  intent?: PurchaseIntent;
  reason?: string;
  trustBlocker?: string;
  switchingCost?: string;
  vw?: { tooCheap: number; bargain: number; expensive: number; tooExpensive: number };
  freeResponse?: string;
  ssrPmf?: Record<PurchaseIntent, number>;
}

export interface IntentDist {
  certain: number;
  probable: number;
  maybe: number;
  unlikely: number;
  never: number;
  total: number;
}

export interface AudienceWarning {
  code:
    | 'single_bucket_high'
    | 'low_entropy'
    | 'reason_echo'
    | 'channel_divergence'
    | 'timeout_degraded'
    | 'real_sim_divergence'
    | 'partial_batch_failed'
    | 'ssr_fallback';
  message: string;
  metric?: number;
}

export interface EvidenceRef {
  id: string;
  kind: 'audience_simulation' | 'public_report' | 'user_import';
  summary: string;
  simulated: boolean;
  detailPath?: string;
  sources?: SourceRef[];
}

export interface AudienceDeepDive {
  group: 'oppose' | 'hesitant' | 'instant_buy';
  sampleId: string;
  profile: string;
  intent: PurchaseIntent;
  reason: string;
  trustBlocker?: string;
  fiveWhys?: string[];
}

export interface AudiencePanelSummary {
  mode: AudienceMode;
  simulated: true;
  label: string;
  sampleSize: number;
  inMarketCount: number;
  intentDist: IntentDist;
  willingness: {
    lower: number;
    upper: number;
    k: number;
    calibrationN: number;
    calibratedLabel: string;
  };
  priceRange: {
    pmc: number;
    pme: number;
    opp: number;
    currency: string;
  } | null;
  fermiRange?: { low: number; high: number; estimated: boolean };
  topAlternatives: string[];
  topTrustBlockers: string[];
  warnings: AudienceWarning[];
  resampled: boolean;
  deepDives: AudienceDeepDive[];
  channelComparison?: { dshRate: number; claudeRate: number; diffPctPoints: number };
  realSampleComparison?: {
    count: number;
    realBuyRate: number;
    simBuyRate: number;
    diffPctPoints: number;
    note: string;
  };
  invalidVwCount?: number;
  detailPath?: string;
  sources: SourceRef[];
  test48h?: { action: string; metric: string; predictionId?: string };
  scoringMethod?: 'ssr-embedding' | 'ssr-lexical' | 'direct-enum';
  focusGroup?: {
    transcript: Array<{ personaId: string; role: 'skeptic' | 'hesitant' | 'buyer'; quote: string }>;
    preUpper: number;
    postUpper: number;
    persuasionDropPct: number;
    topObjection: string;
  };
  priceCurve?: {
    points: Array<{ price: number; trialRate: number; revenueIndex: number }>;
    maxRevenuePrice: number;
    maxTrialPrice: number;
  };
}

export interface AudienceSimulationResult {
  summary: AudiencePanelSummary;
  samples: PersonaSample[];
  predictions: Prediction<SeatId>[];
  evidence: EvidenceRef[];
}

export interface AudienceDraft {
  mode: AudienceMode;
  industry?: string;
  cityTier?: string;
  ageGroup?: string;
  summary: string;
  segments: AudienceSegment[];
  fermi: FermiStep[];
  estimated: boolean;
  importedSamples?: PersonaSample[];
}

export interface SeatRebuttalRecord<S extends SeatId = SeatId> {
  id: string;
  seatId: S;
  challenge: string;
  newEvidence?: string;
  originalStance: Stance;
  finalStance: Stance;
  originalVeto: boolean;
  finalVeto: boolean;
  claim: string;
  evidence: string[];
  flipCondition: string;
  attempts: number;
  blockedSycophancy: boolean;
  lockedToOriginal: boolean;
  createdAt: number;
}

export interface HoldoutQuestion {
  id: string;
  scenario: string;
  options: [string, string];
  predicted: 0 | 1;
  humanAnswer?: 0 | 1;
  biasCategory?: 'standard' | 'anti_caution';
}

export type PersonaSeatTier = 'guest' | 'core_eligible';

export interface StoredPersona {
  id: string;
  name: string;
  slug: string;
  card: PersonaCard;
  holdoutQuestions: HoldoutQuestion[];
  fidelityPct?: number;
  lowFidelityWarning?: boolean;
  disclaimer?: string;
  baselineMatches?: number;
  baselinePct?: number;
  matchCount?: number;
  totalQuestions?: number;
  aboveBaselineCount?: number;
  verified?: boolean;
  seatTier?: PersonaSeatTier;
  coreSeatEligible?: boolean;
  verificationSummary?: string;
  consentConfirmed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface HumanOpinion {
  id: string;
  authorName: string;
  roleTitle?: string;
  stance: 'support' | 'oppose' | 'conditional' | 'caution';
  claim: string;
  flipCondition?: string;
  dimension?: 'demand' | 'finance' | 'risk' | 'execution' | 'overall';
  createdAt: number;
}

export type DecisionMapAlignment = 'consensus' | 'split' | 'human_ai_divergent';

export interface DecisionMapNode {
  id: string;
  kind: 'problem' | 'dimension' | 'claim' | 'evidence' | 'flip_condition' | 'human_opinion' | 'audience';
  label: string;
  seatId?: SeatId;
  stance?: Stance;
  alignment?: DecisionMapAlignment;
  utteranceIds: string[];
  children: DecisionMapNode[];
}

export interface DecisionMap {
  root: DecisionMapNode;
  summary: {
    consensusCount: number;
    splitCount: number;
    humanAiDivergentCount: number;
    topDivergence: string;
  };
  mermaid: string;
}

export interface VerdictOrder<S extends SeatId = SeatRole> {
  sessionId: string; verdict: Verdict; quant: QuantResult | null; // blocked 时为 null
  stopLossCny: number; owner: string; reviewDates: { t30: string; t90: string };
  dissents: AuditReport<S>['dissents']; predictions: Prediction<S>[]; snapshotHash: string; // A2
  cashflow?: CashflowProjection | null;
  audience?: AudiencePanelSummary | null;
  decisionMap?: DecisionMap;
  premiseGaps?: string[];
}
export type SessionState = 'draft' | 'grilling' | 'anonymizing' | 'decomposing' | 'deliberating'
  | 'veto_review' | 'scoring' | 'summarizing' | 'issued' | 'suspended';
export interface AuditReport<S extends SeatId = SeatRole> {
  sessionId: string; path: SessionState[]; rounds: number;
  echoBlocks: number; rewrites: number; failedGates: number;
  vetoes: { seat: CoreSeat; ruleIds: string[]; reason: string; utteranceId: string }[];
  flipThresholds: { seat: S; condition: string; utteranceId: string }[];
  dissents: { seat: S; claim: string; utteranceId: string }[];
  conclusion: { sentence: string; utteranceIds: string[] }[]; // 每句至少 1 条溯源
  channels: { seat: S; channel: ChannelId; model: string; degradedFrom?: ChannelId | SeatModelId; latencyMs: number; tokens?: number }[];
  stopLossCny?: number;
  cashflow?: CashflowProjection | null;
  evidence?: EvidenceRef[];
  rebuttalBlocks?: number;
  rebuttals?: SeatRebuttalRecord<S>[];
  premiseGaps?: string[];
}
export type ServerEvent<S extends SeatId = SeatRole> =
  | { type: 'state'; from: SessionState; to: SessionState; at: number }
  | { type: 'audience.progress'; completed: number; total: number; failedBatches: number }
  | { type: 'audience.panel'; panel: AudiencePanelSummary }
  | { type: 'seat.start'; seat: S; round: number; channel: ChannelId | SeatModelId } // 主模型没有通道时是模型名
  | { type: 'seat.delta'; seat: S; text: string }
  | { type: 'seat.done'; utterance: SeatUtterance<S> }
  | { type: 'seat.rebuttal'; rebuttal: SeatRebuttalRecord<S> }
  | { type: 'gate.reject'; seat: S; attempt: number; reasons: string[]; uiReasons?: string[] }
  | { type: 'channel.degraded'; seat: S; from: ChannelId | SeatModelId; to: ChannelId | null; reason: string; userReason?: string }
  | { type: 'verdict'; order: VerdictOrder<S>; audit: AuditReport<S> }
  | { type: 'guide.delta'; turn: number; text: string }
  | { type: 'guide.turn'; turn: GuideTurn }
  | { type: 'human.note'; note: MidRunNote }
  | { type: 'error'; code: string; message: string }
  | { type: 'seat.chat.start'; seat: S; author: string }
  | { type: 'seat.chat.delta'; seat: S; text: string }
  | { type: 'seat.chat.done'; reply: ChatRoomReplyRecord<S> }
  | { type: 'seat.chat.error'; seat: S; error: string }
  | { type: 'orcad.synced'; link: OrcadSessionLink }
  | { type: 'coach.note'; note: CoachNote };

export const SEAT_DISPLAY_NAMES: Record<Edition, Record<Locale, Record<SeatRole, string>>> = {
  executive: {
    'zh-CN': {
      steward: '总管',
      ceo: '掌舵人',
      hrd: '管人的人',
      cost_analyst: '管钱的人',
      cpa: '管钱和税的人',
      legal_ip: '看合同的人',
      industry_compliance: '盯规矩的人',
      intl_trade_legal: '盯出海规矩的人',
      cto: '做技术的人',
    },
    'zh-TW': {
      steward: '大內總管',
      ceo: 'CEO 策略長',
      hrd: '人資與採購',
      cost_analyst: '成本分析師',
      cpa: '財稅合規官',
      legal_ip: '法務與智慧財產',
      industry_compliance: '產業合規官',
      intl_trade_legal: '跨境法務官',
      cto: 'CTO 技術長',
    },
    'en-US': {
      steward: 'Chief of Staff',
      ceo: 'CEO Strategist',
      hrd: 'HR & Procurement',
      cost_analyst: 'Cost Analyst',
      cpa: 'CPA & Tax Lead',
      legal_ip: 'Legal & IP Counsel',
      industry_compliance: 'Compliance Lead',
      intl_trade_legal: 'Cross-Border Legal',
      cto: 'CTO',
    },
  },
  spark: {
    'zh-CN': {
      steward: '小管家',
      ceo: '大老板',
      hrd: '管人和买东西的',
      cost_analyst: '算成本的',
      cpa: '管钱和税的',
      legal_ip: '管法律和版权的',
      industry_compliance: '管规矩的',
      intl_trade_legal: '管出国卖货的',
      cto: '管技术的',
    },
    'zh-TW': {
      steward: '小管家',
      ceo: '大老闆',
      hrd: '管人和買東西的',
      cost_analyst: '算成本的',
      cpa: '管錢和稅的',
      legal_ip: '管法律和版權的',
      industry_compliance: '管規矩的',
      intl_trade_legal: '管出國賣貨的',
      cto: '管技術的',
    },
    'en-US': {
      steward: 'Team Guide',
      ceo: 'Idea Captain',
      hrd: 'Team & Supplies',
      cost_analyst: 'Cost Checker',
      cpa: 'Money & Tax Helper',
      legal_ip: 'Rules & Originality',
      industry_compliance: 'Safety Checker',
      intl_trade_legal: 'Global Rules Helper',
      cto: 'Tech Builder',
    },
  },
};

export function seatDisplayName(
  seat: string,
  locale: Locale = 'zh-CN',
  edition: Edition = 'executive',
  seats?: readonly { id: string; name: string }[],
): string {
  const custom = seats?.find((s) => s.id === seat)?.name;
  if (custom) return custom;
  const table = SEAT_DISPLAY_NAMES[edition]?.[locale] ?? SEAT_DISPLAY_NAMES.executive['zh-CN'];
  if (seat in table) return table[seat as SeatRole];
  if (seat.startsWith('guest:')) {
    const slug = seat.slice('guest:'.length);
    if (locale === 'en-US') return slug ? `Guest Advisor (${slug})` : 'Guest Advisor';
    if (locale === 'zh-TW') return slug ? `列席顧問（${slug}）` : '列席顧問';
    return slug ? `列席顾问（${slug}）` : '列席顾问';
  }
  return seat;
}

export const VERDICT_DISPLAY_NAMES: Record<Locale, Record<Verdict, string>> = {
  'zh-CN': {
    go: '可以做',
    pilot: '先小规模试',
    watch: '先观望',
    graveyard: '不建议做',
    blocked: '有人坚决反对，先别动',
  },
  'zh-TW': {
    go: '可以做',
    pilot: '先小規模試',
    watch: '先觀望',
    graveyard: '不建議做',
    blocked: '被專業席位一票叫停',
  },
  'en-US': {
    go: 'Go ahead',
    pilot: 'Run a small pilot',
    watch: 'Hold and watch',
    graveyard: 'Do not pursue',
    blocked: 'Vetoed by specialist seat',
  },
};

export function defaultCoreSeats(locale: Locale = 'zh-CN', edition: Edition = 'executive'): SeatSpec[] {
  return CORE_SEATS.map((id) => ({ id, name: seatDisplayName(id, locale, edition) }));
}

export function personaTextLength(p: PersonaCard): number {
  return (p.mentalModel?.length ?? 0)
    + (p.heuristics?.length ?? 0)
    + (p.redLines?.length ?? 0)
    + (p.tone?.length ?? 0)
    + (p.blindSpots?.length ?? 0);
}

export function verdictDisplayName(verdict: Verdict, locale: Locale = 'zh-CN'): string {
  return (VERDICT_DISPLAY_NAMES[locale] ?? VERDICT_DISPLAY_NAMES['zh-CN'])[verdict];
}

/* HTTP API（127.0.0.1，请求头必须带 X-Arkhe-Token）
POST /api/sessions                    {edition, locale, idea, seatModels?: {[SeatRole]: {primaryModel, fallbackModel, effort}}} → {id, state}
POST /api/sessions/:id/grill          {answer}                 → {clarity, nextQuestion | null, blockers: string[]}
POST /api/sessions/:id/run                                     → 202
POST /api/sessions/:id/resume                                  → 202（从 suspended 继续）
GET  /api/sessions/:id/events         SSE: ServerEvent，支持 Last-Event-ID
GET  /api/sessions/:id/audit                                   → AuditReport
GET  /api/channels/health                                      → ChannelHealth[]
PUT  /api/bindings                    ChannelBinding[]         → ChannelBinding[]
POST /api/predictions/:id/resolve     {outcome: 0|1}           → Prediction（M2 才启用 UI）
*/
