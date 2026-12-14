import type {
  AudiencePanelSummary,
  PersonaCard,
  SeatId,
  Stance,
  Verdict,
} from '@arkhe/shared-contracts';
import type { SessionSnapshot } from './thread.js';

export type DecisionDimensionId = 'demand' | 'finance' | 'risk' | 'execution';

export type HumanStance = 'support' | 'oppose' | 'watch';

export interface HumanOpinion {
  id: string;
  author: string;
  stance: HumanStance;
  note: string;
  dimension?: DecisionDimensionId | 'overall';
  createdAt: number;
}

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
  source: 'server' | 'local';
  createdAt: number;
}

export interface ExtendedPersonaCard extends PersonaCard {
  fidelityPct?: number;
}

export interface DistillPersonaResponse {
  name: string;
  persona: ExtendedPersonaCard;
  fidelityPct?: number;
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

export interface ExtendedAudiencePanelSummary extends AudiencePanelSummary {
  focusGroup?: FocusGroupSummary | null;
  priceCurve?: PriceCurveSummary | null;
  scoringMethod?: string;
  calibrationHistory?: CalibrationHistoryPoint[];
  progress?: AudienceProgressInfo | null;
  realSampleComparison?: {
    count: number;
    realBuyRate: number;
    simBuyRate: number;
    diffPctPoints: number;
    note: string;
  };
}

export interface ExtendedSessionSnapshot extends SessionSnapshot {
  decisionMap?: DecisionMapData | null;
  humanOpinions?: HumanOpinion[];
  capabilities?: {
    challenge?: boolean;
    humanOpinions?: boolean;
    distillPersona?: boolean;
  };
}

export interface Action48hCard {
  hypothesis: string;
  minimalTest: string;
  passSignal: string;
  sourceSeat?: SeatId;
  sourceUtteranceId?: string;
}
