// 本地推演服务：HTTP + SSE，只绑 127.0.0.1。编排是纯函数 step()，这里只做 I/O：持久化、调通道、推流。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import {
  BUSINESS_TEMPLATES,
  buildCanvasDiagnosis,
  buildDecisionMap,
  buildDynamicSeatsForInquiry,
  buildFallbackGuideTurn,
  buildGuideDecisionMap,
  buildGuidePrompt,
  buildSeatsForBusinessTemplate,
  buildSeatsFromGuideTurn,
  classifyInquiryTopic,
  deriveAudienceDraft,
  detectBusinessTemplate,
  evaluateHoldoutBaseline,
  evaluateProblemCharter,
  extractJson,
  filterCoachNotesForViewer,
  generatePrivateCoachNote,
  groundInformationGaps,
  isSkipOrIrrelevant,
  isStartNowCommand,
  isValidDedicatedOwner,
  matchKnowledgeForInquiry,
  parseGuideReply,
  redact,
  REPEATED_SETBACK_WINDOW_MS,
  resolveRsiRuntimeConfig,
  restore,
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
  type ReferenceCaseSummary,
  type RsiCandidatePatch,
  type RsiHoldoutBaselineSummary,
  type RsiPatchCategory,
  type RsiRuntimeConfig,
  type RsiSessionSnapshotInput,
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
  type AudienceDraft,
  type AudienceMode,
  type AudiencePanelSummary,
  type AudienceSegment,
  type BusinessTemplateId,
  type ChannelBinding,
  type ChannelId,
  type ChatRoomReplyRecord,
  type CoreSeat,
  type DecisionMap,
  type Edition,
  type EvidenceRef,
  type FermiStep,
  type ForkPremise,
  type GuestId,
  type GuideTurn,
  type HumanOpinion,
  type Locale,
  type MidRunNote,
  type OrcadSessionLink,
  type PersonaCard,
  type PersonaSample,
  type Prediction,
  type PrivacyMode,
  type PurchaseIntent,
  type RuntimeInfo,
  type SeatCallRequest,
  type SeatChannel,
  type SeatId,
  type SeatRebuttalRecord,
  type SeatRole,
  type SeatSpec,
  type ServerEvent,
  type SessionMode,
  type SessionSource,
  type Stance,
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
import { Store, type ExtendedServerEvent, type SessionRow } from './store.js';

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
}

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
  const subs = new Map<string, Set<{ viewerId: string; write: (id: number | null, ev: ExtendedServerEvent) => void }>>();
  const inFlightGuides = new Set<string>();
  const inFlightMentions = new Set<string>();
  const inFlightOrcadSyncs = new Set<string>();
  const inFlightCoach = new Set<string>();
  let privacyMode: PrivacyMode = router.isOfflineConfidentialMode() ? 'offline_confidential' : 'masked';
  const abort = new AbortController();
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
      // M3.2 私密心智教练红线：服务端按发起人身份过滤，绝不向其他参会人推送
      if (ev.type === 'coach.note' && sub.viewerId !== ev.note.initiatorId) continue;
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

  async function maybeDeliverCoachNote(sid: string, opts: { round?: number; extraUserText?: string } = {}) {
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
      const note = await generatePrivateCoachNote(
        {
          sessionId: sid,
          initiatorId: r.initiatorId,
          idea: r.idea,
          verdict,
          opposeCount,
          userTexts,
          recentSetbackCount7d,
          localHour: o.localHour ? o.localHour() : new Date(now()).getHours(),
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
    store.saveOrch(r.id, initOrchestration({
      sessionId: r.id,
      edition: r.edition,
      locale: r.locale,
      idea: r.idea,
      stopLossCny: r.stopLossCny,
      owner,
      grillAnswers: [...r.answers, ...guideContext],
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
    };
    const turnNum = r.guide.length + 1;
    const rt = computeRuntimeInfo();
    const targetCh = rt.liveChannels.find((c) => c.state !== 'open');
    const prevSkipStreak = r.guide.at(-1)?.skipStreak ?? 0;
    const nextSkipStreak = userInput && isSkipOrIrrelevant(userInput) ? prevSkipStreak + 1 : 0;
    const hardStop = Boolean(
      (userInput && isStartNowCommand(userInput))
      || nextSkipStreak >= 2
      || turnNum >= 4,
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
      });
    }

    const bridgedTurn = bridgeGuideTurn(turn);
    const fresh = store.get(sessionId);
    if (!fresh || fresh.orch) {
      return { turn: bridgedTurn, autoStarted: false };
    }
    const nextGuide = [...fresh.guide, bridgedTurn];
    store.saveGuide(fresh.id, nextGuide, now());
    if (fresh.mode === 'open_inquiry' && !fresh.customSeats && (bridgedTurn.selectedSeats.length > 0 || (bridgedTurn.suggestedGuests?.length ?? 0) > 0)) {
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

  function buildSnapshot(r: SessionRow, viewerId?: string | null) {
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
    const resolvedViewer = viewerId === undefined ? r.initiatorId : viewerId;
    const coachNotes = filterCoachNotesForViewer(store.listCoachNotes(r.id), r.initiatorId, resolvedViewer);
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
      ...(coachNotes !== undefined ? { coachNotes } : {}),
      ...(bridgedGrounding ? { groundingBrief: bridgedGrounding } : {}),
      ...(decisionMap ? { decisionMap } : {}),
      capabilities: {
        challenge: true,
        humanOpinions: true,
        distillPersona: true,
        grounding: true,
        rsi: true,
        coach: true,
        localRadar: true,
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

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const m = (re: RegExp) => re.exec(url.pathname);
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };
    let g: RegExpExecArray | null;

    const resolveViewerId = (fallback: string): string => {
      const header = req.headers['x-arkhe-viewer-id'];
      if (typeof header === 'string' && header.trim()) return header.trim().slice(0, 80);
      const param = url.searchParams.get('viewer');
      if (param && param.trim()) return param.trim().slice(0, 80);
      return fallback;
    };

    if (req.method === 'GET' && url.pathname === '/api/sessions') return json(200, store.list());
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)$/))) {
      const r = session(g[1]);
      return json(200, buildSnapshot(r, resolveViewerId(r.initiatorId)));
    }
    if (req.method === 'POST' && url.pathname === '/api/sessions') {
      const b = await body(req);
      if (!EDITIONS.includes(b.edition) || !LOCALES.includes(b.locale)) throw new HttpError(400, 'edition / locale invalid');
      const source: SessionSource = b.source === undefined ? 'web' : b.source;
      if (!SOURCES.includes(source)) throw new HttpError(400, 'source invalid');
      const mode: SessionMode = b.mode === undefined ? 'business_pitch' : b.mode;
      if (!SESSION_MODES.includes(mode)) throw new HttpError(400, 'mode must be open_inquiry | business_pitch');
      const idea = text(b.idea, 'idea');
      const initiatorId = typeof b.initiatorId === 'string' && b.initiatorId.trim()
        ? b.initiatorId.trim().slice(0, 80)
        : resolveViewerId('initiator-local');
      const detectedTemplate = detectBusinessTemplate(idea);
      const requestedTemplateId = typeof b.businessTemplateId === 'string' && BUSINESS_TEMPLATES.some((t) => t.id === b.businessTemplateId)
        ? (b.businessTemplateId as BusinessTemplateId)
        : detectedTemplate.id;
      const hasCustomSeats = b.seats !== undefined || b.guests !== undefined || b.coreFocus !== undefined || b.corePersonas !== undefined;
      const { seats: parsedSeats, guestModels } = hasCustomSeats || mode === 'business_pitch'
        ? parseSessionSeats(b, b.locale, b.edition, store)
        : { seats: buildDynamicSeatsForInquiry(idea, b.locale, b.edition), guestModels: {} };
      const seatModels = { ...parseSeatModels(b.seatModels, parsedSeats), ...guestModels };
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
        customSeats: hasCustomSeats,
        initiatorId,
        businessTemplateId: requestedTemplateId,
      }, now());
      if (mode === 'open_inquiry') {
        if (b.asyncGuide === true) {
          const row0 = store.get(id)!;
          const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(row0));
          const { matchedFrameworks, referenceCases } = computeSessionKnowledge(row0);
          void generateGuideTurn(id, undefined);
          return json(201, { id, state: 'grilling', source, seats: parsedSeats, mode, guide: [], groundingBrief, matchedFrameworks, referenceCases, runtimeInfo: computeRuntimeInfo() });
        }
        await generateGuideTurn(id, undefined);
        const freshAfterGuide = store.get(id)!;
        const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(freshAfterGuide));
        const fresh = store.get(id)!;
        const { matchedFrameworks, referenceCases } = computeSessionKnowledge(fresh);
        return json(201, { id, state: 'grilling', source, seats: fresh.seats, mode, guide: fresh.guide.map(bridgeGuideTurn), groundingBrief, matchedFrameworks, referenceCases, runtimeInfo: computeRuntimeInfo() });
      }
      return json(201, { id, state: 'grilling', source, seats: parsedSeats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/guide$/))) {
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'guide closed: session already running');
      if (inFlightGuides.has(r.id)) throw new HttpError(409, 'guide turn already in progress');
      const message = text(b.message, 'message');
      inFlightGuides.add(r.id);
      try {
        const { turn, autoStarted } = await generateGuideTurn(r.id, message);
        const freshAfterGuide = store.get(r.id)!;
        const groundingBrief = bridgeGroundingBrief(await computeAndSaveLocalGrounding(freshAfterGuide));
        const fresh = store.get(r.id)!;
        const viewerId = resolveViewerId(fresh.initiatorId);
        void maybeDeliverCoachNote(r.id, { round: Math.max(1, fresh.guide.length), extraUserText: message });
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
        });
      } finally {
        inFlightGuides.delete(r.id);
      }
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/ground$/))) {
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
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch?.state === 'issued') {
        throw new HttpError(409, 'session issued: please use /fork to test a new premise');
      }
      const rawText = text(b.text, 'text', 300);
      const author = typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : '我';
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
      void maybeDeliverCoachNote(r.id, { extraUserText: rawText });
      return json(201, { note, humanNotes });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/fork$/))) {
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
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'seats locked: session already running');
      const { seats, guestModels } = parseSessionSeats(b, r.locale, r.edition, store);
      const nextSeatModels = { ...r.seatModels, ...parseSeatModels(b.seatModels, seats), ...guestModels };
      store.saveSeats(r.id, seats, nextSeatModels, now(), true);
      return json(200, { seats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/audience$/))) {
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
      const b = await body(req);
      const r = session(g[1]);
      const skipGrill = r.mode === 'open_inquiry' || Boolean(b.skipGrill);
      const blocked = startSessionRun(r, skipGrill);
      if (blocked) return json(409, blocked);
      return json(202, { id: r.id });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/resume$/))) {
      const r = session(g[1]);
      if (r.orch?.state !== 'suspended') throw new HttpError(409, `not suspended: ${r.orch?.state ?? 'grilling'}`);
      drive(r.id, { type: 'resume', now: now() });
      return json(202, { id: r.id });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/events$/))) {
      const r = session(g[1]);
      const sid = r.id;
      const viewerId = resolveViewerId(r.initiatorId);
      const last = Number(req.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? 0) || 0;
      const filterEvent = (ev: ExtendedServerEvent): boolean =>
        ev.type !== 'coach.note' || viewerId === ev.note.initiatorId;
      if (url.searchParams.get('format') === 'json') {
        const list = store.eventsAfter(sid, last)
          .map(e => ({ id: e.id, ev: JSON.parse(e.data) as ExtendedServerEvent }))
          .filter((item) => filterEvent(item.ev));
        return json(200, list);
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
      // 回放与订阅在同一同步段内完成，中间不会漏事件；私密锦囊严格按发起人身份过滤
      for (const e of store.eventsAfter(sid, last)) {
        try {
          const parsed = JSON.parse(e.data) as ExtendedServerEvent;
          if (!filterEvent(parsed)) continue;
        } catch {}
        res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
      }
      const sub = {
        viewerId,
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
      const r = session(g[1]);
      if (!r.orch?.audit) throw new HttpError(409, `no audit yet: ${r.orch?.state ?? 'grilling'}`);
      const rebuttals = store.getRebuttals(r.id);
      if (rebuttals.length === 0) return json(200, r.orch.audit);
      const rebuttalBlocks = rebuttals.filter((x) => x.blockedSycophancy).length;
      return json(200, { ...r.orch.audit, rebuttalBlocks, rebuttals });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/challenge$/))) {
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
      return json(200, store.listPersonas().map(sanitizePersonaForHttp));
    }
    if (req.method === 'GET' && (g = m(/^\/api\/personas\/([\w-]+)$/))) {
      const existing = store.getPersona(g[1]);
      if (!existing) throw new HttpError(404, 'persona not found');
      return json(200, sanitizePersonaForHttp(existing));
    }
    if (req.method === 'POST' && url.pathname === '/api/personas/distill') {
      const b = await body(req);
      const name = text(b.name, 'name', 60);
      const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, MAX_TEXT) : '';
      const quotes = Array.isArray(b.quotes) ? b.quotes.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).map((x: string) => x.trim().slice(0, 300)).slice(0, 10) : [];
      const preferences = Array.isArray(b.preferences) ? b.preferences.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).map((x: string) => x.trim().slice(0, 200)).slice(0, 10) : [];
      const consentConfirmed = Boolean(b.consentConfirmed);
      const t = now();
      const { persona, optionSwapMap } = distillPersonaFromMaterials({ id: randomUUID(), name, notes, quotes, preferences, consentConfirmed, now: t });
      store.savePersona(persona, optionSwapMap);
      return json(201, sanitizePersonaForHttp(persona));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/personas\/([\w-]+)\/verify$/))) {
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
      const updated = store.updatePersonaVerification(existing.id, updatedQuestions, verification, now())!;
      return json(200, sanitizePersonaForHttp(updated));
    }
    if (req.method === 'GET' && url.pathname === '/api/rsi/status') {
      return json(200, buildRsiStatusPayload());
    }
    if (req.method === 'POST' && url.pathname === '/api/rsi/iterate') {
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
      const forceRefresh = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
      const status = await orcadClient.getStatus(router.channelRuntimeInfo(), {
        isReplay: isOrcadReplay(),
        forceRefresh,
      });
      return json(200, status);
    }
    if (req.method === 'GET' && url.pathname === '/api/agents/radar') {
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
      return json(200, BUSINESS_TEMPLATES.map((t) => ({
        id: t.id,
        label: t.label,
        summary: t.summary,
        coreSeats: t.coreSeats,
        frontlineGuests: t.frontlineGuests.map((g) => ({ id: g.id, name: g.name, tagline: g.tagline, focus: g.focus })),
      })));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/template$/))) {
      const b = await body(req);
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'seats locked: session already running');
      const tplId = typeof b.templateId === 'string' ? b.templateId.trim() : '';
      if (!BUSINESS_TEMPLATES.some((t) => t.id === tplId)) {
        throw new HttpError(400, 'invalid templateId');
      }
      const nextSeats = buildSeatsForBusinessTemplate(
        tplId as BusinessTemplateId,
        r.locale,
        r.edition,
        { includeAllCore: r.mode === 'business_pitch' },
      );
      store.saveBusinessTemplate(r.id, tplId as BusinessTemplateId, nextSeats, now());
      return json(200, { businessTemplateId: tplId, seats: nextSeats });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/coach\/dismiss$/))) {
      const r = session(g[1]);
      const viewerId = resolveViewerId(r.initiatorId);
      if (viewerId !== r.initiatorId) {
        throw new HttpError(403, 'only session initiator can manage private coach notes');
      }
      const preference = store.dismissCoachNotesForSession(r.id, r.initiatorId, now());
      return json(200, { dismissed: true, preference });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/coach\/evaluate$/))) {
      const b = await body(req);
      const r = session(g[1]);
      const viewerId = resolveViewerId(r.initiatorId);
      if (viewerId !== r.initiatorId) {
        throw new HttpError(403, 'only session initiator can access private coach notes');
      }
      const extraUserText = typeof b.extraUserText === 'string' ? b.extraUserText.slice(0, MAX_TEXT) : undefined;
      const round = typeof b.round === 'number' && Number.isFinite(b.round) ? Math.max(1, Math.floor(b.round)) : undefined;
      const note = await maybeDeliverCoachNote(r.id, { extraUserText, round });
      return json(200, { delivered: Boolean(note), note });
    }
    if (req.method === 'GET' && url.pathname === '/api/coach/preference') {
      const viewerId = resolveViewerId('initiator-local');
      return json(200, store.getCoachPreference(viewerId));
    }
    if (req.method === 'PUT' && url.pathname === '/api/coach/preference') {
      const b = await body(req);
      if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'enabled must be a boolean');
      const viewerId = resolveViewerId('initiator-local');
      return json(200, store.setCoachPreference(b.enabled, viewerId, now()));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/mention$/))) {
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
      const author = typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 40) : '我';

      const resolved = resolveMentionTargets(message, b.targetSeats, r.seats, r.guide.at(-1));
      if (resolved.error) throw new HttpError(400, resolved.error);
      if (inFlightMentions.has(r.id)) {
        throw new HttpError(409, 'mention already in progress for this session');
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

        const seatTasks = resolved.targets.map(async (seatId) => {
          record(r.id, { type: 'seat.chat.start', seat: seatId, author });
          const prior = findLatestUtterance(r, seatId);
          const seatSpec = r.seats.find((s) => s.id === seatId);
          const choice = r.seatModels[seatId] ?? seatSpec?.model;
          const { system, prompt, unredact } = buildChatMentionCall({
            row: r,
            seatId,
            message,
            newEvidence,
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
            const seatId = resolved.targets[idx];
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
        return json(200, { userNote, replies, failedSeats });
      } finally {
        inFlightMentions.delete(r.id);
      }
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/orcad-sync$/))) {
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
    if (await (await import('./m34Routes.js')).handleM34Routes({ req, res, url, store, orcadClient, isReplay: isOrcadReplay(), readBody: () => body(req), now, json })) return;
    /* ==== /M3.4 routes ==== */
    throw new HttpError(404, 'not found');
  }

  const server = createServer(async (req, res) => {
    const port = (server.address() as AddressInfo).port;
    const origin = req.headers.origin;
    const selfOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
    try {
      // 防 DNS rebinding：Host 只认本机；防跨站：Origin 只认白名单（含本服务同源）。
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) throw new HttpError(403, 'bad host');
      if (origin !== undefined) {
        if (!origins.has(origin) && !selfOrigins.has(origin)) throw new HttpError(403, 'bad origin');
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, PUT', 'access-control-allow-headers': 'content-type, x-arkhe-token, x-arkhe-viewer-id, last-event-id', 'access-control-max-age': '600' });
        return res.end();
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
      if (!isApi && o.staticDir) {
        serveStatic(req, res, url.pathname, o.staticDir);
        return;
      }
      // EventSource 不能带自定义头，SSE 允许用 ?token=
      const given = req.headers['x-arkhe-token'] ?? (url.pathname.endsWith('/events') ? url.searchParams.get('token') : null);
      if (typeof given !== 'string' || !safeEqual(given, token)) throw new HttpError(401, 'bad token');
      await route(req, res, url);
    } catch (e: any) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status === 500 ? 'internal error' : e.message }));
    }
  });
  server.on('close', () => abort.abort());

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
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > 64 * 1024) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new HttpError(400, 'body must be a JSON object'); }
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
  const port = Number(process.env.ARKHE_PORT ?? 8787);
  mkdirSync('.arkhe', { recursive: true, mode: 0o700 });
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
  const token = resolveOrCreateServerToken('.arkhe/token');
  const defaultStatic = fileURLToPath(new URL('../../workbench/dist', import.meta.url));
  const staticDir = process.env.ARKHE_STATIC_DIR ?? (existsSync(defaultStatic) ? defaultStatic : undefined);
  const orcadClient = process.env.ARKHE_CASSETTE
    ? undefined
    : new OrcadRuntimeClient({ autoStartServe: process.env.ARKHE_ORCAD_AUTOSTART === '1' });
  if (orcadClient && process.env.ARKHE_ORCAD_AUTOSTART === '1') {
    void orcadClient.ensureServeRunning();
  }
  const app = createApp({
    store: new Store('.arkhe/arkhe.db'), router: new Router(channels, DEFAULT_BINDINGS), token,
    rsiDataDir: '.arkhe/rsi',
    ...(orcadClient ? { orcadClient } : {}),
    ...(staticDir ? { staticDir } : {}),
    ...(process.env.ARKHE_ORIGINS ? { origins: process.env.ARKHE_ORIGINS.split(',') } : {}),
  });
  app.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/#t=${token}`;
    console.log(`arkhe server ${url}  token → .arkhe/token`);
    if (process.env.ARKHE_NO_OPEN !== '1') openBrowser(url);
  });
}
