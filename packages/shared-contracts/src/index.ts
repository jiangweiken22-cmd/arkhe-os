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

/* ==== M3.4 ==== */
import type { OrcadBotSummary, SeatId, Verdict } from './runtime.js';

export const M34_UNCOMPUTED_LABEL = '这项还没算出来' as const;

export const M34_COMPARE_COLUMNS = [
  '投多少钱',
  '最坏亏多少',
  '多久回本',
  '谁反对',
  '48 小时第一步',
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
  columns: typeof M34_COMPARE_COLUMNS;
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
