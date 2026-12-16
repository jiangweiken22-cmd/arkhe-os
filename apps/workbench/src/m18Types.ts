import type {
  AudiencePanelSummary,
  CanvasDiagnosis,
  DecisionMap as SharedDecisionMap,
  ForkPremise,
  GuideTurn,
  HoldoutQuestion,
  HumanOpinion as SharedHumanOpinion,
  MidRunNote,
  PersonaCard,
  RuntimeInfo,
  SeatId,
  SeatRebuttalRecord,
  SessionMode,
  Stance,
  Verdict,
} from '@arkhe/shared-contracts';
import type { SessionSnapshot } from './thread.js';

export type DecisionDimensionId = 'demand' | 'finance' | 'risk' | 'execution';

/** 真人盲投立场：支持 / 有条件 / 反对；watch 仍用于 AI 与模拟客户聚合出的“先观望”。 */
export type HumanStance = 'support' | 'oppose' | 'conditional' | 'watch';

export interface HumanOpinion {
  id: string;
  author: string;
  stance: HumanStance;
  note: string;
  dimension?: DecisionDimensionId | 'overall';
  createdAt: number;
}

export type ServerHumanOpinion = SharedHumanOpinion;

export interface DecisionMapNode {
  id: string;
  utteranceId?: string;
  seat?: SeatId;
  seatLabel: string;
  stance: Stance | 'watch';
  veto?: boolean;
  claim: string;
  topEvidence?: string;
  evidenceCount: number;
  flipCondition?: string;
}

export interface DecisionMapBranch {
  id: DecisionDimensionId;
  title: string;
  subtitle: string;
  nodes: DecisionMapNode[];
  audienceNote?: {
    stance: HumanStance;
    summary: string;
  };
  humanNotes: HumanOpinion[];
  aiStance: HumanStance | null;
  conflict: boolean;
  conflictSummary: string | null;
}

export interface DecisionMapData {
  rootTitle: string;
  verdict: Verdict | null;
  branches: DecisionMapBranch[];
  conflictCount: number;
  serverSummary?: SharedDecisionMap['summary'];
  serverMermaid?: string;
}

export interface ChallengeRecord {
  id: string;
  utteranceId: string;
  seat: SeatId;
  question: string;
  newEvidence: string;
  verdict: 'maintained' | 'revised';
  reply: string;
  revisedStance?: Stance;
  originalStance?: Stance;
  finalStance?: Stance;
  originalVeto?: boolean;
  finalVeto?: boolean;
  evidence?: string[];
  flipCondition?: string;
  attempts?: number;
  blockedSycophancy?: boolean;
  lockedToOriginal?: boolean;
  source: 'server' | 'local';
  createdAt: number;
}

export interface ExtendedPersonaCard extends PersonaCard {
  personaId?: string;
  fidelityPct?: number;
  lowFidelityWarning?: boolean;
  disclaimer?: string;
}

export interface DistillPersonaResponse {
  id?: string;
  slug?: string;
  name: string;
  persona: ExtendedPersonaCard;
  holdoutQuestions?: HoldoutQuestion[];
  fidelityPct?: number;
  lowFidelityWarning?: boolean;
  disclaimer?: string;
  consentConfirmed?: boolean;
  source?: 'server' | 'local';
}

export interface FocusGroupSummary {
  rounds?: number;
  deterredCount?: number;
  totalCount?: number;
  deterrentRate?: number;
  summary?: string;
  quotes?: Array<{ speaker: string; quote: string }>;
  // 与后端 M1.8 runtime 契约对齐字段
  transcript?: Array<{ personaId: string; role: 'skeptic' | 'hesitant' | 'buyer'; quote: string }>;
  preUpper?: number;
  postUpper?: number;
  persuasionDropPct?: number;
  topObjection?: string;
}

export interface PriceCurvePoint {
  price: number;
  buyRate?: number;
  trialRate?: number;
  revenueIndex: number;
}

export interface PriceCurveSummary {
  points: PriceCurvePoint[];
  peakPrice?: number;
  peakRevenueIndex?: number;
  maxRevenuePrice?: number;
  maxTrialPrice?: number;
}

export interface CalibrationHistoryPoint {
  at: number;
  k: number;
  n: number;
  observedRate?: number;
}

export interface AudienceProgressInfo {
  done?: number;
  completed?: number;
  total: number;
  stage?: string;
  failedBatches?: number;
}

export interface ExtendedAudiencePanelSummary extends Omit<AudiencePanelSummary, 'focusGroup' | 'priceCurve'> {
  focusGroup?: FocusGroupSummary | null;
  priceCurve?: PriceCurveSummary | null;
  calibrationHistory?: CalibrationHistoryPoint[];
  progress?: AudienceProgressInfo | null;
}

export interface MatchedFramework {
  id?: string;
  name: string;
  domain?: string;
  summary?: string;
  redline?: string;
  formula?: string;
  keyMetric?: string;
  source?: string;
}

export interface ReferenceCase {
  id?: string;
  title: string;
  company?: string;
  outcome?: 'positive' | 'negative' | 'mixed' | string;
  lesson: string;
  summary?: string;
  metrics?: string;
  url?: string;
  source?: string;
}

export interface GroundingEvidenceItem {
  id?: string;
  title: string;
  snippet?: string;
  summary?: string;
  url?: string;
  source?: string;
  sourceType?: 'live_web' | 'benchmark_corpus' | 'web' | 'corpus' | 'public_report' | string;
  publishedAt?: string;
  credibility?: 'high' | 'medium' | 'low';
}

export interface GroundingBrief {
  updatedAt?: number;
  query?: string;
  summary?: string;
  mode?: 'live_web' | 'benchmark_corpus' | 'mixed' | string;
  items?: GroundingEvidenceItem[];
  evidence?: GroundingEvidenceItem[];
  sources?: GroundingEvidenceItem[];
}

export interface ExtendedGuideTurn extends GuideTurn {
  matchedFrameworks?: MatchedFramework[];
  referenceCases?: ReferenceCase[];
  groundingBrief?: GroundingBrief | null;
}

export interface RsiQualityMetric {
  id: string;
  label: string;
  score: number; // 0-100 百分比
  detail: string;
  status: 'good' | 'warn' | 'risk';
}

export interface RsiEvolutionItem {
  id?: string;
  patchId?: string;
  at?: number;
  title?: string;
  summary: string;
  targetModule?: string;
  sourceLoop?: string;
  status?: string;
  promoted?: boolean;
}

export interface RsiHoldoutGate {
  passed: boolean;
  passRatePct?: number;
  totalCases?: number;
  passedCases?: number;
  lastRunAt?: number;
  summary?: string;
}

export interface RsiStatusResponse {
  holdoutGate?: RsiHoldoutGate;
  dimensions?: RsiQualityMetric[];
  metrics?: Record<string, number>;
  recentPromotions?: RsiEvolutionItem[];
  evolutions?: RsiEvolutionItem[];
  history?: RsiEvolutionItem[];
  version?: string;
  updatedAt?: number;
  source?: 'server' | 'local';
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
  channels: Array<{ id: string; model: string; state: 'closed' | 'open' | 'half_open'; isReplay: boolean }>;
  checkedAt: number;
}

export interface ChatRoomReplyRecord {
  id: string;
  sessionId: string;
  userMessage: string;
  author: string;
  seatId: SeatId;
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

export interface OrcadSessionLink {
  sessionId: string;
  orcadThreadId?: string | null;
  orcadTaskId?: string | null;
  gateStatus: 'pending' | 'approved' | 'rejected' | 'archived';
  resolution?: string | null;
  mode?: 'live_orcad' | 'local_ledger' | string;
  syncedAt: number;
}

export interface ExtendedSessionSnapshot extends SessionSnapshot {
  mode?: SessionMode;
  guide?: ExtendedGuideTurn[];
  parentId?: string;
  premise?: ForkPremise;
  humanNotes?: MidRunNote[];
  canvas?: CanvasDiagnosis;
  runtimeInfo?: RuntimeInfo;
  decisionMap?: SharedDecisionMap | DecisionMapData | null;
  humanOpinions?: Array<HumanOpinion | SharedHumanOpinion>;
  rebuttals?: SeatRebuttalRecord<SeatId>[];
  premiseGaps?: string[];
  matchedFrameworks?: MatchedFramework[];
  referenceCases?: ReferenceCase[];
  groundingBrief?: GroundingBrief | null;
  chatReplies?: ChatRoomReplyRecord[];
  orcadLink?: OrcadSessionLink | null;
  capabilities?: {
    challenge?: boolean;
    humanOpinions?: boolean;
    distillPersona?: boolean;
    grounding?: boolean;
    rsi?: boolean;
    mention?: boolean;
    orcad?: boolean;
  };
}

export interface Action48hCard {
  hypothesis: string;
  minimalTest: string;
  passSignal: string;
  sourceSeat?: SeatId;
  sourceUtteranceId?: string;
}
