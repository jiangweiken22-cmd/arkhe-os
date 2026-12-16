import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ChatRoomReplyRecord,
  Edition,
  GuideTurn,
  Locale,
  MidRunNote,
  OrcadRuntimeStatus,
  OrcadSessionLink,
  SeatId,
  SeatSpec,
  SessionMode,
  SessionSource,
  SessionState,
} from '@arkhe/shared-contracts';
import type {
  EventRecord,
  GroundingBriefView,
  McpGuideTurn,
  RsiIterationReportView,
  RsiStatusView,
  SessionSnapshot,
} from './format.js';

export interface ArkheClientConfig {
  baseUrl?: string;
  token?: string;
  tokenFile?: string;
}

export function resolveToken(cfg: ArkheClientConfig = {}): string {
  if (cfg.token?.trim()) return cfg.token.trim();
  if (process.env.ARKHE_TOKEN?.trim()) return process.env.ARKHE_TOKEN.trim();

  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const candidates = [
    cfg.tokenFile,
    process.env.ARKHE_TOKEN_FILE,
    resolve(process.cwd(), '.arkhe/token'),
    resolve(process.cwd(), 'apps/server/.arkhe/token'),
    resolve(repoRoot, '.arkhe/token'),
    resolve(repoRoot, 'apps/server/.arkhe/token'),
  ].filter((p): p is string => Boolean(p));

  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const t = readFileSync(file, 'utf8').trim();
    if (t) return t;
  }
  throw new Error(
    `未找到本机源策服务访问令牌（已检查 ${candidates.join(', ')}）。请先运行 npm start 启动本机服务，或设置 ARKHE_TOKEN_FILE / ARKHE_TOKEN。`,
  );
}

export class ArkheHttpClient {
  readonly baseUrl: string;
  private readonly cfg: ArkheClientConfig;

  constructor(cfg: ArkheClientConfig = {}) {
    this.cfg = cfg;
    this.baseUrl = (cfg.baseUrl ?? process.env.ARKHE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
  }

  private async req<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const token = resolveToken(this.cfg);
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'x-arkhe-token': token,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => null) as any;
    if (!res.ok) {
      const msg = typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`;
      throw new Error(`源策服务端返回错误（${res.status}）：${msg}`);
    }
    return data as T;
  }

  createSession(body: {
    idea: string;
    edition?: Edition;
    locale?: Locale;
    source?: SessionSource;
    mode?: SessionMode;
  }): Promise<{
    id: string;
    state: SessionState;
    source: SessionSource;
    mode?: SessionMode;
    seats?: SeatSpec[];
    guide?: McpGuideTurn[];
    groundingBrief?: GroundingBriefView;
  }> {
    return this.req('POST', '/api/sessions', {
      edition: body.edition ?? 'executive',
      locale: body.locale ?? 'zh-CN',
      idea: body.idea,
      source: body.source ?? 'mcp',
      mode: body.mode ?? 'open_inquiry',
    });
  }

  getSession(id: string): Promise<SessionSnapshot> {
    return this.req('GET', `/api/sessions/${encodeURIComponent(id)}`);
  }

  guide(
    id: string,
    body: { message: string },
  ): Promise<{
    turn: McpGuideTurn;
    guide: McpGuideTurn[];
    seats?: SeatSpec[];
    groundingBrief?: GroundingBriefView;
    autoStarted: boolean;
  }> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/guide`, body);
  }

  ground(
    id: string,
    body: { queries?: string[]; allowNetwork?: boolean } = {},
  ): Promise<{ groundingBrief: GroundingBriefView; snapshot: SessionSnapshot }> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/ground`, body);
  }

  getRsiStatus(): Promise<RsiStatusView> {
    return this.req('GET', '/api/rsi/status');
  }

  runRsiIterate(
    body: { includeDefaultCandidates?: boolean } = {},
  ): Promise<{ report: RsiIterationReportView; status: RsiStatusView }> {
    return this.req('POST', '/api/rsi/iterate', body);
  }

  grill(id: string, body: { answer?: string; stopLossCny?: number; owner?: string }): Promise<SessionSnapshot['grill']> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/grill`, body);
  }

  run(id: string): Promise<{ id: string }> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/run`, {});
  }

  getEvents(id: string): Promise<EventRecord[]> {
    return this.req('GET', `/api/sessions/${encodeURIComponent(id)}/events?format=json`);
  }

  getOrcadStatus(forceRefresh = false): Promise<OrcadRuntimeStatus> {
    return this.req('GET', forceRefresh ? '/api/orcad/status?force=1' : '/api/orcad/status');
  }

  mentionAdvisor(
    id: string,
    body: { message: string; targetSeats?: string[]; newEvidence?: string; author?: string },
  ): Promise<{ userNote: MidRunNote; replies: ChatRoomReplyRecord<SeatId>[] }> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/mention`, body);
  }

  syncOrcad(
    id: string,
    body: { action?: 'sync_gate' | 'resolve_gate' | 'dispatch_plan'; resolution?: string } = {},
  ): Promise<{ link: OrcadSessionLink }> {
    return this.req('POST', `/api/sessions/${encodeURIComponent(id)}/orcad-sync`, body);
  }
}
