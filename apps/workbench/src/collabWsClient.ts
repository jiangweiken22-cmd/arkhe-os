/**
 * M4.0 多人实时协同 WebSocket 客户端（纯浏览器/Node 双环境兼容，带指数退避重连与优雅离线降级）。
 * 统一承载三路实时事件：
 *  1. Yjs 协同白板增量同步与 Awareness 彩色光标
 *  2. 12 个算账小工具滑块多人联动（ledger.patch / ledger.sync）
 *  3. 在线成员状态（presence.update）与房间语音/屏幕共享信令（rtc.offer / rtc.answer / rtc.ice / rtc.state）
 */
import type { SingleLedgerState } from './thinkingTools.js';

export const COLLAB_SERVER_TOKEN_KEY = 'arkhe.server.token';
export const COLLAB_PARTICIPANT_TOKEN_KEY = 'arkhe.participant.token';
export const COLLAB_WORKSPACE_TOKEN_KEY = 'arkhe.workspace.token';

export type CollabConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';

export type CollabPermission = 'host' | 'speak' | 'read_only';

export interface CollabPeerPresence {
  peerId: string;
  displayName: string;
  role: 'host' | 'guest_human';
  permission: CollabPermission;
  color: string;
  online: boolean;
  inVoice?: boolean;
  muted?: boolean;
  sharingScreen?: boolean;
  speaking?: boolean;
  onWhiteboard?: boolean;
  updatedAt: number;
}

export interface CollabAwarenessCursor {
  peerId: string;
  clientId: string;
  displayName: string;
  color: string;
  permission: CollabPermission;
  cursor: { x: number; y: number } | null;
  selectedIds?: string[];
  updatedAt: number;
}

export interface CollabLedgerSyncEvent {
  patch: Partial<SingleLedgerState>;
  senderId: string;
  senderName: string;
  clientId?: string;
  updatedAt: number;
}

export interface RtcSdpPayload {
  type: 'offer' | 'answer' | 'pranswer' | 'rollback';
  sdp?: string;
}

export interface RtcIceCandidatePayload {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type RtcSignalMessage =
  | {
      type: 'rtc.offer';
      sessionId: string;
      from: string;
      to: string;
      fromName?: string;
      sdp: RtcSdpPayload;
      ts?: number;
    }
  | {
      type: 'rtc.answer';
      sessionId: string;
      from: string;
      to: string;
      fromName?: string;
      sdp: RtcSdpPayload;
      ts?: number;
    }
  | {
      type: 'rtc.ice';
      sessionId: string;
      from: string;
      to: string;
      candidate: RtcIceCandidatePayload;
      ts?: number;
    }
  | {
      type: 'rtc.state';
      sessionId: string;
      from: string;
      displayName: string;
      color?: string;
      joined: boolean;
      muted: boolean;
      sharingScreen: boolean;
      speaking: boolean;
      ts?: number;
    };

export interface CollabYjsUpdateEvent {
  update: Uint8Array;
  senderId?: string;
  clientId?: string;
  isFullSync?: boolean;
}

export interface WebSocketLike {
  readonly readyState: number;
  binaryType: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

const WS_OPEN = 1;
const FATAL_CLOSE_CODES = new Set([1008, 4001, 4003, 4004]);

const PEER_COLORS = [
  '#3355e0',
  '#1d8049',
  '#c96a16',
  '#8c3fd8',
  '#0f7c8a',
  '#c9385f',
  '#4e6f18',
  '#2d6cb5',
] as const;

export function pickPeerColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

export function readCollabAuthToken(storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    const store = storage ?? (globalThis as { sessionStorage?: Pick<Storage, 'getItem'> }).sessionStorage;
    if (!store) return null;
    const raw =
      store.getItem(COLLAB_SERVER_TOKEN_KEY) ??
      store.getItem(COLLAB_PARTICIPANT_TOKEN_KEY) ??
      store.getItem(COLLAB_WORKSPACE_TOKEN_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function buildCollabWsUrl(
  sessionId: string,
  token: string,
  loc?: { protocol?: string; host?: string } | null,
): string {
  const effectiveLoc =
    loc ?? (globalThis as { location?: { protocol?: string; host?: string } }).location ?? null;
  const proto = effectiveLoc?.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = effectiveLoc?.host || '127.0.0.1:8787';
  return `${proto}//${host}/ws/collab/${encodeURIComponent(sessionId)}?token=${encodeURIComponent(token)}`;
}

export function computeReconnectDelayMs(attempt: number, baseMs = 1000, maxMs = 15_000): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, Math.round(baseMs * Math.pow(1.8, safeAttempt)));
}

export function encodeUint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeBase64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function coerceBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (typeof raw === 'string' && raw.length > 0) {
    try {
      return decodeBase64ToUint8(raw);
    } catch {
      return null;
    }
  }
  if (Array.isArray(raw) && raw.every((n) => typeof n === 'number')) {
    return new Uint8Array(raw);
  }
  return null;
}

const NUMERIC_LEDGER_KEYS: readonly (keyof SingleLedgerState)[] = [
  'unitPriceCny',
  'unitCostCny',
  'monthlyVolume',
  'monthlyFixedCostCny',
  'initialInvestCny',
  'stopLossCny',
  'receivableDays',
  'payableDays',
  'inventoryDays',
  'successProbPct',
  'revenueDeltaPct',
  'costDeltaPct',
  'keepCurrentAnnualProfitCny',
  'optimismMarginPct',
  'sevenStepIndex',
];

/** 提取两个账本状态之间的增量 patch，避免无变化时发空包。 */
export function extractLedgerSyncPatch(
  prev: SingleLedgerState,
  next: SingleLedgerState,
): Partial<SingleLedgerState> | null {
  const patch: Record<string, unknown> = {};
  let changed = false;

  for (const key of NUMERIC_LEDGER_KEYS) {
    if (prev[key] !== next[key]) {
      patch[key] = next[key];
      changed = true;
    }
  }
  if (JSON.stringify(prev.moatFlags) !== JSON.stringify(next.moatFlags)) {
    patch.moatFlags = [...next.moatFlags];
    changed = true;
  }
  if (JSON.stringify(prev.jumpFlags) !== JSON.stringify(next.jumpFlags)) {
    patch.jumpFlags = { ...next.jumpFlags };
    changed = true;
  }
  if (JSON.stringify(prev.partners) !== JSON.stringify(next.partners)) {
    patch.partners = next.partners.map((p) => ({ ...p }));
    changed = true;
  }
  if (JSON.stringify(prev.features) !== JSON.stringify(next.features)) {
    patch.features = next.features.map((f) => ({ ...f }));
    changed = true;
  }

  return changed ? (patch as Partial<SingleLedgerState>) : null;
}

/** 将远端收到的 ledger.sync 增量安全合入本地 SingleLedgerState（过滤非法数值）。 */
export function applyLedgerPatchToState(
  prev: SingleLedgerState,
  patch: Partial<SingleLedgerState> | null | undefined,
): SingleLedgerState {
  if (!patch || typeof patch !== 'object') return prev;
  const next: SingleLedgerState = { ...prev };
  const target = next as unknown as Record<string, unknown>;
  const src = patch as unknown as Record<string, unknown>;

  for (const key of NUMERIC_LEDGER_KEYS) {
    const val = src[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      target[key] = val;
    }
  }
  if (Array.isArray(patch.moatFlags) && patch.moatFlags.length === 7 && patch.moatFlags.every((v) => typeof v === 'boolean')) {
    next.moatFlags = [...patch.moatFlags] as SingleLedgerState['moatFlags'];
  }
  if (patch.jumpFlags && typeof patch.jumpFlags === 'object') {
    next.jumpFlags = {
      newCustomer: typeof patch.jumpFlags.newCustomer === 'boolean' ? patch.jumpFlags.newCustomer : prev.jumpFlags.newCustomer,
      newProduct: typeof patch.jumpFlags.newProduct === 'boolean' ? patch.jumpFlags.newProduct : prev.jumpFlags.newProduct,
      newRegion: typeof patch.jumpFlags.newRegion === 'boolean' ? patch.jumpFlags.newRegion : prev.jumpFlags.newRegion,
    };
  }
  if (Array.isArray(patch.partners) && patch.partners.length > 0) {
    next.partners = patch.partners.map((p) => ({ ...p }));
  }
  if (Array.isArray(patch.features) && patch.features.length > 0) {
    next.features = patch.features.map((f) => ({ ...f }));
  }
  return next;
}

export interface CollabWsClientOptions {
  sessionId: string;
  peerId: string;
  displayName: string;
  role: 'host' | 'guest_human';
  permission: CollabPermission;
  color?: string;
  token?: string | null;
  maxReconnectAttempts?: number;
  ledgerDebounceMs?: number;
  wsFactory?: WebSocketFactory;
  locationLike?: { protocol?: string; host?: string };
}

type Unsubscribe = () => void;

export class CollabWsClient {
  readonly sessionId: string;
  readonly clientId: string;

  private peerId: string;
  private displayName: string;
  private role: 'host' | 'guest_human';
  private permission: CollabPermission;
  private color: string;
  private explicitToken: string | null;
  private maxReconnectAttempts: number;
  private ledgerDebounceMs: number;
  private wsFactory: WebSocketFactory | null;
  private locationLike?: { protocol?: string; host?: string };

  private ws: WebSocketLike | null = null;
  private status: CollabConnectionStatus = 'idle';
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private ledgerDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLedgerPatch: Partial<SingleLedgerState> | null = null;
  private closedByUser = false;

  private peersMap = new Map<string, CollabPeerPresence>();
  private awarenessMap = new Map<string, CollabAwarenessCursor>();
  private selfPresenceExtra: Partial<CollabPeerPresence> = {};

  private statusListeners = new Set<(status: CollabConnectionStatus) => void>();
  private yjsListeners = new Set<(ev: CollabYjsUpdateEvent) => void>();
  private awarenessListeners = new Set<(cursors: CollabAwarenessCursor[]) => void>();
  private ledgerListeners = new Set<(ev: CollabLedgerSyncEvent) => void>();
  private presenceListeners = new Set<(peers: CollabPeerPresence[]) => void>();
  private rtcListeners = new Set<(msg: RtcSignalMessage) => void>();

  constructor(opts: CollabWsClientOptions) {
    this.sessionId = opts.sessionId;
    this.peerId = opts.peerId;
    this.displayName = opts.displayName;
    this.role = opts.role;
    this.permission = opts.permission;
    this.color = opts.color ?? pickPeerColor(opts.peerId || opts.displayName);
    this.explicitToken = opts.token ?? null;
    this.maxReconnectAttempts = opts.maxReconnectAttempts ?? 6;
    this.ledgerDebounceMs = opts.ledgerDebounceMs ?? 180;
    this.wsFactory = opts.wsFactory ?? null;
    this.locationLike = opts.locationLike;
    this.clientId = `${opts.peerId}-${Math.random().toString(36).slice(2, 8)}`;
  }

  getStatus(): CollabConnectionStatus {
    return this.status;
  }

  getPeerId(): string {
    return this.peerId;
  }

  getDisplayName(): string {
    return this.displayName;
  }

  getColor(): string {
    return this.color;
  }

  isReadOnly(): boolean {
    return this.permission === 'read_only';
  }

  getPeers(): CollabPeerPresence[] {
    return [...this.peersMap.values()];
  }

  getAwareness(): CollabAwarenessCursor[] {
    return [...this.awarenessMap.values()];
  }

  updateIdentity(patch: {
    peerId?: string;
    displayName?: string;
    role?: 'host' | 'guest_human';
    permission?: CollabPermission;
  }): void {
    if (patch.peerId) this.peerId = patch.peerId;
    if (patch.displayName) this.displayName = patch.displayName;
    if (patch.role) this.role = patch.role;
    if (patch.permission) this.permission = patch.permission;
    if (this.status === 'connected') {
      this.sendPresence({});
    }
  }

  connect(): void {
    this.closedByUser = false;
    if (this.ws && this.ws.readyState === WS_OPEN) return;

    const token = this.explicitToken ?? readCollabAuthToken();
    if (!token) {
      this.setStatus('offline');
      return;
    }

    const factory =
      this.wsFactory ??
      (typeof WebSocket !== 'undefined' ? (url: string) => new WebSocket(url) as unknown as WebSocketLike : null);

    if (!factory) {
      this.setStatus('offline');
      return;
    }

    this.clearReconnectTimer();
    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    let socket: WebSocketLike;
    try {
      const url = buildCollabWsUrl(this.sessionId, token, this.locationLike);
      socket = factory(url);
      socket.binaryType = 'arraybuffer';
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.setStatus('connected');
      this.sendPresence({});
      this.requestYjsSync();
      this.startHeartbeat();
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      this.handleRawMessage(ev.data);
    };

    socket.onerror = () => {
      // 优雅降级：错误统一在 onclose 中进入指数退避重连，绝不抛未捕获异常
    };

    socket.onclose = (ev) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();
      if (this.closedByUser) {
        this.setStatus('idle');
        return;
      }
      if (ev?.code && FATAL_CLOSE_CODES.has(ev.code)) {
        this.setStatus('offline');
        return;
      }
      this.scheduleReconnect();
    };
  }

  disconnect(): void {
    this.closedByUser = true;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    if (this.ledgerDebounceTimer) {
      clearTimeout(this.ledgerDebounceTimer);
      this.ledgerDebounceTimer = null;
    }
    this.pendingLedgerPatch = null;
    if (this.ws) {
      try {
        this.ws.close(1000, 'client_disconnect');
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    this.peersMap.clear();
    this.awarenessMap.clear();
    this.setStatus('idle');
  }

  /* ---------- 订阅 API ---------- */

  onStatus(fn: (status: CollabConnectionStatus) => void): Unsubscribe {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  onYjsUpdate(fn: (ev: CollabYjsUpdateEvent) => void): Unsubscribe {
    this.yjsListeners.add(fn);
    return () => this.yjsListeners.delete(fn);
  }

  onAwareness(fn: (cursors: CollabAwarenessCursor[]) => void): Unsubscribe {
    this.awarenessListeners.add(fn);
    return () => this.awarenessListeners.delete(fn);
  }

  onLedgerSync(fn: (ev: CollabLedgerSyncEvent) => void): Unsubscribe {
    this.ledgerListeners.add(fn);
    return () => this.ledgerListeners.delete(fn);
  }

  onPresence(fn: (peers: CollabPeerPresence[]) => void): Unsubscribe {
    this.presenceListeners.add(fn);
    return () => this.presenceListeners.delete(fn);
  }

  onRtcSignal(fn: (msg: RtcSignalMessage) => void): Unsubscribe {
    this.rtcListeners.add(fn);
    return () => this.rtcListeners.delete(fn);
  }

  /* ---------- 发送 API ---------- */

  sendYjsUpdate(update: Uint8Array): boolean {
    if (this.isReadOnly() || update.byteLength === 0) return false;
    return this.sendJson({
      type: 'yjs.update',
      sessionId: this.sessionId,
      clientId: this.clientId,
      senderId: this.peerId,
      senderName: this.displayName,
      update: encodeUint8ToBase64(update),
      ts: Date.now(),
    });
  }

  requestYjsSync(stateVector?: Uint8Array): boolean {
    return this.sendJson({
      type: 'yjs.sync.request',
      sessionId: this.sessionId,
      clientId: this.clientId,
      senderId: this.peerId,
      ...(stateVector ? { stateVector: encodeUint8ToBase64(stateVector) } : {}),
      ts: Date.now(),
    });
  }

  sendAwareness(cursor: { x: number; y: number } | null, selectedIds?: string[]): boolean {
    return this.sendJson({
      type: 'awareness.update',
      sessionId: this.sessionId,
      clientId: this.clientId,
      peerId: this.peerId,
      user: {
        id: this.peerId,
        name: this.displayName,
        color: this.color,
        permission: this.permission,
        cursor,
        ...(selectedIds ? { selectedIds } : {}),
      },
      ts: Date.now(),
    });
  }

  sendLedgerPatch(patch: Partial<SingleLedgerState>, senderName?: string): boolean {
    if (this.isReadOnly()) return false;
    return this.sendJson({
      type: 'ledger.patch',
      sessionId: this.sessionId,
      clientId: this.clientId,
      senderId: this.peerId,
      senderName: senderName ?? this.displayName,
      patch,
      updatedAt: Date.now(),
    });
  }

  sendLedgerPatchDebounced(patch: Partial<SingleLedgerState>, senderName?: string): void {
    if (this.isReadOnly()) return;
    this.pendingLedgerPatch = { ...(this.pendingLedgerPatch ?? {}), ...patch };
    if (this.ledgerDebounceTimer) clearTimeout(this.ledgerDebounceTimer);
    this.ledgerDebounceTimer = setTimeout(() => {
      const toSend = this.pendingLedgerPatch;
      this.pendingLedgerPatch = null;
      this.ledgerDebounceTimer = null;
      if (toSend) {
        this.sendLedgerPatch(toSend, senderName);
      }
    }, this.ledgerDebounceMs);
  }

  sendPresence(extra: Partial<Pick<CollabPeerPresence, 'inVoice' | 'muted' | 'sharingScreen' | 'speaking' | 'onWhiteboard'>>): boolean {
    this.selfPresenceExtra = { ...this.selfPresenceExtra, ...extra };
    return this.sendJson({
      type: 'presence.update',
      sessionId: this.sessionId,
      clientId: this.clientId,
      peerId: this.peerId,
      displayName: this.displayName,
      role: this.role,
      permission: this.permission,
      color: this.color,
      online: true,
      ...this.selfPresenceExtra,
      updatedAt: Date.now(),
    });
  }

  sendRtcOffer(to: string, sdp: RtcSdpPayload): boolean {
    return this.sendJson({
      type: 'rtc.offer',
      sessionId: this.sessionId,
      from: this.peerId,
      fromName: this.displayName,
      to,
      sdp,
      ts: Date.now(),
    });
  }

  sendRtcAnswer(to: string, sdp: RtcSdpPayload): boolean {
    return this.sendJson({
      type: 'rtc.answer',
      sessionId: this.sessionId,
      from: this.peerId,
      fromName: this.displayName,
      to,
      sdp,
      ts: Date.now(),
    });
  }

  sendRtcIce(to: string, candidate: RtcIceCandidatePayload): boolean {
    return this.sendJson({
      type: 'rtc.ice',
      sessionId: this.sessionId,
      from: this.peerId,
      to,
      candidate,
      ts: Date.now(),
    });
  }

  sendRtcState(state: { joined: boolean; muted: boolean; sharingScreen: boolean; speaking: boolean }): boolean {
    this.selfPresenceExtra = {
      ...this.selfPresenceExtra,
      inVoice: state.joined,
      muted: state.muted,
      sharingScreen: state.sharingScreen,
      speaking: state.speaking,
    };
    return this.sendJson({
      type: 'rtc.state',
      sessionId: this.sessionId,
      from: this.peerId,
      displayName: this.displayName,
      color: this.color,
      ...state,
      ts: Date.now(),
    });
  }

  /* ---------- 内部消息路由 ---------- */

  private sendJson(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private setStatus(next: CollabConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const fn of this.statusListeners) {
      try {
        fn(next);
      } catch {
        /* ignore listener errors */
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.setStatus('offline');
      return;
    }
    const baseDelay = computeReconnectDelayMs(this.reconnectAttempts);
    const jitter = Math.round(Math.random() * 250);
    this.reconnectAttempts += 1;
    this.setStatus('reconnecting');
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, baseDelay + jitter);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WS_OPEN) {
        this.sendPresence({});
      }
    }, 20_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private handleRawMessage(raw: unknown): void {
    // 兼容后端直接推二进制 Yjs 帧
    const binary = coerceBytes(raw);
    if (binary && !(typeof raw === 'string')) {
      for (const fn of this.yjsListeners) {
        fn({ update: binary });
      }
      return;
    }

    if (typeof raw !== 'string') return;
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    const msgClientId = typeof msg.clientId === 'string' ? msg.clientId : undefined;
    if (msgClientId && msgClientId === this.clientId && type !== 'presence.update' && type !== 'presence.snapshot') {
      return;
    }

    switch (type) {
      case 'yjs.update':
      case 'yjs.sync':
      case 'yjs.sync.response': {
        const update = coerceBytes(msg.update ?? msg.state ?? msg.data);
        if (!update || update.byteLength === 0) return;
        for (const fn of this.yjsListeners) {
          fn({
            update,
            senderId: typeof msg.senderId === 'string' ? msg.senderId : undefined,
            clientId: msgClientId,
            isFullSync: type !== 'yjs.update',
          });
        }
        break;
      }

      case 'awareness.update':
      case 'awareness.state': {
        this.handleAwarenessMessage(msg);
        break;
      }

      case 'ledger.sync':
      case 'ledger.patch': {
        const patch = (msg.patch ?? msg.ledger ?? msg.state) as Partial<SingleLedgerState> | undefined;
        if (!patch || typeof patch !== 'object') return;
        const senderId = typeof msg.senderId === 'string' ? msg.senderId : typeof msg.from === 'string' ? msg.from : 'peer';
        if (senderId === this.peerId && !msgClientId) return;
        const senderName =
          typeof msg.senderName === 'string' && msg.senderName.trim()
            ? msg.senderName.trim()
            : typeof msg.displayName === 'string' && msg.displayName.trim()
              ? msg.displayName.trim()
              : this.peersMap.get(senderId)?.displayName ?? '队友';
        const updatedAt = typeof msg.updatedAt === 'number' ? msg.updatedAt : Date.now();
        for (const fn of this.ledgerListeners) {
          fn({ patch, senderId, senderName, clientId: msgClientId, updatedAt });
        }
        break;
      }

      case 'presence.update':
      case 'presence.snapshot':
      case 'presence.leave': {
        this.handlePresenceMessage(type, msg);
        break;
      }

      case 'rtc.offer':
      case 'rtc.answer':
      case 'rtc.ice':
      case 'rtc.state': {
        if (type === 'rtc.state') {
          const from = typeof msg.from === 'string' ? msg.from : '';
          if (from) {
            const existing = this.peersMap.get(from);
            this.peersMap.set(from, {
              peerId: from,
              displayName:
                typeof msg.displayName === 'string'
                  ? msg.displayName
                  : existing?.displayName ?? from,
              role: existing?.role ?? 'guest_human',
              permission: existing?.permission ?? 'speak',
              color: typeof msg.color === 'string' ? msg.color : existing?.color ?? pickPeerColor(from),
              online: true,
              inVoice: Boolean(msg.joined),
              muted: Boolean(msg.muted),
              sharingScreen: Boolean(msg.sharingScreen),
              speaking: Boolean(msg.speaking),
              onWhiteboard: existing?.onWhiteboard,
              updatedAt: Date.now(),
            });
            this.emitPresence();
          }
        }
        for (const fn of this.rtcListeners) {
          fn(msg as unknown as RtcSignalMessage);
        }
        break;
      }
    }
  }

  private handleAwarenessMessage(msg: Record<string, unknown>): void {
    const list = Array.isArray(msg.peers) ? msg.peers : Array.isArray(msg.states) ? msg.states : null;
    if (list) {
      for (const item of list) {
        if (item && typeof item === 'object') {
          this.ingestSingleAwareness(item as Record<string, unknown>);
        }
      }
    } else {
      this.ingestSingleAwareness(msg);
    }
    const now = Date.now();
    for (const [key, item] of this.awarenessMap.entries()) {
      if (now - item.updatedAt > 45_000) {
        this.awarenessMap.delete(key);
      }
    }
    const snapshot = [...this.awarenessMap.values()];
    for (const fn of this.awarenessListeners) {
      fn(snapshot);
    }
  }

  private ingestSingleAwareness(entry: Record<string, unknown>): void {
    const user = (entry.user && typeof entry.user === 'object' ? entry.user : entry) as Record<string, unknown>;
    const peerId = typeof entry.peerId === 'string' ? entry.peerId : typeof user.id === 'string' ? user.id : '';
    const clientId = typeof entry.clientId === 'string' ? entry.clientId : peerId;
    if (!peerId || clientId === this.clientId) return;
    const cursorRaw = user.cursor as { x?: unknown; y?: unknown } | null | undefined;
    const cursor =
      cursorRaw && typeof cursorRaw.x === 'number' && typeof cursorRaw.y === 'number'
        ? { x: cursorRaw.x, y: cursorRaw.y }
        : null;
    this.awarenessMap.set(clientId, {
      peerId,
      clientId,
      displayName: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : peerId,
      color: typeof user.color === 'string' ? user.color : pickPeerColor(peerId),
      permission:
        user.permission === 'host' || user.permission === 'speak' || user.permission === 'read_only'
          ? user.permission
          : 'speak',
      cursor,
      selectedIds: Array.isArray(user.selectedIds)
        ? user.selectedIds.filter((s): s is string => typeof s === 'string')
        : undefined,
      updatedAt: Date.now(),
    });
  }

  private handlePresenceMessage(type: string, msg: Record<string, unknown>): void {
    if (type === 'presence.leave') {
      const peerId = typeof msg.peerId === 'string' ? msg.peerId : typeof msg.id === 'string' ? msg.id : '';
      if (peerId) {
        this.peersMap.delete(peerId);
        for (const [cid, cur] of this.awarenessMap.entries()) {
          if (cur.peerId === peerId) this.awarenessMap.delete(cid);
        }
        this.emitPresence();
        for (const fn of this.awarenessListeners) fn([...this.awarenessMap.values()]);
      }
      return;
    }

    if (Array.isArray(msg.peers)) {
      const nextMap = new Map<string, CollabPeerPresence>();
      for (const raw of msg.peers) {
        const parsed = this.parsePeerRecord(raw);
        if (parsed) nextMap.set(parsed.peerId, parsed);
      }
      this.peersMap = nextMap;
      this.emitPresence();
      return;
    }

    const single = this.parsePeerRecord(msg);
    if (single) {
      if (single.online === false) {
        this.peersMap.delete(single.peerId);
      } else {
        this.peersMap.set(single.peerId, single);
      }
      this.emitPresence();
    }
  }

  private parsePeerRecord(raw: unknown): CollabPeerPresence | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const peerId = typeof r.peerId === 'string' ? r.peerId : typeof r.id === 'string' ? r.id : '';
    if (!peerId) return null;
    const prev = this.peersMap.get(peerId);
    const displayName =
      typeof r.displayName === 'string' && r.displayName.trim()
        ? r.displayName.trim()
        : typeof r.name === 'string' && r.name.trim()
          ? r.name.trim()
          : prev?.displayName ?? peerId;
    const permission: CollabPermission =
      r.permission === 'host' || r.permission === 'speak' || r.permission === 'read_only'
        ? r.permission
        : prev?.permission ?? (r.role === 'host' ? 'host' : 'speak');
    return {
      peerId,
      displayName,
      role: r.role === 'host' ? 'host' : 'guest_human',
      permission,
      color: typeof r.color === 'string' ? r.color : prev?.color ?? pickPeerColor(peerId),
      online: r.online !== false,
      inVoice: typeof r.inVoice === 'boolean' ? r.inVoice : prev?.inVoice,
      muted: typeof r.muted === 'boolean' ? r.muted : prev?.muted,
      sharingScreen: typeof r.sharingScreen === 'boolean' ? r.sharingScreen : prev?.sharingScreen,
      speaking: typeof r.speaking === 'boolean' ? r.speaking : prev?.speaking,
      onWhiteboard: typeof r.onWhiteboard === 'boolean' ? r.onWhiteboard : prev?.onWhiteboard,
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
    };
  }

  private emitPresence(): void {
    const list = [...this.peersMap.values()];
    for (const fn of this.presenceListeners) {
      fn(list);
    }
  }
}
