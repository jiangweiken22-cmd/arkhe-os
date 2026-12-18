import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import * as Y from 'yjs';
import { BILINGUAL_COLLAB_M40 } from '@arkhe/i18n-locales';
import {
  applyLedgerPatchToState,
  buildCollabWsUrl,
  CollabWsClient,
  COLLAB_PARTICIPANT_TOKEN_KEY,
  COLLAB_SERVER_TOKEN_KEY,
  COLLAB_WORKSPACE_TOKEN_KEY,
  computeReconnectDelayMs,
  decodeBase64ToUint8,
  encodeUint8ToBase64,
  extractLedgerSyncPatch,
  readCollabAuthToken,
  type CollabAwarenessCursor,
  type CollabLedgerSyncEvent,
  type CollabPeerPresence,
  type RtcSignalMessage,
  type WebSocketLike,
} from './collabWsClient.js';
import {
  buildWhiteboardTemplateDrafts,
  canEditWhiteboard,
  extractWhiteboardTextNotes,
  getWhiteboardTemplates,
  readElementsFromYDoc,
  syncElementsToYDoc,
  type WhiteboardSyncElement,
} from './whiteboardTemplates.js';
import { createInitialLedgerState } from './thinkingTools.js';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const WORKBENCH_ROOT = resolve(THIS_DIR, '..');
const WORKBENCH_SRC = join(WORKBENCH_ROOT, 'src');

class FakeWebSocket implements WebSocketLike {
  readyState = 0;
  binaryType = 'arraybuffer';
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  sent: string[] = [];
  closed = false;

  constructor(readonly url: string) {}

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    this.sent.push(typeof data === 'string' ? data : '[binary]');
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  emitOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  emitJson(obj: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

test('M4.0 白板三套一键商业模板：中英文白话命名、可编辑元素生成、便签提取去重排序', () => {
  const zhTemplates = getWhiteboardTemplates('zh-CN');
  assert.deepEqual(
    zhTemplates.map((t) => t.title),
    ['九宫格生意画布', '支持 vs 风险便签墙', '客户怎么掏钱流程图'],
  );

  const enTemplates = getWhiteboardTemplates('en-US');
  assert.deepEqual(
    enTemplates.map((t) => t.title),
    ['Business Model Grid', 'Pros & Risks Wall', 'Customer Journey'],
  );

  const grid = buildWhiteboardTemplateDrafts('business_grid', 'zh-CN', 40, 40, 'g1');
  assert.equal(grid.filter((e) => e.type === 'rectangle').length, 9, '九宫格应包含 9 个可编辑格子');

  const wall = buildWhiteboardTemplateDrafts('pros_risks_wall', 'zh-CN', 40, 40, 'w1');
  assert.ok(wall.length >= 8, '便签墙应包含支持栏、风险栏、多张便签与底部验证栏');

  const journey = buildWhiteboardTemplateDrafts('customer_journey', 'en-US', 40, 40, 'j1');
  assert.equal(journey.filter((e) => e.type === 'arrow').length, 4, '5 步客户流程图应包含 4 根连接箭头');

  const notes = extractWhiteboardTextNotes([
    { id: '2', type: 'text', x: 300, y: 20, text: '第二个便签' },
    { id: '1', type: 'text', x: 40, y: 20, text: '第一个便签' },
    { id: '3', type: 'text', x: 40, y: 120, text: '第一个便签' },
    { id: '4', type: 'text', x: 40, y: 220, text: '已被删掉的便签', isDeleted: true },
  ]);
  assert.deepEqual(notes, ['第一个便签', '第二个便签']);
});

test('M4.0 白板 Yjs 双端增量同步收敛与只读来宾严格写保护', () => {
  const hostDoc = new Y.Doc();
  const peerDoc = new Y.Doc();

  const initialElements: WhiteboardSyncElement[] = [
    { id: 'note-1', type: 'rectangle', x: 10, y: 20, version: 1, versionNonce: 101, text: '首批 50 个种子客户' },
    { id: 'note-2', type: 'text', x: 200, y: 20, version: 1, versionNonce: 102, text: '停手底线 5 万' },
  ];

  // 只读来宾严禁写入 Y.Doc
  assert.equal(canEditWhiteboard(true), false);
  const blockedDelta = syncElementsToYDoc(hostDoc, initialElements, true);
  assert.equal(blockedDelta, null, 'read_only 状态下不得产生写增量');
  assert.equal(readElementsFromYDoc(hostDoc).length, 0, 'read_only 状态下 Y.Doc 必须保持不变');

  // 房主/可发言成员写入并同步到另一端
  const delta1 = syncElementsToYDoc(hostDoc, initialElements, false);
  assert.ok(delta1 && delta1.byteLength > 0);
  Y.applyUpdate(peerDoc, delta1, 'remote');

  const peerElements = readElementsFromYDoc(peerDoc);
  assert.equal(peerElements.length, 2);
  assert.deepEqual(
    peerElements.map((e) => e.id).sort(),
    ['note-1', 'note-2'],
  );

  // 无变更重复同步不产生多余增量
  const noopDelta = syncElementsToYDoc(hostDoc, initialElements, false);
  assert.equal(noopDelta, null);

  hostDoc.destroy();
  peerDoc.destroy();
});

test('M4.0 CollabWsClient：三类令牌兼容、WS URL 构造、指数退避、三路事件路由与只读拦截', () => {
  // 1. 令牌优先级兼容：server > participant > workspace
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null };
  assert.equal(readCollabAuthToken(store), null);
  mem.set(COLLAB_WORKSPACE_TOKEN_KEY, 'ws-tok');
  assert.equal(readCollabAuthToken(store), 'ws-tok');
  mem.set(COLLAB_PARTICIPANT_TOKEN_KEY, 'guest-tok');
  assert.equal(readCollabAuthToken(store), 'guest-tok');
  mem.set(COLLAB_SERVER_TOKEN_KEY, 'host-tok');
  assert.equal(readCollabAuthToken(store), 'host-tok');

  // 2. URL 与指数退避
  assert.equal(
    buildCollabWsUrl('sess/1', 'tok+1', { protocol: 'https:', host: 'app.arkhe.example' }),
    'wss://app.arkhe.example/ws/collab/sess%2F1?token=tok%2B1',
  );
  assert.equal(
    buildCollabWsUrl('s1', 't1', { protocol: 'http:', host: '127.0.0.1:5178' }),
    'ws://127.0.0.1:5178/ws/collab/s1?token=t1',
  );
  assert.equal(computeReconnectDelayMs(0), 1000);
  assert.equal(computeReconnectDelayMs(1), 1800);
  assert.equal(computeReconnectDelayMs(20), 15_000);

  // 3. Base64 编解码无损
  const sampleBytes = new Uint8Array([1, 2, 3, 250, 255, 0, 42]);
  assert.deepEqual(decodeBase64ToUint8(encodeUint8ToBase64(sampleBytes)), sampleBytes);

  // 4. 三路实时事件路由与只读拦截
  let latestSocket: FakeWebSocket | null = null;
  const client = new CollabWsClient({
    sessionId: 'sess-m40',
    peerId: 'guest-1',
    displayName: '旁听同学',
    role: 'guest_human',
    permission: 'read_only',
    token: 'guest-tok',
    wsFactory: (url) => {
      latestSocket = new FakeWebSocket(url);
      return latestSocket;
    },
    locationLike: { protocol: 'http:', host: '127.0.0.1:8787' },
  });

  const yjsEvents: Uint8Array[] = [];
  const awarenessEvents: CollabAwarenessCursor[][] = [];
  const ledgerEvents: CollabLedgerSyncEvent[] = [];
  const presenceEvents: CollabPeerPresence[][] = [];
  const rtcEvents: RtcSignalMessage[] = [];

  client.onYjsUpdate((ev) => yjsEvents.push(ev.update));
  client.onAwareness((list) => awarenessEvents.push(list));
  client.onLedgerSync((ev) => ledgerEvents.push(ev));
  client.onPresence((list) => presenceEvents.push(list));
  client.onRtcSignal((msg) => rtcEvents.push(msg));

  client.connect();
  assert.ok(latestSocket);
  const sock = latestSocket as FakeWebSocket;
  assert.equal(sock.url, 'ws://127.0.0.1:8787/ws/collab/sess-m40?token=guest-tok');
  sock.emitOpen();
  assert.equal(client.getStatus(), 'connected');
  assert.ok(sock.sent.some((s) => s.includes('"presence.update"')));
  assert.ok(sock.sent.some((s) => s.includes('"yjs.sync.request"')));

  // read_only 客户端被拦截，不得发白板或账本写包
  const sentBefore = sock.sent.length;
  assert.equal(client.sendYjsUpdate(new Uint8Array([1, 2, 3])), false);
  assert.equal(client.sendLedgerPatch({ unitPriceCny: 680 }), false);
  assert.equal(sock.sent.length, sentBefore);

  // 房主放行后可正常发送写包
  client.updateIdentity({ permission: 'speak' });
  assert.equal(client.sendYjsUpdate(new Uint8Array([9, 8, 7])), true);
  assert.equal(client.sendLedgerPatch({ unitPriceCny: 680 }), true);

  // 接收三路远端事件
  sock.emitJson({ type: 'yjs.update', clientId: 'host-c', update: encodeUint8ToBase64(new Uint8Array([4, 5])) });
  sock.emitJson({
    type: 'awareness.update',
    clientId: 'host-c',
    peerId: 'host-1',
    user: { id: 'host-1', name: '房主', color: '#3355e0', permission: 'host', cursor: { x: 120, y: 240 } },
  });
  sock.emitJson({
    type: 'ledger.sync',
    clientId: 'host-c',
    senderId: 'host-1',
    senderName: '房主',
    patch: { unitPriceCny: 520, receivableDays: 60 },
    updatedAt: 1700000100000,
  });
  sock.emitJson({
    type: 'rtc.state',
    sessionId: 'sess-m40',
    from: 'host-1',
    displayName: '房主',
    joined: true,
    muted: false,
    sharingScreen: false,
    speaking: true,
  });
  // 自发回声自动忽略
  sock.emitJson({
    type: 'ledger.sync',
    clientId: client.clientId,
    senderId: 'guest-1',
    senderName: '旁听同学',
    patch: { unitPriceCny: 999 },
  });

  assert.equal(yjsEvents.length, 1);
  assert.deepEqual(yjsEvents[0], new Uint8Array([4, 5]));
  assert.equal(awarenessEvents.at(-1)?.[0]?.displayName, '房主');
  assert.equal(ledgerEvents.length, 1);
  assert.equal(ledgerEvents[0].senderName, '房主');
  assert.equal(ledgerEvents[0].patch.unitPriceCny, 520);
  assert.equal(rtcEvents.length, 1);
  assert.equal(presenceEvents.at(-1)?.some((p) => p.peerId === 'host-1' && p.inVoice && p.speaking), true);

  client.disconnect();
  assert.equal(client.getStatus(), 'idle');
});

test('M4.0 12 工具账本差异提取与安全合并（过滤非法数字）', () => {
  const base = createInitialLedgerState({ stopLossCny: 80_000 });
  const edited = { ...base, unitPriceCny: 599, receivableDays: 75 };
  const diff = extractLedgerSyncPatch(base, edited);
  assert.deepEqual(diff, { unitPriceCny: 599, receivableDays: 75 });
  assert.equal(extractLedgerSyncPatch(base, { ...base }), null);

  const merged = applyLedgerPatchToState(base, {
    unitPriceCny: 599,
    receivableDays: Number.NaN,
    payableDays: 45,
  });
  assert.equal(merged.unitPriceCny, 599);
  assert.equal(merged.receivableDays, base.receivableDays, 'NaN 必须被过滤');
  assert.equal(merged.payableDays, 45);
});

test('M4.0 反技术黑话红线：新增白板/语音/联动文案严禁出现 WebRTC/CRDT/Yjs/ICE/SDP/Canvas/KPI/ROI', () => {
  const extraBanned = ['WebRTC', 'CRDT', 'Yjs', 'ICE', 'SDP', 'Canvas', 'KPI', 'ROI', 'Excalidraw'];
  const serialized = JSON.stringify(BILINGUAL_COLLAB_M40);
  for (const term of extraBanned) {
    const re = new RegExp(`(?<![A-Za-z0-9])${term}(?![A-Za-z0-9])`, 'i');
    assert.equal(re.test(serialized), false, `BILINGUAL_COLLAB_M40 不得包含技术黑话: ${term}`);
  }

  // 确认 CollabWhiteboardPanel.tsx 严格通过 React.lazy 加载，不静态引入 @excalidraw/excalidraw
  const panelSrc = readFileSync(join(WORKBENCH_SRC, 'CollabWhiteboardPanel.tsx'), 'utf8');
  assert.ok(panelSrc.includes("lazy(() => import('./CollabWhiteboardInner'))"));
  assert.equal(panelSrc.includes('@excalidraw/excalidraw'), false, '壳层组件严禁静态引入 Excalidraw');
});

test('M4.0 真组件渲染：关闭白板时不渲染内层、只读来宾滑块禁用并显示联动提示、语音条无媒体环境零异常', async () => {
  const viteServer = await createViteServer({
    root: WORKBENCH_ROOT,
    configFile: false,
    logLevel: 'silent',
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });

  try {
    const [wbMod, voiceMod, toolsMod] = await Promise.all([
      viteServer.ssrLoadModule('/src/CollabWhiteboardPanel.tsx'),
      viteServer.ssrLoadModule('/src/VoiceMeetingBar.tsx'),
      viteServer.ssrLoadModule('/src/ThinkingToolsPanel.tsx'),
    ]);

    // 1. 白板关闭时返回空字符串，首屏零渲染
    const closedBoardHtml = renderToStaticMarkup(
      React.createElement(wbMod.CollabWhiteboardPanel, {
        open: false,
        sessionId: 's-1',
        collabClient: null,
        collabStatus: 'idle',
        peers: [],
        readOnly: false,
        theme: 'light',
        wide: false,
        onToggleWide: () => {},
        onClose: () => {},
      }),
    );
    assert.equal(closedBoardHtml, '');

    // 2. 语音开会条在无浏览器媒体 API 环境下安全渲染极简胶囊
    const voiceHtml = renderToStaticMarkup(
      React.createElement(voiceMod.VoiceMeetingBar, {
        sessionId: 's-1',
        collabClient: null,
        peers: [
          {
            peerId: 'p2',
            displayName: '老周',
            role: 'guest_human',
            permission: 'speak',
            color: '#1d8049',
            online: true,
            inVoice: true,
            speaking: true,
            updatedAt: Date.now(),
          },
        ],
        selfPeer: { id: 'host-1', name: '房主', color: '#3355e0' },
      }),
    );
    assert.ok(voiceHtml.includes('语音开会'));
    assert.ok(voiceHtml.includes('老周'));
    assert.ok(voiceHtml.includes('is-speaking'));

    // 3. ThinkingToolsPanel 只读旁听 + 远端同步轻提示
    const ledger = createInitialLedgerState({ stopLossCny: 60_000 });
    const toolsHtml = renderToStaticMarkup(
      React.createElement(toolsMod.ThinkingToolsPanel, {
        idea: '开一家社区咖啡店',
        ledger,
        onLedgerChange: () => {},
        readOnly: true,
        remoteUpdatedBy: '老周',
        liveSynced: true,
      }),
    );
    assert.ok(toolsHtml.includes('老周 刚刚调整了数字'));
    assert.ok(toolsHtml.includes('data-ledger-readonly="true"'));
    assert.ok(toolsHtml.includes('disabled=""'));
  } finally {
    await viteServer.close();
  }
});
