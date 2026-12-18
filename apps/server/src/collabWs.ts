// M4.0 同端口 WebSocket 多人实时协同中心：
// - 挂载至现有 HTTP Server 的 `upgrade` 事件（`/ws/collab/:sessionId`，零新增端口，天然穿透 Caddy/Nginx 反代）
// - 严格复用房主 Token / 远程工作区 Token / 来宾 Token 鉴权，无效 Token 立即以 4401 关闭
// - 硬拦 `read_only` 来宾对 Yjs 白板与 12 工具账本的一切写操作
// - Yjs CRDT 白板实时同步 + SQLite 防抖持久化 + 重连全量恢复
// - Awareness 光标/色标透传
// - 12 算账小工具滑块多人实时同步（`ledger.patch` -> `ledger.sync`）
// - WebRTC 2–8 人语音/屏幕共享点对点信令中继 + 可选自托管 LiveKit JWT 令牌配置
// - 私密心智教练数据严禁经 `/ws/collab` 广播
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import * as Y from 'yjs';
import type {
  CollabPermission,
  CollabPresenceMember,
  CollabWsEvent,
  CurrencyCode,
  Locale,
  RtcConfigResponse,
  RtcIceServerConfig,
  SessionLedgerState,
  WhiteboardSnapshot,
} from '@arkhe/shared-contracts';
import { isAllowedHostHeader, isAllowedOriginHeader, normalizePublicOrigin } from './m33Collab.js';
import type { Store } from './store.js';

export const COLLAB_WS_PATH_RE = /^\/ws\/collab\/([\w-]+)$/;
export const MAX_RTC_PEERS = 8;

const ALLOWED_CURRENCIES: readonly CurrencyCode[] = ['CNY', 'USD', 'EUR', 'GBP', 'SGD'];
const DEFAULT_CURRENCY_FX: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  GBP: 9.1,
  SGD: 5.4,
};

const LEDGER_NUMERIC_KEYS = [
  'initialInvest',
  'monthlyRevenue',
  'monthlyCost',
  'grossMarginPct',
  'unitPrice',
  'unitCost',
  'cac',
  'paybackMonths',
  'stopLossAmount',
  'safetyMarginPct',
  'weeklyHoursCap',
] as const;

const PRESENCE_PALETTE = [
  '#2563EB', // blue
  '#D97706', // amber
  '#059669', // emerald
  '#7C3AED', // violet
  '#DC2626', // red
  '#0891B2', // cyan
  '#DB2777', // pink
  '#4F46E5', // indigo
  '#EA580C', // orange
  '#0D9488', // teal
] as const;

function colorForParticipant(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PRESENCE_PALETTE[(h >>> 0) % PRESENCE_PALETTE.length];
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** 零第三方依赖签发标准 LiveKit HS256 JWT（Apache-2.0 LiveKit 协议兼容） */
export function signLiveKitAccessToken(opts: {
  apiKey: string;
  apiSecret: string;
  identity: string;
  name: string;
  roomName: string;
  canPublish: boolean;
  nowMs?: number;
  ttlSec?: number;
}): string {
  const iat = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const ttl = opts.ttlSec ?? 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: opts.apiKey,
      sub: opts.identity,
      name: opts.name,
      nbf: iat,
      iat,
      exp: iat + ttl,
      jti: opts.identity,
      video: {
        roomJoin: true,
        room: opts.roomName,
        canPublish: opts.canPublish,
        canSubscribe: true,
        canPublishData: opts.canPublish,
      },
    }),
  );
  const sig = createHmac('sha256', opts.apiSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export interface RtcEnvConfig {
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  ARKHE_ICE_SERVERS?: string;
}

const DEFAULT_ICE_SERVERS: RtcIceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function buildRtcConfig(input: {
  sessionId: string;
  identity: string;
  displayName: string;
  canSpeak: boolean;
  env?: RtcEnvConfig;
  nowMs?: number;
}): RtcConfigResponse {
  const env = input.env ?? process.env;
  let iceServers: RtcIceServerConfig[] = DEFAULT_ICE_SERVERS;
  if (env.ARKHE_ICE_SERVERS?.trim()) {
    try {
      const parsed = JSON.parse(env.ARKHE_ICE_SERVERS.trim());
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter(
          (item): item is RtcIceServerConfig =>
            Boolean(item && typeof item === 'object' && (typeof item.urls === 'string' || Array.isArray(item.urls))),
        );
        if (valid.length > 0) iceServers = valid;
      }
    } catch {
      /* 配置格式错误时回退默认 STUN */
    }
  }

  const wsSignalingPath = `/ws/collab/${input.sessionId}`;
  const lkUrl = env.LIVEKIT_URL?.trim();
  const lkKey = env.LIVEKIT_API_KEY?.trim();
  const lkSecret = env.LIVEKIT_API_SECRET?.trim();
  if (lkUrl && lkKey && lkSecret) {
    const roomName = `arkhe-${input.sessionId}`;
    const token = signLiveKitAccessToken({
      apiKey: lkKey,
      apiSecret: lkSecret,
      identity: input.identity,
      name: input.displayName,
      roomName,
      canPublish: input.canSpeak,
      nowMs: input.nowMs,
    });
    return {
      mode: 'livekit',
      maxPeers: MAX_RTC_PEERS,
      iceServers,
      wsSignalingPath,
      livekit: {
        url: lkUrl,
        roomName,
        token,
        identity: input.identity,
        name: input.displayName,
      },
    };
  }

  return {
    mode: 'p2p_mesh',
    maxPeers: MAX_RTC_PEERS,
    iceServers,
    wsSignalingPath,
  };
}

/** 校验并合并 12 小工具单账本补丁（同时供 HTTP PUT /ledger 与 WS ledger.patch 复用） */
export function mergeLedgerPatch(input: {
  existing: SessionLedgerState | null;
  patch: Record<string, unknown>;
  locale: Locale;
  nowMs: number;
  defaultSafetyMarginPct?: number | null;
}): { ok: true; ledger: SessionLedgerState; changedFields: string[] } | { ok: false; error: string } {
  const { existing, patch, locale, nowMs, defaultSafetyMarginPct } = input;
  const changedFields: string[] = [];

  const rawCurrency = typeof patch.currency === 'string'
    ? patch.currency.trim().toUpperCase()
    : (existing?.currency ?? (locale === 'en-US' ? 'USD' : 'CNY'));
  if (!ALLOWED_CURRENCIES.includes(rawCurrency as CurrencyCode)) {
    return { ok: false, error: 'currency must be CNY | USD | EUR | GBP | SGD' };
  }
  const currency = rawCurrency as CurrencyCode;
  if (patch.currency !== undefined && currency !== existing?.currency) {
    changedFields.push('currency');
  }

  let fxRate: number;
  if (patch.fxRate !== undefined) {
    if (typeof patch.fxRate !== 'number' || !Number.isFinite(patch.fxRate) || patch.fxRate <= 0) {
      return { ok: false, error: 'fxRate must be a finite positive number' };
    }
    fxRate = patch.fxRate;
    if (fxRate !== existing?.fxRate) changedFields.push('fxRate');
  } else {
    fxRate = existing?.currency === currency && existing.fxRate > 0
      ? existing.fxRate
      : DEFAULT_CURRENCY_FX[currency];
    if (existing && fxRate !== existing.fxRate) changedFields.push('fxRate');
  }

  const next: SessionLedgerState = {
    currency,
    fxRate,
    updatedAt: nowMs,
  };

  for (const key of LEDGER_NUMERIC_KEYS) {
    const val = patch[key];
    const prev = existing?.[key] ?? (key === 'safetyMarginPct' ? (defaultSafetyMarginPct ?? null) : null);
    if (val === undefined) {
      next[key] = prev;
      continue;
    }
    if (val === null) {
      next[key] = null;
      if (prev !== null) changedFields.push(key);
      continue;
    }
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return { ok: false, error: `ledger numeric field "${key}" must be finite number or null` };
    }
    next[key] = val;
    if (val !== prev) changedFields.push(key);
  }

  if (patch.customTools !== undefined) {
    if (!patch.customTools || typeof patch.customTools !== 'object' || Array.isArray(patch.customTools)) {
      return { ok: false, error: 'customTools must be a plain object' };
    }
    const mergedTools: Record<string, Record<string, unknown>> = {
      ...(existing?.customTools ?? {}),
    };
    for (const [toolKey, toolVal] of Object.entries(patch.customTools as Record<string, unknown>)) {
      if (!toolVal || typeof toolVal !== 'object' || Array.isArray(toolVal)) {
        return { ok: false, error: `customTools.${toolKey} must be an object` };
      }
      mergedTools[toolKey] = {
        ...(mergedTools[toolKey] ?? {}),
        ...(toolVal as Record<string, unknown>),
      };
      changedFields.push(`customTools.${toolKey}`);
    }
    next.customTools = mergedTools;
  } else if (existing?.customTools) {
    next.customTools = existing.customTools;
  }

  if (existing?.extractedFromFileId) {
    next.extractedFromFileId = existing.extractedFromFileId;
  }

  return { ok: true, ledger: next, changedFields };
}

interface CollabClient {
  socketId: string;
  ws: WebSocket;
  sessionId: string;
  rawToken: string;
  isGuest: boolean;
  member: CollabPresenceMember;
  inRtc: boolean;
  preferJsonYjs: boolean;
}

interface CollabRoom {
  sessionId: string;
  ydoc: Y.Doc;
  sceneJson: string | null;
  dirty: boolean;
  persistTimer: NodeJS.Timeout | null;
  ledgerVersion: number;
  clients: Set<CollabClient>;
}

export interface CollabHubOptions {
  store: Store;
  hostToken: string;
  now?: () => number;
  allowLan?: boolean;
  publicOrigin?: string;
  origins?: ReadonlySet<string>;
  persistDebounceMs?: number;
  maxPayloadBytes?: number;
  getDefaultSafetyMarginPct?: (locale: Locale) => number | null;
}

export interface CollabHub {
  attach(server: Server): void;
  updateParticipantPermission(sessionId: string, participantId: string, permission: CollabPermission): void;
  kickParticipant(sessionId: string, participantId: string): void;
  broadcastLedgerSync(
    sessionId: string,
    payload: { actorId: string; actorName: string; changedFields: string[]; ledgerState: SessionLedgerState },
  ): void;
  broadcastWhiteboardAnalyzed(sessionId: string, snapshot: WhiteboardSnapshot, messageId: string | null): void;
  flushAll(): void;
  close(): void;
}

function extractWsToken(req: IncomingMessage, url: URL): string | null {
  const qToken = url.searchParams.get('token')?.trim();
  if (qToken) return qToken;
  const headerToken = req.headers['x-arkhe-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return null;
}

function rawDataToUint8Array(data: RawData): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  return new Uint8Array(data);
}

export function createCollabHub(opts: CollabHubOptions): CollabHub {
  const { store, hostToken } = opts;
  const now = opts.now ?? Date.now;
  const persistDebounceMs = opts.persistDebounceMs ?? 150;
  const origins = opts.origins ?? new Set(['http://localhost:5178', 'http://127.0.0.1:5178']);
  const publicOrigin = normalizePublicOrigin(opts.publicOrigin);

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: opts.maxPayloadBytes ?? 4 * 1024 * 1024,
  });

  const rooms = new Map<string, CollabRoom>();

  function sendJson(ws: WebSocket, ev: CollabWsEvent): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(ev));
    } catch {
      /* 忽略已断开连接的写错 */
    }
  }

  function getOrLoadRoom(sessionId: string): CollabRoom {
    const existing = rooms.get(sessionId);
    if (existing) return existing;
    const ydoc = new Y.Doc();
    const persisted = store.getWhiteboard(sessionId);
    if (persisted?.ydocState && persisted.ydocState.byteLength > 0) {
      try {
        Y.applyUpdate(ydoc, persisted.ydocState);
      } catch {
        /* 损坏的旧快照不阻断进房 */
      }
    }
    const room: CollabRoom = {
      sessionId,
      ydoc,
      sceneJson: persisted?.sceneJson ?? null,
      dirty: false,
      persistTimer: null,
      ledgerVersion: 0,
      clients: new Set(),
    };
    rooms.set(sessionId, room);
    return room;
  }

  function flushRoom(room: CollabRoom): void {
    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
      room.persistTimer = null;
    }
    if (!room.dirty) return;
    room.dirty = false;
    const encoded = Y.encodeStateAsUpdate(room.ydoc);
    store.saveWhiteboard(
      room.sessionId,
      { ydocState: encoded, sceneJson: room.sceneJson },
      now(),
    );
  }

  function schedulePersist(room: CollabRoom): void {
    room.dirty = true;
    if (room.persistTimer) clearTimeout(room.persistTimer);
    room.persistTimer = setTimeout(() => {
      room.persistTimer = null;
      flushRoom(room);
    }, persistDebounceMs);
    room.persistTimer.unref?.();
  }

  function buildMembersList(room: CollabRoom): CollabPresenceMember[] {
    const byId = new Map<string, CollabPresenceMember>();
    for (const c of room.clients) {
      const prev = byId.get(c.member.participantId);
      const inVoice = Boolean(c.inRtc || c.member.inVoice);
      const onWhiteboard = Boolean(c.member.onWhiteboard || c.member.drawing);
      if (!prev) {
        byId.set(c.member.participantId, { ...c.member, inVoice, onWhiteboard });
      } else {
        byId.set(c.member.participantId, {
          ...prev,
          inVoice: Boolean(prev.inVoice || inVoice),
          onWhiteboard: Boolean(prev.onWhiteboard || onWhiteboard),
          speaking: Boolean(prev.speaking || c.member.speaking),
          drawing: Boolean(prev.drawing || c.member.drawing),
          screenSharing: Boolean(prev.screenSharing || c.member.screenSharing),
          muted: prev.muted === false || c.member.muted === false ? false : (prev.muted ?? c.member.muted),
          cursor: c.member.cursor ?? prev.cursor ?? null,
        });
      }
    }
    return [...byId.values()];
  }

  function broadcastPresence(room: CollabRoom): void {
    const ev: CollabWsEvent = {
      type: 'presence.update',
      sessionId: room.sessionId,
      members: buildMembersList(room),
    };
    for (const c of room.clients) sendJson(c.ws, ev);
  }

  /** 实时复核写入权限：只读来宾或已被踢来宾一律硬拦截 */
  function verifyWritePermission(client: CollabClient): { ok: true } | { ok: false; kicked?: boolean } {
    if (!client.isGuest) return { ok: true };
    const live = store.getParticipantByAccessToken(client.rawToken);
    if (!live || live.sessionId !== client.sessionId || live.kickedAt !== null) {
      return { ok: false, kicked: true };
    }
    const perm: CollabPermission = live.permission === 'speak' ? 'can_speak' : 'read_only';
    client.member.permission = perm;
    if (perm !== 'can_speak') {
      return { ok: false };
    }
    return { ok: true };
  }

  function handleBinaryYjsUpdate(room: CollabRoom, client: CollabClient, raw: RawData): void {
    const perm = verifyWritePermission(client);
    if (!perm.ok) {
      if (perm.kicked) {
        client.ws.close(4403, 'kicked');
        return;
      }
      sendJson(client.ws, {
        type: 'error',
        code: 'read_only',
        message: '只读来宾无权修改白板（read_only）',
      });
      return;
    }

    const bytes = rawDataToUint8Array(raw);
    if (bytes.byteLength === 0) return;
    try {
      Y.applyUpdate(room.ydoc, bytes, client.socketId);
    } catch {
      sendJson(client.ws, {
        type: 'error',
        code: 'bad_payload',
        message: 'invalid Yjs binary update frame',
      });
      return;
    }
    schedulePersist(room);

    const b64 = Buffer.from(bytes).toString('base64');
    for (const peer of room.clients) {
      if (peer === client || peer.ws.readyState !== WebSocket.OPEN) continue;
      if (peer.preferJsonYjs) {
        sendJson(peer.ws, {
          type: 'yjs.update',
          sessionId: room.sessionId,
          updateBase64: b64,
          senderId: client.member.participantId,
          senderName: client.member.displayName,
        });
      } else {
        try {
          peer.ws.send(bytes, { binary: true });
        } catch {}
      }
    }
  }

  function handleJsonMessage(room: CollabRoom, client: CollabClient, textData: string): void {
    let msg: Record<string, any>;
    try {
      const parsed = JSON.parse(textData);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      msg = parsed;
    } catch {
      sendJson(client.ws, { type: 'error', code: 'bad_payload', message: 'message must be a JSON object' });
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    if (type === 'ping') {
      sendJson(client.ws, { type: 'pong', ts: now() });
      return;
    }

    if (type === 'presence.update') {
      let changed = false;
      if (typeof msg.onWhiteboard === 'boolean' && client.member.onWhiteboard !== msg.onWhiteboard) {
        client.member.onWhiteboard = msg.onWhiteboard;
        changed = true;
      }
      if (typeof msg.drawing === 'boolean') {
        const nextDrawing = client.member.permission === 'read_only' ? false : msg.drawing;
        if (client.member.drawing !== nextDrawing) {
          client.member.drawing = nextDrawing;
          changed = true;
        }
      }
      if (typeof msg.inVoice === 'boolean' && client.member.inVoice !== msg.inVoice) {
        client.inRtc = msg.inVoice;
        client.member.inVoice = msg.inVoice;
        changed = true;
      }
      if (typeof msg.muted === 'boolean' && client.member.muted !== msg.muted) {
        client.member.muted = msg.muted;
        changed = true;
      }
      if (typeof msg.speaking === 'boolean' && client.member.speaking !== msg.speaking) {
        client.member.speaking = msg.speaking;
        changed = true;
      }
      const nextScreen =
        typeof msg.screenSharing === 'boolean'
          ? msg.screenSharing
          : typeof msg.sharingScreen === 'boolean'
            ? msg.sharingScreen
            : undefined;
      if (nextScreen !== undefined) {
        const allowed = client.member.permission === 'read_only' ? false : nextScreen;
        if (client.member.screenSharing !== allowed) {
          client.member.screenSharing = allowed;
          changed = true;
        }
      }
      if (!client.isGuest && typeof msg.displayName === 'string' && msg.displayName.trim()) {
        const nextName = msg.displayName.trim().slice(0, 40);
        if (client.member.displayName !== nextName) {
          client.member.displayName = nextName;
          changed = true;
        }
      }
      if (changed) broadcastPresence(room);
      return;
    }

    if (type === 'yjs.sync_request' || type === 'yjs.sync.request') {
      sendJson(client.ws, {
        type: 'yjs.sync',
        sessionId: room.sessionId,
        stateBase64: Buffer.from(Y.encodeStateAsUpdate(room.ydoc)).toString('base64'),
        sceneJson: room.sceneJson,
      });
      return;
    }

    if (type === 'yjs.update') {
      const perm = verifyWritePermission(client);
      if (!perm.ok) {
        if (perm.kicked) {
          client.ws.close(4403, 'kicked');
          return;
        }
        sendJson(client.ws, {
          type: 'error',
          code: 'read_only',
          message: '只读来宾无权修改白板（read_only）',
        });
        return;
      }

      let updateBytes: Uint8Array | null = null;
      let updateBase64 = '';
      if (typeof msg.updateBase64 === 'string' && msg.updateBase64.length > 0) {
        const buf = Buffer.from(msg.updateBase64, 'base64');
        updateBytes = new Uint8Array(buf);
        updateBase64 = msg.updateBase64;
      } else if (typeof msg.update === 'string' && msg.update.length > 0) {
        const buf = Buffer.from(msg.update, 'base64');
        updateBytes = new Uint8Array(buf);
        updateBase64 = msg.update;
      } else if (Array.isArray(msg.update) && msg.update.length > 0) {
        updateBytes = Uint8Array.from(msg.update.map((n: unknown) => Number(n) & 0xff));
        updateBase64 = Buffer.from(updateBytes).toString('base64');
      }

      const hasScene = typeof msg.sceneJson === 'string';
      if (!updateBytes && !hasScene) {
        sendJson(client.ws, { type: 'error', code: 'bad_payload', message: 'yjs.update requires updateBase64 or sceneJson' });
        return;
      }
      if (updateBytes && updateBytes.byteLength > 0) {
        try {
          Y.applyUpdate(room.ydoc, updateBytes, client.socketId);
        } catch {
          sendJson(client.ws, { type: 'error', code: 'bad_payload', message: 'invalid Yjs update payload' });
          return;
        }
      }
      if (hasScene) {
        room.sceneJson = (msg.sceneJson as string).slice(0, 2 * 1024 * 1024);
      }
      schedulePersist(room);

      const outbound: CollabWsEvent = {
        type: 'yjs.update',
        sessionId: room.sessionId,
        updateBase64,
        ...(hasScene ? { sceneJson: room.sceneJson } : {}),
        senderId: client.member.participantId,
        senderName: client.member.displayName,
        ...(typeof msg.clientId === 'string' && msg.clientId ? { clientId: msg.clientId } : {}),
      };
      for (const peer of room.clients) {
        if (peer === client) continue;
        sendJson(peer.ws, outbound);
      }
      return;
    }

    if (type === 'awareness.update') {
      const userObj = msg.user && typeof msg.user === 'object' && !Array.isArray(msg.user)
        ? (msg.user as Record<string, any>)
        : null;
      const rawCursor = msg.cursor !== undefined ? msg.cursor : userObj?.cursor;
      if (rawCursor === null) {
        client.member.cursor = null;
      } else if (
        rawCursor &&
        typeof rawCursor === 'object' &&
        typeof rawCursor.x === 'number' &&
        typeof rawCursor.y === 'number' &&
        Number.isFinite(rawCursor.x) &&
        Number.isFinite(rawCursor.y)
      ) {
        client.member.cursor = { x: rawCursor.x, y: rawCursor.y };
      }
      if (typeof msg.drawing === 'boolean') {
        client.member.drawing = client.member.permission === 'read_only' ? false : msg.drawing;
      }
      if (typeof msg.speaking === 'boolean') {
        client.member.speaking = msg.speaking;
      }
      const payloadObj: Record<string, unknown> | undefined =
        msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload)
          ? { ...(msg.payload as Record<string, unknown>) }
          : Array.isArray(userObj?.selectedIds)
            ? { selectedIds: userObj.selectedIds }
            : undefined;
      const outbound: CollabWsEvent = {
        type: 'awareness.update',
        sessionId: room.sessionId,
        participantId: client.member.participantId,
        displayName: client.member.displayName,
        color: client.member.color,
        ...(typeof msg.clientId === 'string' && msg.clientId ? { clientId: msg.clientId } : {}),
        cursor: client.member.cursor ?? null,
        drawing: Boolean(client.member.drawing),
        speaking: Boolean(client.member.speaking),
        ...(payloadObj ? { payload: payloadObj } : {}),
      };
      for (const peer of room.clients) {
        if (peer === client) continue;
        sendJson(peer.ws, outbound);
      }
      return;
    }

    if (type === 'ledger.patch') {
      const perm = verifyWritePermission(client);
      if (!perm.ok) {
        if (perm.kicked) {
          client.ws.close(4403, 'kicked');
          return;
        }
        sendJson(client.ws, {
          type: 'error',
          code: 'read_only',
          message: '只读来宾无权修改 12 工具账本参数（read_only）',
        });
        return;
      }
      const patchObj = msg.patch && typeof msg.patch === 'object' && !Array.isArray(msg.patch)
        ? (msg.patch as Record<string, unknown>)
        : null;
      if (!patchObj) {
        sendJson(client.ws, { type: 'error', code: 'bad_payload', message: 'ledger.patch requires patch object' });
        return;
      }
      const row = store.get(room.sessionId);
      if (!row) {
        sendJson(client.ws, { type: 'error', code: 'not_found', message: 'session not found' });
        return;
      }
      const t = now();
      const merged = mergeLedgerPatch({
        existing: row.ledgerState,
        patch: patchObj,
        locale: row.locale,
        nowMs: t,
        defaultSafetyMarginPct: opts.getDefaultSafetyMarginPct?.(row.locale) ?? null,
      });
      if (!merged.ok) {
        sendJson(client.ws, { type: 'error', code: 'bad_payload', message: merged.error });
        return;
      }
      const saved = store.saveLedgerState(room.sessionId, merged.ledger, t);
      room.ledgerVersion += 1;
      const syncEv: CollabWsEvent = {
        type: 'ledger.sync',
        sessionId: room.sessionId,
        actorId: client.member.participantId,
        actorName: client.member.displayName,
        changedFields: merged.changedFields,
        ledgerState: saved,
        version: room.ledgerVersion,
        updatedAt: saved.updatedAt,
        ...(typeof msg.clientId === 'string' && msg.clientId ? { clientId: msg.clientId } : {}),
      };
      for (const peer of room.clients) sendJson(peer.ws, syncEv);
      return;
    }

    /* ---------- WebRTC 语音会议 & 屏幕共享信令中继 ---------- */
    if (type === 'rtc.join') {
      const activeRtcIds = new Set<string>();
      for (const c of room.clients) {
        if (c.inRtc) activeRtcIds.add(c.member.participantId);
      }
      if (!activeRtcIds.has(client.member.participantId) && activeRtcIds.size >= MAX_RTC_PEERS) {
        sendJson(client.ws, {
          type: 'error',
          code: 'room_full',
          message: `语音会议人数已达上限（${MAX_RTC_PEERS} 人）`,
        });
        return;
      }
      client.inRtc = true;
      client.member.inVoice = true;
      client.member.muted = typeof msg.muted === 'boolean' ? msg.muted : (client.member.permission === 'read_only');
      const wantsScreen = typeof msg.screenSharing === 'boolean' ? msg.screenSharing : Boolean(msg.sharingScreen);
      client.member.screenSharing = client.member.permission === 'read_only' ? false : wantsScreen;
      const outbound: CollabWsEvent = {
        type: 'rtc.join',
        sessionId: room.sessionId,
        fromId: client.member.participantId,
        displayName: client.member.displayName,
        color: client.member.color,
        muted: client.member.muted,
        screenSharing: client.member.screenSharing,
      };
      for (const peer of room.clients) {
        if (peer === client) continue;
        sendJson(peer.ws, outbound);
      }
      broadcastPresence(room);
      return;
    }

    if (type === 'rtc.leave') {
      client.inRtc = false;
      client.member.inVoice = false;
      client.member.speaking = false;
      client.member.screenSharing = false;
      const outbound: CollabWsEvent = {
        type: 'rtc.leave',
        sessionId: room.sessionId,
        fromId: client.member.participantId,
      };
      for (const peer of room.clients) {
        if (peer === client) continue;
        sendJson(peer.ws, outbound);
      }
      broadcastPresence(room);
      return;
    }

    if (type === 'rtc.offer' || type === 'rtc.answer' || type === 'rtc.ice') {
      const rawTarget = typeof msg.targetId === 'string' ? msg.targetId : typeof msg.to === 'string' ? msg.to : '';
      const targetId = rawTarget.trim();
      if (!targetId) {
        sendJson(client.ws, { type: 'error', code: 'bad_payload', message: `${type} requires targetId` });
        return;
      }
      const outbound: CollabWsEvent =
        type === 'rtc.ice'
          ? {
              type: 'rtc.ice',
              sessionId: room.sessionId,
              fromId: client.member.participantId,
              targetId,
              candidate: msg.candidate,
            }
          : {
              type,
              sessionId: room.sessionId,
              fromId: client.member.participantId,
              fromName: client.member.displayName,
              targetId,
              sdp: msg.sdp,
            };
      for (const peer of room.clients) {
        if (peer === client) continue;
        if (peer.member.participantId === targetId) {
          sendJson(peer.ws, outbound);
        }
      }
      return;
    }

    if (type === 'rtc.state') {
      if (typeof msg.joined === 'boolean') {
        if (msg.joined && !client.inRtc) {
          const activeRtcIds = new Set<string>();
          for (const c of room.clients) {
            if (c.inRtc) activeRtcIds.add(c.member.participantId);
          }
          if (!activeRtcIds.has(client.member.participantId) && activeRtcIds.size >= MAX_RTC_PEERS) {
            sendJson(client.ws, {
              type: 'error',
              code: 'room_full',
              message: `语音会议人数已达上限（${MAX_RTC_PEERS} 人）`,
            });
            return;
          }
        }
        client.inRtc = msg.joined;
        client.member.inVoice = msg.joined;
      }
      if (typeof msg.muted === 'boolean') client.member.muted = msg.muted;
      if (typeof msg.speaking === 'boolean') client.member.speaking = msg.speaking;
      const rawScreen =
        typeof msg.screenSharing === 'boolean'
          ? msg.screenSharing
          : typeof msg.sharingScreen === 'boolean'
            ? msg.sharingScreen
            : undefined;
      if (rawScreen !== undefined) {
        client.member.screenSharing = client.member.permission === 'read_only' ? false : rawScreen;
      }
      const outbound: CollabWsEvent = {
        type: 'rtc.state',
        sessionId: room.sessionId,
        fromId: client.member.participantId,
        displayName: client.member.displayName,
        color: client.member.color,
        joined: client.inRtc,
        muted: client.member.muted,
        speaking: client.member.speaking,
        screenSharing: client.member.screenSharing,
        ...(typeof msg.videoEnabled === 'boolean' ? { videoEnabled: msg.videoEnabled } : {}),
      };
      for (const peer of room.clients) {
        if (peer === client) continue;
        sendJson(peer.ws, outbound);
      }
      broadcastPresence(room);
      return;
    }

    sendJson(client.ws, { type: 'error', code: 'bad_payload', message: `unknown message type: ${type || '(empty)'}` });
  }

  function authenticateUpgrade(
    req: IncomingMessage,
    url: URL,
    sessionId: string,
  ):
    | { ok: true; member: CollabPresenceMember; rawToken: string; isGuest: boolean }
    | { ok: false; code: number; reason: string } {
    const given = extractWsToken(req, url);
    if (!given) {
      return { ok: false, code: 4401, reason: 'unauthorized' };
    }

    const row = store.get(sessionId);
    const t = now();

    // 1) 房主主令牌
    if (safeEqual(given, hostToken)) {
      if (!row) return { ok: false, code: 4404, reason: 'session_not_found' };
      if (row.workspaceId !== 'default') return { ok: false, code: 4403, reason: 'forbidden' };
      const customId = (url.searchParams.get('clientId') || url.searchParams.get('viewer') || (typeof req.headers['x-arkhe-viewer-id'] === 'string' ? req.headers['x-arkhe-viewer-id'] : '')).trim().slice(0, 80);
      const customName = (url.searchParams.get('name') || '').trim().slice(0, 40);
      const participantId = customId || row.initiatorId;
      return {
        ok: true,
        rawToken: given,
        isGuest: false,
        member: {
          participantId,
          displayName: customName || row.owner?.trim() || '发起人',
          role: 'host',
          permission: 'can_speak',
          color: colorForParticipant(participantId),
          joinedAt: t,
        },
      };
    }

    // 2) M3.5 远程隔离工作区令牌
    const wsToken = store.getWorkspaceByToken(given, t);
    if (wsToken) {
      if (!row) return { ok: false, code: 4404, reason: 'session_not_found' };
      if (row.workspaceId !== wsToken.workspaceId) return { ok: false, code: 4403, reason: 'forbidden' };
      const customName = (url.searchParams.get('name') || '').trim().slice(0, 40);
      const participantId = `ws:${wsToken.workspaceId}`;
      return {
        ok: true,
        rawToken: given,
        isGuest: false,
        member: {
          participantId,
          displayName: customName || row.owner?.trim() || wsToken.workspaceCode,
          role: 'host',
          permission: 'can_speak',
          color: colorForParticipant(participantId),
          joinedAt: t,
        },
      };
    }

    // 3) 一次性邀请核销后的来宾令牌
    const participant = store.getParticipantByAccessToken(given);
    if (participant) {
      if (!row) return { ok: false, code: 4404, reason: 'session_not_found' };
      if (participant.sessionId !== sessionId) return { ok: false, code: 4403, reason: 'forbidden' };
      const permission: CollabPermission = participant.permission === 'speak' ? 'can_speak' : 'read_only';
      return {
        ok: true,
        rawToken: given,
        isGuest: true,
        member: {
          participantId: participant.id,
          displayName: participant.displayName,
          role: 'guest',
          permission,
          color: colorForParticipant(participant.id),
          joinedAt: t,
        },
      };
    }

    return { ok: false, code: 4401, reason: 'unauthorized' };
  }

  function handleUpgrade(server: Server, req: IncomingMessage, socket: Duplex, head: Buffer): void {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const match = COLLAB_WS_PATH_RE.exec(url.pathname);
    if (!match) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const addr = server.address() as AddressInfo | null;
    const port = addr?.port ?? 8787;
    const allowLanActive = Boolean(opts.allowLan) || store.hasAnyActiveLanInviteOrSurvey(now());
    if (!isAllowedHostHeader(req.headers.host, port, allowLanActive, publicOrigin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !isAllowedOriginHeader(origin, port, origins, allowLanActive, publicOrigin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const sessionId = match[1];
    const authResult = authenticateUpgrade(req, url, sessionId);

    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!authResult.ok) {
        // 无效/越权 Token 立即以明确 WebSocket 关闭码（4401 / 4403 / 4404）断开，绝不下发任何房间数据
        ws.close(authResult.code, authResult.reason);
        return;
      }

      const room = getOrLoadRoom(sessionId);
      const preferJsonYjs = url.searchParams.get('encoding') === 'json';
      const client: CollabClient = {
        socketId: randomUUID(),
        ws,
        sessionId,
        rawToken: authResult.rawToken,
        isGuest: authResult.isGuest,
        member: authResult.member,
        inRtc: false,
        preferJsonYjs,
      };
      room.clients.add(client);

      const sessionRow = store.get(sessionId);
      const wbRow = store.getWhiteboard(sessionId);
      const yjsStateBase64 = Buffer.from(Y.encodeStateAsUpdate(room.ydoc)).toString('base64');

      // 1) 发送欢迎包 + 完整 Y.Doc 初始状态 + 当前账本状态
      sendJson(ws, {
        type: 'welcome',
        sessionId,
        self: { ...client.member },
        members: buildMembersList(room),
        ledgerState: sessionRow?.ledgerState ?? null,
        ledgerVersion: room.ledgerVersion,
        yjsStateBase64,
        sceneJson: room.sceneJson,
        whiteboardSnapshot: wbRow?.snapshot ?? null,
      });

      // 2) 同步推送一条显式 yjs.sync 事件，兼容监听独立 yjs.sync 的前端订阅器
      sendJson(ws, {
        type: 'yjs.sync',
        sessionId,
        stateBase64: yjsStateBase64,
        sceneJson: room.sceneJson,
      });

      // 3) 向全房广播在线成员变化
      broadcastPresence(room);

      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          handleBinaryYjsUpdate(room, client, data);
        } else {
          handleJsonMessage(room, client, data.toString());
        }
      });

      ws.on('close', () => {
        room.clients.delete(client);
        if (client.inRtc) {
          client.inRtc = false;
          const leaveEv: CollabWsEvent = {
            type: 'rtc.leave',
            sessionId,
            fromId: client.member.participantId,
          };
          for (const peer of room.clients) sendJson(peer.ws, leaveEv);
        }
        if (room.clients.size === 0) {
          flushRoom(room);
          room.ydoc.destroy();
          rooms.delete(sessionId);
        } else {
          broadcastPresence(room);
        }
      });

      ws.on('error', () => {
        /* 交由 close 清理 */
      });
    });
  }

  return {
    attach(server: Server) {
      server.on('upgrade', (req, socket, head) => {
        handleUpgrade(server, req, socket, head);
      });
    },

    updateParticipantPermission(sessionId: string, participantId: string, permission: CollabPermission) {
      const room = rooms.get(sessionId);
      if (!room) return;
      let changed = false;
      for (const c of room.clients) {
        if (c.member.participantId === participantId) {
          c.member.permission = permission;
          if (permission === 'read_only') {
            c.member.drawing = false;
            c.member.screenSharing = false;
          }
          changed = true;
        }
      }
      if (changed) broadcastPresence(room);
    },

    kickParticipant(sessionId: string, participantId: string) {
      const room = rooms.get(sessionId);
      if (!room) return;
      for (const c of [...room.clients]) {
        if (c.member.participantId === participantId) {
          c.ws.close(4403, 'kicked');
        }
      }
    },

    broadcastLedgerSync(sessionId, payload) {
      const room = rooms.get(sessionId);
      if (!room) return;
      room.ledgerVersion += 1;
      const ev: CollabWsEvent = {
        type: 'ledger.sync',
        sessionId,
        actorId: payload.actorId,
        actorName: payload.actorName,
        changedFields: payload.changedFields,
        ledgerState: payload.ledgerState,
        version: room.ledgerVersion,
        updatedAt: payload.ledgerState.updatedAt,
      };
      for (const c of room.clients) sendJson(c.ws, ev);
    },

    broadcastWhiteboardAnalyzed(sessionId, snapshot, messageId) {
      const room = rooms.get(sessionId);
      if (!room) return;
      const ev: CollabWsEvent = {
        type: 'whiteboard.analyzed',
        sessionId,
        snapshot,
        messageId,
      };
      for (const c of room.clients) sendJson(c.ws, ev);
    },

    flushAll() {
      for (const room of rooms.values()) {
        flushRoom(room);
      }
    },

    close() {
      for (const room of rooms.values()) {
        flushRoom(room);
        for (const c of room.clients) {
          try { c.ws.close(1001, 'server_closing'); } catch {}
        }
        room.clients.clear();
        room.ydoc.destroy();
      }
      rooms.clear();
      try { wss.close(); } catch {}
    },
  };
}
