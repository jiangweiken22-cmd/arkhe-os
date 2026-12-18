/**
 * 本地推演服务的 HTTP / SSE 客户端。请求一律同源（/api/…），token 只从 sessionStorage 读。
 * 开发时由 vite 的 /api 代理转发到 127.0.0.1:8787；正式由服务端自己托管页面。
 */
import type {
  AudienceDraft,
  AudienceMode,
  AuditReport,
  BusinessTemplateId,
  CanvasDiagnosis,
  ChannelHealth,
  CoachNote,
  CoachPreference,
  CoreSeat,
  CurrencyCode,
  DecisionMap as SharedDecisionMap,
  Edition,
  ForkPremise,
  GuideTurn,
  HumanOpinion as SharedHumanOpinion,
  Locale,
  LocalAgentRadarReport,
  MidRunNote,
  PersonaCard,
  PersonaSample,
  PrivacyMode,
  RoomChatMessage,
  RuntimeInfo,
  SeatId,
  SeatRebuttalRecord,
  SeatSpec,
  ServerEvent,
  SessionLedgerState,
  SessionMode,
  SessionState,
  ShareBriefCreated,
  ShareBriefView,
  StoredPersona,
  Verdict,
  WorkspaceAuthResponse,
} from '@arkhe/shared-contracts';
import { getActiveLocale, getClientHour, getClientPrefHeaders, type ExtendedBusinessTemplateId } from './i18n';
import type {
  ChatRoomReplyRecord,
  DecisionDimensionId,
  ExtendedSessionSnapshot,
  GroundingBrief,
  MatchedFramework,
  OrcadRuntimeStatus,
  OrcadSessionLink,
  ReferenceCase,
  RsiStatusResponse,
} from './m18Types';
import type { SeatModelChoice } from './seatModels';

/** index.html 的入口脚本把 #t=<token> 存进这个键。 */
export const TOKEN_KEY = 'arkhe.server.token';

export interface SessionSummary {
  id: string;
  idea: string;
  state: SessionState;
  /** 毫秒；服务端按它倒序返回，前端不重排 */
  updatedAt: number;
  verdict: Verdict | null;
  mode?: SessionMode;
  parentId?: string;
  premise?: ForkPremise;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function token(): string {
  const t = sessionStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem('arkhe.participant.token');
  if (!t) {
    throw new ApiError(
      401,
      getActiveLocale() === 'en-US'
        ? 'Workspace access code required to continue.'
        : '需要工作区访问口令或本机链接才能继续',
    );
  }
  return t;
}

export function hasStoredAuthToken(): boolean {
  try {
    return Boolean(sessionStorage.getItem(TOKEN_KEY) || sessionStorage.getItem('arkhe.participant.token'));
  } catch {
    return false;
  }
}

async function request<T>(path: string, body?: unknown, methodOverride?: 'GET' | 'POST' | 'PUT'): Promise<T> {
  const method = methodOverride ?? (body === undefined ? 'GET' : 'POST');
  const res = await fetch(path, {
    method,
    headers: {
      'x-arkhe-token': token(),
      ...getClientPrefHeaders(),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string' ? (data as { error: string }).error : `HTTP ${res.status}`;
    throw new ApiError(res.status, message, data);
  }
  return data as T;
}

/** 远程多工作区认证（POST /api/workspaces/auth）或直连主访问口令校验。 */
export async function authenticateWorkspace(
  passphrase: string,
  workspaceCode?: string,
): Promise<{ token: string; workspaceId?: string; workspaceCode?: string }> {
  const clean = passphrase.trim();
  const cleanCode = workspaceCode?.trim() ?? '';
  if (!clean) {
    throw new ApiError(400, getActiveLocale() === 'en-US' ? 'Please enter the workspace passphrase' : '请输入工作区口令');
  }

  if (cleanCode) {
    const authRes = await fetch('/api/workspaces/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...getClientPrefHeaders() },
      body: JSON.stringify({ workspaceCode: cleanCode, passcode: clean }),
    });
    const data = (await authRes.json().catch(() => null)) as (Partial<WorkspaceAuthResponse> & { error?: string }) | null;
    if (authRes.ok && data?.workspaceToken) {
      sessionStorage.setItem(TOKEN_KEY, data.workspaceToken);
      return {
        token: data.workspaceToken,
        workspaceId: data.workspaceId,
        workspaceCode: data.workspaceCode,
      };
    }
    throw new ApiError(
      authRes.status || 401,
      data?.error || (getActiveLocale() === 'en-US' ? 'Incorrect workspace code or passcode' : '工作区编号或口令不对，请重新输入'),
    );
  }

  // 未填工作区编号时：直接验证输入的访问令牌是否可通过 GET /api/sessions
  const probe = await fetch('/api/sessions', {
    method: 'GET',
    headers: { 'x-arkhe-token': clean, ...getClientPrefHeaders() },
  });
  if (probe.ok) {
    sessionStorage.setItem(TOKEN_KEY, clean);
    return { token: clean };
  }
  throw new ApiError(
    401,
    getActiveLocale() === 'en-US' ? 'Invalid access code or workspace passphrase' : '口令或访问凭证无效，请核对后重试',
  );
}

export async function createServerRedactedShare(
  sessionId: string,
  body: { hideAmounts: boolean; locale: Locale; currency: string; expiresInHours?: number },
): Promise<ShareBriefCreated | null> {
  try {
    return await request<ShareBriefCreated>(`${session(sessionId)}/share-brief`, {
      maskAmounts: body.hideAmounts,
      hideAmounts: body.hideAmounts,
      locale: body.locale,
      currency: body.currency,
      ...(body.expiresInHours !== undefined ? { expiresInHours: body.expiresInHours } : {}),
    });
  } catch {
    return null;
  }
}

export async function fetchServerRedactedShare(shareToken: string): Promise<ShareBriefView | null> {
  try {
    const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}`, {
      headers: { ...getClientPrefHeaders() },
    });
    if (!res.ok) return null;
    return (await res.json()) as ShareBriefView;
  } catch {
    return null;
  }
}

export async function getServerLedger(
  sessionId: string,
): Promise<{ ledgerState: SessionLedgerState; recommendedSafetyMarginPct: number | null } | null> {
  try {
    return await request<{ ledgerState: SessionLedgerState; recommendedSafetyMarginPct: number | null }>(
      `${session(sessionId)}/ledger`,
    );
  } catch {
    return null;
  }
}

export interface ServerLedgerUpdatePayload {
  currency?: CurrencyCode;
  fxRate?: number;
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
}

export async function saveServerLedger(
  sessionId: string,
  payload: ServerLedgerUpdatePayload,
): Promise<{ ledgerState: SessionLedgerState; recommendedSafetyMarginPct: number | null } | null> {
  try {
    return await request<{ ledgerState: SessionLedgerState; recommendedSafetyMarginPct: number | null }>(
      `${session(sessionId)}/ledger`,
      payload,
      'PUT',
    );
  } catch {
    /* 离线或只读旁听时静默保留本地状态 */
    return null;
  }
}

const session = (id: string) => `/api/sessions/${encodeURIComponent(id)}`;

/** 会话列表：服务端已按 updatedAt 倒序，不加包裹。 */
export function listSessions(): Promise<SessionSummary[]> {
  return request<SessionSummary[]>('/api/sessions');
}

/** 会话快照（thread-spec.md §1，M1.8 渐进兼容可选 decisionMap / humanOpinions）。 */
export function getSession(id: string): Promise<ExtendedSessionSnapshot> {
  return request<ExtendedSessionSnapshot>(session(id));
}

export function createSession(body: {
  edition: Edition;
  locale: Locale;
  idea: string;
  seatModels: Partial<Record<SeatId, SeatModelChoice>>;
  mode?: SessionMode;
  asyncGuide?: boolean;
  clientHour?: number;
}): Promise<{ id: string; state: SessionState; mode?: SessionMode; guide?: GuideTurn[]; runtimeInfo?: RuntimeInfo }> {
  return request('/api/sessions', { ...body, clientHour: body.clientHour ?? getClientHour() });
}

/** M1.9 开放式动态专家引导：提交回答、快捷选项或“直接开始” */
export function sendGuideMessage(
  id: string,
  body: { message: string; locale?: Locale; clientHour?: number },
): Promise<{
  turn: GuideTurn;
  guide: GuideTurn[];
  seats: SeatSpec[];
  autoStarted: boolean;
  canvas: CanvasDiagnosis;
  decisionMap?: SharedDecisionMap;
  runtimeInfo: RuntimeInfo;
}> {
  return request(session(id) + '/guide', {
    ...body,
    locale: body.locale ?? getActiveLocale(),
    clientHour: body.clientHour ?? getClientHour(),
  });
}

/** M1.9 推演中途插话：持久化并让下一轮席位正面回应 */
export function postMidRunNote(
  id: string,
  body: { text: string; author?: string },
): Promise<{ note: MidRunNote; humanNotes: MidRunNote[] }> {
  return request(session(id) + '/notes', body);
}

/** M1.9 反事实分叉重推：复制原会话上下文并绑定新假设，免重答问题 */
export function forkSession(
  id: string,
  body: { premise: ForkPremise; autoRun?: boolean },
): Promise<{ id: string; parentId: string; premise: ForkPremise; state: SessionState; started: boolean }> {
  return request(session(id) + '/fork', body);
}

/** M2.1 全网与经管案例补数：可选后端路由，未挂载时调用方优雅降级 */
export function groundSession(
  id: string,
  body: { query?: string; focus?: string } = {},
): Promise<{
  addedCount?: number;
  groundingBrief?: GroundingBrief;
  matchedFrameworks?: MatchedFramework[];
  referenceCases?: ReferenceCase[];
  snapshot?: ExtendedSessionSnapshot;
}> {
  return request(session(id) + '/ground', body);
}

/** M2.1 RSI 自迭代状态查询：可选后端路由，离线/404 时由前端实时计算 5 维质量体检 */
export function getRsiStatus(): Promise<RsiStatusResponse> {
  return request<RsiStatusResponse>('/api/rsi/status');
}

/** M2.1 触发一次 RSI 自迭代校验（留出集回归门禁与规则晋升） */
export function iterateRsi(
  body: { sessionId?: string } = {},
): Promise<RsiStatusResponse & { message?: string; promotedCount?: number }> {
  return request('/api/rsi/iterate', body);
}

export function getChannelsHealth(): Promise<ChannelHealth[]> {
  return request<ChannelHealth[]>('/api/channels/health');
}

/** M2.2 查询本机 orcad 运行时底座状态：单分支旧服务端 404 或离线时静默回退到本地推导状态，绝不抛未捕获错误 */
export async function getOrcadStatus(fallbackRuntime?: RuntimeInfo | null): Promise<OrcadRuntimeStatus> {
  const buildFallback = (): OrcadRuntimeStatus => {
    const isReplay = Boolean(fallbackRuntime?.isOfflineReplay);
    const liveChannels = fallbackRuntime?.liveChannels ?? [];
    return {
      reachable: false,
      state: isReplay ? 'replay' : 'offline',
      runtimeId: null,
      appVersion: null,
      agents: [
        { id: 'claude-opus', name: fallbackRuntime?.defaultModel || 'claude-opus-5-5', default: true },
      ],
      bots: [],
      mcpServers: [],
      arkheMcpRegistered: false,
      activeWorkersCount: 0,
      channels: liveChannels.map((ch) => ({
        id: ch.id,
        model: ch.model,
        state: ch.state,
        isReplay: ch.isReplay,
      })),
      checkedAt: Date.now(),
    };
  };
  try {
    return await request<OrcadRuntimeStatus>('/api/orcad/status');
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 502 || e.status === 503)) {
      return buildFallback();
    }
    if (e instanceof TypeError) {
      return buildFallback();
    }
    return buildFallback();
  }
}

/** M2.2/M3.3 群聊 @真人 / @顾问 实时点名发言（纯 @真人 时传 targetSeats: [] + targetHumanIds，绝不触发 AI 抢答） */
export function mentionSeats(
  id: string,
  body: {
    message: string;
    targetSeats?: SeatId[];
    targetHumanIds?: string[];
    newEvidence?: string;
    author?: string;
    locale?: Locale;
    clientHour?: number;
  },
): Promise<{
  userNote?: MidRunNote;
  roomMessage?: RoomChatMessage;
  mentionedHumans?: Array<{ id: string; displayName: string }>;
  replies: ChatRoomReplyRecord[];
  failedSeats?: Array<{ seat: string; error: string }>;
}> {
  return request(session(id) + '/mention', {
    ...body,
    locale: body.locale ?? getActiveLocale(),
    clientHour: body.clientHour ?? getClientHour(),
  });
}

/** M2.2 同步当前会话与待拍板门禁至本机 orcad 编排底座 */
export function syncOrcadSession(
  id: string,
  body: { action?: 'sync_gate' | 'resolve_gate' | 'dispatch_plan'; resolution?: string } = { action: 'sync_gate' },
): Promise<{ link: OrcadSessionLink }> {
  return request(session(id) + '/orcad-sync', body);
}

/** M3.2 扫描本机全部可用 AI 帮手与本机离线模型 */
export async function getLocalAgentRadar(refresh = false): Promise<LocalAgentRadarReport> {
  try {
    return await request<LocalAgentRadarReport>(`/api/agents/radar${refresh ? '?refresh=1' : ''}`);
  } catch {
    return {
      scannedAt: Date.now(),
      privacyMode: 'masked',
      offlineConfidentialMode: false,
      activeOfflineModel: null,
      agents: [],
      countsBySource: {
        orca_bot: 0,
        claude_agent: 0,
        codex_cli: 0,
        dsh_gateway: 0,
        doubao_minimax: 0,
        ollama_local: 0,
      },
      ollamaReachable: false,
      ollamaModels: [],
      recommendedSeatBindings: {},
    };
  }
}

/** M3.2 切换隐私保护模式：自动隐去真名真账 ⇄ 纯本机模式（断网） */
export function setPrivacyMode(
  mode: PrivacyMode,
  ollamaModel?: string,
): Promise<{ privacyMode: PrivacyMode; offlineConfidentialMode: boolean; activeOfflineModel: string | null }> {
  return request('/api/privacy/mode', { mode, ...(ollamaModel ? { ollamaModel } : {}) });
}

/** M3.2/M3.5 切换 7 套白话生意顾问班子 */
export function applyBusinessTemplate(
  id: string,
  templateId: BusinessTemplateId | ExtendedBusinessTemplateId,
): Promise<{ businessTemplateId: BusinessTemplateId | ExtendedBusinessTemplateId; seats: SeatSpec[] }> {
  return request(session(id) + '/template', { templateId, locale: getActiveLocale() });
}

/** M3.2 关闭本会话私密定心锦囊 */
export function dismissCoachNote(id: string): Promise<{ dismissed: boolean; preference: CoachPreference }> {
  return request(session(id) + '/coach/dismiss', {});
}

/** M3.2 读取/切换「遇到坏消息时给我一句私下的话」设置 */
export async function getCoachPreference(): Promise<CoachPreference> {
  try {
    return await request<CoachPreference>('/api/coach/preference');
  } catch {
    return { enabled: true, dismissCount: 0 };
  }
}

export function updateCoachPreference(enabled: boolean): Promise<CoachPreference> {
  return request<CoachPreference>('/api/coach/preference', { enabled }, 'PUT');
}

export type { CoachNote, CoachPreference, LocalAgentRadarReport, PrivacyMode };

/** 提交一个回答，或同步止损线 / 责任人。返回后调用方重新取快照，不在前端拼回答。 */
export function grill(id: string, body: { answer?: string; stopLossCny?: number; owner?: string }): Promise<void> {
  return request(session(id) + '/grill', body);
}

export interface AudienceCalibrationEntry {
  at: number;
  kBefore: number;
  kAfter: number;
  kObs: number;
  n: number;
  predictionId?: string;
}

export interface AudienceCalibration {
  scope: string;
  k: number;
  n: number;
  updatedAt: number;
  history?: AudienceCalibrationEntry[];
}

export function saveSessionSeats(
  id: string,
  body: {
    coreFocus?: Partial<Record<CoreSeat, string>>;
    guests?: Array<{ name: string; slug?: string; focus?: string; persona?: PersonaCard }>;
  },
): Promise<{ seats: SeatSpec[] }> {
  return request<{ seats: SeatSpec[] }>(session(id) + '/seats', body);
}

export function updateAudience(
  id: string,
  body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  },
): Promise<AudienceDraft> {
  return request<AudienceDraft>(session(id) + '/audience', body);
}

export function getAudienceCalibration(scope = 'global'): Promise<AudienceCalibration> {
  return request<AudienceCalibration>(`/api/audience/calibration?scope=${encodeURIComponent(scope)}`);
}

export function updateAudienceCalibration(body: {
  kObs?: number;
  observedRate?: number;
  predictedUpper?: number;
  n: number;
  scope?: string;
}): Promise<AudienceCalibration> {
  return request<AudienceCalibration>('/api/audience/calibration', body);
}

export function run(id: string, body: { skipGrill?: boolean } = {}): Promise<unknown> {
  return request(session(id) + '/run', body);
}

export function resume(id: string): Promise<unknown> {
  return request(session(id) + '/resume', {});
}

export function audit(id: string): Promise<AuditReport<SeatId>> {
  return request<AuditReport<SeatId>>(session(id) + '/audit');
}

/** M1.8 真接口：点名追问单席位（直连服务端反滑跪证据锁 runRebuttalGate） */
export function challengeSeat(
  id: string,
  body: { seatId: SeatId; challenge: string; newEvidence?: string },
): Promise<{ rebuttal: SeatRebuttalRecord<SeatId>; snapshot: ExtendedSessionSnapshot }> {
  return request(session(id) + '/challenge', body);
}

/** M1.8 真接口：提交团队真人盲投看法对照并持久化进 SQLite */
export function submitHumanOpinion(
  id: string,
  body: {
    authorName: string;
    roleTitle?: string;
    stance: SharedHumanOpinion['stance'];
    claim: string;
    flipCondition?: string;
    dimension?: DecisionDimensionId | 'overall';
  },
): Promise<{ opinion: SharedHumanOpinion; humanOpinions: SharedHumanOpinion[]; decisionMap?: SharedDecisionMap }> {
  return request(session(id) + '/human-opinions', body);
}

/** M1.8 真接口：将团队真人材料与语录蒸馏为五层顾问人设卡 + 5 道留出验证题 */
export function distillPersona(body: {
  name: string;
  notes?: string;
  quotes?: string[];
  preferences?: string[];
  consentConfirmed?: boolean;
}): Promise<StoredPersona> {
  return request<StoredPersona>('/api/personas/distill', body);
}

/** M1.8 真接口：提交 5 道留出题答案，计算与本人一致率（fidelityPct）与低保真预警 */
export function verifyPersona(
  personaId: string,
  body: { answers: Array<{ questionId: string; answer: 0 | 1 }> },
): Promise<StoredPersona> {
  return request<StoredPersona>(`/api/personas/${encodeURIComponent(personaId)}/verify`, body);
}

export interface EventStreamOptions {
  /** 上次收到的事件 id；不传则服务端从 id 1 全量回放。 */
  lastEventId?: number;
  signal: AbortSignal;
  onEvent(event: ServerEvent<SeatId>, id: number | null): void;
}

interface Frame {
  id: number | null;
  event: ServerEvent<SeatId>;
}

/** 解析一个 SSE 帧；心跳（: ping）和没有 data 的帧返回 null。 */
function parseFrame(raw: string): Frame | null {
  let id: number | null = null;
  const data: string[] = [];
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const k = line.indexOf(':');
    const field = k < 0 ? line : line.slice(0, k);
    const value = (k < 0 ? '' : line.slice(k + 1)).replace(/^ /, '').replace(/\r$/, '');
    if (field === 'id') {
      const n = Number(value);
      if (Number.isFinite(n)) id = n;
    } else if (field === 'data') data.push(value);
  }
  if (data.length === 0) return null;
  try {
    return { id, event: JSON.parse(data.join('\n')) as ServerEvent<SeatId> };
  } catch {
    return null;
  }
}

/**
 * 订阅事件流，直到服务端关闭或 signal 中止。
 * EventSource 不能带自定义头，所以用 fetch 读流；token 走 x-arkhe-token 头，不进地址栏。
 */
export async function streamEvents(id: string, opts: EventStreamOptions): Promise<void> {
  const res = await fetch(session(id) + '/events', {
    headers: {
      'x-arkhe-token': token(),
      ...getClientPrefHeaders(),
      accept: 'text/event-stream',
      ...(opts.lastEventId ? { 'last-event-id': String(opts.lastEventId) } : {}),
    },
    signal: opts.signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const message = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string' ? (data as { error: string }).error : `HTTP ${res.status}`;
    throw new ApiError(res.status, message, data);
  }
  if (!res.body) throw new Error('事件流没有响应体');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += decoder.decode(value, { stream: true });
    for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
      const frame = parseFrame(buf.slice(0, i));
      if (frame) opts.onEvent(frame.event, frame.id);
    }
  }
}
