/**
 * M3.3 真人协同 / 30 秒盲投 / 三源合伙人分身与谈判练手 / 本地文件喂数 HTTP 客户端。
 * 独立于 api.ts 零冲突，同时兼容房主令牌（arkhe.server.token）与局域网来宾令牌（arkhe.participant.token）。
 */
import type {
  BlindVoteRoundView,
  BlindVoteStance,
  DataFeedAttachment,
  NegotiationDifficulty,
  NegotiationRehearsal,
  NegotiationSummary,
  NegotiationTurn,
  PartnerMobileSurveyAnswer,
  PartnerMobileSurveyLink,
  PartnerMobileSurveyView,
  PartnerNegotiationProfile,
  PartnerQuestionnaireAnswer,
  PartnerQuestionnaireItem,
  PartnerMobileSurveyQuestion,
  RoomChatMessage,
  RoomInviteCreated,
  RoomParticipant,
  RoomParticipantPermission,
  RoomStateSnapshot,
  RtcConfigResponse,
  SessionLedgerState,
  StoredPersona,
  TeamDivergenceCard,
  WhiteboardAnalyzeRequest,
  WhiteboardAnalyzeResponse,
} from '@arkhe/shared-contracts';
import { ApiError, TOKEN_KEY } from './api';
import { getActiveLocale, getClientHour, getClientPrefHeaders } from './i18n';

export const PARTICIPANT_TOKEN_KEY = 'arkhe.participant.token';
export const PARTICIPANT_INFO_KEY = 'arkhe.participant.info';

export type StoredPartnerPersona = StoredPersona & {
  negotiationProfile?: PartnerNegotiationProfile;
};

function readAuthToken(): string {
  const t =
    sessionStorage.getItem(TOKEN_KEY) ??
    sessionStorage.getItem(PARTICIPANT_TOKEN_KEY) ??
    sessionStorage.getItem('arkhe.workspace.token');
  if (!t) throw new ApiError(401, '还没有入房凭证，请通过邀请链接或本机地址进入');
  return t;
}

async function collabRequest<T>(
  path: string,
  body?: unknown,
  opts: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; skipAuth?: boolean } = {},
): Promise<T> {
  const method = opts.method ?? (body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = { ...getClientPrefHeaders() };
  if (!opts.skipAuth) headers['x-arkhe-token'] = readAuthToken();
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : getActiveLocale() === 'en-US'
          ? `Request failed (HTTP ${res.status})`
          : `请求失败（HTTP ${res.status}）`;
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

const sess = (id: string) => `/api/sessions/${encodeURIComponent(id)}`;

/* ---------- 1. 局域网一次性令牌邀请与房间权限 ---------- */

export function getRoomState(sessionId: string): Promise<RoomStateSnapshot> {
  return collabRequest<RoomStateSnapshot>(`${sess(sessionId)}/room`);
}

export function createRoomInvite(
  sessionId: string,
  body: { label?: string; expiresInMinutes?: number; defaultPermission?: RoomParticipantPermission } = {},
): Promise<RoomInviteCreated & { qrSvg: string }> {
  return collabRequest(`${sess(sessionId)}/invites`, body);
}

export function revokeRoomInvite(sessionId: string, inviteId: string): Promise<{ revoked: boolean }> {
  return collabRequest(`${sess(sessionId)}/invites/${encodeURIComponent(inviteId)}/revoke`, {});
}

export function redeemRoomInvite(body: {
  token: string;
  displayName: string;
  roleTitle?: string;
}): Promise<{ sessionId: string; participant: RoomParticipant; participantToken: string }> {
  return collabRequest('/api/invites/redeem', body, { skipAuth: true });
}

export function setParticipantPermission(
  sessionId: string,
  participantId: string,
  permission: RoomParticipantPermission,
): Promise<{ participant: RoomParticipant; participants: RoomParticipant[] }> {
  return collabRequest(
    `${sess(sessionId)}/participants/${encodeURIComponent(participantId)}/permission`,
    { permission },
  );
}

export function kickParticipant(
  sessionId: string,
  participantId: string,
): Promise<{ kicked: boolean; participants: RoomParticipant[] }> {
  return collabRequest(
    `${sess(sessionId)}/participants/${encodeURIComponent(participantId)}/kick`,
    {},
  );
}

export function postRoomMessage(
  sessionId: string,
  body: { message: string; author?: string },
): Promise<{ roomMessage: RoomChatMessage }> {
  return collabRequest(`${sess(sessionId)}/room/message`, body);
}

/* ---------- 2. 30 秒互不可见盲投 ---------- */

export function getBlindVoteState(
  sessionId: string,
): Promise<{ active: BlindVoteRoundView | null; rounds: BlindVoteRoundView[] }> {
  return collabRequest(`${sess(sessionId)}/blind-vote`);
}

export function startBlindVote(
  sessionId: string,
  body: {
    question?: string;
    durationSeconds?: number;
    durationSec?: number;
    anonymous?: boolean;
    mode?: 'countdown_30s' | 'async_manual';
    manualReveal?: boolean;
  } = {},
): Promise<{ round: BlindVoteRoundView }> {
  const durationSeconds = body.durationSeconds ?? body.durationSec;
  return collabRequest(`${sess(sessionId)}/blind-vote/start`, {
    ...body,
    ...(durationSeconds !== undefined ? { durationSeconds, durationSec: durationSeconds } : {}),
    locale: getActiveLocale(),
    clientHour: getClientHour(),
  });
}

export function castBlindVote(
  sessionId: string,
  roundId: string,
  body: { stance: BlindVoteStance; reason: string; confidence?: number; voterName?: string },
): Promise<{ round: BlindVoteRoundView }> {
  return collabRequest(`${sess(sessionId)}/blind-vote/${encodeURIComponent(roundId)}/cast`, body);
}

export function revealBlindVote(
  sessionId: string,
  roundId: string,
): Promise<{ round: BlindVoteRoundView }> {
  return collabRequest(`${sess(sessionId)}/blind-vote/${encodeURIComponent(roundId)}/reveal`, {});
}

/* ---------- 3. 合伙人分身三源蒸馏 + 3 分钟手机二选一问卷 + 1v1 可倒带谈判练手 ---------- */

export function listPartnerPersonas(): Promise<StoredPartnerPersona[]> {
  return collabRequest<StoredPartnerPersona[]>('/api/personas');
}

export function getPartnerQuestionnaires(): Promise<{
  questionnaire: PartnerQuestionnaireItem[];
  mobileSurveyQuestions: PartnerMobileSurveyQuestion[];
}> {
  return collabRequest(`/api/personas/questionnaire?locale=${encodeURIComponent(getActiveLocale())}`);
}

export function distillPartnerTwin(body: {
  name: string;
  roleTitle?: string;
  notes?: string;
  quotes?: string[];
  chatTranscript?: string;
  targetSpeaker?: string;
  questionnaire?: PartnerQuestionnaireAnswer[];
  consentConfirmed?: boolean;
}): Promise<StoredPartnerPersona & { extractedSpeakers?: Array<{ name: string; count: number }>; extractedQuotes?: string[] }> {
  return collabRequest('/api/personas/distill', { ...body, locale: getActiveLocale() });
}

export function importPartnerChatLog(
  personaId: string,
  body: { chatTranscript: string; targetSpeaker?: string },
): Promise<{ persona: StoredPartnerPersona; extractedSpeakers: Array<{ name: string; count: number }>; extractedQuotes: string[] }> {
  return collabRequest(`/api/personas/${encodeURIComponent(personaId)}/chat-import`, {
    ...body,
    locale: getActiveLocale(),
  });
}

export function createPartnerSurveyLink(
  personaId: string,
  body: { hostChoices?: Record<string, 0 | 1>; teamChoices?: Record<string, 0 | 1>; expiresInHours?: number } = {},
): Promise<PartnerMobileSurveyLink & { qrSvg: string }> {
  const choices = body.hostChoices ?? body.teamChoices;
  return collabRequest(`/api/personas/${encodeURIComponent(personaId)}/survey-link`, {
    ...(choices ? { hostChoices: choices, teamChoices: choices } : {}),
    ...(body.expiresInHours !== undefined ? { expiresInHours: body.expiresInHours } : {}),
    locale: getActiveLocale(),
  });
}

export function getMobileSurvey(surveyToken: string): Promise<PartnerMobileSurveyView> {
  return collabRequest(`/api/surveys/${encodeURIComponent(surveyToken)}`, undefined, { skipAuth: true });
}

export function submitMobileSurvey(
  surveyToken: string,
  answers: PartnerMobileSurveyAnswer[],
): Promise<{ persona: StoredPartnerPersona; divergenceCard: TeamDivergenceCard; estimatedFidelityPct: number }> {
  return collabRequest(`/api/surveys/${encodeURIComponent(surveyToken)}/submit`, { answers }, { skipAuth: true });
}

export function listNegotiations(filter: { sessionId?: string; personaId?: string } = {}): Promise<NegotiationRehearsal[]> {
  const qs = new URLSearchParams();
  if (filter.sessionId) qs.set('sessionId', filter.sessionId);
  if (filter.personaId) qs.set('personaId', filter.personaId);
  const tail = qs.toString() ? `?${qs.toString()}` : '';
  return collabRequest<NegotiationRehearsal[]>(`/api/negotiations${tail}`);
}

export function startNegotiationRehearsal(body: {
  personaId: string;
  sessionId?: string;
  topic: string;
  myGoal: string;
  myBottomLine: string;
  openingOffer?: string;
  difficulty?: NegotiationDifficulty;
}): Promise<{ rehearsal: NegotiationRehearsal; userTurn: NegotiationTurn; twinTurn: NegotiationTurn }> {
  return collabRequest('/api/negotiations', body);
}

export function sendNegotiationTurn(
  rehearsalId: string,
  body: { message: string; concession?: string; evidence?: string },
): Promise<{ rehearsal: NegotiationRehearsal; userTurn: NegotiationTurn; twinTurn: NegotiationTurn }> {
  return collabRequest(`/api/negotiations/${encodeURIComponent(rehearsalId)}/turn`, body);
}

export function rewindNegotiation(
  rehearsalId: string,
  toRound: number,
): Promise<{ rehearsal: NegotiationRehearsal }> {
  return collabRequest(`/api/negotiations/${encodeURIComponent(rehearsalId)}/rewind`, { toRound });
}

export function summarizeNegotiation(
  rehearsalId: string,
): Promise<{ rehearsal: NegotiationRehearsal; summary: NegotiationSummary }> {
  return collabRequest(`/api/negotiations/${encodeURIComponent(rehearsalId)}/summary`, {});
}

/* ---------- 4. 本地 PDF / Excel / CSV 文件喂数 ---------- */

export function listSessionFiles(sessionId: string): Promise<{ files: DataFeedAttachment[] }> {
  return collabRequest(`${sess(sessionId)}/files`);
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function uploadSessionFile(
  sessionId: string,
  file: File,
): Promise<{ attachment: DataFeedAttachment; files: DataFeedAttachment[]; ledgerState?: SessionLedgerState | null }> {
  const contentBase64 = await fileToBase64(file);
  return collabRequest(`${sess(sessionId)}/files`, {
    fileName: file.name,
    mimeType: file.type || undefined,
    contentBase64,
  });
}

export function deleteSessionFile(
  sessionId: string,
  fileId: string,
): Promise<{ deleted: boolean; files: DataFeedAttachment[] }> {
  return collabRequest(
    `${sess(sessionId)}/files/${encodeURIComponent(fileId)}`,
    undefined,
    { method: 'DELETE' },
  );
}

/* ---------- 5. M4.0 协同白板一键送交顾问团点评 & WebRTC 会议配置 ---------- */

export type { WhiteboardAnalyzeRequest, WhiteboardAnalyzeResponse, RtcConfigResponse };

export function getRtcConfig(sessionId: string): Promise<RtcConfigResponse> {
  return collabRequest<RtcConfigResponse>(`${sess(sessionId)}/rtc/config`);
}

export function analyzeWhiteboard(
  sessionId: string,
  body: WhiteboardAnalyzeRequest,
): Promise<WhiteboardAnalyzeResponse> {
  return collabRequest<WhiteboardAnalyzeResponse>(`${sess(sessionId)}/whiteboard/analyze`, {
    ...body,
    locale: body.locale ?? getActiveLocale(),
    clientHour: getClientHour(),
  });
}
