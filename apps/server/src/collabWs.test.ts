import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { Router } from '@arkhe/seat-runtime';
import type { CollabWsEvent, SeatChannel } from '@arkhe/shared-contracts';
import { createApp, DEFAULT_BINDINGS } from './server.js';
import { Store } from './store.js';
import type { RtcEnvConfig } from './collabWs.js';

const HOST_TOKEN = 'm40-host-token-secret-0123456789';

function makeSpyChannel() {
  const prompts: Array<{ seat: string; system: string; prompt: string }> = [];
  const channel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model) => {
      prompts.push({ seat: req.seat, system: req.system, prompt: req.prompt });
      return {
        channel: 'claude-cli',
        model,
        text: JSON.stringify({
          stance: 'conditional',
          claim: '白板拆解清晰，但需先验证首批付费回款周期。',
          evidence: ['基于协同白板脱敏后的渠道与成本要点'],
          flipCondition: '拿到 3 家标杆客户预付款',
          confidence: 0.78,
        }),
        latencyMs: 2,
      };
    },
  };
  return { channel, prompts };
}

async function bootCollabServer(opts: { rtcEnv?: RtcEnvConfig; persistDebounceMs?: number } = {}) {
  const store = new Store();
  const spy = makeSpyChannel();
  const router = new Router(new Map([[spy.channel.id, spy.channel]]), DEFAULT_BINDINGS);
  const app = createApp({
    store,
    router,
    token: HOST_TOKEN,
    allowLan: true,
    lanIp: '192.168.1.90',
    collabPersistDebounceMs: opts.persistDebounceMs ?? 25,
    ...(opts.rtcEnv ? { rtcEnv: opts.rtcEnv } : {}),
  });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const port = (app.address() as AddressInfo).port;
  const httpBase = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}`;

  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(httpBase + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const txt = await res.text();
    let parsed: any = txt;
    try { parsed = JSON.parse(txt); } catch {}
    return { status: res.status, body: parsed };
  };

  const api = (method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) =>
    req(method, path, body, { 'x-arkhe-token': HOST_TOKEN, ...extraHeaders });

  const createSession = async (idea = 'M4.0 多人实时协同白板与算账验证') => {
    const res = await api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'business_pitch',
      idea,
    });
    assert.equal(res.status, 201);
    return res.body.id as string;
  };

  const inviteAndJoinGuest = async (sessionId: string, displayName: string, defaultPermission: 'read_only' | 'speak' = 'read_only') => {
    const inv = await api('POST', `/api/sessions/${sessionId}/invites`, {
      label: displayName,
      defaultPermission,
    });
    assert.equal(inv.status, 201);
    const redeemed = await req('POST', '/api/invites/redeem', {
      token: inv.body.token,
      displayName,
    });
    assert.equal(redeemed.status, 200);
    return {
      participantId: redeemed.body.participant.id as string,
      token: redeemed.body.participantToken as string,
      permission: redeemed.body.participant.permission as 'read_only' | 'speak',
    };
  };

  return {
    port,
    httpBase,
    wsBase,
    store,
    spy,
    req,
    api,
    createSession,
    inviteAndJoinGuest,
    close: () => new Promise<void>((resolve) => app.close(() => resolve())),
  };
}

interface TestWsClient {
  ws: WebSocket;
  jsonEvents: CollabWsEvent[];
  binaryFrames: Buffer[];
  waitForJson: (predicate: (ev: CollabWsEvent) => boolean, timeoutMs?: number) => Promise<CollabWsEvent>;
  waitForBinary: (timeoutMs?: number) => Promise<Buffer>;
  sendJson: (ev: Record<string, unknown>) => void;
  closeAndWait: () => Promise<{ code: number; reason: string }>;
}

function connectWs(url: string, headers?: Record<string, string>): Promise<TestWsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    const jsonEvents: CollabWsEvent[] = [];
    const binaryFrames: Buffer[] = [];
    const jsonWaiters: Array<{ pred: (ev: CollabWsEvent) => boolean; resolve: (ev: CollabWsEvent) => void }> = [];
    const binWaiters: Array<(buf: Buffer) => void> = [];
    let closedInfo: { code: number; reason: string } | null = null;
    const closeWaiters: Array<(info: { code: number; reason: string }) => void> = [];

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        const w = binWaiters.shift();
        if (w) w(buf);
        else binaryFrames.push(buf);
        return;
      }
      const ev = JSON.parse(data.toString()) as CollabWsEvent;
      const idx = jsonWaiters.findIndex((w) => w.pred(ev));
      if (idx >= 0) {
        const [w] = jsonWaiters.splice(idx, 1);
        w.resolve(ev);
      } else {
        jsonEvents.push(ev);
      }
    });

    ws.on('close', (code, reasonBuf) => {
      closedInfo = { code, reason: reasonBuf.toString() };
      while (closeWaiters.length) closeWaiters.shift()!(closedInfo);
    });

    ws.once('open', () => {
      const client: TestWsClient = {
        ws,
        jsonEvents,
        binaryFrames,
        waitForJson(pred, timeoutMs = 3000) {
          const existingIdx = jsonEvents.findIndex(pred);
          if (existingIdx >= 0) {
            const [ev] = jsonEvents.splice(existingIdx, 1);
            return Promise.resolve(ev);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const i = jsonWaiters.findIndex((w) => w.resolve === wrapped);
              if (i >= 0) jsonWaiters.splice(i, 1);
              rej(new Error(`Timed out waiting for WS JSON event (buffered: ${jsonEvents.map((e) => e.type).join(', ')})`));
            }, timeoutMs);
            const wrapped = (ev: CollabWsEvent) => {
              clearTimeout(timer);
              res(ev);
            };
            jsonWaiters.push({ pred, resolve: wrapped });
          });
        },
        waitForBinary(timeoutMs = 3000) {
          if (binaryFrames.length > 0) return Promise.resolve(binaryFrames.shift()!);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('Timed out waiting for WS binary frame')), timeoutMs);
            binWaiters.push((buf) => {
              clearTimeout(timer);
              res(buf);
            });
          });
        },
        sendJson(ev) {
          ws.send(JSON.stringify(ev));
        },
        closeAndWait() {
          if (closedInfo) return Promise.resolve(closedInfo);
          return new Promise((res) => {
            closeWaiters.push(res);
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
              ws.close();
            }
          });
        },
      };
      resolve(client);
    });

    ws.once('error', (err) => reject(err));
  });
}

function connectExpectClose(url: string): Promise<{ code: number; reason: string; receivedMessages: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let receivedMessages = 0;
    ws.on('message', () => { receivedMessages++; });
    ws.once('close', (code, reasonBuf) => {
      resolve({ code, reason: reasonBuf.toString(), receivedMessages });
    });
    ws.once('error', (err) => reject(err));
  });
}

test('M4.0 #1 鉴权门禁：无效 Token / 缺失 Token 立即返回 4401 关闭，跨房来宾被拒 4403，工作区隔离生效', async () => {
  const srv = await bootCollabServer();
  try {
    const sid1 = await srv.createSession('房间 1');
    const sid2 = await srv.createSession('房间 2');

    // 1) 无效 token -> 4401 且零数据下发
    const bad = await connectExpectClose(`${srv.wsBase}/ws/collab/${sid1}?token=definitely-invalid-token`);
    assert.equal(bad.code, 4401);
    assert.equal(bad.receivedMessages, 0);

    // 2) 缺失 token -> 4401
    const missing = await connectExpectClose(`${srv.wsBase}/ws/collab/${sid1}`);
    assert.equal(missing.code, 4401);
    assert.equal(missing.receivedMessages, 0);

    // 3) 房间 1 的来宾令牌试图连房间 2 -> 4403
    const guest1 = await srv.inviteAndJoinGuest(sid1, '小陈', 'speak');
    const crossRoom = await connectExpectClose(`${srv.wsBase}/ws/collab/${sid2}?token=${encodeURIComponent(guest1.token)}`);
    assert.equal(crossRoom.code, 4403);
    assert.equal(crossRoom.receivedMessages, 0);

    // 4) 远程工作区令牌可访问本工作区房间，但不能访问 default 工作区房间
    const wsAuth = await srv.req('POST', '/api/workspaces/auth', {
      workspaceCode: 'team-alpha',
      passcode: 'alpha-secret-999',
    });
    assert.equal(wsAuth.status, 200);
    const wsToken = wsAuth.body.workspaceToken as string;

    const wsSessRes = await srv.req('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'business_pitch',
      idea: '隔离工作区白板项目',
    }, { 'x-arkhe-token': wsToken });
    assert.equal(wsSessRes.status, 201);
    const wsSid = wsSessRes.body.id as string;

    // 跨工作区拒绝 4403
    const crossWs = await connectExpectClose(`${srv.wsBase}/ws/collab/${sid1}?token=${encodeURIComponent(wsToken)}`);
    assert.equal(crossWs.code, 4403);

    // 本工作区正常放行
    const okClient = await connectWs(`${srv.wsBase}/ws/collab/${wsSid}?token=${encodeURIComponent(wsToken)}`);
    const welcome = await okClient.waitForJson((e) => e.type === 'welcome');
    assert.equal(welcome.type, 'welcome');
    assert.equal(welcome.self.role, 'host');
    assert.equal(welcome.self.permission, 'can_speak');
    await okClient.closeAndWait();
  } finally {
    await srv.close();
  }
});

test('M4.0 #2 双客户端 Yjs 白板实时同步（JSON + 二进制）+ Awareness 光标透传 + 全员断开重连从 SQLite 恢复', async () => {
  const srv = await bootCollabServer({ persistDebounceMs: 20 });
  try {
    const sid = await srv.createSession('白板 CRDT 同步测试');
    const guest = await srv.inviteAndJoinGuest(sid, '老周', 'speak');

    const hostClient = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${HOST_TOKEN}&name=HostA`);
    await hostClient.waitForJson((e) => e.type === 'welcome');
    await hostClient.waitForJson((e) => e.type === 'yjs.sync');

    const guestClient = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(guest.token)}`);
    const guestWelcome = await guestClient.waitForJson((e) => e.type === 'welcome');
    assert.equal(guestWelcome.type, 'welcome');
    assert.equal(guestWelcome.members.length, 2);
    await guestClient.waitForJson((e) => e.type === 'yjs.sync');

    // A) JSON yjs.update 实时同步
    const docHost = new Y.Doc();
    docHost.getMap('nodes').set('n1', '获客漏斗：首月 100 线索');
    const update1 = Y.encodeStateAsUpdate(docHost);
    const scene1 = JSON.stringify({ elements: [{ id: 'n1', text: '获客漏斗：首月 100 线索' }] });
    hostClient.sendJson({
      type: 'yjs.update',
      updateBase64: Buffer.from(update1).toString('base64'),
      sceneJson: scene1,
    });

    const receivedUpdate1 = await guestClient.waitForJson((e) => e.type === 'yjs.update');
    assert.equal(receivedUpdate1.type, 'yjs.update');
    assert.equal(receivedUpdate1.sceneJson, scene1);

    const docGuest = new Y.Doc();
    Y.applyUpdate(docGuest, Buffer.from(receivedUpdate1.updateBase64, 'base64'));
    assert.equal(docGuest.getMap('nodes').get('n1'), '获客漏斗：首月 100 线索');

    // B) 二进制 Yjs 帧实时同步（guest -> host）
    docGuest.getMap('nodes').set('n2', '毛利率目标 62%');
    const update2 = Y.encodeStateAsUpdate(docGuest, Y.encodeStateVector(docHost));
    guestClient.ws.send(update2, { binary: true });

    const binReceived = await hostClient.waitForBinary();
    Y.applyUpdate(docHost, binReceived);
    assert.equal(docHost.getMap('nodes').get('n2'), '毛利率目标 62%');

    // C) Awareness 光标与绘制状态透传
    hostClient.sendJson({
      type: 'awareness.update',
      cursor: { x: 320, y: 180 },
      drawing: true,
    });
    const aw = await guestClient.waitForJson((e) => e.type === 'awareness.update');
    assert.equal(aw.type, 'awareness.update');
    assert.deepEqual(aw.cursor, { x: 320, y: 180 });
    assert.equal(aw.drawing, true);
    assert.ok(aw.color?.startsWith('#'));

    // D) 全员断开（触发即时 SQLite flush 并卸载内存 room），随后新客户端重连应从 SQLite 完整恢复 Y.Doc！
    await hostClient.closeAndWait();
    await guestClient.closeAndWait();

    // 等待服务端处理最后一个 socket 的 close 事件并完成同步 flush
    let persisted = srv.store.getWhiteboard(sid);
    for (let i = 0; i < 30 && !(persisted?.ydocState && persisted.ydocState.byteLength > 0); i++) {
      await new Promise((r) => setTimeout(r, 10));
      persisted = srv.store.getWhiteboard(sid);
    }
    assert.ok(persisted?.ydocState && persisted.ydocState.byteLength > 0, 'SQLite session_whiteboards must hold ydoc_state BLOB');
    assert.equal(persisted.sceneJson, scene1);

    const reconnected = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${HOST_TOKEN}`);
    const welcome2 = await reconnected.waitForJson((e) => e.type === 'welcome');
    assert.equal(welcome2.type, 'welcome');
    assert.equal(welcome2.sceneJson, scene1);

    const docRestored = new Y.Doc();
    Y.applyUpdate(docRestored, Buffer.from(welcome2.yjsStateBase64, 'base64'));
    assert.equal(docRestored.getMap('nodes').get('n1'), '获客漏斗：首月 100 线索');
    assert.equal(docRestored.getMap('nodes').get('n2'), '毛利率目标 62%');

    await reconnected.closeAndWait();
  } finally {
    await srv.close();
  }
});

test('M4.0 #3 read_only 只读来宾硬拦截：可接收白板/账本更新，严禁写白板（JSON+二进制）与改账本', async () => {
  const srv = await bootCollabServer({ persistDebounceMs: 20 });
  try {
    const sid = await srv.createSession('只读权限红线测试');
    const roGuest = await srv.inviteAndJoinGuest(sid, '旁听小王', 'read_only');

    const hostClient = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${HOST_TOKEN}`);
    await hostClient.waitForJson((e) => e.type === 'welcome');
    await hostClient.waitForJson((e) => e.type === 'yjs.sync');

    const roClient = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(roGuest.token)}`);
    const roWelcome = await roClient.waitForJson((e) => e.type === 'welcome');
    assert.equal(roWelcome.type, 'welcome');
    assert.equal(roWelcome.self.role, 'guest');
    assert.equal(roWelcome.self.permission, 'read_only');
    await roClient.waitForJson((e) => e.type === 'yjs.sync');

    // 1) read_only 试图发送 JSON yjs.update -> 服务端硬拦返回 error: read_only
    const evilDoc = new Y.Doc();
    evilDoc.getMap('nodes').set('hack', 'unauthorized');
    const evilUpdate = Y.encodeStateAsUpdate(evilDoc);
    roClient.sendJson({
      type: 'yjs.update',
      updateBase64: Buffer.from(evilUpdate).toString('base64'),
    });
    const err1 = await roClient.waitForJson((e) => e.type === 'error');
    assert.equal(err1.type, 'error');
    assert.equal(err1.code, 'read_only');

    // 2) read_only 试图发送二进制 Yjs 帧 -> 同样硬拦返回 error: read_only
    roClient.ws.send(evilUpdate, { binary: true });
    const err2 = await roClient.waitForJson((e) => e.type === 'error');
    assert.equal(err2.type, 'error');
    assert.equal(err2.code, 'read_only');

    // 3) read_only 试图发送 ledger.patch -> 硬拦返回 error: read_only
    roClient.sendJson({
      type: 'ledger.patch',
      patch: { unitPrice: 99999 },
    });
    const err3 = await roClient.waitForJson((e) => e.type === 'error');
    assert.equal(err3.type, 'error');
    assert.equal(err3.code, 'read_only');

    // 核实数据库账本未被污染
    assert.equal(srv.store.get(sid)?.ledgerState, null);

    // 4) 房主合法更新白板与账本 -> read_only 来宾应能正常实时收到
    const hostDoc = new Y.Doc();
    hostDoc.getMap('nodes').set('legit', '房主正版节点');
    hostClient.sendJson({
      type: 'yjs.update',
      updateBase64: Buffer.from(Y.encodeStateAsUpdate(hostDoc)).toString('base64'),
    });
    const roGotYjs = await roClient.waitForJson((e) => e.type === 'yjs.update');
    assert.equal(roGotYjs.type, 'yjs.update');
    const verifyDoc = new Y.Doc();
    Y.applyUpdate(verifyDoc, Buffer.from(roGotYjs.updateBase64, 'base64'));
    assert.equal(verifyDoc.getMap('nodes').get('legit'), '房主正版节点');
    assert.equal(verifyDoc.getMap('nodes').get('hack'), undefined);

    hostClient.sendJson({
      type: 'ledger.patch',
      patch: { unitPrice: 299, monthlyRevenue: 60000 },
    });
    const roGotLedger = await roClient.waitForJson((e) => e.type === 'ledger.sync');
    assert.equal(roGotLedger.type, 'ledger.sync');
    assert.equal(roGotLedger.ledgerState.unitPrice, 299);
    assert.equal(roGotLedger.ledgerState.monthlyRevenue, 60000);

    // 5) 房主动态放行发言权限 -> 原只读来宾立即可写
    const promote = await srv.api('POST', `/api/sessions/${sid}/participants/${encodeURIComponent(roGuest.participantId)}/permission`, {
      permission: 'speak',
    });
    assert.equal(promote.status, 200);

    roClient.sendJson({ type: 'ledger.patch', patch: { unitCost: 99 } });
    const hostGotSynced = await hostClient.waitForJson((e) => e.type === 'ledger.sync' && e.ledgerState.unitCost === 99);
    assert.equal(hostGotSynced.type, 'ledger.sync');
    assert.equal(hostGotSynced.actorName, '旁听小王');

    await hostClient.closeAndWait();
    await roClient.closeAndWait();
  } finally {
    await srv.close();
  }
});

test('M4.0 #4 12 算账小工具滑块多人实时同步：ledger.patch 与 HTTP PUT /ledger 双向同步广播并落库', async () => {
  const srv = await bootCollabServer();
  try {
    const sid = await srv.createSession('12 工具滑块实时联动');
    const partner = await srv.inviteAndJoinGuest(sid, '财务老李', 'speak');

    const cHost = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${HOST_TOKEN}&name=创始人`);
    await cHost.waitForJson((e) => e.type === 'welcome');
    const cPartner = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(partner.token)}`);
    await cPartner.waitForJson((e) => e.type === 'welcome');

    // 1) 合伙人通过 WS 调整单价和账期滑块
    cPartner.sendJson({
      type: 'ledger.patch',
      patch: {
        currency: 'CNY',
        unitPrice: 199,
        unitCost: 65,
        paybackMonths: 4.5,
        customTools: { receivableLag: { days: 45 } },
      },
    });

    const [hostSync, partnerSync] = await Promise.all([
      cHost.waitForJson((e) => e.type === 'ledger.sync'),
      cPartner.waitForJson((e) => e.type === 'ledger.sync'),
    ]);
    assert.equal(hostSync.type, 'ledger.sync');
    assert.equal(partnerSync.type, 'ledger.sync');
    assert.equal(hostSync.actorName, '财务老李');
    assert.equal(hostSync.version, 1);
    assert.ok(hostSync.changedFields.includes('unitPrice'));
    assert.ok(hostSync.changedFields.includes('paybackMonths'));
    assert.equal(hostSync.ledgerState.unitPrice, 199);
    assert.equal((hostSync.ledgerState.customTools?.receivableLag as any)?.days, 45);

    // 持久化确认
    const persisted = srv.store.get(sid)?.ledgerState;
    assert.equal(persisted?.unitPrice, 199);
    assert.equal(persisted?.unitCost, 65);

    // 2) HTTP PUT /api/sessions/:id/ledger 同样触发 WS ledger.sync 广播
    const putRes = await srv.api('PUT', `/api/sessions/${sid}/ledger`, {
      monthlyCost: 35000,
    });
    assert.equal(putRes.status, 200);
    const partnerGotHttpSync = await cPartner.waitForJson((e) => e.type === 'ledger.sync' && e.ledgerState.monthlyCost === 35000);
    assert.equal(partnerGotHttpSync.type, 'ledger.sync');
    assert.equal(partnerGotHttpSync.version, 2);
    assert.equal(partnerGotHttpSync.ledgerState.unitPrice, 199);

    await cHost.closeAndWait();
    await cPartner.closeAndWait();
  } finally {
    await srv.close();
  }
});

test('M4.0 #5 WebRTC offer/answer/ice 精确点对点路由 + 语音/共享屏幕状态 + P2P/LiveKit 配置接口', async () => {
  const srv = await bootCollabServer();
  try {
    const sid = await srv.createSession('多人语音会议与屏幕共享');
    const bob = await srv.inviteAndJoinGuest(sid, 'Bob', 'speak');
    const carol = await srv.inviteAndJoinGuest(sid, 'Carol', 'speak');

    const cHost = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${HOST_TOKEN}&clientId=host-alice&name=Alice`);
    await cHost.waitForJson((e) => e.type === 'welcome');
    const cBob = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(bob.token)}`);
    await cBob.waitForJson((e) => e.type === 'welcome');
    const cCarol = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(carol.token)}`);
    await cCarol.waitForJson((e) => e.type === 'welcome');

    // 1) rtc.join & rtc.state 广播与 presence 更新
    cHost.sendJson({ type: 'rtc.join', muted: false, screenSharing: false });
    const bobSawJoin = await cBob.waitForJson((e) => e.type === 'rtc.join');
    assert.equal(bobSawJoin.type, 'rtc.join');
    assert.equal(bobSawJoin.fromId, 'host-alice');

    cHost.sendJson({ type: 'rtc.state', speaking: true, screenSharing: true });
    const carolSawState = await cCarol.waitForJson((e) => e.type === 'rtc.state');
    assert.equal(carolSawState.type, 'rtc.state');
    assert.equal(carolSawState.screenSharing, true);

    // 2) offer / answer / ice 精确点对点路由（发给 Bob 时，Carol 绝不能收到）
    cCarol.jsonEvents.length = 0;

    cHost.sendJson({
      type: 'rtc.offer',
      targetId: bob.participantId,
      sdp: { type: 'offer', sdp: 'v=0 fake-offer-sdp' },
    });
    const bobGotOffer = await cBob.waitForJson((e) => e.type === 'rtc.offer');
    assert.equal(bobGotOffer.type, 'rtc.offer');
    assert.equal(bobGotOffer.fromId, 'host-alice');
    assert.deepEqual(bobGotOffer.sdp, { type: 'offer', sdp: 'v=0 fake-offer-sdp' });

    cBob.sendJson({
      type: 'rtc.answer',
      targetId: 'host-alice',
      sdp: { type: 'answer', sdp: 'v=0 fake-answer-sdp' },
    });
    const hostGotAnswer = await cHost.waitForJson((e) => e.type === 'rtc.answer');
    assert.equal(hostGotAnswer.type, 'rtc.answer');
    assert.equal(hostGotAnswer.fromId, bob.participantId);

    cHost.sendJson({
      type: 'rtc.ice',
      targetId: bob.participantId,
      candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.168.1.90 54321 typ host' },
    });
    const bobGotIce = await cBob.waitForJson((e) => e.type === 'rtc.ice');
    assert.equal(bobGotIce.type, 'rtc.ice');
    assert.equal(bobGotIce.fromId, 'host-alice');

    // 验证 Carol 没有收到任何发给 Bob/Alice 的 offer/answer/ice
    await new Promise((r) => setTimeout(r, 40));
    const leakedToCarol = cCarol.jsonEvents.filter(
      (e) => e.type === 'rtc.offer' || e.type === 'rtc.answer' || e.type === 'rtc.ice',
    );
    assert.equal(leakedToCarol.length, 0, 'P2P signaling must not leak to unrelated peer Carol');

    // 3) 默认 P2P ICE 配置接口
    const rtcCfg = await srv.api('GET', `/api/sessions/${sid}/rtc/config`);
    assert.equal(rtcCfg.status, 200);
    assert.equal(rtcCfg.body.mode, 'p2p_mesh');
    assert.equal(rtcCfg.body.maxPeers, 8);
    assert.equal(rtcCfg.body.wsSignalingPath, `/ws/collab/${sid}`);
    assert.ok(Array.isArray(rtcCfg.body.iceServers) && rtcCfg.body.iceServers.length > 0);

    await cHost.closeAndWait();
    await cBob.closeAndWait();
    await cCarol.closeAndWait();
  } finally {
    await srv.close();
  }

  // 4) LiveKit 自托管环境变量配置模式（签发标准 HS256 JWT，零 GPL 依赖）
  const lkSrv = await bootCollabServer({
    rtcEnv: {
      LIVEKIT_URL: 'wss://livekit.example.com',
      LIVEKIT_API_KEY: 'lk_api_key_test',
      LIVEKIT_API_SECRET: 'lk_api_secret_super_long_test_key_0123456789',
    },
  });
  try {
    const sid = await lkSrv.createSession('LiveKit 房间');
    const lkCfg = await lkSrv.api('GET', `/api/sessions/${sid}/rtc/config`);
    assert.equal(lkCfg.status, 200);
    assert.equal(lkCfg.body.mode, 'livekit');
    assert.equal(lkCfg.body.livekit.url, 'wss://livekit.example.com');
    assert.equal(lkCfg.body.livekit.roomName, `arkhe-${sid}`);
    const jwtParts = String(lkCfg.body.livekit.token).split('.');
    assert.equal(jwtParts.length, 3);
    const claims = JSON.parse(Buffer.from(jwtParts[1], 'base64url').toString('utf8'));
    assert.equal(claims.iss, 'lk_api_key_test');
    assert.equal(claims.video.room, `arkhe-${sid}`);
    assert.equal(claims.video.canPublish, true);
  } finally {
    await lkSrv.close();
  }
});

test('M4.0 #6 whiteboard/analyze 脱敏校验 + 顾问团上下文注入 + read_only 拒绝 + 私密教练零广播', async () => {
  const srv = await bootCollabServer();
  try {
    const sid = await srv.createSession('白板喂给顾问团脱敏测试');
    const roGuest = await srv.inviteAndJoinGuest(sid, '只读来宾', 'read_only');

    // 1) read_only 来宾调用 whiteboard/analyze 必须被硬拒 403
    const denied = await srv.req(
      'POST',
      `/api/sessions/${sid}/whiteboard/analyze`,
      { textElements: ['测试要点'] },
      { 'x-arkhe-token': roGuest.token },
    );
    assert.equal(denied.status, 403);

    // 建立 WS 连接验证 whiteboard.analyzed 广播（且绝不广播私密教练）
    const roWs = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(roGuest.token)}`);
    await roWs.waitForJson((e) => e.type === 'welcome');

    // 2) 房主提交含手机号、邮箱、身份证、金额、公司名、人名的白板要点并触发 @顾问团
    const res = await srv.api('POST', `/api/sessions/${sid}/whiteboard/analyze`, {
      textElements: [
        '大客户对接：王总 13800138000 / ceo@secretcorp.cn',
        '深圳云帆科技有限公司承诺首单 80万元，身份证 310101198808081234',
        '第一步：先用 2 周跑通 3 家试点客户',
      ],
      noteSummary: '陈总监要求 15天内看到回款闭环',
      question: '@管钱的人 请看这份白板，首单 80万元 够不够覆盖研发成本？',
      locale: 'zh-CN',
      triggerAdvisors: true,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(res.body.redactedCount >= 6, `expected >= 6 redactions, got ${res.body.redactedCount}`);
    assert.ok(typeof res.body.messageId === 'string' && res.body.messageId.length > 0);
    assert.equal(res.body.extractedPoints.length, 3);
    assert.ok(Array.isArray(res.body.replies) && res.body.replies.length >= 1);

    // 严格校验返回结果、快照、以及发给 LLM 的全部 prompt 中绝不含原始敏感信息
    const sensitiveTokens = [
      '13800138000',
      'ceo@secretcorp.cn',
      '310101198808081234',
      '80万元',
      '深圳云帆科技有限公司',
      '王总',
      '陈总监',
    ];
    const respBlob = JSON.stringify(res.body);
    for (const s of sensitiveTokens) {
      assert.ok(!respBlob.includes(s), `response leaked raw sensitive token: ${s}`);
    }
    assert.ok(srv.spy.prompts.length >= 1, 'advisor LLM should have been invoked');
    const llmPromptBlob = srv.spy.prompts.map((p) => `${p.system}\n${p.prompt}`).join('\n');
    for (const s of sensitiveTokens) {
      assert.ok(!llmPromptBlob.includes(s), `LLM prompt leaked raw sensitive token: ${s}`);
    }
    assert.ok(llmPromptBlob.includes('[PHONE_1]') || llmPromptBlob.includes('[AMOUNT_1]'));

    // 3) WS 收到 whiteboard.analyzed 广播，且无敏感明文
    const wbEv = await roWs.waitForJson((e) => e.type === 'whiteboard.analyzed');
    assert.equal(wbEv.type, 'whiteboard.analyzed');
    assert.equal(wbEv.messageId, res.body.messageId);
    for (const s of sensitiveTokens) {
      assert.ok(!JSON.stringify(wbEv).includes(s), `WS broadcast leaked raw sensitive token: ${s}`);
    }

    // 4) 会话快照中可读到脱敏后的 whiteboardSnapshot
    const snap = await srv.api('GET', `/api/sessions/${sid}`);
    assert.equal(snap.status, 200);
    assert.equal(snap.body.whiteboardSnapshot.extractedPoints.length, 3);

    // 5) 私密心智教练触发绝不通过 /ws/collab 广播
    await srv.api('POST', `/api/sessions/${sid}/coach/evaluate`, {
      extraUserText: '已经投入了半年时间不能白费，今晚必须全仓上！',
      clientHour: 23,
    });
    await new Promise((r) => setTimeout(r, 40));
    const leakedCoach = roWs.jsonEvents.filter((e) => String((e as any).type).includes('coach'));
    assert.equal(leakedCoach.length, 0, 'private coach notes must NEVER broadcast on /ws/collab');

    await roWs.closeAndWait();
  } finally {
    await srv.close();
  }
});

test('M4.0 #7 前后端对齐回归：presence.update(onWhiteboard) + ledger.patch(workbenchLedger+clientId) + rtc.offer(fromName)', async () => {
  const srv = await bootCollabServer();
  try {
    const sid = await srv.createSession('前后端对齐专项');
    const guest = await srv.inviteAndJoinGuest(sid, '老周', 'speak');

    const hostWs = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(HOST_TOKEN)}`);
    const guestWs = await connectWs(`${srv.wsBase}/ws/collab/${sid}?token=${encodeURIComponent(guest.token)}`);
    const hostWelcome = (await hostWs.waitForJson((e) => e.type === 'welcome')) as Extract<CollabWsEvent, { type: 'welcome' }>;
    await guestWs.waitForJson((e) => e.type === 'welcome');

    // 1) 客户端发送 presence.update(onWhiteboard: true)，服务端更新并广播含 onWhiteboard 的 members
    hostWs.sendJson({ type: 'presence.update', sessionId: sid, onWhiteboard: true });
    const pres = (await guestWs.waitForJson(
      (e) => e.type === 'presence.update' && e.members.some((m) => m.participantId === hostWelcome.self.participantId && m.onWhiteboard),
    )) as Extract<CollabWsEvent, { type: 'presence.update' }>;
    assert.equal(pres.members.some((m) => m.participantId === hostWelcome.self.participantId && m.onWhiteboard), true);

    // 2) ledger.patch 透传 customTools.workbenchLedger 与 clientId
    hostWs.sendJson({
      type: 'ledger.patch',
      clientId: 'host-tab-1',
      patch: {
        unitPrice: 660,
        customTools: { workbenchLedger: { unitPriceCny: 660, receivableDays: 55 } },
      },
    });
    const synced = (await guestWs.waitForJson(
      (e) => e.type === 'ledger.sync' && e.ledgerState.unitPrice === 660,
    )) as Extract<CollabWsEvent, { type: 'ledger.sync' }>;
    assert.equal(synced.clientId, 'host-tab-1');
    assert.equal((synced.ledgerState.customTools?.workbenchLedger as any)?.receivableDays, 55);

    // 3) rtc.offer 转发 targetId 与 fromName
    hostWs.sendJson({
      type: 'rtc.offer',
      targetId: guest.participantId,
      sdp: { type: 'offer', sdp: 'v=0' },
    });
    const offer = (await guestWs.waitForJson((e) => e.type === 'rtc.offer')) as Extract<CollabWsEvent, { type: 'rtc.offer' }>;
    assert.equal(offer.targetId, guest.participantId);
    assert.equal(offer.fromId, hostWelcome.self.participantId);
    assert.ok(typeof offer.fromName === 'string' && offer.fromName.length > 0);

    await hostWs.closeAndWait();
    await guestWs.closeAndWait();
  } finally {
    await srv.close();
  }
});
