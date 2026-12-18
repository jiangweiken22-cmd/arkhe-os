import type {
  M34BotDispatchPreview,
  M34BotDispatchRecord,
  M34BranchCompareTable,
  M34CalibrationReport,
  Prediction,
  SeatId,
} from '@arkhe/shared-contracts';

import { getActiveLocale, getClientPrefHeaders } from './i18n';

const TOKEN_KEY = 'arkhe.server.token';
const PARTICIPANT_TOKEN_KEY = 'arkhe.participant.token';

function readToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(PARTICIPANT_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

async function m34Fetch<T>(path: string, body?: unknown): Promise<T> {
  const token = readToken();
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { 'x-arkhe-token': token } : {}),
      ...getClientPrefHeaders(),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : getActiveLocale() === 'en-US'
          ? `Request failed (HTTP ${res.status})`
          : `请求失败（状态码 ${res.status}）`;
    throw new Error(msg);
  }
  return data as T;
}

export function fetchM34CompareTable(sessionId: string): Promise<M34BranchCompareTable> {
  return m34Fetch<M34BranchCompareTable>(
    `/api/m34/sessions/${encodeURIComponent(sessionId)}/compare?locale=${encodeURIComponent(getActiveLocale())}`,
  );
}

export function fetchM34Calibration(): Promise<M34CalibrationReport> {
  return m34Fetch<M34CalibrationReport>(`/api/m34/calibration?locale=${encodeURIComponent(getActiveLocale())}`);
}

export function resolveM34Prediction(
  predictionId: string,
  outcome: 0 | 1,
): Promise<Prediction<SeatId>> {
  return m34Fetch<Prediction<SeatId>>(`/api/predictions/${encodeURIComponent(predictionId)}/resolve`, { outcome });
}

export function createM34Prediction(
  sessionId: string,
  payload: { statement: string; prob: number; dueDays?: number; seat?: SeatId },
): Promise<{ prediction: Prediction<SeatId>; calibration: M34CalibrationReport }> {
  return m34Fetch(`/api/m34/sessions/${encodeURIComponent(sessionId)}/predictions`, payload);
}

export function fetchM34DispatchPreview(sessionId: string): Promise<M34BotDispatchPreview> {
  return m34Fetch<M34BotDispatchPreview>(`/api/m34/sessions/${encodeURIComponent(sessionId)}/dispatch/preview`);
}

export async function dispatchM34ToOrcaBot(
  sessionId: string,
  payload: { botName: string; title: string; brief: string; confirmed: true; chatMode?: 'new' | 'home' },
): Promise<M34BotDispatchRecord> {
  const res = await m34Fetch<{ ok: boolean; dispatch?: M34BotDispatchRecord; error?: string }>(
    `/api/m34/sessions/${encodeURIComponent(sessionId)}/dispatch`,
    payload,
  );
  if (!res.ok || !res.dispatch) {
    throw new Error(res.error || '派活未成功，请检查本机助手状态后重试');
  }
  return res.dispatch;
}

export async function fetchM34Dispatches(sessionId: string): Promise<M34BotDispatchRecord[]> {
  const res = await m34Fetch<{ dispatches: M34BotDispatchRecord[] }>(
    `/api/m34/sessions/${encodeURIComponent(sessionId)}/dispatches`,
  );
  return Array.isArray(res.dispatches) ? res.dispatches : [];
}
