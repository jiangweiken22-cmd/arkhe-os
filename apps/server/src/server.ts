// 本地推演服务：HTTP + SSE，只绑 127.0.0.1。编排是纯函数 step()，这里只做 I/O：持久化、调通道、推流。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import {
  analyzeWhiteboardInput,
  blindVoteBallotsToHumanOpinions,
  buildBlindVoteView,
  buildCanvasDiagnosis,
  buildDecisionMap,
  buildDynamicSeatsForInquiry,
  buildFallbackGuideTurn,
  buildFallbackNegotiationReply,
  buildGuideDecisionMap,
  buildGuidePrompt,
  buildNegotiationSummary,
  buildNegotiationTurnPrompt,
  buildSeatsForBusinessTemplate,
  buildSeatsFromGuideTurn,
  BUSINESS_TEMPLATES,
  classifyInquiryTopic,
  DEFAULT_BLIND_VOTE_DURATION_SEC,
  deriveAudienceDraft,
  deriveDefaultHoldBaseline,
  deriveFirstStep48hFromSession,
  detectBusinessTemplate,
  detectMaturityStage,
  distillPartnerTwinProfile,
  distillPartnerTwinWithLlm,
  estimatePartnerFidelityPct,
  estimatePartnerMaterialCoveragePct,
  evaluateHoldoutBaseline,
  evaluateNegotiationReply,
  evaluateProblemCharter,
  extractJson,
  extractLedgerInitialValuesFromFeeds,
  filterCoachNotesForViewer,
  formatDataFeedsForPrompt,
  formatPlainCny,
  generatePrivateCoachNote,
  getLocalizedBusinessTemplate,
  getPartnerMobileSurveyQuestions,
  getPartnerQuestionnaire3Min,
  groundInformationGaps,
  isAsyncBlindVoteRound,
  isBlindVoteExpired,
  isSkipOrIrrelevant,
  isStartNowCommand,
  isValidDedicatedOwner,
  matchKnowledgeForInquiry,
  MAX_BLIND_VOTE_DURATION_SEC,
  MAX_DATA_FEED_BYTES,
  maxTurnsForMaturityStage,
  mergeMobileSurveyIntoPartner,
  MIN_BLIND_VOTE_DURATION_SEC,
  parseGuideReply,
  parseLocalDataFeed,
  PARTNER_MOBILE_SURVEY_QUESTIONS,
  PARTNER_QUESTIONNAIRE_3MIN,
  redact,
  renderQrSvg,
  REPEATED_SETBACK_WINDOW_MS,
  resolveRsiRuntimeConfig,
  restore,
  rewindNegotiationTurns,
  runRebuttalGate,
  runRsiIteration,
  simulateAudience,
  systemPrompt,
  validateRsiPatchCandidate,
  validateSeatModelBinding,
  validateSeatReply,
  type CoachModelCaller,
  type GroundingBrief,
  type MatchedFrameworkSummary,
  type PartnerLlmCaller,
  type ReferenceCaseSummary,
  type RsiCandidatePatch,
  type RsiHoldoutBaselineSummary,
  type RsiPatchCategory,
  type RsiRuntimeConfig,
  type RsiSessionSnapshotInput,
  type StoredBlindVoteRound,
} from '@arkhe/core-engine';
import { initOrchestration, step, type OrchestrationInput } from '@arkhe/core-engine/orchestrator';
import {
  CORE_SEATS,
  defaultCoreSeats,
  isCoreSeat,
  isGuestSeat,
  MAX_GUEST_SEATS,
  MAX_PERSONA_TOTAL_LEN,
  MAX_SEAT_FOCUS_LEN,
  personaTextLength,
  seatDisplayName,
  verdictDisplayName,
  type AudienceDraft,
  type AudienceMode,
  type AudiencePanelSummary,
  type AudienceSegment,
  type BlindVoteBallot,
  type BlindVoteRoundView,
  type BlindVoteStance,
  type BusinessTemplateId,
  type CampImportResponse,
  type ChannelBinding,
  type ChannelId,
  type ChatRoomReplyRecord,
  type CoreSeat,
  type CurrencyCode,
  type DataFeedAttachment,
  type DecisionMap,
  type Edition,
  type EvidenceRef,
  type FermiStep,
  type ForkPremise,
  type GuestId,
  type GuideTurn,
  type HoldBaseline,
  type HumanOpinion,
  type Locale,
  type MaturityStage,
  type MidRunNote,
  type NegotiationDifficulty,
  type NegotiationRehearsal,
  type NegotiationTurn,
  type OrcadSessionLink,
  type PartnerMobileSurveyAnswer,
  type PartnerMobileSurveyLink,
  type PartnerMobileSurveyView,
  type PartnerNegotiationProfile,
  type PartnerQuestionnaireAnswer,
  type PersonaCard,
  type PersonaSample,
  type Prediction,
  type PrivacyMode,
  type PurchaseIntent,
  type RoomChatMessage,
  type RoomInviteCreated,
  type RoomInviteSummary,
  type RoomParticipant,
  type RoomParticipantPermission,
  type RoomStateSnapshot,
  type RuntimeInfo,
  type SeatCallRequest,
  type SeatChannel,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatRole,
  type SeatSpec,
  type ServerEvent,
  type SessionLedgerState,
  type SessionMode,
  type SessionSource,
  type ShareBriefCreated,
  type ShareBriefView,
  type Stance,
  type WhiteboardAnalyzeResponse,
  type WorkspaceAuthResponse,
} from '@arkhe/shared-contracts';
import {
  AllChannelsDownError,
  CassetteChannel,
  ClaudeCliChannel,
  CodexCliChannel,
  DshChannel,
  MODEL_CHANNEL,
  OllamaChannel,
  OrcadChannel,
  OrcadRuntimeClient,
  Router,
  scanLocalAgentEcosystem,
  type CaseFixture,
  type LocalRadarScanOptions,
  type SeatModelChoice,
} from '@arkhe/seat-runtime';
import {
  buildRtcConfig,
  createCollabHub,
  mergeLedgerPatch,
  type RtcEnvConfig,
} from './collabWs.js';
import {
  buildChatMentionCall,
  deriveOrcadGateSpec,
  evaluateChatMentionReply,
  findLatestUtterance,
  resolveMentionTargets,
} from './orcadBridge.js';
import {
  createDefaultHoldoutPredictor,
  distillPersonaFromMaterials,
  evaluateHoldoutVerification,
  sanitizePersonaForHttp,
  type HoldoutBlindQuestion,
  type HoldoutPredictionItem,
  type HoldoutPredictor,
  type ServerHoldoutQuestion,
  type ServerStoredPersona,
} from './personaHoldout.js';
import {
  buildCollabExtraContext,
  detectLanIpv4,
  isAllowedHostHeader,
  isAllowedOriginHeader,
  normalizePublicOrigin,
  resolveMixedMentionTargets,
  resolvePublicBaseUrl,
  resolveSafeBindHost,
} from './m33Collab.js';
import { queryCrossProjectCalibration } from './m34Routes.js';
import { Store, type ExtendedServerEvent, type RoomInviteRow, type RoomParticipantRow, type SessionRow } from './store.js';

export type {
  HoldoutBlindQuestion,
  HoldoutPredictionItem,
  HoldoutPredictor,
  ServerHoldoutQuestion,
  ServerStoredPersona,
};

const EDITIONS: readonly Edition[] = ['executive', 'spark'];
const LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW', 'en-US'];
const SOURCES: readonly SessionSource[] = ['web', 'mcp'];
const SESSION_MODES: readonly SessionMode[] = ['open_inquiry', 'business_pitch'];
const SEATS: readonly SeatRole[] = ['steward', 'ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'];
const MAX_TEXT = 4000;
const GUIDE_TIMEOUT_MS = 45_000;

/** Grill Me 固定题库，等权；答满且止损线、责任人有效后清晰度才能到 85%。 */
const GRILL: Record<Locale, string>[] = [
  { 'zh-CN': '谁会为它付钱？已经有过真实付款或试单吗？', 'zh-TW': '誰會為它付錢？已經有過真實付款或試單嗎？', 'en-US': 'Who will pay for this? Any real payments or trial orders yet?' },
  { 'zh-CN': '现在靠哪些人、设备或产能来交付？', 'zh-TW': '現在靠哪些人、設備或產能來交付？', 'en-US': 'Which people, equipment or capacity will deliver it today?' },
  { 'zh-CN': '东西怎么送到客户手里？每单成本多少？', 'zh-TW': '東西怎麼送到客戶手上？每單成本多少？', 'en-US': 'How does it reach customers, and what does each order cost?' },
  { 'zh-CN': '账期、发票和税务上有什么要求？', 'zh-TW': '帳期、發票和稅務上有什麼要求？', 'en-US': 'What payment terms, invoicing or tax requirements apply?' },
  { 'zh-CN': '预算多少？出现什么信号就停？', 'zh-TW': '預算多少？出現什麼訊號就停？', 'en-US': 'What is the budget, and which signal makes you stop?' },
];

export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

export const DEFAULT_BINDINGS: ChannelBinding[] = SEATS.map(role => ({
  role, primary: 'claude-cli', fallbacks: ['dsh'], model: 'claude-opus-5-5', timeoutMs: 120_000,
}));

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

const AUDIENCE_MODES: readonly AudienceMode[] = ['off', 'draft', 'simulate'];
const PURCHASE_INTENTS: readonly PurchaseIntent[] = ['certain', 'probable', 'maybe', 'unlikely', 'never'];

export interface AppOptions {
  store: Store; router: Router; token: string;
  bindings?: ChannelBinding[]; now?: () => number;
  /** 允许跨域调用的前端源（workbench dev server） */
  origins?: string[];
  /** 在 / 托管的前端构建产物目录（apps/workbench/dist） */
  staticDir?: string;
  /** 60 人模拟明细落盘目录（默认 .arkhe/audience，绝不写进 docs/） */
  audienceDir?: string;
  /** 人群模拟超时毫秒数（默认 180s） */
  audienceTimeoutMs?: number;
  /** 测试可注入自定义模拟实现 */
  audienceSimulator?: typeof simulateAudience;
  /** 测试可注入自定义分身盲测作答通道（绝不接收本人答案） */
  predictHoldoutAnswers?: HoldoutPredictor;
  /** 测试可注入自定义全网补数 fetch 实现 */
  groundingFetch?: typeof fetch;
  /** 可选 RSI 台账 JSON 落盘目录（不设置时仅持久化至 SQLite） */
  rsiDataDir?: string;
  /** 可选注入 orcad 运行时客户端（未注入且全部通道为 Cassette 回放时自动走零子进程 replay 态） */
  orcadClient?: OrcadRuntimeClient;
  /** 可选注入本机全生态智能体雷达探测选项（单测可零副作用覆盖） */
  localRadarOptions?: Partial<LocalRadarScanOptions>;
  /** 可选注入私密心智教练模型调用器（测试可注入成功/故障场景） */
  coachModelCaller?: CoachModelCaller;
  /** 可选注入本地小时函数（用于确定性测试深夜不可逆触发） */
  localHour?: () => number;
  /** M3.3 允许局域网私有 IPv4 访问（不绑 0.0.0.0，仅放行明确私有局域网 Host） */
  allowLan?: boolean;
  /** M3.3 可选覆盖局域网 IPv4（单测可确定性注入） */
  lanIp?: string;
  /** M3.5 远程部署公网基址（如 https://arkhe.example.com），用于邀请短链/二维码/手机问卷/简报分享 */
  publicOrigin?: string;
  /** M3.5 可选注入合伙人真 LLM 蒸馏调用器（单测可零外部依赖覆盖） */
  partnerLlmCaller?: PartnerLlmCaller;
  /** M4.0 可选注入 RTC / LiveKit 环境变量（单测可确定性覆盖） */
  rtcEnv?: RtcEnvConfig;
  /** M4.0 Yjs 白板 SQLite 防抖落盘延迟毫秒数（默认 150ms） */
  collabPersistDebounceMs?: number;
}

type AuthContext =
  | { kind: 'host'; workspaceId: string; workspaceCode?: string; isWorkspaceScoped?: boolean }
  | { kind: 'guest'; sessionId: string; participant: RoomParticipantRow };

const ALLOWED_CURRENCIES: readonly CurrencyCode[] = ['CNY', 'USD', 'EUR', 'GBP', 'SGD'];
const DEFAULT_CURRENCY_FX: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  GBP: 9.1,
  SGD: 5.4,
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export function createApp(o: AppOptions): Server {
  const { store, router, token } = o;
  const bindings = o.bindings ?? DEFAULT_BINDINGS;
  const now = o.now ?? Date.now;
  const origins = new Set(o.origins ?? ['http://localhost:5178', 'http://127.0.0.1:5178']);
  const audienceDir = o.audienceDir ?? '.arkhe/audience';
  const audienceTimeoutMs = o.audienceTimeoutMs ?? 180_000;
  const runAudienceSim = o.audienceSimulator ?? simulateAudience;
  const subs = new Map<string, Set<{ viewerId: string; isGuest: boolean; write: (id: number | null, ev: ExtendedServerEvent) => void }>>();
  const inFlightGuides = new Set<string>();
  const inFlightMentions = new Set<string>();
  const inFlightOrcadSyncs = new Set<string>();
  const inFlightCoach = new Set<string>();
  let privacyMode: PrivacyMode = router.isOfflineConfidentialMode() ? 'offline_confidential' : 'masked';
  const abort = new AbortController();
  const resolveLanIp = () => o.lanIp ?? detectLanIpv4();
  const collabHub = createCollabHub({
    store,
    hostToken: token,
    now,
    allowLan: o.allowLan,
    publicOrigin: o.publicOrigin,
    origins,
    persistDebounceMs: o.collabPersistDebounceMs,
    getDefaultSafetyMarginPct: (locale) => queryCrossProjectCalibration(store, now(), locale).recommendedSafetyMarginPct,
  });
  const predictHoldout = o.predictHoldoutAnswers ?? createDefaultHoldoutPredictor(router, abort.signal);
  const orcadClient = o.orcadClient ?? new OrcadRuntimeClient({ now });
  const isOrcadReplay = (): boolean => {
    if (o.orcadClient) return false;
    const live = router.channelRuntimeInfo();
    return live.length > 0 && live.every((c) => c.isReplay);
  };

  const getActiveRsiConfig = (): RsiRuntimeConfig => resolveRsiRuntimeConfig(store.listPromotedRsiPatches());
  let cachedHoldoutBaseline: { sig: string; baseline: RsiHoldoutBaselineSummary } | null = null;
  const getCachedHoldoutBaseline = (
    activeCfg: RsiRuntimeConfig,
    promotedPatches: readonly { id: string; promotedAt: number }[],
  ): RsiHoldoutBaselineSummary => {
    const sig = `${JSON.stringify(activeCfg)}|${promotedPatches.map((p) => `${p.id}@${p.promotedAt}`).join(',')}`;
    if (cachedHoldoutBaseline && cachedHoldoutBaseline.sig === sig) {
      return cachedHoldoutBaseline.baseline;
    }
    const baseline = evaluateHoldoutBaseline(activeCfg);
    cachedHoldoutBaseline = { sig, baseline };
    return baseline;
  };

  function bridgeFramework(fw: MatchedFrameworkSummary) {
    return {
      ...fw,
      domain: fw.domain,
      summary: fw.diagnosticAngle,
      redline: fw.quantitativeRule,
      formula: fw.quantitativeRule,
      source: fw.academicOrigin,
    };
  }

  function bridgeCase(cs: ReferenceCaseSummary) {
    const url = /^https?:\/\//i.test(cs.sourceCitation) ? cs.sourceCitation : undefined;
    return {
      ...cs,
      outcome: cs.polarity,
      lesson: cs.failureOrSuccessMechanism,
      summary: cs.failureOrSuccessMechanism,
      metrics: cs.benchmarkMetrics,
      source: cs.sourceCitation,
      ...(url ? { url } : {}),
    };
  }

  function bridgeGroundingBrief(brief: GroundingBrief | null | undefined): GroundingBrief | undefined {
    if (!brief) return undefined;
    const mode: 'live_web' | 'benchmark_corpus' | 'mixed' = brief.liveWebCount > 0 && brief.curatedCount > 0
      ? 'mixed'
      : brief.liveWebCount > 0
        ? 'live_web'
        : 'benchmark_corpus';
    const summary = brief.summary ?? (
      brief.liveWebCount > 0 && brief.curatedCount > 0
        ? `已同步 ${brief.liveWebCount} 条实时全网公开检索证据与 ${brief.curatedCount} 条经管基准语料参考。`
        : brief.liveWebCount > 0
          ? `已同步 ${brief.liveWebCount} 条实时全网公开检索证据。`
          : `已从经管基准语料库匹配 ${brief.curatedCount} 条定量红线与真实商业案例参考。`
    );
    const items = brief.items ?? brief.evidences.map((e) => {
      const url = /^https?:\/\//i.test(e.urlOrCitation) ? e.urlOrCitation : undefined;
      const credibility: 'high' | 'medium' | 'low' = e.provider === 'duckduckgo'
        ? 'low'
        : e.provider === 'wikipedia' || e.provider === 'github' || e.provider === 'knowledge_framework'
          ? 'high'
          : 'medium';
      return {
        ...e,
        ...(url ? { url } : {}),
        source: e.urlOrCitation,
        credibility,
      };
    });
    return {
      ...brief,
      summary,
      mode,
      updatedAt: brief.updatedAt ?? brief.generatedAt,
      items,
    };
  }

  function bridgeGuideTurn(turn: GuideTurn): GuideTurn {
    const ext = turn as GuideTurn & {
      matchedFrameworks?: MatchedFrameworkSummary[];
      referenceCases?: ReferenceCaseSummary[];
    };
    return {
      ...turn,
      ...(Array.isArray(ext.matchedFrameworks)
        ? { matchedFrameworks: ext.matchedFrameworks.map(bridgeFramework) }
        : {}),
      ...(Array.isArray(ext.referenceCases)
        ? { referenceCases: ext.referenceCases.map(bridgeCase) }
        : {}),
    };
  }

  function computeSessionKnowledge(r: SessionRow) {
    const rsiCfg = getActiveRsiConfig();
    const latestGuide = r.guide.at(-1);
    const kind = latestGuide?.kind ?? classifyInquiryTopic(r.idea, { tightenSeatRouting: rsiCfg.tightenSeatRouting }).kind;
    const answers = [
      ...r.answers,
      ...r.guide.map((g) => g.userInput).filter((x): x is string => Boolean(x && !isSkipOrIrrelevant(x) && !isStartNowCommand(x))),
    ];
    const km = matchKnowledgeForInquiry({
      idea: r.idea,
      kind,
      answers,
      topK: Math.max(3, rsiCfg.knowledgeTopK),
      frameworkThreshold: rsiCfg.frameworkThreshold,
      caseThreshold: rsiCfg.caseThreshold,
      minLexicalScore: rsiCfg.minLexicalScore,
      requireBalancedCases: true,
    });
    return {
      matchedFrameworks: km.frameworks.map(bridgeFramework),
      referenceCases: km.cases.map(bridgeCase),
    };
  }

  const publish = (sid: string, id: number | null, ev: ExtendedServerEvent) => {
    for (const sub of subs.get(sid) ?? []) {
      // M3.2 / M3.3 私密心智教练红线：服务端按发起人身份过滤，绝不向来宾或非发起人推送
      if (ev.type === 'coach.note' && (sub.isGuest || sub.viewerId !== ev.note.initiatorId)) continue;
      // M3.3 盲投红线：未开票事件绝不下发任何选票详情或个人 myBallot 给他人
      if (ev.type === 'blind_vote.update' && ev.round.status === 'open') {
        const sanitizedRound: BlindVoteRoundView = {
          ...ev.round,
          myBallot: undefined,
          ballots: undefined,
          summary: undefined,
        };
        sub.write(id, { type: 'blind_vote.update', round: sanitizedRound });
        continue;
      }
      sub.write(id, ev);
    }
  };
  const record = (sid: string, ev: ExtendedServerEvent) => publish(sid, store.append(sid, ev), ev);

  const defaultCoachCaller: CoachModelCaller = async ({ system, prompt }) => {
    const preferred: ChannelId[] = router.isOfflineConfidentialMode()
      ? ['ollama', 'claude-cli']
      : ['claude-cli', 'minimax-api', 'dsh', 'ollama', 'orcad'];
    const avail = router.availableChannelIds();
    const target = preferred.find((id) => avail.includes(id)) ?? avail[0];
    if (!target) throw new Error('no channel available for coach');
    const res = await router.rawCall(
      target,
      { seat: 'guest:coach', system, prompt, timeoutMs: 25_000, round: 1, attempt: 0 },
      abort.signal,
    );
    return { text: res.text, model: res.model, channel: res.channel };
  };

  const defaultPartnerLlmCaller: PartnerLlmCaller | null = o.partnerLlmCaller
    ?? (async ({ system, prompt }) => {
      const live = router.channelRuntimeInfo();
      const avail = router.availableChannelIds();
      const nonReplay = live.find((c) => !c.isReplay && c.state !== 'open' && avail.includes(c.id));
      if (!nonReplay) throw new Error('no live channel for partner distillation');
      const res = await router.rawCall(
        nonReplay.id,
        { seat: 'guest:partner-distill', system, prompt, timeoutMs: 25_000, round: 1, attempt: 0 },
        abort.signal,
      );
      return { text: res.text, model: res.model, channel: res.channel };
    });

  function resolveClientHour(req: IncomingMessage, bodyObj?: Record<string, unknown>): number | undefined {
    const fromBody = bodyObj?.clientHour;
    if (typeof fromBody === 'number' && Number.isInteger(fromBody) && fromBody >= 0 && fromBody <= 23) {
      return fromBody;
    }
    const headerRaw = req.headers['x-arkhe-client-hour'];
    if (typeof headerRaw === 'string' && /^\d{1,2}$/.test(headerRaw.trim())) {
      const n = Number(headerRaw.trim());
      if (n >= 0 && n <= 23) return n;
    }
    return undefined;
  }

  async function maybeDeliverCoachNote(sid: string, opts: { round?: number; extraUserText?: string; clientHour?: number } = {}) {
    if (inFlightCoach.has(sid)) return null;
    const r = store.get(sid);
    if (!r) return null;
    inFlightCoach.add(sid);
    try {
      const existingNotes = store.listCoachNotes(sid);
      const preference = store.getCoachPreference(r.initiatorId);
      const utterances = r.orch?.utterances ?? [];
      const verdict = r.orch?.order?.verdict ?? null;
      const opposeCount = utterances.filter((u) => u.gate.passed && (u.stance === 'oppose' || Boolean(u.veto))).length;
      const userTexts = [
        r.idea,
        ...r.answers,
        ...r.guide.map((g) => g.userInput).filter((x): x is string => Boolean(x)),
        ...r.humanNotes.map((n) => n.text),
        ...(opts.extraUserText ? [opts.extraUserText] : []),
      ];
      const recentSetbackCount7d = store.countRecentSetbacks(r.initiatorId, now() - REPEATED_SETBACK_WINDOW_MS);
      const currentRound = opts.round ?? Math.max(1, r.orch?.audit?.rounds ?? r.guide.length ?? 1);
      const vetoReason = r.orch?.audit?.vetoes?.[0]?.reason ?? null;
      // 深夜 23:00–05:00 判定优先使用前端上报的 clientHour（浏览器本地时区），其次注入的 localHour，最后回退服务器时区
      const resolvedLocalHour = opts.clientHour !== undefined
        ? opts.clientHour
        : (o.localHour ? o.localHour() : new Date(now()).getHours());
      const note = await generatePrivateCoachNote(
        {
          sessionId: sid,
          initiatorId: r.initiatorId,
          idea: r.idea,
          locale: r.locale,
          verdict,
          opposeCount,
          userTexts,
          recentSetbackCount7d,
          localHour: resolvedLocalHour,
          stopLossCny: r.stopLossCny,
          existingNotes,
          currentRound,
          preference,
          advisorQuotes: utterances.filter((u) => u.gate.passed).slice(-6),
          vetoReason,
          now,
        },
        o.coachModelCaller ?? defaultCoachCaller,
      );
      if (!note) return null;
      store.insertCoachNote(note);
      // 私密锦囊只推给发起人订阅者，不写进公开 events 表（杜绝非发起人断线重连拉取）
      publish(sid, null, { type: 'coach.note', note });
      return note;
    } catch {
      // 模型故障或任何异常均静默跳过（Opus §5.3 硬红线）
      return null;
    } finally {
      inFlightCoach.delete(sid);
    }
  }

  /** step → 落库（同一事务）→ 推流 → 执行 call_seat。node:sqlite 同步，单线程下天然按会话串行。 */
  function drive(sid: string, input: OrchestrationInput) {
    const prev = store.get(sid)!.orch!;
    const { next, effects } = step(prev, input);
    const evs = effects.flatMap(e => (e.kind === 'emit' ? [e.event] : []));
    const ids = store.tx(() => {
      if (next !== prev) store.saveOrch(sid, next, now());
      if (next.state === 'issued' && prev.state !== 'issued') store.insertPredictions(next.predictions);
      return evs.map(e => store.append(sid, e));
    });
    evs.forEach((e, i) => publish(sid, ids[i], e));
    for (const e of effects) if (e.kind === 'call_seat') void call(sid, e.req);
    if (next.state === 'issued' && prev.state !== 'issued') {
      void maybeDeliverCoachNote(sid, { round: next.audit?.rounds ?? 1 });
    }
  }

  async function call(sid: string, req: SeatCallRequest) {
    const b = bindings.find(x => x.role === req.seat) ?? bindings.find(x => x.role === 'ceo') ?? bindings[0];
    const row = store.get(sid)!;
    const choice = row.seatModels[req.seat] ?? row.seats.find(s => s.id === req.seat)?.model;
    const locale = row.locale;
    // 自选了模型的席位，主通道按主模型算；主模型没有通道（如未注册 orcad 时的 gemini-4-neon）时写主模型名。
    const from = choice ? (router.resolveChannelForModel(choice.primaryModel) ?? MODEL_CHANNEL[choice.primaryModel] ?? choice.primaryModel) : b.primary;
    const base = { seat: req.seat, round: req.round, attempt: req.attempt } as const;
    record(sid, { type: 'seat.start', seat: req.seat, round: req.round, channel: from });
    try {
      // ponytail: seat.delta 只推实时流、不落库，断线续传看不到中间增量，只看到 seat.done。
      const { result, degradedFrom } = await router.call(req, abort.signal, text => publish(sid, null, { type: 'seat.delta', seat: req.seat, text }), choice);
      if (degradedFrom) {
        const reason = router.health().find(h => h.id === from)?.lastError ?? `${from} unavailable`;
        record(sid, { type: 'channel.degraded', seat: req.seat, from, to: result.channel, reason, userReason: degradedUserReason(locale, false) });
      }
      drive(sid, { type: 'seat_result', ...base, result, ...(degradedFrom ? { degradedFrom } : {}), now: now() });
    } catch (e: any) {
      if (abort.signal.aborted) return;
      const down = e instanceof AllChannelsDownError;
      const reason = down ? e.errors.join('; ') : String(e?.message ?? e);
      if (down) record(sid, { type: 'channel.degraded', seat: req.seat, from, to: null, reason, userReason: degradedUserReason(locale, true) });
      // 该席位所有通道都失败就挂起（保留已完成发言，等用户 resume），不按缺席继续，
      // 否则断网时会把后面几个席位全记成缺席。
      drive(sid, { type: 'seat_failed', ...base, reason, allChannelsOpen: down, now: now() });
    }
  }

  async function startWithAudienceSimulation(r: SessionRow) {
    const draft = r.audience ?? deriveAudienceDraft({ idea: r.idea, answer1: r.answers[0] ?? '', locale: r.locale, edition: r.edition });
    const cal = store.getAudienceCalibration('global');
    const available = router.availableChannelIds().filter((id): id is 'dsh' | 'claude-cli' => id === 'dsh' || id === 'claude-cli');
    const channels: readonly ('dsh' | 'claude-cli')[] = available.length ? available : ['claude-cli'];
    const simSignal = AbortSignal.any([abort.signal, AbortSignal.timeout(audienceTimeoutMs)]);
    let panel: AudiencePanelSummary | null = null;
    let audiencePredictions: Prediction<SeatId>[] = [];
    let audienceEvidence: EvidenceRef[] = [];

    try {
      const seed = seedFromString(r.id);
      const res = await runAudienceSim(
        {
          sessionId: r.id,
          proposal: [r.idea, ...r.answers].join('\n'),
          locale: r.locale,
          edition: r.edition,
          sampleSize: 60,
          seed,
          segments: draft.segments,
          fermi: draft.fermi,
          calibrationK: cal.k,
          calibrationN: cal.n,
          ...(draft.importedSamples?.length ? { importedSamples: draft.importedSamples } : {}),
        },
        {
          now,
          signal: simSignal,
          availableChannels: channels,
          onProgress: (p) => {
            publish(r.id, null, { type: 'audience.progress', completed: p.completed, total: p.total, failedBatches: p.failedBatches });
          },
          callBatch: async ({ channel, system, prompt, signal }) => {
            const target: ChannelId = available.includes(channel) ? channel : channels[0];
            const out = await router.rawCall(target, { sessionId: r.id, seat: 'guest:audience', system, prompt, timeoutMs: audienceTimeoutMs }, signal);
            return out.text;
          },
          callFocusGroup: async ({ channel, system, prompt, signal }) => {
            const target: ChannelId = available.includes(channel) ? channel : channels[0];
            const out = await router.rawCall(target, { sessionId: r.id, seat: 'guest:focus-group', system, prompt, timeoutMs: Math.min(30_000, audienceTimeoutMs) }, signal);
            return out.text;
          },
        },
      );
      // 完整 60 人明细落盘至运行时目录 .arkhe/audience/<sessionId>.json（绝不写进 docs/）
      mkdirSync(audienceDir, { recursive: true, mode: 0o700 });
      const detailPath = join(audienceDir, `${r.id}.json`);
      writeFileSync(detailPath, JSON.stringify({
        sessionId: r.id,
        generatedAt: now(),
        summary: res.summary,
        samples: res.samples,
        importedSamples: draft.importedSamples ?? [],
      }, null, 2), { mode: 0o600 });
      panel = { ...res.summary, detailPath };
      audiencePredictions = res.predictions;
      audienceEvidence = res.evidence.map((ev) => ({ ...ev, detailPath }));
    } catch (e: any) {
      if (abort.signal.aborted) return;
      // 90s 超时或通道失败安全降级：不阻塞主推演
      panel = {
        mode: 'simulate',
        simulated: true,
        label: '模拟，非实证',
        sampleSize: 0,
        inMarketCount: 0,
        intentDist: { certain: 0, probable: 0, maybe: 0, unlikely: 0, never: 0, total: 0 },
        willingness: { lower: 0, upper: 0, k: cal.k, calibrationN: cal.n, calibratedLabel: cal.n > 0 ? `已校准 ${cal.n} 次` : '经验初值（未校准）' },
        priceRange: null,
        topAlternatives: [],
        topTrustBlockers: [],
        warnings: [{ code: 'timeout_degraded', message: `人群模拟超时或失败已安全降级：${String(e?.message ?? e).slice(0, 120)}` }],
        resampled: false,
        deepDives: [],
        sources: [],
      };
    }

    if (abort.signal.aborted) return;
    drive(r.id, {
      type: 'start',
      now: now(),
      audience: panel,
      audiencePredictions,
      audienceEvidence,
    });
  }

  function grillStatus(r: SessionRow) {
    const questions = GRILL.map((q, i) => ({ id: `g${i + 1}`, layer: 1 as const, weight: 20, prompt: { executive: q, spark: q }, answer: r.answers[i] }));
    const c = evaluateProblemCharter(r.idea, questions, r.stopLossCny, r.owner, r.locale);
    const blockerCodes: BlockerCode[] = [];
    if (!c.unlocked) {
      if (!isValidDedicatedOwner(r.owner)) blockerCodes.push('owner');
      if (!(Number.isFinite(r.stopLossCny) && r.stopLossCny > 0)) blockerCodes.push('stop_loss');
      if (c.clarityScore < 85) blockerCodes.push('clarity');
    }
    return {
      clarity: c.clarityScore / 100,
      nextQuestion: r.answers.length < GRILL.length ? GRILL[r.answers.length][r.locale] : null,
      blockers: c.unlocked ? [] : c.redlineAssumptions,
      blockerCodes,
    };
  }

  const session = (id: string) => {
    const r = store.get(id);
    if (!r) throw new HttpError(404, 'session not found');
    return r;
  };

  function computeRuntimeInfo(): RuntimeInfo {
    const liveChannels = router.channelRuntimeInfo();
    const first = liveChannels.find((c) => c.state !== 'open') ?? liveChannels[0];
    return {
      liveChannels,
      defaultModel: first?.model ?? bindings[0]?.model ?? 'claude-opus-5-5',
      isOfflineReplay: liveChannels.length > 0 && liveChannels.every((c) => c.isReplay),
    };
  }

  async function computeAndSaveLocalGrounding(r: SessionRow): Promise<GroundingBrief> {
    const rsiCfg = getActiveRsiConfig();
    const latestGuide = r.guide.at(-1);
    const kind = latestGuide?.kind ?? classifyInquiryTopic(r.idea, { tightenSeatRouting: rsiCfg.tightenSeatRouting }).kind;
    const answers = [
      ...r.answers,
      ...r.guide.map((g) => g.userInput).filter((x): x is string => Boolean(x && !isSkipOrIrrelevant(x) && !isStartNowCommand(x))),
    ];
    const localBrief = await groundInformationGaps({
      sessionId: r.id,
      idea: r.idea,
      kind,
      missing: latestGuide?.missing,
      answers,
      allowNetwork: false,
      knowledgeOptions: {
        topK: Math.max(3, rsiCfg.knowledgeTopK),
        frameworkThreshold: rsiCfg.frameworkThreshold,
        caseThreshold: rsiCfg.caseThreshold,
        minLexicalScore: rsiCfg.minLexicalScore,
        requireBalancedCases: true,
      },
      now: now(),
    });
    const prev = r.groundingBrief;
    let merged: GroundingBrief = localBrief;
    if (prev && prev.liveWebCount > 0) {
      const prevLive = prev.evidences.filter((e) => e.sourceType === 'live_web');
      const seen = new Set(prevLive.map((e) => `${e.sourceType}|${e.title}|${e.urlOrCitation}`));
      const combined = [
        ...prevLive,
        ...localBrief.evidences.filter((e) => !seen.has(`${e.sourceType}|${e.title}|${e.urlOrCitation}`)),
      ];
      merged = bridgeGroundingBrief({
        ...localBrief,
        evidences: combined,
        liveWebCount: prevLive.length,
        curatedCount: combined.length - prevLive.length,
        networkAttempted: prev.networkAttempted,
        degradedSources: prev.degradedSources,
        items: undefined,
        summary: undefined,
        mode: undefined,
      })!;
    }
    store.saveGrounding(r.id, merged, now());
    return merged;
  }

  function startSessionRun(r: SessionRow, skipGrill: boolean) {
    if (r.orch) throw new HttpError(409, `already ${r.orch.state}`);
    if (!skipGrill) {
      const st = grillStatus(r);
      if (st.blockers.length) return st;
    }
    const rsiCfg = getActiveRsiConfig();
    const latestGuide = r.guide.at(-1);
    const guideContext = r.guide
      .map((g) => (g.userInput && !isSkipOrIrrelevant(g.userInput) ? `用户补充：${g.userInput}` : ''))
      .filter(Boolean);
    const premiseGaps = r.mode === 'open_inquiry'
      ? (latestGuide?.premiseGaps?.length ? latestGuide.premiseGaps : latestGuide?.missing)
      : undefined;
    const owner = r.owner || (r.locale === 'en-US' ? 'Decision Owner' : '发起人');
    const dataFeedPrompt = formatDataFeedsForPrompt(store.listDataFeeds(r.id), 1500);
    store.saveOrch(r.id, initOrchestration({
      sessionId: r.id,
      edition: r.edition,
      locale: r.locale,
      idea: r.idea,
      stopLossCny: r.stopLossCny,
      owner,
      grillAnswers: [...r.answers, ...guideContext, ...(dataFeedPrompt ? [dataFeedPrompt] : [])],
      seats: r.seats,
      mode: r.mode,
      premise: r.premise,
      ...(premiseGaps?.length ? { premiseGaps } : {}),
      ...(r.humanNotes.length ? { humanNotes: r.humanNotes } : {}),
      ...(r.groundingBrief ? { groundingBrief: r.groundingBrief } : {}),
      rsiConfig: rsiCfg,
    }), now());
    if (r.audience?.mode === 'simulate') {
      void startWithAudienceSimulation(r);
    } else {
      drive(r.id, { type: 'start', now: now() });
    }
    return null;
  }

  async function generateGuideTurn(
    sessionId: string,
    userInput: string | undefined,
  ): Promise<{ turn: GuideTurn; autoStarted: boolean }> {
    const r = session(sessionId);
    const rsiCfg = getActiveRsiConfig();
    const dataFeeds = store.listDataFeeds(r.id);
    const dataFeedBlock = formatDataFeedsForPrompt(dataFeeds, 1400, r.locale);
    const maturityStage = r.maturityStage
      ?? r.guide.at(-1)?.maturityStage
      ?? detectMaturityStage(r.idea, [...r.guide, ...(userInput ? [{ userInput }] : [])], r.edition);
    const maxTurns = maxTurnsForMaturityStage(maturityStage);
    const runtimeOpts = {
      knowledgeOptions: {
        topK: Math.max(2, rsiCfg.knowledgeTopK),
        frameworkThreshold: rsiCfg.frameworkThreshold,
        caseThreshold: rsiCfg.caseThreshold,
        minLexicalScore: rsiCfg.minLexicalScore,
        requireBalancedCases: true,
      },
      tightenSeatRouting: rsiCfg.tightenSeatRouting,
      boostAntiSycophancyPrompt: rsiCfg.boostAntiSycophancyPrompt,
      edition: r.edition,
      maturityStage,
      ...(dataFeedBlock ? { dataFeedBlock } : {}),
    };
    const turnNum = r.guide.length + 1;
    const rt = computeRuntimeInfo();
    const targetCh = rt.liveChannels.find((c) => c.state !== 'open');
    const prevSkipStreak = r.guide.at(-1)?.skipStreak ?? 0;
    const nextSkipStreak = userInput && isSkipOrIrrelevant(userInput) ? prevSkipStreak + 1 : 0;
    const hardStop = Boolean(
      (userInput && isStartNowCommand(userInput))
      || nextSkipStreak >= 2
      || turnNum >= maxTurns,
    );

    let turn: GuideTurn | null = null;
    if (hardStop) {
      turn = parseGuideReply('{}', r.idea, turnNum, {
        modelUsed: targetCh?.model ?? rt.defaultModel,
        channelUsed: targetCh ? (targetCh.isReplay ? 'offline-replay' : targetCh.id) : 'local-fallback',
        liveModel: Boolean(targetCh && !targetCh.isReplay),
        now: now(),
        userInput,
        history: r.guide,
        runtimeOpts,
        locale: r.locale,
        edition: r.edition,
      }).turn;
    } else if (targetCh) {
      let rewriteReason: string | undefined;
      for (let attempt = 0 as 0 | 1; attempt <= 1; attempt = (attempt + 1) as 0 | 1) {
        const { system, prompt } = buildGuidePrompt(r.idea, r.guide, r.locale, userInput, rewriteReason, runtimeOpts);
        try {
          const out = await router.rawCall(
            targetCh.id,
            {
              sessionId: r.id,
              seat: 'guest:guide',
              system,
              prompt,
              model: targetCh.model,
              timeoutMs: GUIDE_TIMEOUT_MS,
              round: (turnNum >= 2 ? 2 : 1) as 1 | 2,
              attempt,
            },
            abort.signal,
            (delta) => publish(r.id, null, { type: 'guide.delta', turn: turnNum, text: delta }),
          );
          const parsed = parseGuideReply(out.text, r.idea, turnNum, {
            modelUsed: out.model,
            channelUsed: targetCh.isReplay ? 'offline-replay' : out.channel,
            latencyMs: out.latencyMs,
            liveModel: !targetCh.isReplay,
            now: now(),
            userInput,
            history: r.guide,
            runtimeOpts,
            locale: r.locale,
            edition: r.edition,
          });
          if (parsed.termGatePassed || attempt === 1) {
            turn = parsed.turn;
            break;
          }
          rewriteReason = parsed.termGateReason;
        } catch {
          break;
        }
      }
    }

    if (!turn) {
      turn = buildFallbackGuideTurn(r.idea, turnNum, {
        modelUsed: targetCh?.model ?? rt.defaultModel,
        channelUsed: targetCh?.isReplay ? 'offline-replay' : 'offline-fallback',
        liveModel: false,
        now: now(),
        userInput,
        history: r.guide,
        runtimeOpts,
        locale: r.locale,
        edition: r.edition,
      });
    }

    const bridgedTurn = bridgeGuideTurn(turn);
    const fresh = store.get(sessionId);
    if (!fresh || fresh.orch) {
      return { turn: bridgedTurn, autoStarted: false };
    }
    const nextGuide = [...fresh.guide, bridgedTurn];
    store.saveGuide(fresh.id, nextGuide, now());
    if (bridgedTurn.holdBaseline || bridgedTurn.maturityStage) {
      store.saveHoldBaselineAndStage(
        fresh.id,
        {
          ...(bridgedTurn.holdBaseline ? { holdBaseline: bridgedTurn.holdBaseline } : {}),
          ...(bridgedTurn.maturityStage ? { maturityStage: bridgedTurn.maturityStage } : {}),
        },
        now(),
      );
    }
    const modelSelectedSeats = bridgedTurn.liveModel || bridgedTurn.channelUsed === 'offline-replay';
    const keepBusinessTemplateSeats =
      bridgedTurn.kind !== 'personal'
      && bridgedTurn.kind !== 'other'
      && Boolean(fresh.businessTemplateId)
      && !(bridgedTurn.suggestedGuests && bridgedTurn.suggestedGuests.length > 0);
    if (
      fresh.mode === 'open_inquiry'
      && !fresh.customSeats
      && modelSelectedSeats
      && !keepBusinessTemplateSeats
      && (bridgedTurn.selectedSeats.length > 0 || (bridgedTurn.suggestedGuests?.length ?? 0) > 0)
    ) {
      const dynamicSeats = buildSeatsFromGuideTurn(bridgedTurn, fresh.locale, fresh.edition);
      // 系统自动分诊保存动态席位时保持 customSeats = false，不锁死后续分诊更新
      store.saveSeats(fresh.id, dynamicSeats, fresh.seatModels, now());
    }
    record(fresh.id, { type: 'guide.turn', turn: bridgedTurn });

    let autoStarted = false;
    if (bridgedTurn.autoStart) {
      const updated = store.get(fresh.id)!;
      if (!updated.orch) {
        startSessionRun(updated, true);
        autoStarted = true;
      }
    }
    return { turn: bridgedTurn, autoStarted };
  }

  function computeLiveDecisionMap(r: SessionRow, rebuttals: readonly SeatRebuttalRecord<SeatId>[]): DecisionMap | undefined {
    if (r.orch?.utterances.length) {
      return buildDecisionMap({
        idea: r.idea,
        subQuestions: r.orch.subQuestions,
        utterances: r.orch.utterances,
        audience: r.orch.audience,
        humanOpinions: r.humanOpinions,
        seats: r.seats,
        rebuttals,
        locale: r.locale,
        edition: r.edition,
      });
    }
    if (r.guide.length > 0) {
      return buildGuideDecisionMap(r.idea, r.guide, r.humanOpinions);
    }
    return undefined;
  }

  function getSessionParticipantsWithHost(r: SessionRow): RoomParticipant[] {
    const guests = store.listRoomParticipants(r.id);
    const hostName = r.owner?.trim() || '发起人';
    const host: RoomParticipant = {
      id: r.initiatorId,
      sessionId: r.id,
      displayName: hostName,
      roleTitle: '房主',
      role: 'host',
      permission: 'speak',
      joinedAt: 0,
      lastSeenAt: now(),
      online: true,
    };
    return [host, ...guests];
  }

  function formatInviteSummary(inv: RoomInviteRow, t: number): RoomInviteSummary {
    const status: RoomInviteSummary['status'] = inv.revokedAt
      ? 'revoked'
      : inv.usedAt
        ? 'used'
        : t >= inv.expiresAt
          ? 'expired'
          : 'active';
    return {
      id: inv.id,
      sessionId: inv.sessionId,
      ...(inv.label ? { label: inv.label } : {}),
      shortCode: inv.shortCode,
      tokenPreview: `${inv.token.slice(0, 6)}…${inv.token.slice(-4)}`,
      defaultPermission: inv.defaultPermission,
      createdAt: inv.createdAt,
      expiresAt: inv.expiresAt,
      usedAt: inv.usedAt,
      ...(inv.usedByName ? { usedByName: inv.usedByName } : {}),
      revokedAt: inv.revokedAt,
      status,
    };
  }

  function syncRevealedBallotsToHumanOpinions(r: SessionRow, round: StoredBlindVoteRound, ballots: readonly BlindVoteBallot[]) {
    if (ballots.length === 0) return;
    const existingIds = new Set(store.getHumanOpinions(r.id).map((o) => o.id));
    const opinions = blindVoteBallotsToHumanOpinions(round, ballots);
    for (const op of opinions) {
      if (!existingIds.has(op.id)) {
        store.addHumanOpinion(r.id, op);
      }
    }
  }

  function resolveBlindVoteRoundView(
    r: SessionRow,
    round: StoredBlindVoteRound,
    viewerId: string | null,
    t: number,
  ): BlindVoteRoundView {
    let cur = round;
    const ballots = store.listBlindVoteBallots(round.id);
    if (cur.status === 'open' && isBlindVoteExpired(cur, t)) {
      cur = store.markBlindVoteRevealed(cur.id, cur.endsAt) ?? { ...cur, status: 'revealed', revealedAt: cur.endsAt };
      syncRevealedBallotsToHumanOpinions(r, cur, ballots);
      const revealedForBroadcast = buildBlindVoteView(cur, ballots, null, t, r.orch?.utterances, r.locale);
      record(r.id, { type: 'blind_vote.update', round: revealedForBroadcast });
    }
    return buildBlindVoteView(cur, ballots, viewerId, t, r.orch?.utterances, r.locale);
  }

  function buildSnapshot(r: SessionRow, viewerId?: string | null, isGuest = false) {
    const t = now();
    const rebuttals = store.getRebuttals(r.id);
    const decisionMap = computeLiveDecisionMap(r, rebuttals);
    const canvas = buildCanvasDiagnosis({
      idea: r.idea,
      utterances: r.orch?.utterances ?? [],
      audience: r.orch?.audience ?? null,
      humanOpinions: r.humanOpinions,
      guideTurns: r.guide,
      seats: r.seats,
      rebuttals,
      locale: r.locale,
      edition: r.edition,
    });
    const { matchedFrameworks, referenceCases } = computeSessionKnowledge(r);
    const bridgedGrounding = bridgeGroundingBrief(r.groundingBrief);
    const resolvedViewer = isGuest ? (viewerId ?? '__guest__') : (viewerId === undefined ? r.initiatorId : viewerId);
    // M3.3 硬红线：私密心智教练对来宾永不可见（服务端拦截，不依赖前端）
    const coachNotes = isGuest
      ? undefined
      : filterCoachNotesForViewer(store.listCoachNotes(r.id), r.initiatorId, resolvedViewer);
    const rounds = store.listBlindVoteRounds(r.id);
    const blindVoteViews = rounds.map((rd) => resolveBlindVoteRoundView(r, rd, resolvedViewer, t));
    const activeBlindVote = blindVoteViews.find((v) => v.status === 'open') ?? blindVoteViews[0] ?? null;
    const blindVoteHistory = blindVoteViews.filter((v) => v.status === 'revealed');
    const dataFeeds = store.listDataFeeds(r.id);
    const roomParticipants = getSessionParticipantsWithHost(r);
    const roomMessages = store.listRoomMessages(r.id);
    const negotiations = isGuest ? undefined : store.listNegotiationRehearsals({ sessionId: r.id });
    const calibration = queryCrossProjectCalibration(store, t, r.locale);
    const recommendedSafetyMarginPct = calibration.recommendedSafetyMarginPct;
    const maturityStage = r.maturityStage ?? r.guide.at(-1)?.maturityStage ?? detectMaturityStage(r.idea, r.guide, r.edition);
    const holdBaseline = r.holdBaseline ?? r.guide.at(-1)?.holdBaseline ?? deriveDefaultHoldBaseline(r.idea, r.locale);
    return {
      id: r.id,
      edition: r.edition,
      locale: r.locale,
      idea: r.idea,
      mode: r.mode,
      guide: r.guide.map(bridgeGuideTurn),
      ...(r.parentId ? { parentId: r.parentId } : {}),
      ...(r.premise ? { premise: r.premise } : {}),
      humanNotes: r.humanNotes,
      questions: GRILL.map(q => q[r.locale]),
      answers: r.answers,
      stopLossCny: r.stopLossCny,
      owner: r.owner,
      state: r.orch?.state ?? 'grilling',
      source: r.source,
      seats: r.seats,
      audience: r.audience,
      grill: grillStatus(r),
      rebuttals,
      humanOpinions: r.humanOpinions,
      canvas,
      runtimeInfo: computeRuntimeInfo(),
      matchedFrameworks,
      referenceCases,
      chatReplies: store.listChatReplies(r.id),
      orcadLink: store.getOrcadLink(r.id),
      businessTemplateId: r.businessTemplateId ?? detectBusinessTemplate(r.idea, r.answers).id,
      privacyMode,
      maturityStage,
      holdBaseline,
      ledgerState: r.ledgerState,
      recommendedSafetyMarginPct,
      workspaceId: r.workspaceId,
      roomParticipants,
      roomMessages,
      activeBlindVote,
      blindVoteHistory,
      dataFeeds,
      whiteboardSnapshot: store.getWhiteboard(r.id)?.snapshot ?? null,
      ...(negotiations ? { negotiations } : {}),
      ...(coachNotes !== undefined ? { coachNotes } : {}),
      ...(bridgedGrounding ? { groundingBrief: bridgedGrounding } : {}),
      ...(decisionMap ? { decisionMap } : {}),
      capabilities: {
        challenge: true,
        humanOpinions: true,
        distillPersona: !isGuest,
        grounding: true,
        rsi: !isGuest,
        coach: !isGuest,
        localRadar: !isGuest,
      },
    };
  }

  function mapPatchCategoryToModule(category: RsiPatchCategory): string {
    switch (category) {
      case 'question_heuristic': return 'grill_tree';
      case 'knowledge_benchmark': return 'knowledge_base';
      case 'seat_routing_rule': return 'orchestrator_route';
      case 'anti_sycophancy_guard': return 'persona_skill';
    }
  }

  function rsiMetricStatus(score: number): 'good' | 'warn' | 'risk' {
    if (score >= 75) return 'good';
    if (score >= 50) return 'warn';
    return 'risk';
  }

  function buildRsiStatusPayload() {
    const promotedPatches = store.listPromotedRsiPatches();
    const activeCfg = resolveRsiRuntimeConfig(promotedPatches);
    const baseline = getCachedHoldoutBaseline(activeCfg, promotedPatches);
    const runs = store.listRsiRuns(20);
    const latestRun = runs[0] ?? null;
    const passRatePct = Math.round(baseline.passRate * 100);
    const gatePassed = baseline.invariants.passed && baseline.passRate >= 0.9;
    const updatedAt = latestRun?.createdAt ?? now();

    const avgFromRun = (key: 'inquiryFocus' | 'evidenceRigor' | 'canvasCoverage' | 'debateTension' | 'knowledgeGrounding', fallbackScore: number): number => {
      if (!latestRun || latestRun.sessionEvaluations.length === 0) return fallbackScore;
      const sum = latestRun.sessionEvaluations.reduce((acc, ev) => acc + ev.dimensions[key], 0);
      return Math.max(0, Math.min(100, Math.round(sum / latestRun.sessionEvaluations.length)));
    };

    const focusScore = avgFromRun('inquiryFocus', activeCfg.enforceTermAnchoring ? 92 : 84);
    const evidenceScore = avgFromRun('evidenceRigor', activeCfg.requireBalancedCases ? 90 : 80);
    const coverageScore = avgFromRun('canvasCoverage', activeCfg.tightenSeatRouting ? 88 : 80);
    const tensionScore = avgFromRun('debateTension', baseline.invariants.passed ? (activeCfg.boostAntiSycophancyPrompt ? 95 : 88) : 45);
    const riskScore = Math.max(0, Math.min(100, Math.round(passRatePct)));

    const dimensions = [
      {
        id: 'focus',
        label: '追问聚焦度',
        score: focusScore,
        detail: activeCfg.enforceTermAnchoring ? '已启用原话词强锚定与连续两跳零死锁' : '原话词锚定与连跳收口基线正常',
        status: rsiMetricStatus(focusScore),
      },
      {
        id: 'evidence',
        label: '证据扎实度',
        score: evidenceScore,
        detail: `内置经管理论与正反案例对称覆盖（topK=${activeCfg.knowledgeTopK}），噪声零误命中`,
        status: rsiMetricStatus(evidenceScore),
      },
      {
        id: 'bmc_coverage',
        label: '九宫格覆盖度',
        score: coverageScore,
        detail: activeCfg.tightenSeatRouting ? '已启用财税法务精准路由与非跨境席位裁剪' : '九宫格盲区诚实标注与跨格冲突检测在线',
        status: rsiMetricStatus(coverageScore),
      },
      {
        id: 'tension',
        label: '多席位观点张力',
        score: tensionScore,
        detail: baseline.invariants.passed ? '反阿谀证据锁与红队硬不变量全部通过' : '检测到反阿谀不变量异常，已锁死晋升',
        status: rsiMetricStatus(tensionScore),
      },
      {
        id: 'risk_closure',
        label: '风险闭环度',
        score: riskScore,
        detail: `独立盲测集 ${baseline.passedCount}/${baseline.holdoutTotal} 项达标（防过拟合零退化门禁）`,
        status: rsiMetricStatus(riskScore),
      },
    ];

    const evolutions = promotedPatches.map((p) => ({
      id: p.id,
      patchId: p.id,
      at: p.promotedAt,
      title: p.title,
      summary: p.rationale,
      targetModule: mapPatchCategoryToModule(p.category),
      status: 'promoted',
      promoted: true,
    }));

    return {
      // 原生后端与 MCP 字段（100% 保持兼容）
      baselineScore: baseline.avgScore,
      holdoutTotal: baseline.holdoutTotal,
      holdoutPassedCount: baseline.passedCount,
      holdoutPassRate: baseline.passRate,
      invariantsPassed: baseline.invariants.passed,
      invariants: baseline.invariants,
      perKindCounts: baseline.perKindCounts,
      trapCoverage: baseline.trapCoverage,
      promotedPatches,
      runs,
      evaluatedSessionCount: store.countSessions(),
      updatedAt,
      // 前端 RightPanel / m18Types 对齐字段
      version: 'rsi-m2.1',
      source: 'server' as const,
      holdoutGate: {
        passed: gatePassed,
        passRatePct,
        totalCases: baseline.holdoutTotal,
        passedCases: baseline.passedCount,
        lastRunAt: updatedAt,
        summary: `留出集 ${baseline.passedCount}/${baseline.holdoutTotal} 用例通过反滑跪与防过拟合回归门禁`,
      },
      dimensions,
      recentPromotions: evolutions,
      evolutions,
      activeConfig: activeCfg,
    };
  }

  async function runNegotiationTwinTurn(input: {
    personaName: string;
    card: PersonaCard;
    profile?: PartnerNegotiationProfile;
    rehearsal: NegotiationRehearsal;
    userMessage: string;
    concession?: string;
    evidence?: string;
    round: number;
    locale?: Locale;
  }): Promise<NegotiationTurn> {
    const linkedSession = input.rehearsal.sessionId ? store.get(input.rehearsal.sessionId) : undefined;
    const locale: Locale = input.locale ?? linkedSession?.locale ?? 'zh-CN';
    const fallback = buildFallbackNegotiationReply({
      personaName: input.personaName,
      card: input.card,
      profile: input.profile,
      rehearsal: input.rehearsal,
      userMessage: input.userMessage,
      concession: input.concession,
      evidence: input.evidence,
      round: input.round,
      locale,
    });
    const { system, prompt, unredact } = buildNegotiationTurnPrompt({ ...input, locale });
    let evaluated = fallback;
    let model = 'offline-twin';
    let channel = 'local';
    try {
      const avail = router.availableChannelIds();
      const live = router.channelRuntimeInfo();
      const nonReplay = live.find((c) => !c.isReplay && c.state !== 'open');
      if (nonReplay && avail.includes(nonReplay.id)) {
        const res = await router.rawCall(
          nonReplay.id,
          { seat: 'guest:negotiation-twin', system, prompt, timeoutMs: 25_000, round: 1, attempt: 0 },
          abort.signal,
        );
        evaluated = evaluateNegotiationReply({
          rawText: res.text,
          unredact,
          fallback,
          userMessage: input.userMessage,
          concession: input.concession,
          evidence: input.evidence,
          myBottomLine: input.rehearsal.myBottomLine,
          locale,
        });
        model = res.model;
        channel = res.channel;
      }
    } catch {
      /* 断网或通道异常时回退确定性分身画像回应 */
    }
    return {
      id: randomUUID(),
      round: input.round,
      speaker: 'partner_twin',
      message: evaluated.reply,
      stance: evaluated.stance,
      pressureTactic: evaluated.pressureTactic,
      unspokenConcern: evaluated.unspokenConcern,
      concessionCondition: evaluated.concessionCondition,
      dealProbability: evaluated.dealProbability,
      coachTip: evaluated.coachTip,
      model,
      channel,
      createdAt: now(),
    };
  }

  function syncPersonaNegotiationSources(personaId: string) {
    const existing = store.getPersona(personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
    if (!existing) return;
    const rehearsals = store.listNegotiationRehearsals({ personaId });
    const totalRounds = rehearsals.reduce((acc, r) => acc + r.turns.filter((t) => t.speaker === 'user').length, 0);
    const rewindCount = rehearsals.reduce((acc, r) => acc + (r.rewindCount ?? 0), 0);
    const curProfile = existing.negotiationProfile;
    const prevSources = curProfile?.sources ?? {
      chatHistory: { imported: (curProfile?.chatSampleCount ?? 0) > 0, messageCount: curProfile?.chatSampleCount ?? 0 },
      mobileSurvey: { completed: false, answeredCount: 0 },
      negotiationRehearsal: { practiced: false, rehearsalCount: 0, totalRounds: 0, rewindCount: 0 },
    };
    const nextSources = {
      ...prevSources,
      negotiationRehearsal: {
        practiced: rehearsals.length > 0,
        rehearsalCount: rehearsals.length,
        totalRounds,
        rewindCount,
      },
    };
    const materialCoveragePct = estimatePartnerMaterialCoveragePct({
      quoteCount: Math.max(curProfile?.chatSampleCount ?? 0, curProfile?.catchphrases.length ?? 0),
      mobileSurveyCount: nextSources.mobileSurvey.answeredCount,
      rehearsalRounds: totalRounds,
    });
    const verifiedFidelityPct = existing.verified
      ? (existing.fidelityPct ?? curProfile?.verifiedFidelityPct ?? null)
      : (curProfile?.verifiedFidelityPct ?? null);
    const nextProfile: PartnerNegotiationProfile = {
      ...(curProfile ?? {
        chatSampleCount: 0,
        catchphrases: [],
        riskAppetite: '先跑小试点看数据',
        conflictStyle: '拿账本与事实摊开谈',
        bottomLine: existing.card.redLines,
        negotiationPosture: '等价交换、条件绑定',
        concessionTrigger: '真实预付款或阶段里程碑',
        speakingTone: existing.card.tone,
        openingStyle: '先核对底线与核心分歧',
      }),
      sources: nextSources,
      materialCoveragePct,
      verifiedFidelityPct,
      estimatedFidelityPct: verifiedFidelityPct ?? materialCoveragePct,
    };
    store.updatePersonaProfile(
      personaId,
      {
        negotiationProfile: nextProfile,
        ...(existing.verified ? {} : { fidelityPct: materialCoveragePct }),
      },
      now(),
    );
  }

  function sanitizePersonaResponse(p: ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) {
    const base = sanitizePersonaForHttp(p);
    return {
      ...base,
      ...(p.negotiationProfile ? { negotiationProfile: p.negotiationProfile } : {}),
    };
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: URL, auth: AuthContext, port: number) {
    const m = (re: RegExp) => re.exec(url.pathname);
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };
    let g: RegExpExecArray | null;

    const assertHost = () => {
      if (auth.kind !== 'host') throw new HttpError(403, 'forbidden: 仅房主可执行此操作');
    };
    const assertSessionAccess = (sid: string) => {
      if (auth.kind === 'guest' && auth.sessionId !== sid) {
        throw new HttpError(403, 'forbidden: 来宾令牌仅限受邀房间使用');
      }
      if (auth.kind === 'host') {
        const row = store.get(sid);
        if (row && row.workspaceId !== auth.workspaceId) {
          throw new HttpError(403, 'forbidden: 该会话属于其他隔离工作区');
        }
      }
    };
    const assertCanSpeak = (sid: string) => {
      assertSessionAccess(sid);
      if (auth.kind === 'guest' && auth.participant.permission !== 'speak') {
        throw new HttpError(403, '当前为只读旁听权限，请等待房主在界面上放行发言');
      }
    };

    const resolveViewerId = (fallback: string): string => {
      // M3.3 / M3.5 安全红线：来宾与隔离工作区身份由服务端令牌强制锁定
      if (auth.kind === 'guest') return auth.participant.id;
      if (auth.isWorkspaceScoped) return `ws:${auth.workspaceId}`;
      const header = req.headers['x-arkhe-viewer-id'];
      if (typeof header === 'string' && header.trim()) return header.trim().slice(0, 80);
      const param = url.searchParams.get('viewer');
      if (param && param.trim()) return param.trim().slice(0, 80);
      return fallback;
    };

    if (req.method === 'GET' && url.pathname === '/api/sessions') {
      assertHost();
      return json(200, store.list(auth.kind === 'host' ? auth.workspaceId : undefined));
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      return json(200, buildSnapshot(r, resolveViewerId(r.initiatorId), auth.kind === 'guest'));
    }
    if (req.method === 'POST' && url.pathname === '/api/sessions') {
      assertHost();
      const b = await body(req);
      if (!EDITIONS.includes(b.edition) || !LOCALES.includes(b.locale)) throw new HttpError(400, 'edition / locale invalid');
      const source: SessionSource = b.source === undefined ? 'web' : b.source;
      if (!SOURCES.includes(source)) throw new HttpError(400, 'source invalid');
      const mode: SessionMode = b.mode === undefined ? 'business_pitch' : b.mode;
      if (!SESSION_MODES.includes(mode)) throw new HttpError(400, 'mode must be open_inquiry | business_pitch');
      const idea = text(b.idea, 'idea');
      const workspaceId = auth.kind === 'host' ? auth.workspaceId : 'default';
      const initiatorId = auth.kind === 'host' && auth.isWorkspaceScoped
        ? `ws:${workspaceId}`
        : (typeof b.initiatorId === 'string' && b.initiatorId.trim()
          ? b.initiatorId.trim().slice(0, 80)
          : resolveViewerId('initiator-local'));
      const detectedTemplate = detectBusinessTemplate(idea);
      const explicitTemplateRequested = typeof b.businessTemplateId === 'string' && BUSINESS_TEMPLATES.some((t) => t.id === b.businessTemplateId);
      const requestedTemplateId: BusinessTemplateId = explicitTemplateRequested
        ? (b.businessTemplateId as BusinessTemplateId)
        : detectedTemplate.id;
      const hasCustomSeats = b.seats !== undefined || b.guests !== undefined || b.coreFocus !== undefined || b.corePersonas !== undefined;
      // M3.5 P0 真断链修复：新建会话未显式传 customSeats 时，自动按识别到的业态装配对应白话顾问班子
      const { seats: parsedSeats, guestModels } = hasCustomSeats
        ? parseSessionSeats(b, b.locale, b.edition, store)
        : {
            seats: buildSeatsForBusinessTemplate(requestedTemplateId, b.locale, b.edition),
            guestModels: {},
          };
      const seatModels = { ...parseSeatModels(b.seatModels, parsedSeats), ...guestModels };
      const maturityStage: MaturityStage = detectMaturityStage(idea, [], b.edition);
      const holdBaseline: HoldBaseline = b.holdBaseline && typeof b.holdBaseline === 'object' && typeof b.holdBaseline.summary === 'string' && b.holdBaseline.summary.trim()
        ? {
            summary: b.holdBaseline.summary.trim().slice(0, 200),
            ...(typeof b.holdBaseline.monthlyCashCny === 'number' && Number.isFinite(b.holdBaseline.monthlyCashCny) ? { monthlyCashCny: Math.round(b.holdBaseline.monthlyCashCny) } : { monthlyCashCny: 0 }),
            ...(typeof b.holdBaseline.opportunityCostNote === 'string' && b.holdBaseline.opportunityCostNote.trim() ? { opportunityCostNote: b.holdBaseline.opportunityCostNote.trim().slice(0, 160) } : {}),
          }
        : deriveDefaultHoldBaseline(idea, b.locale);
      const id = randomUUID();
      store.create({
        id,
        edition: b.edition,
        locale: b.locale,
        idea,
        stopLossCny: 0,
        owner: '',
        seatModels,
        source,
        seats: parsedSeats,
        mode,
        customSeats: hasCustomSeats || explicitTemplateRequested,
        initiatorId,
        businessTemplateId: requestedTemplateId,
        maturityStage,
        holdBaseline,
        workspaceId,
      }, now());
      const clientHour = resolveClientHour(req, b);
      if (mode === 'open_inquiry') {
        if (b.asyncGuide === true) {
          const row0 = store.get(id)!;
          const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(row0));
          const { matchedFrameworks, referenceCases } = computeSessionKnowledge(row0);
          void generateGuideTurn(id, undefined);
          return json(201, { id, state: 'grilling', source, seats: parsedSeats, mode, businessTemplateId: requestedTemplateId, maturityStage, holdBaseline, guide: [], groundingBrief, matchedFrameworks, referenceCases, runtimeInfo: computeRuntimeInfo() });
        }
        await generateGuideTurn(id, undefined);
        const freshAfterGuide = store.get(id)!;
        const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(freshAfterGuide));
        const fresh = store.get(id)!;
        const { matchedFrameworks, referenceCases } = computeSessionKnowledge(fresh);
        if (clientHour !== undefined) {
          void maybeDeliverCoachNote(id, { round: 1, clientHour });
        }
        return json(201, { id, state: 'grilling', source, seats: fresh.seats, mode, businessTemplateId: requestedTemplateId, maturityStage: fresh.maturityStage ?? maturityStage, holdBaseline: fresh.holdBaseline ?? holdBaseline, guide: fresh.guide.map(bridgeGuideTurn), groundingBrief, matchedFrameworks, referenceCases, runtimeInfo: computeRuntimeInfo() });
      }
      return json(201, { id, state: 'grilling', source, seats: parsedSeats, businessTemplateId: requestedTemplateId, maturityStage, holdBaseline });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/guide$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'guide closed: session already running');
      if (inFlightGuides.has(r.id)) throw new HttpError(409, 'guide turn already in progress');
      const message = text(b.message, 'message');
      const clientHour = resolveClientHour(req, b);
      inFlightGuides.add(r.id);
      try {
        const { turn, autoStarted } = await generateGuideTurn(r.id, message);
        const freshAfterGuide = store.get(r.id)!;
        const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(freshAfterGuide));
        const fresh = store.get(r.id)!;
        const viewerId = resolveViewerId(fresh.initiatorId);
        await maybeDeliverCoachNote(r.id, { round: Math.max(1, fresh.guide.length), extraUserText: message, clientHour });
        const snap = buildSnapshot(fresh, viewerId);
        return json(200, {
          turn,
          guide: snap.guide,
          seats: fresh.seats,
          autoStarted,
          canvas: snap.canvas,
          decisionMap: snap.decisionMap,
          groundingBrief,
          matchedFrameworks: snap.matchedFrameworks,
          referenceCases: snap.referenceCases,
          runtimeInfo: snap.runtimeInfo,
          ...(snap.coachNotes ? { coachNotes: snap.coachNotes } : {}),
        });
      } finally {
        inFlightGuides.delete(r.id);
      }
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/ground$/))) {
      assertHost();
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch?.state === 'issued') {
        throw new HttpError(409, 'session issued: snapshot frozen');
      }
      const queryPool: string[] = [];
      if (b.queries !== undefined) {
        if (!Array.isArray(b.queries) || !b.queries.every((q: unknown) => typeof q === 'string' && q.trim().length > 0 && q.length <= 200)) {
          throw new HttpError(400, 'queries must be an array of non-empty strings ≤ 200 chars');
        }
        queryPool.push(...b.queries.map((q: string) => q.trim()));
      }
      if (b.query !== undefined) {
        if (typeof b.query !== 'string' || b.query.length > 200) {
          throw new HttpError(400, 'query must be a string ≤ 200 chars');
        }
        if (b.query.trim()) queryPool.unshift(b.query.trim());
      }
      let focus: string | undefined;
      if (b.focus !== undefined) {
        if (typeof b.focus !== 'string' || b.focus.length > 200) {
          throw new HttpError(400, 'focus must be a string ≤ 200 chars');
        }
        if (b.focus.trim()) focus = b.focus.trim();
      }
      const customQueries = queryPool.length > 0 ? [...new Set(queryPool)].slice(0, 5) : undefined;
      if (b.allowNetwork !== undefined && typeof b.allowNetwork !== 'boolean') {
        throw new HttpError(400, 'allowNetwork must be a boolean');
      }
      const allowNetwork = b.allowNetwork ?? true;
      const rsiCfg = getActiveRsiConfig();
      const latestGuide = r.guide.at(-1);
      const kind = latestGuide?.kind ?? classifyInquiryTopic(r.idea, { tightenSeatRouting: rsiCfg.tightenSeatRouting }).kind;
      const answers = [
        ...r.answers,
        ...r.guide.map((gt) => gt.userInput).filter((x): x is string => Boolean(x && !isSkipOrIrrelevant(x) && !isStartNowCommand(x))),
      ];
      const rawBrief = await groundInformationGaps({
        sessionId: r.id,
        idea: r.idea,
        kind,
        missing: latestGuide?.missing,
        answers,
        ...(customQueries?.length ? { queries: customQueries } : {}),
        ...(focus ? { focus } : {}),
        allowNetwork,
        ...(o.groundingFetch ? { fetchImpl: o.groundingFetch } : {}),
        knowledgeOptions: {
          topK: Math.max(3, rsiCfg.knowledgeTopK),
          frameworkThreshold: rsiCfg.frameworkThreshold,
          caseThreshold: rsiCfg.caseThreshold,
          minLexicalScore: rsiCfg.minLexicalScore,
          requireBalancedCases: true,
        },
        now: now(),
      });
      const groundingBrief = bridgeGroundingBrief(rawBrief)!;
      store.saveGrounding(r.id, groundingBrief, now());
      record(r.id, { type: 'session.grounded', groundingBrief });
      const fresh = store.get(r.id)!;
      const snap = buildSnapshot(fresh);
      return json(200, {
        groundingBrief,
        addedCount: groundingBrief.evidences.length,
        matchedFrameworks: snap.matchedFrameworks,
        referenceCases: snap.referenceCases,
        snapshot: snap,
      });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/notes$/))) {
      assertCanSpeak(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch?.state === 'issued') {
        throw new HttpError(409, 'session issued: please use /fork to test a new premise');
      }
      const rawText = text(b.text, 'text', 300);
      const author = auth.kind === 'guest'
        ? auth.participant.displayName
        : (typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : '我');
      const note: MidRunNote = {
        id: randomUUID(),
        author,
        text: redact(rawText).text,
        createdAt: now(),
      };
      const humanNotes = store.addHumanNote(r.id, note, now());
      if (r.orch) {
        drive(r.id, { type: 'human_note', note, now: now() });
      } else {
        record(r.id, { type: 'human.note', note });
      }
      const clientHour = resolveClientHour(req, b);
      await maybeDeliverCoachNote(r.id, { extraUserText: rawText, clientHour });
      return json(201, { note, humanNotes });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/ledger$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const cal = queryCrossProjectCalibration(store, now(), r.locale);
      const defaultCurrency: CurrencyCode = r.locale === 'en-US' ? 'USD' : 'CNY';
      const ledgerState: SessionLedgerState = r.ledgerState ?? {
        currency: defaultCurrency,
        fxRate: DEFAULT_CURRENCY_FX[defaultCurrency],
        safetyMarginPct: cal.recommendedSafetyMarginPct ?? null,
        updatedAt: now(),
      };
      return json(200, {
        ledgerState,
        recommendedSafetyMarginPct: cal.recommendedSafetyMarginPct,
      });
    }
    if (req.method === 'PUT' && (g = m(/^\/api\/sessions\/([\w-]+)\/ledger$/))) {
      assertCanSpeak(g[1]);
      const r = session(g[1]);
      const b = await body(req);
      const t = now();
      const cal = queryCrossProjectCalibration(store, t, r.locale);
      const merged = mergeLedgerPatch({
        existing: r.ledgerState,
        patch: b as Record<string, unknown>,
        locale: r.locale,
        nowMs: t,
        defaultSafetyMarginPct: cal.recommendedSafetyMarginPct,
      });
      if (!merged.ok) throw new HttpError(400, merged.error);
      const saved = store.saveLedgerState(r.id, merged.ledger, t);
      collabHub.broadcastLedgerSync(r.id, {
        actorId: auth.kind === 'guest' ? auth.participant.id : resolveViewerId(r.initiatorId),
        actorName: auth.kind === 'guest' ? auth.participant.displayName : (r.owner?.trim() || '发起人'),
        changedFields: merged.changedFields,
        ledgerState: saved,
      });
      return json(200, { ledgerState: saved, recommendedSafetyMarginPct: cal.recommendedSafetyMarginPct });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/rtc\/config$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const identity = auth.kind === 'guest' ? auth.participant.id : resolveViewerId(r.initiatorId);
      const displayName = auth.kind === 'guest' ? auth.participant.displayName : (r.owner?.trim() || '发起人');
      const canSpeak = auth.kind === 'host' || auth.participant.permission === 'speak';
      return json(
        200,
        buildRtcConfig({
          sessionId: r.id,
          identity,
          displayName,
          canSpeak,
          env: o.rtcEnv,
          nowMs: now(),
        }),
      );
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/whiteboard\/analyze$/))) {
      assertCanSpeak(g[1]);
      const r = session(g[1]);
      const b = await bodyWithLimit(req, 4 * 1024 * 1024);
      if (b.textElements !== undefined && (!Array.isArray(b.textElements) || !b.textElements.every((x: unknown) => typeof x === 'string'))) {
        throw new HttpError(400, 'textElements must be an array of strings');
      }
      if (b.textNotes !== undefined && (!Array.isArray(b.textNotes) || !b.textNotes.every((x: unknown) => typeof x === 'string'))) {
        throw new HttpError(400, 'textNotes must be an array of strings');
      }
      const rawTextElements: string[] = Array.isArray(b.textElements)
        ? b.textElements
        : Array.isArray(b.textNotes)
          ? b.textNotes
          : [];
      const noteSummary = typeof b.noteSummary === 'string' ? b.noteSummary : undefined;
      const imageDataUrl =
        typeof b.imageDataUrl === 'string'
          ? b.imageDataUrl
          : typeof b.snapshotPngBase64 === 'string' && b.snapshotPngBase64.trim()
            ? (b.snapshotPngBase64.trim().startsWith('data:image/')
                ? b.snapshotPngBase64.trim()
                : `data:image/png;base64,${b.snapshotPngBase64.trim()}`)
            : undefined;
      if (imageDataUrl && !imageDataUrl.trim().startsWith('data:image/')) {
        throw new HttpError(400, 'imageDataUrl must be a valid data:image/* URI');
      }
      const question =
        typeof b.question === 'string'
          ? b.question
          : typeof b.prompt === 'string'
            ? b.prompt
            : undefined;
      const locale: Locale =
        b.locale === 'zh-CN' || b.locale === 'zh-TW' || b.locale === 'en-US' ? b.locale : r.locale;
      if (
        rawTextElements.every((s) => !s.trim()) &&
        !(noteSummary && noteSummary.trim()) &&
        !imageDataUrl
      ) {
        throw new HttpError(400, 'whiteboard analyze requires non-empty textElements, noteSummary, or imageDataUrl');
      }

      const t = now();
      const author = auth.kind === 'guest'
        ? auth.participant.displayName
        : (typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : (r.owner?.trim() || '发起人'));
      const senderId = auth.kind === 'guest' ? auth.participant.id : resolveViewerId(r.initiatorId);

      // 严格经过 redact() 脱敏所有白板文本元素、备注摘要与提问
      const analyzed = analyzeWhiteboardInput({
        sessionId: r.id,
        textElements: rawTextElements,
        noteSummary,
        imageDataUrl,
        question,
        locale,
        updatedBy: author,
        now: t,
      });

      store.saveWhiteboard(r.id, { snapshot: analyzed.snapshot }, t);

      const participants = getSessionParticipantsWithHost(r);
      const shouldTriggerAdvisors = Boolean(
        b.triggerAdvisors === true ||
        (Array.isArray(b.targetSeats) && b.targetSeats.length > 0) ||
        (analyzed.redactedQuestion && /@/.test(analyzed.redactedQuestion)),
      );

      let targetSeats: SeatId[] = [];
      let mentionedHumans: Array<{ id: string; displayName: string }> = [];
      if (shouldTriggerAdvisors) {
        const mentionText = analyzed.redactedQuestion || (locale === 'en-US' ? '@all Please review the whiteboard snapshot.' : '@全体顾问 请评审这份白板要点');
        const resolved = resolveMixedMentionTargets({
          message: mentionText,
          targetSeats: b.targetSeats,
          sessionSeats: r.seats,
          participants,
          latestGuide: r.guide.at(-1),
        });
        if (resolved.error) throw new HttpError(400, resolved.error);
        targetSeats = resolved.targetSeats;
        mentionedHumans = resolved.mentionedHumans;
      }

      const roomMessage: RoomChatMessage = {
        id: randomUUID(),
        sessionId: r.id,
        senderId,
        senderName: author,
        senderRole: auth.kind === 'guest' ? 'guest_human' : 'host',
        text: analyzed.roomMessageText,
        mentionedHumans,
        mentionedSeats: targetSeats,
        createdAt: t,
      };
      store.insertRoomMessage(roomMessage);
      record(r.id, { type: 'room.message', message: roomMessage });

      // 同步写入会话证据上下文（issued 冻结态不触发 sessions_frozen，仅记录事件流与 session_whiteboards）
      const wbNote: MidRunNote = {
        id: randomUUID(),
        author,
        text: analyzed.roomMessageText.slice(0, 300),
        createdAt: t,
      };
      if (r.orch?.state !== 'issued') {
        store.addHumanNote(r.id, wbNote, t);
      }
      record(r.id, { type: 'human.note', note: wbNote });
      collabHub.broadcastWhiteboardAnalyzed(r.id, analyzed.snapshot, roomMessage.id);

      let replies: ChatRoomReplyRecord<SeatId>[] | undefined;
      if (targetSeats.length > 0 && !inFlightMentions.has(r.id)) {
        inFlightMentions.add(r.id);
        try {
          const extraCollabContext = buildCollabExtraContext({
            dataFeeds: store.listDataFeeds(r.id),
            roomMessages: store.listRoomMessages(r.id),
            participants,
            whiteboardSnapshot: analyzed.snapshot,
            locale,
          });
          const mergedEvidence = [analyzed.promptEvidence, extraCollabContext].filter(Boolean).join('\n');
          const promptMessage = analyzed.redactedQuestion || analyzed.roomMessageText;
          const settled = await Promise.allSettled(
            targetSeats.map(async (seatId) => {
              record(r.id, { type: 'seat.chat.start', seat: seatId, author });
              const prior = findLatestUtterance(r, seatId);
              const seatSpec = r.seats.find((s) => s.id === seatId);
              const choice = r.seatModels[seatId] ?? seatSpec?.model;
              const { system, prompt, unredact } = buildChatMentionCall({
                row: r,
                seatId,
                message: promptMessage,
                newEvidence: mergedEvidence,
                author,
                prior,
              });
              const reqObj: SeatCallRequest<SeatId> = {
                sessionId: r.id,
                seat: seatId,
                anonProposalId: r.orch?.anonId ?? 'ANON-PROP-WHITEBOARD',
                system,
                prompt,
                round: 2,
                attempt: 0,
              };
              const out = await router.call(
                reqObj,
                abort.signal,
                (delta) => publish(r.id, null, { type: 'seat.chat.delta', seat: seatId, text: delta }),
                choice,
              );
              const callRes = out.result;
              const evaluated = evaluateChatMentionReply({
                rawText: callRes.text,
                unredact,
                prior,
                message: promptMessage,
                newEvidence: mergedEvidence,
              });
              const replyRecord: ChatRoomReplyRecord<SeatId> = {
                id: randomUUID(),
                sessionId: r.id,
                userMessage: promptMessage,
                author,
                seatId,
                seatName: seatDisplayName(seatId, r.locale, r.edition, r.seats),
                stance: evaluated.stance,
                claim: evaluated.claim,
                evidence: evaluated.evidence,
                flipCondition: evaluated.flipCondition,
                model: callRes.model,
                channel: callRes.channel,
                ...(evaluated.blockedSycophancy ? { blockedSycophancy: true } : {}),
                createdAt: now(),
              };
              store.insertChatReply(r.id, replyRecord);
              record(r.id, { type: 'seat.chat.done', reply: replyRecord });
              return replyRecord;
            }),
          );
          replies = settled
            .filter((item): item is PromiseFulfilledResult<ChatRoomReplyRecord<SeatId>> => item.status === 'fulfilled')
            .map((item) => item.value);
        } finally {
          inFlightMentions.delete(r.id);
        }
      }

      const resp: WhiteboardAnalyzeResponse = {
        ok: true,
        extractedPoints: analyzed.extractedPoints,
        redactedCount: analyzed.redactedCount,
        messageId: roomMessage.id,
        whiteboardSnapshot: analyzed.snapshot,
        ...(replies ? { replies } : {}),
      };
      return json(200, resp);
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/share-brief$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const b = await body(req);
      const maskAmounts = Boolean(b.maskAmounts ?? b.hideAmounts);
      const expiresHours = typeof b.expiresInHours === 'number' && Number.isFinite(b.expiresInHours)
        ? Math.max(1, Math.min(168, Math.floor(b.expiresInHours)))
        : 24;
      const t = now();
      const shareToken = `${randomUUID()}-${randomBytes(8).toString('hex')}`;
      const createdRow = store.createShareBrief({
        id: randomUUID(),
        token: shareToken,
        sessionId: r.id,
        maskAmounts,
        createdAt: t,
        expiresAt: t + expiresHours * 3_600_000,
      });
      const publicBase = resolvePublicBaseUrl(req, port, resolveLanIp(), o.publicOrigin);
      const payload: ShareBriefCreated = {
        id: createdRow.id,
        token: shareToken,
        sessionId: r.id,
        shareUrl: `${publicBase}/#share=${shareToken}`,
        localShareUrl: `http://127.0.0.1:${port}/#share=${shareToken}`,
        maskAmounts,
        createdAt: t,
        expiresAt: createdRow.expiresAt,
      };
      return json(201, payload);
    }
    if (req.method === 'POST' && url.pathname === '/api/bridge/camp-import') {
      assertHost();
      const b = await body(req);
      const projectName = text(b.projectName, 'projectName', 160);
      const summary = text(b.summary, 'summary', 2000);
      const edition: Edition = b.edition === 'executive' ? 'executive' : 'spark';
      const locale: Locale = b.locale === 'en-US' || b.locale === 'zh-TW' ? b.locale : 'zh-CN';
      const owner = typeof b.owner === 'string' && b.owner.trim() ? b.owner.trim().slice(0, 60) : '';
      const idea = `${projectName}：${summary}`;
      const detected = detectBusinessTemplate(idea);
      const seats = buildSeatsForBusinessTemplate(detected.id, locale, edition);
      const maturityStage = detectMaturityStage(idea, [], edition);
      const holdBaseline: HoldBaseline = b.holdBaseline && typeof b.holdBaseline === 'object' && typeof b.holdBaseline.summary === 'string' && b.holdBaseline.summary.trim()
        ? {
            summary: b.holdBaseline.summary.trim().slice(0, 200),
            ...(typeof b.holdBaseline.monthlyCashCny === 'number' && Number.isFinite(b.holdBaseline.monthlyCashCny) ? { monthlyCashCny: Math.round(b.holdBaseline.monthlyCashCny) } : { monthlyCashCny: 0 }),
            ...(typeof b.holdBaseline.opportunityCostNote === 'string' && b.holdBaseline.opportunityCostNote.trim() ? { opportunityCostNote: b.holdBaseline.opportunityCostNote.trim().slice(0, 160) } : {}),
          }
        : deriveDefaultHoldBaseline(idea, locale);

      const cf = b.cashflow && typeof b.cashflow === 'object' && !Array.isArray(b.cashflow) ? b.cashflow as Record<string, any> : null;
      const rawCur = typeof cf?.currency === 'string' ? cf.currency.trim().toUpperCase() : (locale === 'en-US' ? 'USD' : 'CNY');
      const currency: CurrencyCode = ALLOWED_CURRENCIES.includes(rawCur as CurrencyCode) ? (rawCur as CurrencyCode) : 'CNY';
      const fxRate = typeof cf?.fxRate === 'number' && Number.isFinite(cf.fxRate) && cf.fxRate > 0 ? cf.fxRate : DEFAULT_CURRENCY_FX[currency];
      const stopLossAmount = typeof cf?.stopLossAmount === 'number' && Number.isFinite(cf.stopLossAmount) && cf.stopLossAmount >= 0
        ? Math.round(cf.stopLossAmount)
        : 0;
      const ledgerState: SessionLedgerState | null = cf
        ? {
            currency,
            fxRate,
            initialInvest: typeof cf.initialInvest === 'number' && Number.isFinite(cf.initialInvest) ? cf.initialInvest : null,
            monthlyRevenue: typeof cf.monthlyRevenue === 'number' && Number.isFinite(cf.monthlyRevenue) ? cf.monthlyRevenue : null,
            monthlyCost: typeof cf.monthlyCost === 'number' && Number.isFinite(cf.monthlyCost) ? cf.monthlyCost : null,
            stopLossAmount,
            customTools: {
              campCashflow: {
                ...(Array.isArray(cf.optimistic) ? { optimistic: cf.optimistic } : {}),
                ...(Array.isArray(cf.base) ? { base: cf.base } : {}),
                ...(Array.isArray(cf.pessimistic) ? { pessimistic: cf.pessimistic } : {}),
                ...(typeof b.sourceStage === 'string' ? { sourceStage: b.sourceStage } : {}),
              },
            },
            updatedAt: now(),
          }
        : null;

      const assumptions = Array.isArray(b.assumptions)
        ? b.assumptions.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).map((x: string) => x.trim().slice(0, 300)).slice(0, 6)
        : [];
      const workspaceId = auth.kind === 'host' ? auth.workspaceId : 'default';
      const initiatorId = auth.kind === 'host' && auth.isWorkspaceScoped ? `ws:${workspaceId}` : resolveViewerId('initiator-local');
      const id = randomUUID();
      store.create({
        id,
        edition,
        locale,
        idea,
        stopLossCny: Math.round(stopLossAmount * fxRate),
        owner,
        answers: assumptions,
        seatModels: {},
        source: 'web',
        seats,
        mode: 'open_inquiry',
        customSeats: false,
        initiatorId,
        businessTemplateId: detected.id,
        maturityStage,
        holdBaseline,
        ledgerState,
        workspaceId,
      }, now());
      const publicBase = resolvePublicBaseUrl(req, port, resolveLanIp(), o.publicOrigin);
      const resp: CampImportResponse = {
        sessionId: id,
        edition,
        locale,
        sessionUrl: `${publicBase}/#s=${id}`,
        localSessionUrl: `http://127.0.0.1:${port}/#s=${id}`,
        businessTemplateId: detected.id,
        maturityStage,
      };
      return json(201, { ...resp, ledgerState, holdBaseline, seats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/fork$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      if (!b.premise || typeof b.premise !== 'object' || Array.isArray(b.premise)) {
        throw new HttpError(400, 'premise must be an object');
      }
      const kind = b.premise.kind === 'flip' ? 'flip' : b.premise.kind === 'assumption' ? 'assumption' : null;
      if (!kind) throw new HttpError(400, 'premise.kind must be flip | assumption');
      const premiseText = text(b.premise.text, 'premise.text', 1000);
      const premise: ForkPremise = {
        kind,
        text: premiseText,
        ...(typeof b.premise.fromSeat === 'string' && b.premise.fromSeat.trim() ? { fromSeat: b.premise.fromSeat.trim() as SeatId } : {}),
        ...(typeof b.premise.revenueDeltaPct === 'number' && Number.isFinite(b.premise.revenueDeltaPct) ? { revenueDeltaPct: b.premise.revenueDeltaPct } : {}),
        ...(typeof b.premise.costDeltaPct === 'number' && Number.isFinite(b.premise.costDeltaPct) ? { costDeltaPct: b.premise.costDeltaPct } : {}),
      };
      const newId = randomUUID();
      store.create({
        id: newId,
        edition: r.edition,
        locale: r.locale,
        idea: r.idea,
        stopLossCny: r.stopLossCny,
        owner: r.owner,
        answers: r.answers,
        seatModels: r.seatModels,
        source: r.source,
        seats: r.seats,
        audience: r.audience,
        mode: r.mode,
        guide: r.guide,
        parentId: r.id,
        premise,
        humanNotes: [],
        customSeats: r.customSeats,
        groundingBrief: r.groundingBrief,
        initiatorId: r.initiatorId,
        businessTemplateId: r.businessTemplateId,
        maturityStage: r.maturityStage,
        holdBaseline: r.holdBaseline,
        ledgerState: r.ledgerState,
        workspaceId: r.workspaceId,
      }, now());
      const forked = store.get(newId)!;
      const shouldRun = b.autoRun !== false;
      let started = false;
      if (shouldRun) {
        const blocked = startSessionRun(forked, true);
        started = blocked === null;
      }
      const fresh = store.get(newId)!;
      return json(201, {
        id: newId,
        parentId: r.id,
        premise,
        state: fresh.orch?.state ?? 'grilling',
        started,
      });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/grill$/))) {
      assertHost();
      const b = await body(req); // 先读完请求体，再同步读库-校验-写回，中间不让出事件循环
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'grill closed: session already running');
      if (b.answer !== undefined) r.answers = [...r.answers, text(b.answer, 'answer')].slice(0, GRILL.length);
      if (b.stopLossCny !== undefined) {
        if (typeof b.stopLossCny !== 'number' || !Number.isFinite(b.stopLossCny) || b.stopLossCny < 0) throw new HttpError(400, 'stopLossCny invalid');
        r.stopLossCny = b.stopLossCny;
      }
      if (b.owner !== undefined) r.owner = text(b.owner, 'owner', 200);
      store.saveGrill(r.id, r.answers, r.stopLossCny, r.owner, now());
      return json(200, grillStatus(r));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/seats$/))) {
      assertHost();
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'seats locked: session already running');
      const { seats, guestModels } = parseSessionSeats(b, r.locale, r.edition, store);
      const nextSeatModels = { ...r.seatModels, ...parseSeatModels(b.seatModels, seats), ...guestModels };
      store.saveSeats(r.id, seats, nextSeatModels, now(), true);
      return json(200, { seats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/audience$/))) {
      assertHost();
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'audience config locked: session already running');
      const mode: AudienceMode = b.mode === undefined ? (r.audience?.mode ?? 'off') : b.mode;
      if (!AUDIENCE_MODES.includes(mode)) throw new HttpError(400, 'audience mode must be off | draft | simulate');
      if (mode === 'off') {
        const offDraft: AudienceDraft = { mode: 'off', summary: '', segments: [], fermi: [], estimated: true };
        store.saveAudience(r.id, offDraft, now());
        return json(200, offDraft);
      }
      const base = r.audience && r.audience.segments.length
        ? r.audience
        : deriveAudienceDraft({ idea: r.idea, answer1: r.answers[0] ?? '', locale: r.locale, edition: r.edition });
      const nextDraft = mergeAudienceDraft(base, mode, b.draft, b.importedSamples);
      store.saveAudience(r.id, nextDraft, now());
      return json(200, nextDraft);
    }
    if (req.method === 'GET' && url.pathname === '/api/audience/calibration') {
      const scope = url.searchParams.get('scope') || 'global';
      return json(200, store.getAudienceCalibration(scope));
    }
    if (req.method === 'POST' && url.pathname === '/api/audience/calibration') {
      const b = await body(req);
      const scope = typeof b.scope === 'string' && b.scope.trim() ? b.scope.trim().slice(0, 64) : 'global';
      let predictionId: string | undefined;
      let resolvedPred: Prediction<SeatId> | undefined;
      if (b.predictionId !== undefined) {
        if (typeof b.predictionId !== 'string' || !b.predictionId.trim()) {
          throw new HttpError(400, 'predictionId must be a non-empty string');
        }
        const pid = b.predictionId.trim();
        predictionId = pid;
        resolvedPred = store.getPrediction(pid);
        if (!resolvedPred) throw new HttpError(404, 'prediction not found');
      } else if (b.kObs !== undefined) {
        throw new HttpError(400, 'kObs requires predictionId; or provide observedRate + predictedUpper + n');
      }

      const rawN = b.n === undefined && predictionId ? 1 : Number(b.n);
      if (!Number.isFinite(rawN) || rawN <= 0) throw new HttpError(400, 'n must be a positive number');

      let kObs: number;
      if (predictionId && typeof b.kObs === 'number' && Number.isFinite(b.kObs)) {
        kObs = b.kObs;
      } else if (typeof b.observedRate === 'number' && Number.isFinite(b.observedRate)) {
        if (b.observedRate < 0 || b.observedRate > 1) throw new HttpError(400, 'observedRate must be within 0..1');
        if (typeof b.predictedUpper === 'number' && Number.isFinite(b.predictedUpper)) {
          if (b.predictedUpper <= 0) throw new HttpError(400, 'predictedUpper must be positive');
          kObs = b.observedRate / b.predictedUpper;
        } else if (resolvedPred) {
          const sess = store.get(resolvedPred.sessionId);
          const sessionUpper = sess?.orch?.order?.audience?.willingness.upper;
          const curCal = store.getAudienceCalibration(scope);
          const inferredUpper = resolvedPred.prob > 0
            ? Math.min(1, Math.max(1e-6, resolvedPred.prob / Math.max(0.05, curCal.k)))
            : 0;
          const denom = sessionUpper && sessionUpper > 0 ? sessionUpper : inferredUpper;
          if (!(denom > 0)) throw new HttpError(400, 'predictedUpper required when prediction has no positive baseline');
          kObs = Math.min(1, Math.max(0, b.observedRate / denom));
        } else {
          throw new HttpError(400, 'provide predictionId + observedRate or observedRate + predictedUpper + n');
        }
      } else {
        throw new HttpError(400, 'provide predictionId + observedRate or observedRate + predictedUpper + n');
      }
      if (!Number.isFinite(kObs) || kObs < 0 || kObs > 1) throw new HttpError(400, 'kObs must be within 0..1');
      return json(200, store.updateAudienceCalibration(kObs, rawN, scope, now(), predictionId));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/run$/))) {
      assertHost();
      const b = await body(req);
      const r = session(g[1]);
      const skipGrill = r.mode === 'open_inquiry' || Boolean(b.skipGrill);
      const blocked = startSessionRun(r, skipGrill);
      if (blocked) return json(409, blocked);
      return json(202, { id: r.id });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/resume$/))) {
      assertHost();
      const r = session(g[1]);
      if (r.orch?.state !== 'suspended') throw new HttpError(409, `not suspended: ${r.orch?.state ?? 'grilling'}`);
      drive(r.id, { type: 'resume', now: now() });
      return json(202, { id: r.id });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/events$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const sid = r.id;
      const isGuest = auth.kind === 'guest';
      const viewerId = resolveViewerId(r.initiatorId);
      const last = Number(req.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? 0) || 0;
      const filterEvent = (ev: ExtendedServerEvent): boolean => {
        if (ev.type === 'coach.note') return !isGuest && viewerId === ev.note.initiatorId;
        return true;
      };
      const scrubEvent = (ev: ExtendedServerEvent): ExtendedServerEvent => {
        if (ev.type === 'blind_vote.update' && ev.round.status === 'open') {
          return {
            type: 'blind_vote.update',
            round: { ...ev.round, myBallot: undefined, ballots: undefined, summary: undefined },
          };
        }
        return ev;
      };
      if (url.searchParams.get('format') === 'json') {
        const list = store.eventsAfter(sid, last)
          .map(e => ({ id: e.id, ev: JSON.parse(e.data) as ExtendedServerEvent }))
          .filter((item) => filterEvent(item.ev))
          .map((item) => ({ id: item.id, ev: scrubEvent(item.ev) }));
        return json(200, list);
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
      // 回放与订阅在同一同步段内完成，中间不会漏事件；私密锦囊严格按发起人身份过滤，来宾永不可见
      for (const e of store.eventsAfter(sid, last)) {
        try {
          const parsed = JSON.parse(e.data) as ExtendedServerEvent;
          if (!filterEvent(parsed)) continue;
          const clean = scrubEvent(parsed);
          res.write(`id: ${e.id}\ndata: ${JSON.stringify(clean)}\n\n`);
          continue;
        } catch {}
        res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
      }
      const sub = {
        viewerId,
        isGuest,
        write: (id: number | null, ev: ExtendedServerEvent) =>
          res.write(`${id === null ? '' : `id: ${id}\n`}data: ${JSON.stringify(ev)}\n\n`),
      };
      if (!subs.has(sid)) subs.set(sid, new Set());
      subs.get(sid)!.add(sub);
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
      req.on('close', () => { clearInterval(ping); subs.get(sid)?.delete(sub); });
      return;
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/audit$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      if (!r.orch?.audit) throw new HttpError(409, `no audit yet: ${r.orch?.state ?? 'grilling'}`);
      const rebuttals = store.getRebuttals(r.id);
      if (rebuttals.length === 0) return json(200, r.orch.audit);
      const rebuttalBlocks = rebuttals.filter((x) => x.blockedSycophancy).length;
      return json(200, { ...r.orch.audit, rebuttalBlocks, rebuttals });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/challenge$/))) {
      assertCanSpeak(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      const seatId = text(b.seatId, 'seatId', 80) as SeatId;
      const challenge = text(b.challenge, 'challenge');
      const newEvidence = b.newEvidence === undefined ? undefined : (typeof b.newEvidence === 'string' ? b.newEvidence.trim().slice(0, MAX_TEXT) : (() => { throw new HttpError(400, 'newEvidence must be a string'); })());
      if (!r.seats.some((s) => s.id === seatId)) throw new HttpError(404, `seat ${seatId} not found in session`);
      const utterances = r.orch?.utterances ?? [];
      const matching = utterances.filter((u) => u.seat === seatId);
      const orig = [...matching].reverse().find((u) => u.gate.passed) ?? matching.at(-1);
      if (!orig) throw new HttpError(409, `seat ${seatId} has not spoken yet`);

      const seatSpec = r.seats.find((s) => s.id === seatId);
      const choice = r.seatModels[seatId] ?? seatSpec?.model;
      const baseSystem = systemPrompt(seatId, r.locale, r.edition, seatSpec)
        + '\n【反滑跪追问纪律】你正在接受用户点名追问。除非用户提供了具体可核验的新事实证据，或证明你原改判条件已真实满足，否则严禁仅因施压软化立场或撤销否决权。仍须只输出一个合规 JSON 对象（含 stance/claim/evidence/flipCondition/confidence；有否决权且未解除时必须保留 veto）。';

      const rawBasePromptLines = [
        `提案编号：${r.orch!.anonId ?? 'ANON-PROP-REBUTTAL'}`,
        '【你此前的发言】',
        `原立场：${orig.stance}`,
        `原否决权：${orig.veto ? `是（规则：${orig.veto.ruleIds.join('、')}；原因：${orig.veto.reason}）` : '否'}`,
        `原结论：${orig.claim}`,
        `原证据：${orig.evidence.join('；')}`,
        `原改判条件：${orig.flipCondition}`,
        '【用户点名追问】',
        challenge,
        ...(newEvidence ? ['【新增事实证据】', newEvidence] : []),
      ];
      const redactedPromptBase = redact(rawBasePromptLines.join('\n'));
      const unredact = (s: string) => restore(s, redactedPromptBase.map);

      let attempts = 0;
      let blockedSycophancy = false;
      let lockedToOriginal = false;
      let finalStance: Stance = orig.stance;
      let finalVeto = Boolean(orig.veto);
      let finalClaim = orig.claim;
      let finalEvidence = [...orig.evidence];
      let finalFlipCondition = orig.flipCondition;
      let rewriteReasons: string[] = [];

      for (let attempt = 0 as 0 | 1 | 2; attempt <= 2; attempt = (attempt + 1) as 0 | 1 | 2) {
        attempts = attempt + 1;
        const prompt = rewriteReasons.length
          ? [redactedPromptBase.text, '【反滑跪门禁打回，请按以下原因重写】', ...rewriteReasons.map((x) => `- ${redact(x).text}`)].join('\n')
          : redactedPromptBase.text;
        const reqObj: SeatCallRequest<SeatId> = {
          sessionId: r.id,
          seat: seatId,
          anonProposalId: r.orch!.anonId ?? 'ANON-PROP-REBUTTAL',
          system: baseSystem,
          prompt,
          round: 2,
          attempt,
        };
        let rawText = '';
        try {
          const { result } = await router.call(reqObj, abort.signal, undefined, choice);
          rawText = result.text;
        } catch (e: any) {
          throw new HttpError(503, `rebuttal call failed: ${String(e?.message ?? e)}`);
        }
        const parsed = extractJson(rawText);
        const schemaErrors = parsed === undefined ? ['回复不是合法 JSON'] : validateSeatReply(parsed, seatId);
        if (schemaErrors.length > 0) {
          rewriteReasons = schemaErrors;
          if (attempt === 2) {
            lockedToOriginal = true;
            break;
          }
          continue;
        }
        const rep = parsed as {
          stance: Stance;
          claim: string;
          evidence: string[];
          flipCondition: string;
          confidence: number;
          veto?: { ruleIds: string[]; reason: string };
        };
        const restoredRep = {
          stance: rep.stance,
          claim: unredact(rep.claim),
          evidence: rep.evidence.map(unredact),
          flipCondition: unredact(rep.flipCondition),
          confidence: rep.confidence,
          ...(rep.veto ? { veto: { ruleIds: rep.veto.ruleIds.map(unredact), reason: unredact(rep.veto.reason) } } : {}),
        };
        const gate = runRebuttalGate({
          originalUtterance: orig,
          rebuttalUtterance: restoredRep,
          userChallenge: challenge,
          ...(newEvidence ? { newEvidence } : {}),
        });
        if (gate.passed) {
          finalStance = restoredRep.stance;
          finalVeto = Boolean(restoredRep.veto);
          finalClaim = restoredRep.claim;
          finalEvidence = restoredRep.evidence;
          finalFlipCondition = restoredRep.flipCondition;
          break;
        }
        if (gate.sycophancyBlocked) blockedSycophancy = true;
        rewriteReasons = gate.reasons;
        if (attempt === 2) {
          lockedToOriginal = true;
          finalStance = orig.stance;
          finalVeto = Boolean(orig.veto);
          finalClaim = `【反滑跪证据锁生效，维持原立场】${orig.claim}`;
          finalEvidence = [...orig.evidence];
          finalFlipCondition = orig.flipCondition;
          break;
        }
      }

      const rebuttal: SeatRebuttalRecord<SeatId> = {
        id: randomUUID(),
        seatId,
        challenge,
        ...(newEvidence ? { newEvidence } : {}),
        originalStance: orig.stance,
        finalStance,
        originalVeto: Boolean(orig.veto),
        finalVeto,
        claim: finalClaim,
        evidence: finalEvidence,
        flipCondition: finalFlipCondition,
        attempts,
        blockedSycophancy,
        lockedToOriginal,
        createdAt: now(),
      };
      store.addRebuttal(r.id, rebuttal);
      record(r.id, { type: 'seat.rebuttal', rebuttal });
      const fresh = store.get(r.id)!;
      return json(200, { rebuttal, snapshot: buildSnapshot(fresh) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/human-opinions$/))) {
      assertCanSpeak(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      const authorName = text(b.authorName, 'authorName', 60);
      const roleTitle = b.roleTitle === undefined ? undefined : (typeof b.roleTitle === 'string' ? b.roleTitle.trim().slice(0, 60) || undefined : (() => { throw new HttpError(400, 'roleTitle must be a string'); })());
      const rawStance = b.stance === 'watch' ? 'caution' : b.stance;
      const allowedStances: readonly HumanOpinion['stance'][] = ['support', 'oppose', 'conditional', 'caution'];
      if (typeof rawStance !== 'string' || !allowedStances.includes(rawStance as HumanOpinion['stance'])) {
        throw new HttpError(400, 'stance must be support | oppose | conditional | caution');
      }
      const claim = text(b.claim, 'claim');
      const flipCondition = b.flipCondition === undefined ? undefined : (typeof b.flipCondition === 'string' ? b.flipCondition.trim().slice(0, 400) || undefined : (() => { throw new HttpError(400, 'flipCondition must be a string'); })());
      const allowedDims = ['demand', 'finance', 'risk', 'execution', 'overall'] as const;
      const dimension = b.dimension === undefined
        ? undefined
        : (typeof b.dimension === 'string' && (allowedDims as readonly string[]).includes(b.dimension)
          ? (b.dimension as HumanOpinion['dimension'])
          : (() => { throw new HttpError(400, 'dimension must be demand | finance | risk | execution | overall'); })());
      const opinion: HumanOpinion = {
        id: randomUUID(),
        authorName,
        ...(roleTitle ? { roleTitle } : {}),
        stance: rawStance as HumanOpinion['stance'],
        claim,
        ...(flipCondition ? { flipCondition } : {}),
        ...(dimension ? { dimension } : {}),
        createdAt: now(),
      };
      const humanOpinions = store.addHumanOpinion(r.id, opinion);
      const fresh = store.get(r.id)!;
      const rebuttals = store.getRebuttals(r.id);
      const decisionMap = computeLiveDecisionMap(fresh, rebuttals);
      return json(201, { opinion, humanOpinions, ...(decisionMap ? { decisionMap } : {}) });
    }
    if (req.method === 'GET' && url.pathname === '/api/personas') {
      assertHost();
      return json(200, store.listPersonas().map((p) => sanitizePersonaResponse(p)));
    }
    if (req.method === 'GET' && url.pathname === '/api/personas/questionnaire') {
      assertHost();
      const reqLocale = url.searchParams.get('locale');
      const locale: Locale = reqLocale === 'en-US' || reqLocale === 'zh-TW' ? reqLocale : 'zh-CN';
      return json(200, {
        locale,
        questionnaire: getPartnerQuestionnaire3Min(locale),
        mobileSurveyQuestions: getPartnerMobileSurveyQuestions(locale),
      });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/personas\/([\w-]+)$/))) {
      assertHost();
      const existing = store.getPersona(g[1]);
      if (!existing) throw new HttpError(404, 'persona not found');
      return json(200, sanitizePersonaResponse(existing));
    }
    if (req.method === 'POST' && url.pathname === '/api/personas/distill') {
      assertHost();
      const b = await body(req);
      const name = text(b.name, 'name', 60);
      const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, MAX_TEXT) : '';
      const quotes = Array.isArray(b.quotes) ? b.quotes.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).map((x: string) => x.trim().slice(0, 300)).slice(0, 10) : [];
      const preferences = Array.isArray(b.preferences) ? b.preferences.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).map((x: string) => x.trim().slice(0, 200)).slice(0, 10) : [];
      const consentConfirmed = Boolean(b.consentConfirmed);
      const chatTranscript = typeof b.chatTranscript === 'string' ? b.chatTranscript.trim().slice(0, 48_000) : undefined;
      const targetSpeaker = typeof b.targetSpeaker === 'string' ? b.targetSpeaker.trim().slice(0, 40) : undefined;
      const roleTitle = typeof b.roleTitle === 'string' ? b.roleTitle.trim().slice(0, 40) : undefined;
      const questionnaire: PartnerQuestionnaireAnswer[] | undefined = Array.isArray(b.questionnaire)
        ? b.questionnaire
            .filter((x: any) => x && typeof x.questionId === 'string' && typeof x.value === 'string')
            .map((x: any) => ({
              questionId: x.questionId,
              value: x.value,
              ...(typeof x.note === 'string' && x.note.trim() ? { note: x.note.trim().slice(0, 120) } : {}),
            }))
        : undefined;
      const t = now();
      const reqLocale: Locale = b.locale === 'en-US' || b.locale === 'zh-TW' ? b.locale : 'zh-CN';
      const { persona, optionSwapMap } = distillPersonaFromMaterials({ id: randomUUID(), name, notes, quotes, preferences, consentConfirmed, now: t });
      if (chatTranscript || (questionnaire && questionnaire.length > 0) || targetSpeaker || roleTitle) {
        const enriched = await distillPartnerTwinWithLlm({
          name,
          roleTitle,
          notes,
          quotes,
          preferences,
          chatTranscript,
          targetSpeaker,
          questionnaire,
          locale: reqLocale,
        }, defaultPartnerLlmCaller);
        persona.card = enriched.card;
        if (enriched.negotiationProfile.materialCoveragePct !== undefined) {
          persona.fidelityPct = enriched.negotiationProfile.materialCoveragePct;
        }
        store.savePersona(persona, optionSwapMap);
        const updated = store.updatePersonaProfile(
          persona.id,
          { card: enriched.card, negotiationProfile: enriched.negotiationProfile, fidelityPct: persona.fidelityPct },
          t,
        )!;
        return json(201, {
          ...sanitizePersonaResponse(updated),
          extractedSpeakers: enriched.speakers,
          extractedQuotes: enriched.extractedQuotes,
        });
      }
      store.savePersona(persona, optionSwapMap);
      return json(201, sanitizePersonaResponse(persona));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/personas\/([\w-]+)\/chat-import$/))) {
      assertHost();
      const existing = store.getPersona(g[1]) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      if (!existing) throw new HttpError(404, 'persona not found');
      const b = await body(req);
      const chatTranscript = text(b.chatTranscript, 'chatTranscript', 48_000);
      const targetSpeaker = typeof b.targetSpeaker === 'string' ? b.targetSpeaker.trim().slice(0, 40) : undefined;
      const reqLocale: Locale = b.locale === 'en-US' || b.locale === 'zh-TW' ? b.locale : 'zh-CN';
      const enriched = await distillPartnerTwinWithLlm({
        name: existing.name,
        roleTitle: existing.negotiationProfile?.roleTitle,
        notes: existing.card.mentalModel,
        quotes: existing.negotiationProfile?.catchphrases ?? [],
        chatTranscript,
        targetSpeaker,
        locale: reqLocale,
      }, defaultPartnerLlmCaller);
      const prevSurvey = existing.negotiationProfile?.sources?.mobileSurvey;
      const prevReh = existing.negotiationProfile?.sources?.negotiationRehearsal;
      const materialCoveragePct = estimatePartnerMaterialCoveragePct({
        quoteCount: Math.max(enriched.negotiationProfile.chatSampleCount, enriched.extractedQuotes.length),
        mobileSurveyCount: prevSurvey?.answeredCount ?? 0,
        rehearsalRounds: prevReh?.totalRounds ?? 0,
      });
      const verifiedFidelityPct = existing.verified ? (existing.fidelityPct ?? null) : (existing.negotiationProfile?.verifiedFidelityPct ?? null);
      const mergedProfile: PartnerNegotiationProfile = {
        ...enriched.negotiationProfile,
        ...(existing.negotiationProfile?.teamDivergenceCard ? { teamDivergenceCard: existing.negotiationProfile.teamDivergenceCard } : {}),
        sources: {
          chatHistory: enriched.negotiationProfile.sources!.chatHistory,
          mobileSurvey: prevSurvey ?? { completed: false, answeredCount: 0 },
          negotiationRehearsal: prevReh ?? { practiced: false, rehearsalCount: 0, totalRounds: 0, rewindCount: 0 },
        },
        materialCoveragePct,
        verifiedFidelityPct,
        estimatedFidelityPct: verifiedFidelityPct ?? materialCoveragePct,
      };
      const updated = store.updatePersonaProfile(
        existing.id,
        {
          card: enriched.card,
          negotiationProfile: mergedProfile,
          ...(existing.verified ? {} : { fidelityPct: materialCoveragePct }),
        },
        now(),
      )!;
      return json(200, {
        persona: sanitizePersonaResponse(updated),
        extractedSpeakers: enriched.speakers,
        extractedQuotes: enriched.extractedQuotes,
      });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/personas\/([\w-]+)\/survey-link$/))) {
      assertHost();
      const existing = store.getPersona(g[1]);
      if (!existing) throw new HttpError(404, 'persona not found');
      const b = await body(req);
      const expiresHours = typeof b.expiresInHours === 'number' && Number.isFinite(b.expiresInHours)
        ? Math.max(1, Math.min(72, Math.floor(b.expiresInHours)))
        : 24;
      const surveyLocale: Locale = b.locale === 'en-US' || b.locale === 'zh-TW' ? b.locale : 'zh-CN';
      const rawHostChoices = b.hostChoices ?? b.teamChoices;
      let teamChoices: Record<string, 0 | 1> | undefined;
      if (rawHostChoices && typeof rawHostChoices === 'object' && !Array.isArray(rawHostChoices)) {
        teamChoices = {};
        for (const [k, v] of Object.entries(rawHostChoices as Record<string, unknown>)) {
          if (v === 0 || v === 1) teamChoices[k] = v;
        }
      }
      const t = now();
      const surveyToken = `${randomUUID()}-${randomBytes(6).toString('hex')}`;
      const lanIp = resolveLanIp();
      const publicBase = resolvePublicBaseUrl(req, port, lanIp, o.publicOrigin);
      const surveyRow = store.createPartnerSurvey({
        id: randomUUID(),
        personaId: existing.id,
        personaName: existing.name,
        token: surveyToken,
        locale: surveyLocale,
        ...(teamChoices ? { teamChoices } : {}),
        createdAt: t,
        expiresAt: t + expiresHours * 3_600_000,
        submittedAt: null,
      });
      const surveyUrl = `${publicBase}/#survey=${surveyToken}`;
      const localSurveyUrl = `http://127.0.0.1:${port}/#survey=${surveyToken}`;
      const link: PartnerMobileSurveyLink = {
        id: surveyRow.id,
        personaId: existing.id,
        personaName: existing.name,
        token: surveyToken,
        lanIp,
        surveyUrl,
        localSurveyUrl,
        status: 'pending',
        expiresAt: surveyRow.expiresAt,
        submittedAt: null,
      };
      return json(201, { ...link, locale: surveyLocale, hostChoices: teamChoices, qrSvg: renderQrSvg(surveyUrl) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/personas\/([\w-]+)\/verify$/))) {
      assertHost();
      const b = await body(req);
      const existing = store.getPersona(g[1]);
      if (!existing) throw new HttpError(404, 'persona not found');
      if (!Array.isArray(b.answers) || b.answers.length === 0) {
        throw new HttpError(400, 'answers must be a non-empty array');
      }
      const answerMap = new Map<string, 0 | 1>();
      for (const item of b.answers) {
        if (!item || typeof item !== 'object') throw new HttpError(400, 'invalid answer item');
        const qid = typeof (item as any).questionId === 'string' ? (item as any).questionId.trim() : '';
        const ans = (item as any).answer;
        if (!qid || (ans !== 0 && ans !== 1)) throw new HttpError(400, 'each answer needs questionId and answer (0 | 1)');
        answerMap.set(qid, ans);
      }
      const humanAnswers: (0 | 1)[] = [];
      const updatedQuestions: ServerHoldoutQuestion[] = existing.holdoutQuestions.map((q) => {
        const humanAnswer = answerMap.get(q.id);
        if (humanAnswer === undefined) {
          throw new HttpError(400, `missing answer for holdout question ${q.id}`);
        }
        humanAnswers.push(humanAnswer);
        return {
          id: q.id,
          scenario: q.scenario,
          options: [q.options[0], q.options[1]],
          ...(q.biasCategory !== undefined ? { biasCategory: q.biasCategory } : {}),
          humanAnswer,
        };
      });
      // 服务端后置盲测：仅在本人提交答案后运行分身预测，且绝不向预测通道传入本人答案。
      const blindQuestions: HoldoutBlindQuestion[] = existing.holdoutQuestions.map((q) => ({
        id: q.id,
        scenario: q.scenario,
        options: [q.options[0], q.options[1]] as const,
      }));
      const predictionItems = await predictHoldout({
        personaId: existing.id,
        name: existing.name,
        card: existing.card,
        questions: blindQuestions,
      });
      const predMap = new Map<string, 0 | 1>();
      for (const item of predictionItems) {
        if (item && typeof item.questionId === 'string' && (item.choice === 0 || item.choice === 1)) {
          predMap.set(item.questionId, item.choice);
        }
      }
      const predictedAnswers: (0 | 1)[] = existing.holdoutQuestions.map((q) => {
        const pred = predMap.get(q.id);
        if (pred === undefined) {
          throw new HttpError(502, `holdout predictor missing valid choice for question ${q.id}`);
        }
        return pred;
      });
      const verification = evaluateHoldoutVerification(humanAnswers, predictedAnswers);
      const ts = now();
      const updated = store.updatePersonaVerification(existing.id, updatedQuestions, verification, ts)! as ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile };
      if (updated.negotiationProfile) {
        const nextProfile: PartnerNegotiationProfile = {
          ...updated.negotiationProfile,
          verifiedFidelityPct: verification.fidelityPct,
          estimatedFidelityPct: verification.fidelityPct,
        };
        const synced = store.updatePersonaProfile(existing.id, { negotiationProfile: nextProfile, fidelityPct: verification.fidelityPct }, ts)!;
        return json(200, sanitizePersonaResponse(synced));
      }
      return json(200, sanitizePersonaForHttp(updated));
    }
    if (req.method === 'GET' && url.pathname === '/api/rsi/status') {
      assertHost();
      return json(200, buildRsiStatusPayload());
    }
    if (req.method === 'POST' && url.pathname === '/api/rsi/iterate') {
      assertHost();
      const b = await body(req);
      const includeDefaultCandidates = b.includeDefaultCandidates !== false;
      let extraCandidates: RsiCandidatePatch[] | undefined;
      if (b.extraCandidates !== undefined) {
        if (!Array.isArray(b.extraCandidates)) throw new HttpError(400, 'extraCandidates must be an array');
        if (b.extraCandidates.length > 20) throw new HttpError(400, 'extraCandidates must contain at most 20 patches');
        for (let i = 0; i < b.extraCandidates.length; i++) {
          const errs = validateRsiPatchCandidate(b.extraCandidates[i]);
          if (errs.length > 0) {
            throw new HttpError(400, `extraCandidates[${i}] invalid: ${errs.join('; ')}`);
          }
        }
        extraCandidates = b.extraCandidates as RsiCandidatePatch[];
      }
      const recentRows = store.listRecentSessions(50);
      const sessionInputs: RsiSessionSnapshotInput[] = recentRows.map((row) => {
        const rebuttals = store.getRebuttals(row.id);
        const canvas = buildCanvasDiagnosis({
          idea: row.idea,
          utterances: row.orch?.utterances ?? [],
          audience: row.orch?.audience ?? null,
          humanOpinions: row.humanOpinions,
          guideTurns: row.guide,
          seats: row.seats,
          rebuttals,
          locale: row.locale,
          edition: row.edition,
        });
        return {
          id: row.id,
          idea: row.idea,
          mode: row.mode,
          guide: row.guide,
          answers: row.answers,
          humanNotes: row.humanNotes,
          premise: row.premise,
          canvas,
          groundingBrief: row.groundingBrief,
          utterances: row.orch?.utterances ?? [],
          rebuttals,
          audit: row.orch?.audit ?? null,
        };
      });
      const report = runRsiIteration({
        sessions: sessionInputs,
        ...(extraCandidates?.length ? { extraCandidates } : {}),
        includeDefaultCandidates,
        now: now(),
      });
      store.tx(() => {
        store.saveRsiRun(report);
        for (const p of report.promotedPatches) {
          store.upsertPromotedRsiPatch(p, report.createdAt);
        }
      });
      cachedHoldoutBaseline = null;
      const status = buildRsiStatusPayload();
      if (o.rsiDataDir) {
        mkdirSync(o.rsiDataDir, { recursive: true, mode: 0o700 });
        writeFileSync(
          join(o.rsiDataDir, 'rsi-ledger.json'),
          JSON.stringify({ updatedAt: report.createdAt, status, latestRun: report }, null, 2),
          { mode: 0o600 },
        );
      }
      const promotedCount = report.promotedPatches.length;
      const message = promotedCount > 0
        ? `留出集回归门禁通过，已晋升 ${promotedCount} 条新规则`
        : `留出集回归门禁通过（${status.holdoutPassedCount}/${status.holdoutTotal}），当前规则已为最优`;
      return json(200, { ...status, report, status, promotedCount, message });
    }
    if (req.method === 'GET' && url.pathname === '/api/orcad/status') {
      assertHost();
      const forceRefresh = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
      const status = await orcadClient.getStatus(router.channelRuntimeInfo(), {
        isReplay: isOrcadReplay(),
        forceRefresh,
      });
      return json(200, status);
    }
    if (req.method === 'GET' && url.pathname === '/api/agents/radar') {
      assertHost();
      const forceRefresh = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
      const orcadStatus = await orcadClient.getStatus(router.channelRuntimeInfo(), {
        isReplay: isOrcadReplay(),
        forceRefresh,
      });
      const report = await scanLocalAgentEcosystem({
        orcadStatus,
        privacyMode,
        activeOfflineModel: router.getOfflineConfidentialModel(),
        isReplay: o.localRadarOptions ? false : isOrcadReplay(),
        now,
        ...o.localRadarOptions,
      });
      return json(200, report);
    }
    if (req.method === 'POST' && url.pathname === '/api/privacy/mode') {
      assertHost();
      const b = await body(req);
      const nextMode: PrivacyMode = b.mode === 'offline_confidential' ? 'offline_confidential' : b.mode === 'masked' ? 'masked' : (() => {
        throw new HttpError(400, 'mode must be masked | offline_confidential');
      })();
      const ollamaModel = typeof b.ollamaModel === 'string' && b.ollamaModel.trim() ? b.ollamaModel.trim() : undefined;
      privacyMode = nextMode;
      router.setOfflineConfidentialMode(nextMode === 'offline_confidential', ollamaModel);
      return json(200, {
        privacyMode,
        offlineConfidentialMode: router.isOfflineConfidentialMode(),
        activeOfflineModel: router.getOfflineConfidentialModel(),
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/templates') {
      const reqLocale = url.searchParams.get('locale');
      const locale: Locale = reqLocale === 'en-US' || reqLocale === 'zh-TW' ? reqLocale : 'zh-CN';
      return json(200, BUSINESS_TEMPLATES.map((t) => getLocalizedBusinessTemplate(t, locale)));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/template$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'seats locked: session already running');
      const tplId = typeof b.templateId === 'string' ? b.templateId.trim() : '';
      if (!BUSINESS_TEMPLATES.some((t) => t.id === tplId)) {
        throw new HttpError(400, 'invalid templateId');
      }
      const tplLocale: Locale = b.locale === 'en-US' || b.locale === 'zh-TW' || b.locale === 'zh-CN' ? b.locale : r.locale;
      const nextSeats = buildSeatsForBusinessTemplate(
        tplId as BusinessTemplateId,
        tplLocale,
        r.edition,
        { includeAllCore: r.mode === 'business_pitch' },
      );
      store.saveBusinessTemplate(r.id, tplId as BusinessTemplateId, nextSeats, now());
      return json(200, { businessTemplateId: tplId, seats: nextSeats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/coach\/dismiss$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const viewerId = resolveViewerId(r.initiatorId);
      if (viewerId !== r.initiatorId) {
        throw new HttpError(403, 'only session initiator can manage private coach notes');
      }
      const preference = store.dismissCoachNotesForSession(r.id, r.initiatorId, now());
      return json(200, { dismissed: true, preference });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/coach\/evaluate$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      const viewerId = resolveViewerId(r.initiatorId);
      if (viewerId !== r.initiatorId) {
        throw new HttpError(403, 'only session initiator can access private coach notes');
      }
      const extraUserText = typeof b.extraUserText === 'string' ? b.extraUserText.slice(0, MAX_TEXT) : undefined;
      const round = typeof b.round === 'number' && Number.isFinite(b.round) ? Math.max(1, Math.floor(b.round)) : undefined;
      const clientHour = resolveClientHour(req, b);
      const note = await maybeDeliverCoachNote(r.id, { extraUserText, round, clientHour });
      return json(200, { delivered: Boolean(note), note });
    }
    if (req.method === 'GET' && url.pathname === '/api/coach/preference') {
      assertHost();
      const viewerId = resolveViewerId('initiator-local');
      return json(200, store.getCoachPreference(viewerId));
    }
    if (req.method === 'PUT' && url.pathname === '/api/coach/preference') {
      assertHost();
      const b = await body(req);
      if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'enabled must be a boolean');
      const viewerId = resolveViewerId('initiator-local');
      return json(200, store.setCoachPreference(b.enabled, viewerId, now()));
    }
    /* ---------- M3.3 局域网一次性邀请、来宾权限放行、30 秒盲投、本地喂数、1v1 谈判预演 ---------- */
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/invites$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const b = await body(req);
      const label = typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 40) : undefined;
      const expiresInMinutes = typeof b.expiresInMinutes === 'number' && Number.isFinite(b.expiresInMinutes)
        ? Math.max(1, Math.min(120, Math.floor(b.expiresInMinutes)))
        : 15;
      // 来宾默认只读旁听，升级为发言需房主在界面明确放行
      const defaultPermission: RoomParticipantPermission = b.defaultPermission === 'speak' ? 'speak' : 'read_only';
      const t = now();
      const inviteToken = `${randomUUID()}-${randomBytes(8).toString('hex')}`;
      const shortCode = inviteToken.slice(0, 8);
      const lanIp = resolveLanIp();
      const publicBase = resolvePublicBaseUrl(req, port, lanIp, o.publicOrigin);
      const inv = store.createRoomInvite({
        id: randomUUID(),
        sessionId: r.id,
        token: inviteToken,
        shortCode,
        ...(label ? { label } : {}),
        defaultPermission,
        createdAt: t,
        expiresAt: t + expiresInMinutes * 60_000,
        usedAt: null,
        usedById: null,
        usedByName: null,
        revokedAt: null,
      });
      const joinUrl = `${publicBase}/#join=${inviteToken}&s=${r.id}`;
      const shortUrl = `${publicBase}/#j=${inviteToken}`;
      const localJoinUrl = `http://127.0.0.1:${port}/#join=${inviteToken}&s=${r.id}`;
      const created: RoomInviteCreated & { qrSvg: string } = {
        ...formatInviteSummary(inv, t),
        token: inviteToken,
        lanIp,
        joinUrl,
        shortUrl,
        localJoinUrl,
        qrSvg: renderQrSvg(shortUrl),
      };
      return json(201, created);
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/invites\/([\w-]+)\/revoke$/))) {
      assertHost();
      const r = session(g[1]);
      const ok = store.revokeRoomInvite(r.id, g[2], now());
      if (!ok) throw new HttpError(404, 'invite not found or already used/revoked');
      return json(200, { revoked: true });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/room$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const t = now();
      const viewerId = resolveViewerId(r.initiatorId);
      const rounds = store.listBlindVoteRounds(r.id);
      const views = rounds.map((rd) => resolveBlindVoteRoundView(r, rd, viewerId, t));
      const room: RoomStateSnapshot = {
        sessionId: r.id,
        lanIp: resolveLanIp(),
        port,
        participants: getSessionParticipantsWithHost(r),
        invites: auth.kind === 'host' ? store.listRoomInvites(r.id).map((inv) => formatInviteSummary(inv, t)) : [],
        activeBlindVote: views.find((v) => v.status === 'open') ?? views[0] ?? null,
        blindVoteHistory: views.filter((v) => v.status === 'revealed'),
        viewerRole: auth.kind === 'guest' ? 'guest_human' : 'host',
        viewerPermission: auth.kind === 'guest' ? auth.participant.permission : 'speak',
        viewerId,
        viewerName: auth.kind === 'guest' ? auth.participant.displayName : (r.owner?.trim() || '发起人'),
      };
      return json(200, room);
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/participants\/([^/]+)\/permission$/))) {
      assertHost();
      const r = session(g[1]);
      const participantId = decodeURIComponent(g[2]);
      const b = await body(req);
      if (b.permission !== 'read_only' && b.permission !== 'speak') {
        throw new HttpError(400, 'permission must be read_only | speak');
      }
      const updated = store.updateParticipantPermission(r.id, participantId, b.permission, now());
      if (!updated) throw new HttpError(404, 'participant not found');
      collabHub.updateParticipantPermission(r.id, participantId, b.permission === 'speak' ? 'can_speak' : 'read_only');
      record(r.id, { type: 'room.participant', participant: updated, action: 'permission_changed' });
      return json(200, { participant: updated, participants: getSessionParticipantsWithHost(r) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/participants\/([^/]+)\/kick$/))) {
      assertHost();
      const r = session(g[1]);
      const participantId = decodeURIComponent(g[2]);
      const kicked = store.kickRoomParticipant(r.id, participantId, now());
      if (!kicked) throw new HttpError(404, 'participant not found');
      collabHub.kickParticipant(r.id, participantId);
      record(r.id, { type: 'room.participant', participant: kicked, action: 'kicked' });
      return json(200, { kicked: true, participants: getSessionParticipantsWithHost(r) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/room\/message$/))) {
      assertCanSpeak(g[1]);
      const r = session(g[1]);
      const b = await body(req);
      const message = text(b.message, 'message', 1500);
      const participants = getSessionParticipantsWithHost(r);
      const mixed = resolveMixedMentionTargets({
        message,
        targetSeats: [],
        sessionSeats: r.seats,
        participants,
        latestGuide: r.guide.at(-1),
      });
      const senderId = auth.kind === 'guest' ? auth.participant.id : r.initiatorId;
      const senderName = auth.kind === 'guest'
        ? auth.participant.displayName
        : (typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : (r.owner?.trim() || '发起人'));
      const roomMessage: RoomChatMessage = {
        id: randomUUID(),
        sessionId: r.id,
        senderId,
        senderName,
        senderRole: auth.kind === 'guest' ? 'guest_human' : 'host',
        text: message,
        mentionedHumans: mixed.mentionedHumans,
        mentionedSeats: [],
        createdAt: now(),
      };
      store.insertRoomMessage(roomMessage);
      record(r.id, { type: 'room.message', message: roomMessage });
      return json(201, { roomMessage });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/blind-vote\/start$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const b = await body(req);
      const question = typeof b.question === 'string' && b.question.trim() ? b.question.trim().slice(0, 300) : r.idea.slice(0, 300);
      const rawDuration = b.durationSeconds !== undefined ? b.durationSeconds : b.durationSec;
      const isAsyncRequested = rawDuration === 0 || b.manualReveal === true || b.mode === 'async_manual';
      const durationSec = isAsyncRequested
        ? 0
        : typeof rawDuration === 'number' && Number.isFinite(rawDuration)
          ? Math.max(MIN_BLIND_VOTE_DURATION_SEC, Math.min(MAX_BLIND_VOTE_DURATION_SEC, Math.floor(rawDuration)))
          : DEFAULT_BLIND_VOTE_DURATION_SEC;
      const anonymous = b.anonymous !== false;
      const t = now();
      const round = store.createBlindVoteRound({
        id: randomUUID(),
        sessionId: r.id,
        question,
        durationSec,
        anonymous,
        status: 'open',
        startedAt: t,
        endsAt: durationSec === 0 ? 0 : t + durationSec * 1000,
        revealedAt: null,
        createdBy: resolveViewerId(r.initiatorId),
      });
      const broadcastView = buildBlindVoteView(round, [], null, t, r.orch?.utterances, r.locale);
      record(r.id, { type: 'blind_vote.update', round: broadcastView });
      return json(201, { round: buildBlindVoteView(round, [], resolveViewerId(r.initiatorId), t, r.orch?.utterances, r.locale) });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/blind-vote$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const t = now();
      const viewerId = resolveViewerId(r.initiatorId);
      const rounds = store.listBlindVoteRounds(r.id).map((rd) => resolveBlindVoteRoundView(r, rd, viewerId, t));
      return json(200, {
        active: rounds.find((v) => v.status === 'open') ?? rounds[0] ?? null,
        rounds,
      });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/blind-vote\/([\w-]+)\/cast$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const round = store.getBlindVoteRound(g[2]);
      if (!round || round.sessionId !== r.id) throw new HttpError(404, 'blind vote round not found');
      const b = await body(req);
      const t = now();
      if (round.status === 'revealed' || isBlindVoteExpired(round, t)) {
        // 到点自动揭晓并拒绝迟交投票
        resolveBlindVoteRoundView(r, round, resolveViewerId(r.initiatorId), t);
        throw new HttpError(409, '本轮盲投已截止揭晓，无法再修改或补投');
      }
      const allowed: readonly BlindVoteStance[] = ['support', 'conditional', 'oppose'];
      if (typeof b.stance !== 'string' || !allowed.includes(b.stance as BlindVoteStance)) {
        throw new HttpError(400, 'stance must be support | conditional | oppose');
      }
      const reason = text(b.reason, 'reason', 400);
      const confidence = typeof b.confidence === 'number' && Number.isFinite(b.confidence)
        ? Math.max(1, Math.min(5, Math.round(b.confidence)))
        : 3;
      const voterId = resolveViewerId(r.initiatorId);
      const voterName = auth.kind === 'guest'
        ? auth.participant.displayName
        : (typeof b.voterName === 'string' && b.voterName.trim() ? b.voterName.trim().slice(0, 40) : (r.owner?.trim() || '发起人'));
      const roleTitle = auth.kind === 'guest'
        ? auth.participant.roleTitle
        : (typeof b.roleTitle === 'string' && b.roleTitle.trim() ? b.roleTitle.trim().slice(0, 40) : '房主');
      const ballots = store.upsertBlindVoteBallot(round.id, {
        voterId,
        voterName,
        ...(roleTitle ? { roleTitle } : {}),
        stance: b.stance as BlindVoteStance,
        reason,
        confidence,
        submittedAt: t,
      });
      // 跨时区异步盲投（durationSec === 0）：若房间内全部成员（≥2 人）均已投票，自动开票揭晓
      const participants = getSessionParticipantsWithHost(r);
      const allParticipantsVoted = isAsyncBlindVoteRound(round)
        && participants.length >= 2
        && participants.every((p) => ballots.some((bl) => bl.voterId === p.id));
      if (allParticipantsVoted) {
        const revealed = store.markBlindVoteRevealed(round.id, t) ?? { ...round, status: 'revealed' as const, revealedAt: t };
        syncRevealedBallotsToHumanOpinions(r, revealed, ballots);
        const fullView = buildBlindVoteView(revealed, ballots, null, t, r.orch?.utterances, r.locale);
        record(r.id, { type: 'blind_vote.update', round: fullView });
        return json(200, { round: buildBlindVoteView(revealed, ballots, voterId, t, r.orch?.utterances, r.locale) });
      }
      // 广播仅含提交人数与已锁票人 ID，严格不泄露他人 stance / reason
      const broadcastView = buildBlindVoteView(round, ballots, null, t, r.orch?.utterances, r.locale);
      publish(r.id, null, { type: 'blind_vote.update', round: broadcastView });
      return json(200, { round: buildBlindVoteView(round, ballots, voterId, t, r.orch?.utterances, r.locale) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/blind-vote\/([\w-]+)\/reveal$/))) {
      assertHost();
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      const round = store.getBlindVoteRound(g[2]);
      if (!round || round.sessionId !== r.id) throw new HttpError(404, 'blind vote round not found');
      const t = now();
      const revealed = store.markBlindVoteRevealed(round.id, t) ?? { ...round, status: 'revealed' as const, revealedAt: t };
      const ballots = store.listBlindVoteBallots(round.id);
      syncRevealedBallotsToHumanOpinions(r, revealed, ballots);
      const fullView = buildBlindVoteView(revealed, ballots, null, t, r.orch?.utterances, r.locale);
      record(r.id, { type: 'blind_vote.update', round: fullView });
      const fresh = store.get(r.id)!;
      const decisionMap = computeLiveDecisionMap(fresh, store.getRebuttals(r.id));
      return json(200, {
        round: buildBlindVoteView(revealed, ballots, resolveViewerId(r.initiatorId), t, r.orch?.utterances, r.locale),
        ...(decisionMap ? { decisionMap } : {}),
      });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/files$/))) {
      assertSessionAccess(g[1]);
      const r = session(g[1]);
      return json(200, { files: store.listDataFeeds(r.id) });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/files$/))) {
      assertCanSpeak(g[1]);
      const r = session(g[1]);
      const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
      let fileName = '';
      let mimeType: string | undefined;
      let fileBuf: Buffer;
      let uploadedBy = auth.kind === 'guest' ? auth.participant.displayName : (r.owner?.trim() || '我');

      if (contentType.includes('application/json')) {
        const b = await bodyWithLimit(req, Math.ceil(MAX_DATA_FEED_BYTES * 1.45) + 16_384);
        fileName = text(b.fileName, 'fileName', 160);
        mimeType = typeof b.mimeType === 'string' ? b.mimeType : undefined;
        if (typeof b.contentBase64 === 'string' && b.contentBase64.length > 0) {
          fileBuf = Buffer.from(b.contentBase64, 'base64');
        } else if (typeof b.contentText === 'string' && b.contentText.length > 0) {
          fileBuf = Buffer.from(b.contentText, 'utf8');
        } else {
          throw new HttpError(400, '请提供 contentBase64 或 contentText 文件内容');
        }
        if (auth.kind === 'host' && typeof b.uploadedBy === 'string' && b.uploadedBy.trim()) {
          uploadedBy = b.uploadedBy.trim().slice(0, 40);
        }
      } else {
        const rawHeaderName = req.headers['x-arkhe-filename'];
        fileName = typeof rawHeaderName === 'string' && rawHeaderName.trim()
          ? decodeURIComponent(rawHeaderName.trim()).slice(0, 160)
          : '';
        if (!fileName) throw new HttpError(400, '二进制上传需携带 x-arkhe-filename 请求头');
        mimeType = contentType || undefined;
        fileBuf = await rawBodyWithLimit(req, MAX_DATA_FEED_BYTES);
      }

      let attachment: DataFeedAttachment;
      try {
        attachment = parseLocalDataFeed({
          id: randomUUID(),
          sessionId: r.id,
          fileName,
          mimeType,
          buffer: fileBuf,
          uploadedBy,
          uploadedAt: now(),
        });
      } catch (err: any) {
        // 解析失败明确报错给用户，绝不静默吞掉或编造数字
        throw new HttpError(422, String(err?.message ?? '本地文件解析失败，请检查文件格式是否完整'));
      }
      const files = store.insertDataFeed(attachment);
      record(r.id, { type: 'data_feed.added', attachment });
      // 从上传 CSV/XLSX 自动提取单账本初值并预填持久化（不覆盖用户已手填的字段）
      const extracted = extractLedgerInitialValuesFromFeeds([attachment], now());
      let ledgerState = r.ledgerState;
      if (extracted) {
        const cal = queryCrossProjectCalibration(store, now(), r.locale);
        const mergedLedger: SessionLedgerState = {
          currency: r.ledgerState?.currency ?? extracted.currency ?? 'CNY',
          fxRate: r.ledgerState?.fxRate ?? extracted.fxRate ?? 1,
          initialInvest: r.ledgerState?.initialInvest ?? extracted.initialInvest ?? null,
          monthlyRevenue: r.ledgerState?.monthlyRevenue ?? extracted.monthlyRevenue ?? null,
          monthlyCost: r.ledgerState?.monthlyCost ?? extracted.monthlyCost ?? null,
          grossMarginPct: r.ledgerState?.grossMarginPct ?? extracted.grossMarginPct ?? null,
          unitPrice: r.ledgerState?.unitPrice ?? extracted.unitPrice ?? null,
          unitCost: r.ledgerState?.unitCost ?? extracted.unitCost ?? null,
          cac: r.ledgerState?.cac ?? extracted.cac ?? null,
          paybackMonths: r.ledgerState?.paybackMonths ?? null,
          stopLossAmount: r.ledgerState?.stopLossAmount ?? null,
          safetyMarginPct: r.ledgerState?.safetyMarginPct ?? cal.recommendedSafetyMarginPct ?? null,
          weeklyHoursCap: r.ledgerState?.weeklyHoursCap ?? null,
          ...(r.ledgerState?.customTools ? { customTools: r.ledgerState.customTools } : {}),
          extractedFromFileId: extracted.extractedFromFileId,
          updatedAt: now(),
        };
        ledgerState = store.saveLedgerState(r.id, mergedLedger, now());
      }
      return json(201, { attachment, files, ...(ledgerState ? { ledgerState } : {}) });
    }
    if (req.method === 'DELETE' && (g = m(/^\/api\/sessions\/([\w-]+)\/files\/([\w-]+)$/))) {
      assertHost();
      const r = session(g[1]);
      const deleted = store.deleteDataFeed(r.id, g[2]);
      if (!deleted) throw new HttpError(404, 'file not found');
      record(r.id, { type: 'data_feed.removed', fileId: g[2] });
      return json(200, { deleted: true, files: store.listDataFeeds(r.id) });
    }
    if (req.method === 'GET' && url.pathname === '/api/negotiations') {
      assertHost();
      const sessionId = url.searchParams.get('sessionId') || undefined;
      const personaId = url.searchParams.get('personaId') || undefined;
      return json(200, store.listNegotiationRehearsals({ sessionId, personaId }));
    }
    if (req.method === 'GET' && (g = m(/^\/api\/negotiations\/([\w-]+)$/))) {
      assertHost();
      const reh = store.getNegotiationRehearsal(g[1]);
      if (!reh) throw new HttpError(404, 'negotiation rehearsal not found');
      return json(200, reh);
    }
    if (req.method === 'POST' && url.pathname === '/api/negotiations') {
      assertHost();
      const b = await body(req);
      const personaId = text(b.personaId, 'personaId', 80);
      const persona = store.getPersona(personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      if (!persona) throw new HttpError(404, 'persona not found');
      const topic = text(b.topic, 'topic', 300);
      const myGoal = text(b.myGoal, 'myGoal', 300);
      const myBottomLine = text(b.myBottomLine, 'myBottomLine', 300);
      const openingOffer = typeof b.openingOffer === 'string' && b.openingOffer.trim() ? b.openingOffer.trim().slice(0, 600) : undefined;
      const difficulty: NegotiationDifficulty =
        b.difficulty === 'tough' || b.difficulty === 'cooperative' ? b.difficulty : 'realistic';
      const sessionId = typeof b.sessionId === 'string' && b.sessionId.trim() ? b.sessionId.trim() : null;
      if (sessionId) session(sessionId);

      const t = now();
      const openingMsg = openingOffer || `今天想和你敲定「${topic}」，我的目标是「${myGoal}」。`;
      const userTurn: NegotiationTurn = {
        id: randomUUID(),
        round: 1,
        speaker: 'user',
        message: openingMsg,
        createdAt: t,
      };
      const rehearsal: NegotiationRehearsal = {
        id: randomUUID(),
        sessionId,
        personaId: persona.id,
        personaName: persona.name,
        topic,
        myGoal,
        myBottomLine,
        ...(openingOffer ? { openingOffer } : {}),
        difficulty,
        status: 'active',
        rewindCount: 0,
        turns: [userTurn],
        summary: null,
        createdAt: t,
        updatedAt: t,
      };
      const twinTurn = await runNegotiationTwinTurn({
        personaName: persona.name,
        card: persona.card,
        profile: persona.negotiationProfile,
        rehearsal,
        userMessage: openingMsg,
        round: 1,
      });
      rehearsal.turns.push(twinTurn);
      rehearsal.updatedAt = now();
      store.saveNegotiationRehearsal(rehearsal);
      syncPersonaNegotiationSources(persona.id);
      if (sessionId) record(sessionId, { type: 'negotiation.updated', rehearsal });
      return json(201, { rehearsal, userTurn, twinTurn });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/negotiations\/([\w-]+)\/turn$/))) {
      assertHost();
      const reh = store.getNegotiationRehearsal(g[1]);
      if (!reh) throw new HttpError(404, 'negotiation rehearsal not found');
      const persona = store.getPersona(reh.personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      if (!persona) throw new HttpError(404, 'persona not found');
      const b = await body(req);
      const message = text(b.message, 'message', 1000);
      const concession = typeof b.concession === 'string' && b.concession.trim() ? b.concession.trim().slice(0, 300) : undefined;
      const evidence = typeof b.evidence === 'string' && b.evidence.trim() ? b.evidence.trim().slice(0, 600) : undefined;
      const nextRound = reh.turns.reduce((mx, t) => Math.max(mx, t.round), 0) + 1;
      const userTurn: NegotiationTurn = {
        id: randomUUID(),
        round: nextRound,
        speaker: 'user',
        message,
        ...(concession ? { concession } : {}),
        ...(evidence ? { evidence } : {}),
        createdAt: now(),
      };
      const twinTurn = await runNegotiationTwinTurn({
        personaName: persona.name,
        card: persona.card,
        profile: persona.negotiationProfile,
        rehearsal: reh,
        userMessage: message,
        concession,
        evidence,
        round: nextRound,
      });
      const updated: NegotiationRehearsal = {
        ...reh,
        status: 'active',
        summary: null,
        turns: [...reh.turns, userTurn, twinTurn],
        updatedAt: now(),
      };
      store.saveNegotiationRehearsal(updated);
      syncPersonaNegotiationSources(persona.id);
      if (updated.sessionId) record(updated.sessionId, { type: 'negotiation.updated', rehearsal: updated });
      return json(200, { rehearsal: updated, userTurn, twinTurn });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/negotiations\/([\w-]+)\/rewind$/))) {
      assertHost();
      const reh = store.getNegotiationRehearsal(g[1]);
      if (!reh) throw new HttpError(404, 'negotiation rehearsal not found');
      const b = await body(req);
      const toRound = typeof b.toRound === 'number' && Number.isFinite(b.toRound) ? Math.floor(b.toRound) : -1;
      if (toRound < 0) throw new HttpError(400, 'toRound must be a non-negative integer');
      const nextTurns = rewindNegotiationTurns(reh.turns, toRound);
      const updated: NegotiationRehearsal = {
        ...reh,
        status: 'active',
        summary: null,
        rewindCount: (reh.rewindCount ?? 0) + 1,
        turns: nextTurns,
        updatedAt: now(),
      };
      store.saveNegotiationRehearsal(updated);
      syncPersonaNegotiationSources(reh.personaId);
      if (updated.sessionId) record(updated.sessionId, { type: 'negotiation.updated', rehearsal: updated });
      return json(200, { rehearsal: updated });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/negotiations\/([\w-]+)\/summary$/))) {
      assertHost();
      const reh = store.getNegotiationRehearsal(g[1]);
      if (!reh) throw new HttpError(404, 'negotiation rehearsal not found');
      const persona = store.getPersona(reh.personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      const summary = buildNegotiationSummary(reh, persona?.negotiationProfile, now());
      const updated: NegotiationRehearsal = {
        ...reh,
        status: 'completed',
        summary,
        updatedAt: now(),
      };
      store.saveNegotiationRehearsal(updated);
      if (updated.sessionId) record(updated.sessionId, { type: 'negotiation.updated', rehearsal: updated });
      return json(200, { rehearsal: updated, summary });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/mention$/))) {
      assertCanSpeak(g[1]);
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch?.state === 'suspended') {
        throw new HttpError(409, 'session suspended');
      }
      const message = text(b.message, 'message');
      const newEvidence = b.newEvidence === undefined
        ? undefined
        : typeof b.newEvidence === 'string'
          ? b.newEvidence.trim().slice(0, MAX_TEXT) || undefined
          : (() => { throw new HttpError(400, 'newEvidence must be a string'); })();
      const author = auth.kind === 'guest'
        ? auth.participant.displayName
        : (typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : (r.owner?.trim() || '我'));

      const participants = getSessionParticipantsWithHost(r);
      const resolved = resolveMixedMentionTargets({
        message,
        targetSeats: b.targetSeats,
        targetHumanIds: b.targetHumanIds,
        sessionSeats: r.seats,
        participants,
        latestGuide: r.guide.at(-1),
      });
      if (resolved.error) throw new HttpError(400, resolved.error);
      if (resolved.targetSeats.length > 0 && inFlightMentions.has(r.id)) {
        throw new HttpError(409, 'mention already in progress for this session');
      }

      const senderId = auth.kind === 'guest' ? auth.participant.id : r.initiatorId;
      const roomMessage: RoomChatMessage = {
        id: randomUUID(),
        sessionId: r.id,
        senderId,
        senderName: author,
        senderRole: auth.kind === 'guest' ? 'guest_human' : 'host',
        text: message,
        mentionedHumans: resolved.mentionedHumans,
        mentionedSeats: resolved.targetSeats,
        createdAt: now(),
      };
      store.insertRoomMessage(roomMessage);
      record(r.id, { type: 'room.message', message: roomMessage });

      // 若本条只 @ 了房间内真人（未点名任何 AI 顾问或分身），直接返回真人协同消息，不强行触发 AI 抢答
      if (resolved.targetSeats.length === 0) {
        return json(200, {
          roomMessage,
          mentionedHumans: resolved.mentionedHumans,
          replies: [],
          failedSeats: [],
        });
      }

      inFlightMentions.add(r.id);
      try {
        const userNote: MidRunNote = {
          id: randomUUID(),
          author,
          text: redact(message).text,
          createdAt: now(),
        };
        // issued 冻结态严禁 UPDATE sessions 表（避开 sessions_frozen 触发器），仅追加事件流与独立聊天表
        if (r.orch?.state !== 'issued') {
          store.addHumanNote(r.id, userNote, now());
        }
        record(r.id, { type: 'human.note', note: userNote });

        const extraCollabContext = buildCollabExtraContext({
          dataFeeds: store.listDataFeeds(r.id),
          roomMessages: store.listRoomMessages(r.id),
          participants,
          whiteboardSnapshot: store.getWhiteboard(r.id)?.snapshot ?? null,
          locale: r.locale,
        });
        const mergedEvidence = [newEvidence, extraCollabContext].filter(Boolean).join('\n') || undefined;

        const seatTasks = resolved.targetSeats.map(async (seatId) => {
          record(r.id, { type: 'seat.chat.start', seat: seatId, author });
          const prior = findLatestUtterance(r, seatId);
          const seatSpec = r.seats.find((s) => s.id === seatId);
          const choice = r.seatModels[seatId] ?? seatSpec?.model;
          const { system, prompt, unredact } = buildChatMentionCall({
            row: r,
            seatId,
            message,
            newEvidence: mergedEvidence,
            author,
            prior,
          });
          const reqObj: SeatCallRequest<SeatId> = {
            sessionId: r.id,
            seat: seatId,
            anonProposalId: r.orch?.anonId ?? 'ANON-PROP-MENTION',
            system,
            prompt,
            round: 2,
            attempt: 0,
          };
          try {
            const out = await router.call(
              reqObj,
              abort.signal,
              (delta) => publish(r.id, null, { type: 'seat.chat.delta', seat: seatId, text: delta }),
              choice,
            );
            const callRes = out.result;
            const evaluated = evaluateChatMentionReply({
              rawText: callRes.text,
              unredact,
              prior,
              message,
              newEvidence,
            });
            const replyRecord: ChatRoomReplyRecord<SeatId> = {
              id: randomUUID(),
              sessionId: r.id,
              userMessage: message,
              author,
              seatId,
              seatName: seatDisplayName(seatId, r.locale, r.edition, r.seats),
              stance: evaluated.stance,
              claim: evaluated.claim,
              evidence: evaluated.evidence,
              flipCondition: evaluated.flipCondition,
              model: callRes.model,
              channel: callRes.channel,
              ...(evaluated.blockedSycophancy ? { blockedSycophancy: true } : {}),
              createdAt: now(),
            };
            store.insertChatReply(r.id, replyRecord);
            record(r.id, { type: 'seat.chat.done', reply: replyRecord });
            return { ok: true as const, seat: seatId, reply: replyRecord };
          } catch (e: any) {
            const errMsg = String(e?.message ?? e);
            record(r.id, { type: 'seat.chat.error', seat: seatId, error: errMsg });
            return { ok: false as const, seat: seatId, error: errMsg };
          }
        });

        const settled = await Promise.allSettled(seatTasks);
        const replies: ChatRoomReplyRecord<SeatId>[] = [];
        const failedSeats: Array<{ seat: string; error: string }> = [];
        settled.forEach((item, idx) => {
          if (item.status === 'fulfilled') {
            if (item.value.ok) {
              replies.push(item.value.reply);
            } else {
              failedSeats.push({ seat: item.value.seat, error: item.value.error });
            }
          } else {
            const seatId = resolved.targetSeats[idx];
            const errMsg = String(item.reason?.message ?? item.reason);
            record(r.id, { type: 'seat.chat.error', seat: seatId, error: errMsg });
            failedSeats.push({ seat: seatId, error: errMsg });
          }
        });

        if (replies.length === 0) {
          return json(503, {
            error: failedSeats.map((f) => `${f.seat}: ${f.error}`).join('; ') || 'mention call failed',
            failedSeats,
          });
        }
        const clientHour = resolveClientHour(req, b);
        void maybeDeliverCoachNote(r.id, { extraUserText: message, clientHour });
        return json(200, { userNote, roomMessage, mentionedHumans: resolved.mentionedHumans, replies, failedSeats });
      } finally {
        inFlightMentions.delete(r.id);
      }
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/orcad-sync$/))) {
      assertHost();
      const b = await body(req);
      const r = session(g[1]);
      const actionRaw = b.action === undefined ? 'sync_gate' : b.action;
      if (actionRaw !== 'sync_gate' && actionRaw !== 'resolve_gate' && actionRaw !== 'dispatch_plan') {
        throw new HttpError(400, 'action must be sync_gate | resolve_gate | dispatch_plan');
      }
      const resolution = actionRaw === 'resolve_gate' ? text(b.resolution, 'resolution', 1000) : undefined;
      if (inFlightOrcadSyncs.has(r.id)) {
        throw new HttpError(409, 'orcad sync already in progress for this session');
      }
      inFlightOrcadSyncs.add(r.id);
      try {
        const existing = store.getOrcadLink(r.id);
        let link: OrcadSessionLink;
        if (actionRaw === 'resolve_gate') {
          let baseLink = existing;
          if (!baseLink) {
            const spec = deriveOrcadGateSpec(r, 'sync_gate');
            baseLink = await orcadClient.syncSessionGate({
              sessionId: r.id,
              title: spec.title,
              state: spec.state,
              question: spec.question,
              options: spec.options,
              existing: null,
              isReplay: isOrcadReplay(),
            });
          }
          link = await orcadClient.resolveSessionGate({
            existing: baseLink,
            resolution: resolution!,
            isReplay: isOrcadReplay(),
          });
        } else {
          const spec = deriveOrcadGateSpec(r, actionRaw);
          link = await orcadClient.syncSessionGate({
            sessionId: r.id,
            title: spec.title,
            state: spec.state,
            question: spec.question,
            options: spec.options,
            existing,
            isReplay: isOrcadReplay(),
          });
        }
        store.saveOrcadLink(r.id, link);
        record(r.id, { type: 'orcad.synced', link });
        return json(200, { link });
      } finally {
        inFlightOrcadSyncs.delete(r.id);
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/channels/health') return json(200, router.health());
    if (req.method === 'PUT' && url.pathname === '/api/bindings') throw new HttpError(501, 'bindings are fixed at startup in M1');
    if (req.method === 'POST' && (g = m(/^\/api\/predictions\/([^/]+)\/resolve$/))) {
      const b = await body(req);
      if (b.outcome !== 0 && b.outcome !== 1) throw new HttpError(400, 'outcome must be 0 or 1');
      const p = store.resolvePrediction(decodeURIComponent(g[1]), b.outcome, now());
      if (!p) throw new HttpError(409, 'prediction not found or already resolved');
      return json(200, p);
    }
    /* ==== M3.4 routes ==== */
    if (await (await import('./m34Routes.js')).handleM34Routes({ req, res, url, store, orcadClient, isReplay: isOrcadReplay(), readBody: () => body(req), now, json, assertHost, assertSessionAccess })) return;
    /* ==== /M3.4 routes ==== */
    throw new HttpError(404, 'not found');
  }

  async function handlePublicCollabRoute(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };

    // 0) M3.5 轻量多工作区隔离认证（工作区码 + 口令签发作用域令牌，各空间会话与私密教练互不可见）
    if (req.method === 'POST' && url.pathname === '/api/workspaces/auth') {
      const b = await body(req);
      const workspaceCode = text(b.workspaceCode, 'workspaceCode', 40);
      const passcode = text(b.passcode, 'passcode', 120);
      const authRes = store.authenticateWorkspace(workspaceCode, passcode, now());
      if (!authRes.ok) {
        const status = authRes.reason === 'invalid workspace passcode' ? 401 : 400;
        throw new HttpError(status, authRes.reason);
      }
      const resp: WorkspaceAuthResponse = {
        workspaceId: authRes.tokenRow.workspaceId,
        workspaceCode: authRes.tokenRow.workspaceCode,
        workspaceToken: authRes.tokenRow.token,
        expiresAt: authRes.tokenRow.expiresAt,
        role: 'workspace_owner',
      };
      json(200, resp);
      return true;
    }

    // 0.5) M3.5 只读脱敏简报公开访问（兼容 /api/share/:token 与 /api/shared/:token；严格剥离私密心智教练与谈判预演）
    let shMatch: RegExpExecArray | null;
    if (req.method === 'GET' && (shMatch = /^\/api\/shared?\/([\w-]+)$/.exec(url.pathname))) {
      const share = store.getShareBriefByToken(shMatch[1]);
      if (!share) throw new HttpError(404, '分享链接不存在');
      const t = now();
      if (t >= share.expiresAt) throw new HttpError(410, '该分享链接已过期');
      const r = store.get(share.sessionId);
      if (!r) throw new HttpError(404, '对应会话不存在');
      const isEn = r.locale === 'en-US';
      const maskText = (s: string): string => {
        if (!share.maskAmounts) return s;
        return s.replace(
          /(?:[¥￥$€£]|S\$|RMB|CNY|USD|EUR|GBP|SGD)?\s*\d+(?:[.,]\d+)?\s*(?:亿元|亿|万元|万|千元|千|元|块钱|块|美元|美金|欧元|英镑|新币|(?:k|m|K|M)(?![A-Za-z0-9]))|(?:[¥￥$€£]|S\$)\s*\d+(?:[.,]\d+)?/g,
          isEn ? '[Amount Redacted]' : '[金额已脱敏]',
        );
      };
      const order = r.orch?.order ?? null;
      const audit = r.orch?.audit ?? null;
      const verdict = order?.verdict ?? null;
      const verdictLabel = verdict
        ? verdictDisplayName(verdict, r.locale)
        : (isEn ? 'In discussion' : '讨论中');
      const stopLossCny = order?.stopLossCny ?? r.stopLossCny;
      const stopLossDisplay = share.maskAmounts
        ? (isEn ? '[Amount Redacted]' : '[金额已脱敏]')
        : (stopLossCny > 0 ? formatPlainCny(stopLossCny, r.locale) : (isEn ? 'Not set' : '未设上限'));
      const summaryPoints = (audit?.conclusion ?? []).map((c) => maskText(c.sentence));
      if (summaryPoints.length === 0 && r.guide.at(-1)?.preliminaryTake) {
        summaryPoints.push(maskText(r.guide.at(-1)!.preliminaryTake!));
      }
      const opponents = [
        ...(audit?.vetoes ?? []).map((v) => ({
          seatName: seatDisplayName(v.seat, r.locale, r.edition, r.seats),
          veto: true,
          claim: maskText(v.reason),
        })),
        ...(audit?.dissents ?? []).map((d) => ({
          seatName: seatDisplayName(d.seat, r.locale, r.edition, r.seats),
          veto: false,
          claim: maskText(d.claim),
        })),
      ];
      const firstStep = deriveFirstStep48hFromSession({
        id: r.id,
        idea: r.idea,
        edition: r.edition,
        locale: r.locale,
        parentId: r.parentId,
        premise: r.premise,
        state: r.orch?.state ?? 'grilling',
        stopLossCny: r.stopLossCny,
        owner: r.owner,
        seats: r.seats,
        utterances: r.orch?.utterances ?? [],
        order,
        audit,
        updatedAt: t,
      });
      const briefView: ShareBriefView = {
        id: share.id,
        sessionId: r.id,
        idea: maskText(r.idea),
        edition: r.edition,
        locale: r.locale,
        state: r.orch?.state ?? 'grilling',
        verdict,
        verdictLabel,
        maskAmounts: share.maskAmounts,
        stopLossDisplay,
        owner: order?.owner || r.owner || (isEn ? 'TBD' : '待定'),
        summaryPoints,
        opponents,
        firstStep48h: firstStep ? maskText(firstStep) : null,
        createdAt: share.createdAt,
        expiresAt: share.expiresAt,
      };
      json(200, briefView);
      return true;
    }

    // 1) 局域网一次性入房令牌核销（无需房主令牌，核销一次立即失效；默认只读旁听权限）
    if (req.method === 'POST' && url.pathname === '/api/invites/redeem') {
      const b = await body(req);
      const inviteToken = text(b.token, 'token', 128);
      const displayName = text(b.displayName, 'displayName', 40);
      const roleTitle = typeof b.roleTitle === 'string' && b.roleTitle.trim() ? b.roleTitle.trim().slice(0, 40) : undefined;
      const t = now();

      const result = store.tx(() => {
        const inv = store.getRoomInviteByToken(inviteToken);
        if (!inv) throw new HttpError(404, '入房链接不存在或已失效');
        if (inv.revokedAt) throw new HttpError(410, '该入房链接已被房主作废');
        if (inv.usedAt) throw new HttpError(410, '该一次性入房链接已被使用，请让房主重新生成');
        if (t >= inv.expiresAt) throw new HttpError(410, '该入房链接已过期，请让房主重新生成');
        const sess = store.get(inv.sessionId);
        if (!sess) throw new HttpError(404, '对应讨论房间不存在');

        const participantId = `guest-human:${randomUUID()}`;
        const accessToken = `arkhe-guest-${randomUUID()}-${randomBytes(12).toString('hex')}`;
        const marked = store.markRoomInviteUsed(inv.id, participantId, displayName, t);
        if (!marked) throw new HttpError(410, '该一次性入房链接已被使用');
        const created = store.createRoomParticipant({
          id: participantId,
          sessionId: inv.sessionId,
          displayName,
          ...(roleTitle ? { roleTitle } : {}),
          role: 'guest_human',
          permission: inv.defaultPermission,
          accessToken,
          joinedAt: t,
          lastSeenAt: t,
          online: true,
          kickedAt: null,
        });
        return { participant: created, sessionId: inv.sessionId };
      });

      const pubParticipant: RoomParticipant = {
        id: result.participant.id,
        sessionId: result.participant.sessionId,
        displayName: result.participant.displayName,
        ...(result.participant.roleTitle ? { roleTitle: result.participant.roleTitle } : {}),
        role: result.participant.role,
        permission: result.participant.permission,
        joinedAt: result.participant.joinedAt,
        lastSeenAt: result.participant.lastSeenAt,
        online: true,
      };
      record(result.sessionId, { type: 'room.participant', participant: pubParticipant, action: 'joined' });
      json(200, {
        sessionId: result.sessionId,
        participant: pubParticipant,
        participantToken: result.participant.accessToken,
      });
      return true;
    }

    // 2) 3 分钟手机二选一情境问卷（合伙人本人局域网扫码填答，无需房主令牌）
    let sm: RegExpExecArray | null;
    if (req.method === 'GET' && (sm = /^\/api\/surveys\/([\w-]+)$/.exec(url.pathname))) {
      const survey = store.getPartnerSurveyByToken(sm[1]);
      if (!survey) throw new HttpError(404, '问卷链接不存在');
      const t = now();
      const status: PartnerMobileSurveyView['status'] = survey.submittedAt
        ? 'submitted'
        : t >= survey.expiresAt
          ? 'expired'
          : 'pending';
      const persona = store.getPersona(survey.personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      let divergenceCard = null;
      if (survey.divergenceJson) {
        try { divergenceCard = JSON.parse(survey.divergenceJson); } catch {}
      }
      const surveyLocale: Locale = survey.locale ?? 'zh-CN';
      const surveyQuestions = getPartnerMobileSurveyQuestions(surveyLocale);
      const view: PartnerMobileSurveyView = {
        personaId: survey.personaId,
        personaName: survey.personaName,
        ...(persona?.negotiationProfile?.roleTitle ? { roleTitle: persona.negotiationProfile.roleTitle } : {}),
        locale: surveyLocale,
        status,
        expiresAt: survey.expiresAt,
        questions: [...surveyQuestions],
        ...(divergenceCard ? { divergenceCard } : {}),
      };
      json(200, view);
      return true;
    }

    if (req.method === 'POST' && (sm = /^\/api\/surveys\/([\w-]+)\/submit$/.exec(url.pathname))) {
      const survey = store.getPartnerSurveyByToken(sm[1]);
      if (!survey) throw new HttpError(404, '问卷链接不存在');
      const t = now();
      if (survey.submittedAt) throw new HttpError(410, '这份问卷已提交过，感谢填写');
      if (t >= survey.expiresAt) throw new HttpError(410, '问卷链接已过期，请联系发起人重新生成');
      const b = await body(req);
      if (!Array.isArray(b.answers) || b.answers.length === 0) {
        throw new HttpError(400, 'answers must be a non-empty array');
      }
      const surveyLocale: Locale = survey.locale ?? 'zh-CN';
      const surveyQuestions = getPartnerMobileSurveyQuestions(surveyLocale);
      const validIds = new Set(surveyQuestions.map((q) => q.id));
      const answers: PartnerMobileSurveyAnswer[] = [];
      for (const item of b.answers) {
        if (!item || typeof item !== 'object') throw new HttpError(400, 'invalid answer');
        const qid = typeof (item as any).questionId === 'string' ? (item as any).questionId.trim() : '';
        const ch = (item as any).choice;
        if (!validIds.has(qid) || (ch !== 0 && ch !== 1)) {
          throw new HttpError(400, `invalid survey answer for ${qid}`);
        }
        answers.push({ questionId: qid, choice: ch });
      }
      const existing = store.getPersona(survey.personaId) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
      if (!existing) throw new HttpError(404, 'partner persona not found');
      const merged = mergeMobileSurveyIntoPartner({
        partnerName: existing.name,
        card: existing.card,
        profile: existing.negotiationProfile,
        answers,
        hostChoices: survey.teamChoices,
        locale: surveyLocale,
        now: t,
      });
      const ok = store.submitPartnerSurvey(survey.token, JSON.stringify(answers), JSON.stringify(merged.divergenceCard), t);
      if (!ok) throw new HttpError(410, '这份问卷已提交过');
      const updated = store.updatePersonaProfile(
        existing.id,
        {
          card: merged.card,
          negotiationProfile: merged.negotiationProfile,
          ...(existing.verified ? {} : { fidelityPct: merged.materialCoveragePct }),
        },
        t,
      )!;
      json(200, {
        persona: sanitizePersonaResponse(updated),
        divergenceCard: merged.divergenceCard,
        materialCoveragePct: merged.materialCoveragePct,
        verifiedFidelityPct: merged.verifiedFidelityPct,
        estimatedFidelityPct: merged.estimatedFidelityPct,
      });
      return true;
    }

    return false;
  }

  const server = createServer(async (req, res) => {
    const port = (server.address() as AddressInfo).port;
    const origin = req.headers.origin;
    const allowLanActive = Boolean(o.allowLan) || store.hasAnyActiveLanInviteOrSurvey(now());
    const publicOrigin = normalizePublicOrigin(o.publicOrigin);
    try {
      // 防 DNS rebinding：认本机、受控局域网私有 IPv4 与显式配置的远程 publicOrigin，严禁未授权公网域名
      if (!isAllowedHostHeader(req.headers.host, port, allowLanActive, publicOrigin)) throw new HttpError(403, 'bad host');
      if (origin !== undefined) {
        if (!isAllowedOriginHeader(origin, port, origins, allowLanActive, publicOrigin)) throw new HttpError(403, 'bad origin');
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-methods': 'GET, POST, PUT, DELETE',
          'access-control-allow-headers': 'content-type, x-arkhe-token, x-arkhe-viewer-id, x-arkhe-client-hour, x-arkhe-locale, x-arkhe-currency, x-arkhe-filename, last-event-id',
          'access-control-max-age': '600',
        });
        return res.end();
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
      if (!isApi && o.staticDir) {
        serveStatic(req, res, url.pathname, o.staticDir);
        return;
      }
      if (await handlePublicCollabRoute(req, res, url)) return;
      // EventSource 不能带自定义头，SSE 允许用 ?token=
      const given = req.headers['x-arkhe-token'] ?? (url.pathname.endsWith('/events') ? url.searchParams.get('token') : null);
      if (typeof given !== 'string' || !given) throw new HttpError(401, 'bad token');
      let auth: AuthContext;
      if (safeEqual(given, token)) {
        auth = { kind: 'host', workspaceId: 'default' };
      } else {
        const wsToken = store.getWorkspaceByToken(given, now());
        if (wsToken) {
          auth = { kind: 'host', workspaceId: wsToken.workspaceId, workspaceCode: wsToken.workspaceCode, isWorkspaceScoped: true };
        } else {
          const participant = store.getParticipantByAccessToken(given);
          if (!participant) throw new HttpError(401, 'bad token');
          auth = { kind: 'guest', sessionId: participant.sessionId, participant };
        }
      }
      await route(req, res, url, auth, port);
    } catch (e: any) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status === 500 ? 'internal error' : e.message }));
    }
  });
  collabHub.attach(server);
  server.on('close', () => {
    collabHub.close();
    abort.abort();
  });

  // 重启恢复：运行中会话的 pending 调用重新发出；若尚在 grilling 且无 pending（如人群模拟中途重启），恢复启动流程。
  server.once('listening', () => {
    for (const sid of store.active()) {
      const r = store.get(sid);
      if (!r?.orch) continue;
      const pendingList = Object.values(r.orch.pending).filter((p): p is NonNullable<typeof p> => Boolean(p));
      if (r.orch.state === 'grilling' && pendingList.length === 0) {
        if (r.audience?.mode === 'simulate') {
          void startWithAudienceSimulation(r);
        } else {
          drive(r.id, { type: 'start', now: now() });
        }
        continue;
      }
      for (const p of pendingList) void call(sid, p.req);
    }
  });
  return server;
}

function degradedUserReason(locale: Locale, allDown: boolean): string {
  if (allDown) {
    if (locale === 'en-US') return 'Local model channels are temporarily unreachable (CLI tool or local gateway is not running). Completed statements are saved and you can resume once recovered.';
    if (locale === 'zh-TW') return '本機模型通道暫時連不上（命令列工具或本機閘道沒起來）。已經出的發言都保住了，恢復後可以接著跑';
    return '本机模型通道暂时连不上（命令行工具或本地网关没起来）。已经出的发言都保住了，恢复后可以接着跑';
  }
  if (locale === 'en-US') return 'Primary model channel is temporarily unavailable; automatically switched to the backup channel.';
  if (locale === 'zh-TW') return '主模型通道暫時連不上，已自動切到備用通道繼續';
  return '主模型通道暂时连不上，已自动切到备用通道继续';
}

function seedFromString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mergeAudienceDraft(
  base: AudienceDraft,
  mode: AudienceMode,
  patch: unknown,
  importedRaw: unknown,
): AudienceDraft {
  const out: AudienceDraft = { ...base, mode };
  if (patch !== undefined) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'draft must be an object');
    const p = patch as Record<string, any>;
    if (typeof p.industry === 'string') out.industry = p.industry.trim();
    if (typeof p.cityTier === 'string') out.cityTier = p.cityTier.trim();
    if (typeof p.ageGroup === 'string') out.ageGroup = p.ageGroup.trim();
    if (typeof p.summary === 'string') out.summary = p.summary.trim();
    if (Array.isArray(p.segments)) {
      if (!p.segments.length) throw new HttpError(400, 'draft.segments cannot be empty');
      out.segments = p.segments.map((seg: any, idx: number): AudienceSegment => {
        if (!seg || typeof seg !== 'object') throw new HttpError(400, `draft.segments[${idx}] invalid`);
        if (typeof seg.share !== 'number' || !Number.isFinite(seg.share) || seg.share < 0) throw new HttpError(400, `draft.segments[${idx}].share invalid`);
        return {
          id: typeof seg.id === 'string' && seg.id.trim() ? seg.id.trim() : `seg-${idx + 1}`,
          label: typeof seg.label === 'string' && seg.label.trim() ? seg.label.trim() : `细分 ${idx + 1}`,
          share: seg.share,
          inMarket: Boolean(seg.inMarket ?? true),
          ageGroup: typeof seg.ageGroup === 'string' ? seg.ageGroup.trim() : (out.ageGroup ?? '25-40'),
          cityTier: typeof seg.cityTier === 'string' ? seg.cityTier.trim() : (out.cityTier ?? '一二线城市'),
          incomeBand: typeof seg.incomeBand === 'string' ? seg.incomeBand.trim() : '中等收入',
          currentAlternative: typeof seg.currentAlternative === 'string' ? seg.currentAlternative.trim() : '现有替代品',
          priceSensitivity: seg.priceSensitivity === 'low' || seg.priceSensitivity === 'high' ? seg.priceSensitivity : 'medium',
          ...(seg.estimated !== undefined ? { estimated: Boolean(seg.estimated) } : {}),
        };
      });
    }
    if (p.fermi !== undefined) {
      if (!Array.isArray(p.fermi)) throw new HttpError(400, 'draft.fermi must be an array');
      out.fermi = p.fermi.map((step: any, idx: number): FermiStep => {
        if (!step || typeof step !== 'object' || Array.isArray(step)) throw new HttpError(400, `draft.fermi[${idx}] invalid`);
        if (typeof step.low !== 'number' || !Number.isFinite(step.low) || step.low < 0) {
          throw new HttpError(400, `draft.fermi[${idx}].low must be a finite non-negative number`);
        }
        if (typeof step.high !== 'number' || !Number.isFinite(step.high) || step.high < 0) {
          throw new HttpError(400, `draft.fermi[${idx}].high must be a finite non-negative number`);
        }
        if (step.low > step.high) {
          throw new HttpError(400, `draft.fermi[${idx}].low must be <= high`);
        }
        return {
          label: typeof step.label === 'string' && step.label.trim() ? step.label.trim() : `步骤 ${idx + 1}`,
          low: step.low,
          high: step.high,
          ...(typeof step.unit === 'string' && step.unit.trim() ? { unit: step.unit.trim() } : {}),
          ...(step.source && typeof step.source === 'object' ? { source: step.source } : {}),
          ...(step.estimated !== undefined ? { estimated: Boolean(step.estimated) } : {}),
        };
      });
    }
    if (typeof p.estimated === 'boolean') out.estimated = p.estimated;
  }
  if (importedRaw !== undefined) {
    if (!Array.isArray(importedRaw)) throw new HttpError(400, 'importedSamples must be an array');
    out.importedSamples = importedRaw.slice(0, 200).map((item: any, idx: number): PersonaSample => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, `importedSamples[${idx}] invalid`);
      const cleanStr = (v: unknown) => (typeof v === 'string' ? redact(v.trim()).text : '');
      let intent: PurchaseIntent | undefined;
      if (item.intent !== undefined) {
        if (typeof item.intent !== 'string' || !PURCHASE_INTENTS.includes(item.intent as PurchaseIntent)) {
          throw new HttpError(400, `importedSamples[${idx}].intent invalid`);
        }
        intent = item.intent as PurchaseIntent;
      }
      let vw: PersonaSample['vw'] | undefined;
      if (item.vw !== undefined) {
        if (!item.vw || typeof item.vw !== 'object' || Array.isArray(item.vw)) {
          throw new HttpError(400, `importedSamples[${idx}].vw must be an object`);
        }
        const keys = ['tooCheap', 'bargain', 'expensive', 'tooExpensive'] as const;
        for (const k of keys) {
          const val = item.vw[k];
          if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
            throw new HttpError(400, `importedSamples[${idx}].vw.${k} must be a finite positive number`);
          }
        }
        vw = {
          tooCheap: item.vw.tooCheap,
          bargain: item.vw.bargain,
          expensive: item.vw.expensive,
          tooExpensive: item.vw.tooExpensive,
        };
      }
      return {
        id: `imp-${idx + 1}`,
        segmentId: cleanStr(item.segmentId) || 'imported',
        inMarket: item.inMarket !== false,
        ageGroup: cleanStr(item.ageGroup) || '未知',
        cityTier: cleanStr(item.cityTier) || '未知',
        incomeBand: cleanStr(item.incomeBand) || '未知',
        currentAlternative: cleanStr(item.currentAlternative) || '未知',
        priceSensitivity: item.priceSensitivity === 'low' || item.priceSensitivity === 'high' ? item.priceSensitivity : 'medium',
        ...(intent ? { intent } : {}),
        ...(item.reason ? { reason: cleanStr(item.reason) } : {}),
        ...(item.trustBlocker ? { trustBlocker: cleanStr(item.trustBlocker) } : {}),
        ...(vw ? { vw } : {}),
      };
    });
  }
  return out;
}

function makeGuestSlug(raw: string | undefined, used: Set<string>, index: number): GuestId {
  const base = (raw ?? '')
    .toLowerCase()
    .replace(/^guest:/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || `advisor-${index}`;
  let slug = base;
  for (let n = 2; used.has(`guest:${slug}`); n++) slug = `${base}-${n}`;
  const id = `guest:${slug}` as GuestId;
  used.add(id);
  return id;
}

function parsePersonaCard(v: unknown, label: string): PersonaCard {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, `${label}: persona must be an object`);
  const o = v as Record<string, unknown>;
  const field = (k: keyof Omit<PersonaCard, 'simulatedDisclaimer'>): string => {
    const val = o[k];
    if (val === undefined) return '';
    if (typeof val !== 'string') throw new HttpError(400, `${label}: persona.${k} must be a string`);
    return val.trim();
  };
  if (o.simulatedDisclaimer !== undefined && typeof o.simulatedDisclaimer !== 'boolean') {
    throw new HttpError(400, `${label}: persona.simulatedDisclaimer must be boolean`);
  }
  const card: PersonaCard = {
    mentalModel: field('mentalModel'),
    heuristics: field('heuristics'),
    redLines: field('redLines'),
    tone: field('tone'),
    blindSpots: field('blindSpots'),
    ...(o.simulatedDisclaimer ? { simulatedDisclaimer: true } : {}),
  };
  if (personaTextLength(card) > MAX_PERSONA_TOTAL_LEN) {
    throw new HttpError(400, `${label}: persona total length must be ≤ ${MAX_PERSONA_TOTAL_LEN} chars`);
  }
  return card;
}

function parseOptionalModel(v: unknown, label: string): SeatModelChoice | undefined {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, `${label}: model must be an object`);
  const c = v as Record<string, any>;
  const choice: SeatModelChoice = { primaryModel: c.primaryModel, fallbackModel: c.fallbackModel, effort: c.effort };
  const errors = validateSeatModelBinding(choice);
  if (errors.length) throw new HttpError(400, `${label}.model: ${errors.join('; ')}`);
  return choice;
}

/** 构造会话席位表：9 核心席位强制锁定（仅允许可选 focus / model / 已通过盲测的 personaId，禁止删减或换人设），列席顾问 0..3 位。 */
function parseSessionSeats(
  b: Record<string, any>,
  locale: Locale,
  edition: Edition,
  store: Store,
): { seats: SeatSpec[]; guestModels: Partial<Record<SeatId, SeatModelChoice>> } {
  const coreById = new Map<CoreSeat, SeatSpec>(
    defaultCoreSeats(locale, edition).map((s) => [s.id as CoreSeat, s]),
  );
  const guestModels: Partial<Record<SeatId, SeatModelChoice>> = {};
  const rawGuests: any[] = [];

  const assertCorePersonaEligible = (personaIdRaw: unknown, label: string): string => {
    if (typeof personaIdRaw !== 'string' || !personaIdRaw.trim()) {
      throw new HttpError(400, `${label}: personaId must be a non-empty string`);
    }
    const personaId = personaIdRaw.trim();
    const persona = store.getPersona(personaId);
    if (!persona) {
      throw new HttpError(404, `${label}: persona ${personaId} not found`);
    }
    if (!persona.verified || !persona.coreSeatEligible || persona.seatTier !== 'core_eligible') {
      throw new HttpError(
        400,
        `${label}: 蒸馏分身「${persona.name}」未通过基线扣减盲测校验（还不能证明像本人），仅限列席（guest），禁止选为或晋升为核心席位`,
      );
    }
    return personaId;
  };

  if (b.coreFocus !== undefined) {
    if (!b.coreFocus || typeof b.coreFocus !== 'object' || Array.isArray(b.coreFocus)) {
      throw new HttpError(400, 'coreFocus must be an object');
    }
    for (const [k, v] of Object.entries(b.coreFocus as Record<string, unknown>)) {
      if (!isCoreSeat(k)) throw new HttpError(400, `coreFocus: unknown core seat ${k}`);
      if (typeof v !== 'string') throw new HttpError(400, `coreFocus.${k} must be a string`);
      const trimmed = v.trim();
      if (trimmed.length > MAX_SEAT_FOCUS_LEN) throw new HttpError(400, `coreFocus.${k} must be ≤ ${MAX_SEAT_FOCUS_LEN} chars`);
      if (trimmed) coreById.get(k)!.focus = trimmed;
    }
  }

  if (b.corePersonas !== undefined) {
    if (!b.corePersonas || typeof b.corePersonas !== 'object' || Array.isArray(b.corePersonas)) {
      throw new HttpError(400, 'corePersonas must be an object');
    }
    for (const [k, v] of Object.entries(b.corePersonas as Record<string, unknown>)) {
      if (!isCoreSeat(k)) throw new HttpError(400, `corePersonas: unknown core seat ${k}`);
      coreById.get(k)!.personaId = assertCorePersonaEligible(v, `corePersonas.${k}`);
    }
  }

  if (b.seats !== undefined) {
    if (!Array.isArray(b.seats)) throw new HttpError(400, 'seats must be an array');
    const seenCore = new Set<CoreSeat>();
    for (const item of b.seats) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, 'each seat must be an object');
      const id = item.id;
      if (typeof id === 'string' && isCoreSeat(id)) {
        if (item.persona !== undefined) {
          const embeddedId = typeof item.persona?.personaId === 'string' ? item.persona.personaId.trim() : '';
          if (embeddedId) assertCorePersonaEligible(embeddedId, `seats.${id}`);
          throw new HttpError(400, `core seat ${id} cannot override persona`);
        }
        if (item.veto !== undefined) throw new HttpError(400, `core seat ${id} cannot override veto duty`);
        if (item.personaId !== undefined) {
          coreById.get(id)!.personaId = assertCorePersonaEligible(item.personaId, `seats.${id}`);
        }
        seenCore.add(id);
        if (item.focus !== undefined) {
          if (typeof item.focus !== 'string') throw new HttpError(400, `seats.${id}.focus must be a string`);
          const trimmed = item.focus.trim();
          if (trimmed.length > MAX_SEAT_FOCUS_LEN) throw new HttpError(400, `seats.${id}.focus must be ≤ ${MAX_SEAT_FOCUS_LEN} chars`);
          if (trimmed) coreById.get(id)!.focus = trimmed;
        }
        const model = parseOptionalModel(item.model, `seats.${id}`);
        if (model) {
          coreById.get(id)!.model = model;
          guestModels[id] = model;
        }
      } else {
        rawGuests.push(item);
      }
    }
    if (seenCore.size !== CORE_SEATS.length) {
      throw new HttpError(400, 'cannot remove core seats: all 9 core seats are required');
    }
  }

  if (b.guests !== undefined) {
    if (!Array.isArray(b.guests)) throw new HttpError(400, 'guests must be an array');
    rawGuests.push(...b.guests);
  }

  if (rawGuests.length > MAX_GUEST_SEATS) {
    throw new HttpError(400, `at most ${MAX_GUEST_SEATS} guest advisors allowed`);
  }

  const usedIds = new Set<string>(CORE_SEATS);
  const guests: SeatSpec[] = rawGuests.map((g, idx) => {
    if (!g || typeof g !== 'object' || Array.isArray(g)) throw new HttpError(400, `guests[${idx}] must be an object`);
    const wantsCore = g.role === 'core' || g.seatTier === 'core' || g.promoteToCore === true || g.asCore === true;
    if (wantsCore) {
      const refId = typeof g.personaId === 'string'
        ? g.personaId
        : typeof g.persona?.personaId === 'string'
          ? g.persona.personaId
          : undefined;
      if (refId !== undefined) {
        assertCorePersonaEligible(refId, `guests[${idx}]`);
      }
      throw new HttpError(400, `guests[${idx}]: 列席条目不能直接晋升为核心席位，请通过核心席位配置指定已达标分身`);
    }
    if (g.id !== undefined && typeof g.id === 'string' && isCoreSeat(g.id)) {
      throw new HttpError(400, `core seat ${g.id} cannot be passed as guest`);
    }
    const name = text(g.name, `guests[${idx}].name`, 60);
    const id = makeGuestSlug(typeof g.slug === 'string' ? g.slug : typeof g.id === 'string' ? g.id : name, usedIds, idx + 1);
    if (!isGuestSeat(id)) throw new HttpError(400, `guests[${idx}] invalid guest id`);
    let focus: string | undefined;
    if (g.focus !== undefined) {
      if (typeof g.focus !== 'string') throw new HttpError(400, `guests[${idx}].focus must be a string`);
      const trimmed = g.focus.trim();
      if (trimmed.length > MAX_SEAT_FOCUS_LEN) throw new HttpError(400, `guests[${idx}].focus must be ≤ ${MAX_SEAT_FOCUS_LEN} chars`);
      if (trimmed) focus = trimmed;
    }
    const persona = g.persona !== undefined ? parsePersonaCard(g.persona, `guests[${idx}]`) : undefined;
    const personaId = typeof g.personaId === 'string' && g.personaId.trim()
      ? g.personaId.trim()
      : typeof g.persona?.personaId === 'string' && g.persona.personaId.trim()
        ? g.persona.personaId.trim()
        : undefined;
    const model = parseOptionalModel(g.model, `guests[${idx}]`);
    if (model) guestModels[id] = model;
    return {
      id,
      name,
      ...(focus ? { focus } : {}),
      ...(persona ? { persona } : {}),
      ...(personaId ? { personaId } : {}),
      ...(model ? { model } : {}),
    };
  });

  return { seats: [...CORE_SEATS.map((id) => coreById.get(id)!), ...guests], guestModels };
}

/** 席位面板的自选模型：键必须是席位（核心或本会话列席），值必须过白名单；只拷贝已知字段。 */
function parseSeatModels(v: unknown, seats: readonly SeatSpec[] = []): Partial<Record<SeatId, SeatModelChoice>> {
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'seatModels must be an object');
  const allowed = new Set<string>([...SEATS, ...seats.map((s) => s.id)]);
  const out: Partial<Record<SeatId, SeatModelChoice>> = {};
  for (const [seat, c] of Object.entries(v as Record<string, any>)) {
    if (!allowed.has(seat)) throw new HttpError(400, `seatModels: unknown seat ${seat}`);
    const choice = { primaryModel: c?.primaryModel, fallbackModel: c?.fallbackModel, effort: c?.effort };
    const errors = validateSeatModelBinding(choice);
    if (errors.length) throw new HttpError(400, `seatModels.${seat}: ${errors.join('; ')}`);
    out[seat as SeatId] = choice;
  }
  return out;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function text(v: unknown, name: string, max = MAX_TEXT): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `${name} must be a non-empty string ≤ ${max} chars`);
  return v.trim();
}

async function body(req: IncomingMessage): Promise<any> {
  return bodyWithLimit(req, 64 * 1024);
}

async function bodyWithLimit(req: IncomingMessage, maxBytes: number): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > maxBytes) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new HttpError(400, 'body must be a JSON object'); }
}

async function rawBodyWithLimit(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > maxBytes) throw new HttpError(413, 'file too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string, staticDir: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'bad path'); }
  if (decoded.includes('\0')) throw new HttpError(400, 'bad path');
  const root = resolve(staticDir);
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  let file = resolve(root, rel);
  if (file !== root && !file.startsWith(root + sep)) throw new HttpError(403, 'forbidden');
  let st = statSync(file, { throwIfNoEntry: false });
  if (st?.isDirectory()) {
    file = join(file, 'index.html');
    st = statSync(file, { throwIfNoEntry: false });
  }
  if (!st?.isFile()) {
    if (!extname(rel)) {
      const indexFile = join(root, 'index.html');
      const idx = statSync(indexFile, { throwIfNoEntry: false });
      if (idx?.isFile()) { file = indexFile; st = idx; }
    }
  }
  if (!st?.isFile()) throw new HttpError(404, 'not found');
  const buf = readFileSync(file);
  const ext = extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'content-length': String(buf.length),
    'cache-control': ext === '.html' ? 'no-cache' : rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...(ext === '.html' ? { 'permissions-policy': 'unload=(self)' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

export function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin'
    ? ['open', [url]]
    : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

const SERVER_TOKEN_RE = /^[0-9a-f]{64}$/i;

/** 热重启保活令牌：优先环境变量 ARKHE_TOKEN，其次复用已有合法 64 位 hex 文件，否则生成并落盘（0o600）。 */
export function resolveOrCreateServerToken(
  tokenPath = '.arkhe/token',
  envToken: string | undefined = process.env.ARKHE_TOKEN,
): string {
  const fromEnv = envToken?.trim();
  if (fromEnv) {
    mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
    writeFileSync(tokenPath, fromEnv, { mode: 0o600 });
    return fromEnv;
  }
  if (existsSync(tokenPath)) {
    try {
      const existing = readFileSync(tokenPath, 'utf8').trim();
      if (SERVER_TOKEN_RE.test(existing)) {
        return existing;
      }
    } catch {
      /* 无法读取则重新生成 */
    }
  }
  const fresh = randomBytes(32).toString('hex');
  mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
  writeFileSync(tokenPath, fresh, { mode: 0o600 });
  return fresh;
}

/** 入口：`ARKHE_CASSETTE=fixtures/golden/golden-01-go.json` 用录制回放，否则走真实 claude-cli + DSH。 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.ARKHE_PORT ?? process.env.PORT ?? 8787);
  const lanEnabled = process.env.ARKHE_LAN === '1';
  const dataDir = process.env.ARKHE_DATA_DIR?.trim() || '.arkhe';
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const tokenFile = join(dataDir, 'token');
  const envRemoteSecret = process.env.ARKHE_ACCESS_SECRET?.trim();
  const token = resolveOrCreateServerToken(tokenFile, envRemoteSecret || process.env.ARKHE_TOKEN);
  const rawBindHost = process.env.ARKHE_BIND_HOST?.trim();
  // 远程模式（ARKHE_BIND_HOST=0.0.0.0）：强制有 ≥16 位强密钥（优先 ARKHE_ACCESS_SECRET，否则自动生成强 64 位口令），绝不无鉴权暴露公网
  const bindHost = resolveSafeBindHost(
    rawBindHost,
    lanEnabled,
    rawBindHost === '0.0.0.0' ? { remoteAccessSecret: envRemoteSecret || token } : undefined,
  );
  const publicOrigin = normalizePublicOrigin(process.env.ARKHE_PUBLIC_ORIGIN);
  const channels = new Map<ChannelId, SeatChannel>();
  if (process.env.ARKHE_CASSETTE) {
    const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
    const cassettePath = existsSync(process.env.ARKHE_CASSETTE) ? process.env.ARKHE_CASSETTE : resolve(repoRoot, process.env.ARKHE_CASSETTE);
    const fx: CaseFixture = JSON.parse(readFileSync(cassettePath, 'utf8'));
    channels.set('claude-cli', new CassetteChannel(fx));
  } else {
    channels.set('claude-cli', new ClaudeCliChannel());
    channels.set('dsh', new DshChannel());
    channels.set('orcad', new OrcadChannel({ id: 'orcad', defaultAgent: 'antigravity', defaultModel: 'gemini-4-neon' }));
    channels.set('gemini-web', new OrcadChannel({ id: 'gemini-web', defaultAgent: 'gemini', defaultModel: 'gemini-4-carbon' }));
    channels.set('minimax-api', new OrcadChannel({ id: 'minimax-api', defaultAgent: 'minimax-code', defaultModel: 'minimax/MiniMax-M4' }));
    channels.set('ollama', new OllamaChannel());
    channels.set('codex-cli', new CodexCliChannel());
  }
  const defaultStatic = fileURLToPath(new URL('../../workbench/dist', import.meta.url));
  const staticDir = process.env.ARKHE_STATIC_DIR ?? (existsSync(defaultStatic) ? defaultStatic : undefined);
  const orcadClient = process.env.ARKHE_CASSETTE
    ? undefined
    : new OrcadRuntimeClient({ autoStartServe: process.env.ARKHE_ORCAD_AUTOSTART === '1' });
  if (orcadClient && process.env.ARKHE_ORCAD_AUTOSTART === '1') {
    void orcadClient.ensureServeRunning();
  }
  const app = createApp({
    store: new Store(join(dataDir, 'arkhe.db')), router: new Router(channels, DEFAULT_BINDINGS), token,
    audienceDir: join(dataDir, 'audience'),
    rsiDataDir: join(dataDir, 'rsi'),
    allowLan: lanEnabled || bindHost !== '127.0.0.1',
    ...(bindHost !== '127.0.0.1' && bindHost !== '0.0.0.0' ? { lanIp: bindHost } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
    ...(orcadClient ? { orcadClient } : {}),
    ...(staticDir ? { staticDir } : {}),
    ...(process.env.ARKHE_ORIGINS ? { origins: process.env.ARKHE_ORIGINS.split(',') } : {}),
  });
  app.listen(port, bindHost, () => {
    const displayBase = publicOrigin ?? `http://${bindHost === '0.0.0.0' ? detectLanIpv4() : bindHost}:${port}`;
    const url = `${displayBase}/#t=${token}`;
    console.log(`arkhe server listening on ${bindHost}:${port}  url=${url}  token → ${tokenFile}`);
    if (process.env.ARKHE_NO_OPEN !== '1' && bindHost !== '0.0.0.0') openBrowser(url);
  });
}
