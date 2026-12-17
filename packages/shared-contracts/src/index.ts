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
