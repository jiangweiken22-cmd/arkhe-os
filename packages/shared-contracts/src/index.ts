/**
 * READ-ONLY SHARED INTERFACE CONTRACT (`@arkhe/shared-contracts`)
 * Locked by Carbon before parallel worker dispatch across Executive & Spark (Ages 9-12) Editions.
 */

export type LocaleCode = 'zh-CN' | 'zh-TW' | 'en-US';
export type EditionMode = 'executive' | 'spark'; // Adult Entrepreneur vs. 9-12 Youth Founder
export type WorkspaceViewMode = 'studio' | 'collab' | 'roadshow';
export type OrchestrationPattern = 'directed_chain' | 'dual_arena_swarm' | 'red_blue_premortem';

export type ThinkingHatColor =
  | 'white'   // Pure Verified Facts & Master Ledger
  | 'red'     // Gut Intuition & Emotional Friction
  | 'black'   // Lethal Risks & Redline Audit
  | 'yellow'  // Upside Leverage & Compound Value
  | 'green'   // Creative Pivot & Genetic Crossover
  | 'purple'  // 7th Entrepreneur Hat: First Principles & Asymmetric Odds
  | 'blue';   // Chief-of-Staff Meta Control

export type ScoringRegimeId = 'cashcow' | 'powerlaw' | 'blitz' | 'efficiency';
export type VerdictSignal = 'CORE_CONVICTION' | 'CALL_OPTION_MVP' | 'LIMIT_ORDER_WATCH' | 'HARD_VETO_GRAVEYARD';

/** 推荐默认模型列表（M3.2 起解除 5 模型硬编码白名单，允许自由接入本机扫描到的全部智能体与离线 Ollama 模型）。 */
export const SEAT_MODEL_WHITELIST = [
  'claude-opus-5-5',                 // Claude.app / PPAI Opus 5.5
  'gemini-carbon-max',               // Gemini.app Carbon
  'gemini-4-neon',                   // Antigravity Neon
  'deepseek-account/deepseek-flash', // DSH
  'minimax-m4',                      // MiniMax Code / 豆包
] as const;
export type BuiltinSeatModelId = (typeof SEAT_MODEL_WHITELIST)[number];
export type SeatModelId = BuiltinSeatModelId | (string & {});
export const EFFORT_LEVELS = ['max', 'xhigh', 'high'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export interface ModelChannelBinding {
  seatId: string;
  seatLabel: Record<LocaleCode, string>;
  primaryModel: SeatModelId;
  primarySource:
    | 'claude_cli_ppai'
    | 'agy_neon'
    | 'gemini_web'
    | 'minimax_m4'
    | 'dsh_flash'
    | 'ollama_local'
    | 'codex_cli'
    | 'orca_bot'
    | 'claude_agent'
    | 'doubao_local'
    | 'custom_local';
  fallbackModel: SeatModelId;
  effort: EffortLevel;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
}

export interface GrillMeQuestionNode {
  id: string;
  layer: 1 | 2 | 3; // 1=Motivation/False-Premise, 2=Master-Ledger Loss-Cap & Owner, 3=Legal/Tax/Tech Trap
  prompt: Record<EditionMode, Record<LocaleCode, string>>;
  answer?: string;
  weight: number;
}

export interface ProblemCharter {
  ideaTitle: string;
  anonymousMaskId: string; // Strips founder identity to defeat LLM sycophancy
  clarityScore: number;    // Must be >= 85 to unlock downstream multi-agent deliberation
  unlocked: boolean;
  maxAcceptableLossAmount: number;
  dedicatedOwner: string;
  redlineAssumptions: string[];
}

export interface FourFieldSeatOutput {
  seatId: string;
  hat: ThinkingHatColor;
  modelSignature: string;
  plainVerdict: string;       // Mandatory plain-spoken verdict (zero corporate jargon)
  hardEvidence: string[];     // Verified URLs, social media posts, or ledger numbers
  lethalFlaw: string;         // Core vulnerability identified
  flipThreshold: string;      // Exact quantitative condition that flips this seat's vote
  vetoTriggered?: boolean;
  vetoDomain?: 'legal_ip' | 'cpa_tax' | 'compliance' | 'cross_border' | 'cto_tech' | 'cash_drawdown';
}

export interface QuantFactorInput {
  pmfPainScore: number;       // 0-100 from social scraping + consumer 5-Whys
  asymmetricOddsRatio: number;// 1x - 15x upside/downside
  cashPaybackSafety: number;  // 0-100 post-tax payback & invoice chain safety
  antiCrushMoat: number;      // 0-100 survival after dimensional strike
  orgBandwidthFit: number;    // 0-100 master ledger team bandwidth minus hallway friction
  maxCashDrawdownPct: number; // % of free cash lost in worst-case scenario
  hardProfessionalVeto: boolean;
}

export interface QuantVerdictResult {
  regime: ScoringRegimeId;
  compositeScore: number;
  normalizedFactors: [number, number, number, number, number];
  winProbability: number;
  strategicSharpe: number;
  quarterKellyPositionPct: number;
  verdict: VerdictSignal;
  vetoReasons: string[];
}

export interface WhiteboardFunnelNode {
  id: string;
  label: string;
  conversionPct: number;
  unitPrice: number;
  unitVariableCost: number;
}

export interface TaxAdjustedPnLSnapshot {
  capexStartup: number;
  monthlyFixedOpex: number;
  effectiveVatAndCorpTaxPct: number;
  receivableDaysLag: number;
  breakevenMonth: number | null;
  minCashPoint: number;
  monthlyNetCashCurve: {
    optimistic: number[];
    baseline: number[];
    pessimistic: number[];
  };
  circuitBreakerTriggered: boolean;
}

export interface ExecutionWorkItem {
  id: string;
  phase: '48h_falsification' | 'week_1_2_mvp' | 'month_1_scale';
  title: string;
  executorType: 'human_teammate' | 'orca_local_agent';
  assignee: string;
  dodMetric: string;
  killGateThreshold: string;
  status: 'todo' | 'in_progress' | 'verified';
}

export interface ChiefOfStaffTelemetry {
  runId: string;
  pattern: OrchestrationPattern;
  roundsCompleted: number;
  externalSearchesExecuted: number;
  echoChamberRejections: number;
  deSlopRewritesCount: number;
  dissentingMinorityQuotes: Array<{ seat: string; quote: string }>;
  quantVerdict: QuantVerdictResult;
  pnlSnapshot: TaxAdjustedPnLSnapshot;
  executionPlan: ExecutionWorkItem[];
}

export interface CuaScreenGuidance {
  edition: EditionMode;
  mode: 'executive_auto_delegate' | 'spark_socratic_anti_ghostwriting';
  activeWindowTitle: string;
  spotlightRegion?: { x: number; y: number; width: number; height: number };
  coachPrompt: string;
  suggestedNextStep: string;
}

export interface RsiEvolutionRecord {
  patchId: string;
  sourceLoop: 'fast_user_feedback' | 'slow_reality_backfill';
  targetModule: 'grill_tree' | 'persona_skill' | 'quant_weights' | 'orchestrator_route';
  goldenBenchmarkPassed: boolean;
  antiSycophancyDelta: number;
  summary: string;
}

export * from './runtime.js';

/* ==== M3.3 ==== */
import type { SeatId as M33SeatId } from './runtime.js';

export type RoomParticipantRole = 'host' | 'guest_human';
export type RoomParticipantPermission = 'read_only' | 'speak';

export interface RoomParticipant {
  id: string;
  sessionId: string;
  displayName: string;
  roleTitle?: string;
  role: RoomParticipantRole;
  permission: RoomParticipantPermission;
  joinedAt: number;
  lastSeenAt: number;
  online: boolean;
}

export interface RoomInviteSummary {
  id: string;
  sessionId: string;
  label?: string;
  shortCode: string;
  tokenPreview: string;
  defaultPermission: RoomParticipantPermission;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  usedByName?: string;
  revokedAt: number | null;
  status: 'active' | 'used' | 'expired' | 'revoked';
}

export interface RoomInviteCreated extends RoomInviteSummary {
  /** 一次性不可猜测邀请令牌：仅在创建时返回一次，核销后即失效 */
  token: string;
  lanIp: string;
  joinUrl: string;
  shortUrl: string;
  localJoinUrl: string;
}

export interface RoomStateSnapshot {
  sessionId: string;
  lanIp: string;
  port: number;
  participants: RoomParticipant[];
  invites: RoomInviteSummary[];
  activeBlindVote: BlindVoteRoundView | null;
  blindVoteHistory: BlindVoteRoundView[];
  viewerRole: RoomParticipantRole;
  viewerPermission: RoomParticipantPermission;
  viewerId: string;
  viewerName: string;
}

export interface RoomChatMessage {
  id: string;
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: RoomParticipantRole;
  text: string;
  mentionedHumans: Array<{ id: string; displayName: string }>;
  mentionedSeats: M33SeatId[];
  createdAt: number;
}

export type BlindVoteStance = 'support' | 'conditional' | 'oppose';

export interface BlindVoteBallot {
  voterId: string;
  voterName: string;
  roleTitle?: string;
  stance: BlindVoteStance;
  reason: string;
  confidence: number;
  submittedAt: number;
}

export interface BlindVoteSummary {
  tally: {
    support: number;
    conditional: number;
    oppose: number;
    total: number;
  };
  consensus:
    | 'unanimous_support'
    | 'unanimous_oppose'
    | 'majority_support'
    | 'majority_oppose'
    | 'split'
    | 'empty';
  humanSplit: boolean;
  humanAiDivergent: boolean;
  aiMajorityStance?: BlindVoteStance | null;
  headline: string;
  divergences: string[];
}

export interface BlindVoteRoundView {
  id: string;
  sessionId: string;
  question: string;
  durationSec: number;
  asyncMode?: boolean;
  anonymous: boolean;
  status: 'open' | 'revealed';
  startedAt: number;
  endsAt: number;
  revealedAt: number | null;
  createdBy: string;
  submittedCount: number;
  submittedVoterIds: string[];
  /** 截止揭晓前仅本人可见自己已锁定的底牌；他人选票严格不可见 */
  myBallot?: BlindVoteBallot | null;
  /** 仅 status === 'revealed' 时下发全体明牌选票与分歧汇总 */
  ballots?: BlindVoteBallot[];
  summary?: BlindVoteSummary | null;
}

export interface PartnerQuestionnaireOption {
  value: string;
  label: string;
  signal: string;
}

export interface PartnerQuestionnaireItem {
  id:
    | 'risk_appetite'
    | 'conflict_style'
    | 'bottom_line'
    | 'negotiation_posture'
    | 'concession_trigger'
    | 'speaking_tone';
  title: string;
  prompt: string;
  options: readonly PartnerQuestionnaireOption[];
}

export interface PartnerQuestionnaireAnswer {
  questionId: PartnerQuestionnaireItem['id'];
  value: string;
  note?: string;
}

/** 3 分钟手机二选一情境问卷题目 */
export interface PartnerMobileSurveyQuestion {
  id: string;
  dimension: string;
  scenario: string;
  optionA: string;
  optionB: string;
  /** 团队默认倾向或发起人预设答案（0=A，1=B），用于生成团队分歧对照卡 */
  teamBaselineChoice: 0 | 1;
}

export interface PartnerMobileSurveyAnswer {
  questionId: string;
  choice: 0 | 1;
}

export interface TeamDivergenceItem {
  questionId: string;
  dimension: string;
  scenario: string;
  partnerChoiceLabel: string;
  teamChoiceLabel: string;
  aligned: boolean;
  coachingNote: string;
}

export interface TeamDivergenceCard {
  partnerName: string;
  totalQuestions: number;
  alignedCount: number;
  divergentCount: number;
  alignmentPct: number;
  hasHostBaseline?: boolean;
  headline: string;
  items: TeamDivergenceItem[];
  generatedAt: number;
}

export interface PartnerMobileSurveyLink {
  id: string;
  personaId: string;
  personaName: string;
  token: string;
  lanIp: string;
  surveyUrl: string;
  localSurveyUrl: string;
  status: 'pending' | 'submitted' | 'expired';
  expiresAt: number;
  submittedAt: number | null;
}

export interface PartnerMobileSurveyView {
  personaId: string;
  personaName: string;
  roleTitle?: string;
  locale?: LocaleCode;
  status: 'pending' | 'submitted' | 'expired';
  expiresAt: number;
  questions: PartnerMobileSurveyQuestion[];
  divergenceCard?: TeamDivergenceCard | null;
}

export interface PartnerDistillSources {
  chatHistory: {
    imported: boolean;
    format?: 'wechat' | 'colon' | 'json' | 'plain';
    messageCount: number;
    targetSpeaker?: string;
  };
  mobileSurvey: {
    completed: boolean;
    answeredCount: number;
    alignmentPct?: number;
    divergenceCard?: TeamDivergenceCard | null;
  };
  negotiationRehearsal: {
    practiced: boolean;
    rehearsalCount: number;
    totalRounds: number;
    rewindCount: number;
  };
}

export interface PartnerNegotiationProfile {
  roleTitle?: string;
  targetSpeaker?: string;
  chatSampleCount: number;
  catchphrases: string[];
  riskAppetite: string;
  conflictStyle: string;
  bottomLine: string;
  negotiationPosture: string;
  concessionTrigger: string;
  speakingTone: string;
  openingStyle: string;
  /** 三源汇合状态与一致率口径拆分 */
  sources?: PartnerDistillSources;
  /** 向后兼容字段：有实测时等于 verifiedFidelityPct，否则等于 materialCoveragePct */
  estimatedFidelityPct?: number;
  /** 素材覆盖度（仅反映已提供聊天/问卷/练手素材完整度，非真一致率） */
  materialCoveragePct?: number;
  /** 10 题盲测 / 本人问卷实测一致率；未实测时严格为 null */
  verifiedFidelityPct?: number | null;
  /** 是否经真实 LLM 蒸馏提炼 */
  distilledByLlm?: boolean;
  teamDivergenceCard?: TeamDivergenceCard | null;
}

export type NegotiationDifficulty = 'realistic' | 'tough' | 'cooperative';
export type NegotiationStance = 'firm' | 'probing' | 'conditional' | 'agree' | 'walkaway';

export interface NegotiationTurn {
  id: string;
  round: number;
  speaker: 'user' | 'partner_twin';
  message: string;
  concession?: string;
  evidence?: string;
  stance?: NegotiationStance;
  pressureTactic?: string;
  unspokenConcern?: string;
  concessionCondition?: string;
  dealProbability?: number;
  coachTip?: string;
  model?: string;
  channel?: string;
  createdAt: number;
}

export interface NegotiationSummary {
  outcome: 'agreement_likely' | 'deadlock' | 'needs_prep';
  dealProbability: number;
  likelyObjections: string[];
  effectiveLevers: string[];
  redLinesTriggered: string[];
  recommendedScript: string;
  disclaimer: string;
  generatedAt: number;
}

export interface NegotiationRehearsal {
  id: string;
  sessionId?: string | null;
  personaId: string;
  personaName: string;
  topic: string;
  myGoal: string;
  myBottomLine: string;
  openingOffer?: string;
  difficulty: NegotiationDifficulty;
  status: 'active' | 'completed';
  rewindCount: number;
  turns: NegotiationTurn[];
  summary?: NegotiationSummary | null;
  createdAt: number;
  updatedAt: number;
}

export type DataFeedFileType = 'pdf' | 'xlsx' | 'xls' | 'csv' | 'txt';

export interface DataFeedNumericStat {
  column: string;
  count: number;
  min: number;
  max: number;
  sum: number;
  avg: number;
  latest?: number;
}

export interface DataFeedSheetSummary {
  name: string;
  headers: string[];
  rowCount: number;
  numericStats: DataFeedNumericStat[];
  sampleRows: Record<string, string>[];
}

export interface DataFeedAttachment {
  id: string;
  sessionId: string;
  fileName: string;
  fileType: DataFeedFileType;
  byteSize: number;
  uploadedBy: string;
  uploadedAt: number;
  summary: string;
  pageCount?: number;
  sheets?: DataFeedSheetSummary[];
  extractedMetrics: string[];
  redactedExcerpt: string;
  rawTextPreview: string;
  warnings?: string[];
}

export type M33ServerEvent =
  | { type: 'room.participant'; participant: RoomParticipant; action: 'joined' | 'left' | 'kicked' | 'permission_changed' }
  | { type: 'room.message'; message: RoomChatMessage }
  | { type: 'blind_vote.update'; round: BlindVoteRoundView }
  | { type: 'data_feed.added'; attachment: DataFeedAttachment }
  | { type: 'data_feed.removed'; fileId: string }
  | { type: 'negotiation.updated'; rehearsal: NegotiationRehearsal };
/* ==== /M3.3 ==== */

/* ==== M3.4 ==== */
import type { OrcadBotSummary, SeatId, Verdict } from './runtime.js';

export const M34_UNCOMPUTED_LABEL = '这项还没算出来' as const;
export const M34_UNCOMPUTED_LABEL_EN = 'Not calculated yet' as const;

export const M34_COMPARE_COLUMNS = [
  '投多少钱',
  '最坏亏多少',
  '多久回本',
  '谁反对',
  '48 小时第一步',
] as const;

export const M34_COMPARE_COLUMNS_EN = [
  'Upfront Cost',
  'Worst-Case Loss',
  'Payback Time',
  'Who Objects',
  '48h First Step',
] as const;

export type M34CompareStatus = 'grilling' | 'running' | 'suspended' | 'issued';

export interface M34CompareOpponent {
  seatId: SeatId;
  seatName: string;
  veto: boolean;
  reason: string;
}

export interface M34BranchCompareRow {
  sessionId: string;
  isBaseline: boolean;
  isHoldBaseline?: boolean;
  branchLabel: string;
  premiseText: string;
  state: M34CompareStatus;
  verdict: Verdict | null;
  verdictLabel: string;
  /** 从已有账本提取的实际投入额（元）；账本缺失时严格为 null，绝不编造 */
  investCny: number | null;
  investDisplay: string;
  /** 从已有悲观现金流或止损上限提取的最坏亏损额（元）；缺失时严格为 null */
  worstLossCny: number | null;
  worstLossDisplay: string;
  /** 从已有基准累计现金流算出的回本月数（1–12）；缺失或未回本时为 null */
  paybackMonths: number | null;
  paybackStatus: 'computed' | 'beyond_12m' | 'uncomputed';
  paybackDisplay: string;
  opponents: M34CompareOpponent[];
  opponentsDisplay: string;
  /** 复用 derive48hAction 口径的 48 小时第一步；缺失时为 null */
  firstStep48h: string | null;
  firstStep48hDisplay: string;
  stopLossCny: number | null;
  owner: string;
  updatedAt: number;
}

export interface M34BranchCompareTable {
  rootSessionId: string;
  currentSessionId: string;
  columns: readonly [string, string, string, string, string];
  rows: M34BranchCompareRow[];
  generatedAt: number;
}

export interface M34CalibrationPredictionItem {
  id: string;
  sessionId: string;
  sessionIdea: string;
  seat?: SeatId;
  statement: string;
  prob: number;
  lockedAt: number;
  dueAt: number;
  outcome?: 0 | 1;
  resolvedAt?: number;
  overdue: boolean;
}

export interface M34CalibrationSeatStat {
  seatId: SeatId;
  resolvedCount: number;
  sufficient: boolean;
  hitCount: number;
  accuracyPct: number | null;
  brierScore: number | null;
  avgBiasPct: number | null;
  plainBadge: string;
}

export interface M34CalibrationBucket {
  rangeLabel: string;
  count: number;
  avgPredictedPct: number;
  actualHitPct: number;
}

export interface M34CalibrationReport {
  minSampleSize: number;
  sufficient: boolean;
  totalPredictions: number;
  resolvedCount: number;
  pendingCount: number;
  overdueCount: number;
  hitCount: number;
  /** 样本不足时严格为 null，绝不用两三个样本吹出准确率 */
  accuracyPct: number | null;
  brierScore: number | null;
  optimismBiasPct: number | null;
  recommendedSafetyMarginPct: number | null;
  plainHint: string;
  seatStats: M34CalibrationSeatStat[];
  buckets: M34CalibrationBucket[];
  pendingPredictions: M34CalibrationPredictionItem[];
  resolvedPredictions: M34CalibrationPredictionItem[];
  updatedAt: number;
}

export interface M34BotDispatchPreview {
  sessionId: string;
  orcadReachable: boolean;
  availableBots: OrcadBotSummary[];
  recommendedBot: string | null;
  title: string;
  firstStep48h: string;
  brief: string;
  stopLossCny: number | null;
  owner: string;
}

export interface M34BotDispatchRecord {
  id: string;
  sessionId: string;
  botName: string;
  botAddress: string;
  title: string;
  brief: string;
  confirmedByUser: true;
  confirmedAt: number;
  messageId: string | null;
  chatId: string | null;
  createdAt: number;
}
/* ==== /M3.4 ==== */

/* ==== M3.5 ==== */
export interface WorkspaceAuthResponse {
  workspaceId: string;
  workspaceCode: string;
  workspaceToken: string;
  expiresAt: number;
  role: 'workspace_owner';
}

export interface ShareBriefCreated {
  id: string;
  token: string;
  sessionId: string;
  shareUrl: string;
  localShareUrl: string;
  maskAmounts: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface ShareBriefView {
  id: string;
  sessionId: string;
  idea: string;
  edition: EditionMode;
  locale: LocaleCode;
  state: string;
  verdict: Verdict | null;
  verdictLabel: string;
  maskAmounts: boolean;
  stopLossDisplay: string;
  owner: string;
  summaryPoints: string[];
  opponents: Array<{ seatName: string; veto: boolean; claim: string }>;
  firstStep48h: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface CampImportCashflow {
  optimistic?: number[];
  base?: number[];
  pessimistic?: number[];
  initialInvest?: number;
  monthlyRevenue?: number;
  monthlyCost?: number;
  stopLossAmount?: number;
  currency?: 'CNY' | 'USD' | 'EUR' | 'GBP' | 'SGD';
  fxRate?: number;
}

export interface CampImportRequest {
  projectName: string;
  summary: string;
  edition?: EditionMode;
  locale?: LocaleCode;
  owner?: string;
  holdBaseline?: {
    summary: string;
    monthlyCashCny?: number;
    opportunityCostNote?: string;
  };
  cashflow?: CampImportCashflow;
  assumptions?: string[];
  sourceStage?: string;
}

export interface CampImportResponse {
  sessionId: string;
  edition: EditionMode;
  locale: LocaleCode;
  sessionUrl: string;
  localSessionUrl: string;
  businessTemplateId: string;
  maturityStage: 'spark_0_to_01' | 'validate_01_to_1' | 'scale_1_to_10';
}
/* ==== /M3.5 ==== */

/* ==== M4.0 ==== */
import type { ChatRoomReplyRecord, SessionLedgerState } from './runtime.js';

export type CollabRole = 'host' | 'guest';
export type CollabPermission = 'can_speak' | 'read_only';

export interface CollabPresenceMember {
  participantId: string;
  displayName: string;
  role: CollabRole;
  permission: CollabPermission;
  color: string;
  joinedAt: number;
  inVoice?: boolean;
  onWhiteboard?: boolean;
  speaking?: boolean;
  drawing?: boolean;
  screenSharing?: boolean;
  muted?: boolean;
  cursor?: { x: number; y: number } | null;
}

export interface WhiteboardSnapshot {
  sessionId: string;
  extractedPoints: string[];
  noteSummary?: string;
  redactedCount: number;
  hasImage?: boolean;
  updatedAt: number;
  updatedBy?: string;
}

export type CollabWsErrorCode =
  | 'read_only'
  | 'bad_payload'
  | 'unauthorized'
  | 'not_found'
  | 'room_full'
  | 'internal';

export type CollabWsEvent =
  | {
      type: 'welcome';
      sessionId: string;
      self: CollabPresenceMember;
      members: CollabPresenceMember[];
      ledgerState: SessionLedgerState | null;
      ledgerVersion: number;
      yjsStateBase64: string;
      sceneJson?: string | null;
      whiteboardSnapshot?: WhiteboardSnapshot | null;
    }
  | {
      type: 'presence.update';
      sessionId: string;
      members: CollabPresenceMember[];
    }
  | {
      type: 'yjs.sync';
      sessionId: string;
      stateBase64: string;
      sceneJson?: string | null;
    }
  | {
      type: 'yjs.update';
      sessionId?: string;
      updateBase64: string;
      sceneJson?: string | null;
      senderId?: string;
      senderName?: string;
      clientId?: string;
    }
  | {
      type: 'awareness.update';
      sessionId?: string;
      participantId?: string;
      displayName?: string;
      color?: string;
      clientId?: string;
      cursor?: { x: number; y: number } | null;
      speaking?: boolean;
      drawing?: boolean;
      payload?: Record<string, unknown>;
    }
  | {
      type: 'ledger.patch';
      patch: Partial<SessionLedgerState>;
      clientVersion?: number;
      clientId?: string;
    }
  | {
      type: 'ledger.sync';
      sessionId: string;
      actorId: string;
      actorName: string;
      changedFields: string[];
      ledgerState: SessionLedgerState;
      version: number;
      updatedAt: number;
      clientId?: string;
    }
  | {
      type: 'rtc.join';
      sessionId?: string;
      fromId?: string;
      displayName?: string;
      color?: string;
      muted?: boolean;
      screenSharing?: boolean;
    }
  | {
      type: 'rtc.leave';
      sessionId?: string;
      fromId?: string;
    }
  | {
      type: 'rtc.offer';
      sessionId?: string;
      fromId?: string;
      fromName?: string;
      targetId: string;
      sdp: unknown;
    }
  | {
      type: 'rtc.answer';
      sessionId?: string;
      fromId?: string;
      fromName?: string;
      targetId: string;
      sdp: unknown;
    }
  | {
      type: 'rtc.ice';
      sessionId?: string;
      fromId?: string;
      targetId: string;
      candidate: unknown;
    }
  | {
      type: 'rtc.state';
      sessionId?: string;
      fromId?: string;
      displayName?: string;
      color?: string;
      joined?: boolean;
      muted?: boolean;
      speaking?: boolean;
      screenSharing?: boolean;
      videoEnabled?: boolean;
    }
  | {
      type: 'whiteboard.analyzed';
      sessionId: string;
      snapshot: WhiteboardSnapshot;
      messageId: string | null;
    }
  | {
      type: 'error';
      code: CollabWsErrorCode;
      message: string;
    }
  | {
      type: 'ping';
      ts?: number;
    }
  | {
      type: 'pong';
      ts: number;
    };

export interface WhiteboardAnalyzeRequest {
  textElements: string[];
  noteSummary?: string;
  imageDataUrl?: string;
  question?: string;
  locale?: LocaleCode;
  triggerAdvisors?: boolean;
  targetSeats?: SeatId[];
}

export interface WhiteboardAnalyzeResponse {
  ok: true;
  extractedPoints: string[];
  redactedCount: number;
  messageId: string | null;
  whiteboardSnapshot: WhiteboardSnapshot;
  replies?: ChatRoomReplyRecord<SeatId>[];
}

export interface RtcIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface RtcConfigResponse {
  mode: 'p2p_mesh' | 'livekit';
  maxPeers: number;
  iceServers: RtcIceServerConfig[];
  wsSignalingPath: string;
  livekit?: {
    url: string;
    roomName: string;
    token: string;
    identity: string;
    name: string;
  };
}
/* ==== /M4.0 ==== */
