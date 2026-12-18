import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type { AddressInfo } from 'node:net';
import type { ChannelId, SeatCallRequest, SeatChannel, ServerEvent } from '@arkhe/shared-contracts';
import { CassetteChannel, ChannelError, OrcadRuntimeClient, Router, type CaseFixture } from '@arkhe/seat-runtime';
import { createApp, DEFAULT_BINDINGS, resolveOrCreateServerToken, type AppOptions } from './server.js';
import { Store } from './store.js';

const root = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const fixtures: CaseFixture[] = ['golden', 'adversarial'].flatMap(d =>
  readdirSync(root + d).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(`${root}${d}/${f}`, 'utf8'))));
const TOKEN = 't'.repeat(64);

async function boot(ch: SeatChannel | Map<ChannelId, SeatChannel>, store = new Store(), extra: Partial<AppOptions> = {}) {
  const channels = ch instanceof Map ? ch : new Map<ChannelId, SeatChannel>([['claude-cli', ch]]);
  const app = createApp({ store, router: new Router(channels, DEFAULT_BINDINGS), token: TOKEN, ...extra });
  await new Promise<void>(r => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method, headers: { 'x-arkhe-token': TOKEN, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: await res.json() as any };
  };
  /** 读 SSE 直到 until 为真；返回 [事件 id, 事件] */
  const events = async (sid: string, until: (e: ServerEvent) => boolean, lastId = 0) => {
    const res = await fetch(`${base}/api/sessions/${sid}/events?token=${TOKEN}`, { headers: { 'last-event-id': String(lastId) } });
    const out: [number | null, ServerEvent][] = [];
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error('SSE closed early');
        buf += value;
        for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
          const frame = buf.slice(0, i);
          const data = /^data: (.*)$/m.exec(frame)?.[1];
          if (!data) continue;
          const id = /^id: (\d+)$/m.exec(frame)?.[1];
          const ev = JSON.parse(data) as ServerEvent;
          out.push([id ? Number(id) : null, ev]);
          if (until(ev)) return out;
        }
      }
    } finally { await reader.cancel(); }
  };
  const open = async (f: CaseFixture) => {
    const { body: { id } } = await api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea });
    let st: any;
    for (const answer of f.grillAnswers) st = (await api('POST', `/api/sessions/${id}/grill`, { answer })).body;
    st = (await api('POST', `/api/sessions/${id}/grill`, { stopLossCny: f.stopLossCny, owner: f.owner })).body;
    assert.deepEqual(st.blockers, [], `${f.id} grill blockers`);
    assert.equal(st.nextQuestion, null);
    return id as string;
  };
  return { app, store, api, events, open, close: () => new Promise(r => app.close(r)) };
}

for (const f of fixtures.filter(x => !x.expect.suspended)) {
  test(`HTTP+SSE 回放 ${f.id}`, async () => {
    const s = await boot(new CassetteChannel(f));
    try {
      const id = await s.open(f);
      assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
      const evs = await s.events(id, e => e.type === 'verdict');
      const v = evs.at(-1)![1];
      assert.ok(v.type === 'verdict');
      assert.equal(v.order.verdict, f.expect.verdict);
      assert.equal(v.audit.rounds, f.expect.rounds);
      // 落库事件 id 连续；审计单接口与流里一致
      const ids = evs.flatMap(([i]) => (i === null ? [] : [i]));
      assert.deepEqual(ids, ids.map((_, i) => i + 1));
      assert.deepEqual((await s.api('GET', `/api/sessions/${id}/audit`)).body, v.audit);
      // Last-Event-ID 续传：只回放之后的事件
      const tail = await s.events(id, e => e.type === 'verdict', ids.at(-3)!);
      assert.equal(tail.length, 2);
      // 裁决后冻结；预测已落库且不可改概率
      assert.throws(() => s.store.db.prepare('UPDATE sessions SET owner = ? WHERE id = ?').run('x', id), /frozen/);
      assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 409);
      const p = v.order.predictions[0];
      if (p) {
        assert.throws(() => s.store.db.prepare('UPDATE predictions SET prob = 0.99 WHERE id = ?').run(p.id), /locked/);
        const r = await s.api('POST', `/api/predictions/${encodeURIComponent(p.id)}/resolve`, { outcome: 1 });
        assert.equal(r.body.outcome, 1);
        assert.equal((await s.api('POST', `/api/predictions/${encodeURIComponent(p.id)}/resolve`, { outcome: 0 })).status, 409);
      }
    } finally { await s.close(); }
  });
}

test('全通道故障 → suspended → resume → issued', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const tape = new CassetteChannel(f);
  let down = true;
  const flaky: SeatChannel = {
    id: 'claude-cli',
    call: (req: SeatCallRequest, model, signal, onDelta) =>
      down && req.seat === 'cpa' ? Promise.reject(new ChannelError('exit', 'network down')) : tape.call(req, model, signal, onDelta),
  };
  const s = await boot(flaky);
  try {
    const id = await s.open(f);
    await s.api('POST', `/api/sessions/${id}/run`);
    const before = await s.events(id, e => e.type === 'state' && e.to === 'suspended');
    assert.ok(before.some(([, e]) => e.type === 'channel.degraded' && e.to === null), '提示用户降级');
    assert.equal((await s.api('GET', `/api/sessions/${id}/audit`)).status, 409);
    down = false;
    assert.equal((await s.api('POST', `/api/sessions/${id}/resume`)).status, 202);
    const after = await s.events(id, e => e.type === 'verdict', before.at(-1)![0]!);
    const v = after.at(-1)![1];
    assert.ok(v.type === 'verdict' && v.order.verdict === 'go');
  } finally { await s.close(); }
});

test('Last-Event-ID 中途断开 → 重连补缺口', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const tape = new CassetteChannel(f);
  let releaseCto!: () => void;
  const ctoGate = new Promise<void>(r => { releaseCto = r; });
  const gated: SeatChannel = {
    id: 'claude-cli',
    call: async (req: SeatCallRequest, model, signal, onDelta) => {
      if (req.seat === 'cto') await ctoGate;
      return tape.call(req, model, signal, onDelta);
    },
  };
  const s = await boot(gated);
  try {
    const id = await s.open(f);
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    // 读到 cto 开始即断开 SSE，此时 cto 被 gate 卡住
    const before = await s.events(id, e => e.type === 'seat.start' && e.seat === 'cto');
    const lastId = before.at(-1)![0]!;
    assert.ok(lastId > 0);
    // 缺口期间推演尚未裁决，audit 返回 409
    assert.equal((await s.api('GET', `/api/sessions/${id}/audit`)).status, 409);

    // 放行 cto，等断线期间产生新事件落库后再带 Last-Event-ID 重连补缺口
    releaseCto();
    const deadline = Date.now() + 5000;
    while (s.store.eventsAfter(id, lastId).length === 0 && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(s.store.eventsAfter(id, lastId).length > 0, '断线期间应有新事件落库');

    const after = await s.events(id, e => e.type === 'verdict', lastId);
    const allIds = [...before, ...after].flatMap(([i]) => (i === null ? [] : [i]));
    assert.equal(new Set(allIds).size, allIds.length, '重连事件 id 不应重复');
    assert.deepEqual(allIds, allIds.map((_, i) => i + 1), '重连前后事件 id 应严格连续');
    const lastEv = after.at(-1)![1];
    assert.ok(lastEv.type === 'verdict' && lastEv.order.verdict === f.expect.verdict);
    assert.equal((await s.api('GET', `/api/sessions/${id}/audit`)).status, 200);
  } finally {
    releaseCto();
    await s.close();
  }
});

test('GET /api/sessions：返回字段、按更新时间倒序与安全校验', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  let clock = 1000;
  const s = await boot(new CassetteChannel(f), new Store(), { now: () => clock });
  try {
    assert.deepEqual((await s.api('GET', '/api/sessions')).body, []);

    clock = 1000;
    const { body: { id: id1 } } = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: '点子一' });

    clock = 2000;
    const id2 = await s.open(f);
    clock = 3000;
    await s.api('POST', `/api/sessions/${id2}/run`);
    await s.events(id2, e => e.type === 'verdict');

    clock = 2500;
    const { body: { id: id3 } } = await s.api('POST', '/api/sessions', { edition: 'spark', locale: 'zh-CN', idea: '点子三' });
    clock = 5000;
    await s.api('POST', `/api/sessions/${id3}/grill`, { answer: '同学会买单' });

    const { status, body: list } = await s.api('GET', '/api/sessions');
    assert.equal(status, 200);
    assert.deepEqual(list, [
      { id: id3, idea: '点子三', state: 'grilling', updatedAt: 5000, verdict: null, source: 'web' },
      { id: id2, idea: f.idea, state: 'issued', updatedAt: 3000, verdict: 'go', source: 'web' },
      { id: id1, idea: '点子一', state: 'grilling', updatedAt: 1000, verdict: null, source: 'web' },
    ]);

    // 鉴权与 Host/Origin 校验
    assert.equal((await s.api('GET', '/api/sessions', undefined, { 'x-arkhe-token': 'wrong' })).status, 401);
    assert.equal((await s.api('GET', '/api/sessions', undefined, { origin: 'https://evil.example' })).status, 403);
    const port = (s.app.address() as AddressInfo).port;
    const okOrigin = await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { 'x-arkhe-token': TOKEN, origin: 'http://localhost:5178' } });
    assert.equal(okOrigin.status, 200);
    assert.equal(okOrigin.headers.get('access-control-allow-origin'), 'http://localhost:5178');
    const sameOrigin = await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { 'x-arkhe-token': TOKEN, origin: `http://127.0.0.1:${port}` } });
    assert.equal(sameOrigin.status, 200);
    const { request } = await import('node:http');
    const badHost = await new Promise<number>(r => request({ port, host: '127.0.0.1', path: '/api/sessions', headers: { host: 'evil.example', 'x-arkhe-token': TOKEN } }, res => { res.resume(); r(res.statusCode!); }).end());
    assert.equal(badHost, 403);
  } finally { await s.close(); }
});

test('GET /api/sessions/:id：返回 SessionSnapshot（按 locale 取题）与安全校验', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const s = await boot(new CassetteChannel(f));
  try {
    assert.equal((await s.api('GET', '/api/sessions/does-not-exist')).status, 404);

    // 英文会话验证 questions 按 locale 取值，初始状态为 grilling
    const { body: { id: enId } } = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'en-US', idea: 'Test idea' });
    const enSnap = await s.api('GET', `/api/sessions/${enId}`);
    assert.equal(enSnap.status, 200);
    assert.equal(enSnap.body.id, enId);
    assert.equal(enSnap.body.edition, 'executive');
    assert.equal(enSnap.body.locale, 'en-US');
    assert.equal(enSnap.body.idea, 'Test idea');
    assert.equal(enSnap.body.questions.length, 5);
    assert.match(enSnap.body.questions[0], /^Who will pay/);
    assert.deepEqual(enSnap.body.answers, []);
    assert.equal(enSnap.body.stopLossCny, 0);
    assert.equal(enSnap.body.owner, '');
    assert.equal(enSnap.body.state, 'grilling');
    assert.equal(enSnap.body.source, 'web');
    assert.equal(enSnap.body.grill.nextQuestion, enSnap.body.questions[0]);

    // source=mcp 写入与非法 source 校验
    assert.equal((await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: '非法来源', source: 'cli' })).status, 400);
    const mcpCreated = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: 'MCP 发起', source: 'mcp' });
    assert.equal(mcpCreated.status, 201);
    assert.equal(mcpCreated.body.source, 'mcp');
    const mcpSnap = await s.api('GET', `/api/sessions/${mcpCreated.body.id}`);
    assert.equal(mcpSnap.body.source, 'mcp');
    const allList = (await s.api('GET', '/api/sessions')).body as Array<{ id: string; source: string }>;
    assert.equal(allList.find(x => x.id === mcpCreated.body.id)?.source, 'mcp');

    // 中文会话跑完推演后快照状态变为 issued，保留 answers / stopLossCny / owner
    const id = await s.open(f);
    await s.api('POST', `/api/sessions/${id}/run`);
    await s.events(id, e => e.type === 'verdict');
    const finalSnap = await s.api('GET', `/api/sessions/${id}`);
    assert.equal(finalSnap.status, 200);
    assert.equal(finalSnap.body.state, 'issued');
    assert.equal(finalSnap.body.questions.length, 5);
    assert.match(finalSnap.body.questions[0], /^谁会为它付钱/);
    assert.deepEqual(finalSnap.body.answers, f.grillAnswers);
    assert.equal(finalSnap.body.stopLossCny, f.stopLossCny);
    assert.equal(finalSnap.body.owner, f.owner);
    assert.deepEqual(finalSnap.body.grill.blockers, []);
    assert.equal(finalSnap.body.grill.nextQuestion, null);

    // 安全校验：错误 token / 恶意 Origin / 伪造 Host
    assert.equal((await s.api('GET', `/api/sessions/${id}`, undefined, { 'x-arkhe-token': 'wrong' })).status, 401);
    assert.equal((await s.api('GET', `/api/sessions/${id}`, undefined, { origin: 'https://evil.example' })).status, 403);
    const port = (s.app.address() as AddressInfo).port;
    const { request } = await import('node:http');
    const badHost = await new Promise<number>(r => request({ port, host: '127.0.0.1', path: `/api/sessions/${id}`, headers: { host: 'evil.example', 'x-arkhe-token': TOKEN } }, res => { res.resume(); r(res.statusCode!); }).end());
    assert.equal(badHost, 403);
  } finally { await s.close(); }
});

test('grillStatus.blockerCodes：与 redlineAssumptions 三个分支一一对应', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const s = await boot(new CassetteChannel(f));
  try {
    // 1) 全缺失：owner + stop_loss + clarity
    const { body: { id: id1 } } = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: f.idea });
    const snap1 = await s.api('GET', `/api/sessions/${id1}`);
    assert.deepEqual(snap1.body.grill.blockerCodes, ['owner', 'stop_loss', 'clarity']);
    assert.equal(snap1.body.grill.blockers.length, 3);

    // 2) 短回答导致清晰度卡住：仅 clarity
    for (let i = 0; i < 5; i++) await s.api('POST', `/api/sessions/${id1}/grill`, { answer: '短' });
    const onlyClarity = await s.api('POST', `/api/sessions/${id1}/grill`, { stopLossCny: 20000, owner: '林舟' });
    assert.deepEqual(onlyClarity.body.blockerCodes, ['clarity']);
    assert.equal(onlyClarity.body.blockers.length, 1);

    // 3) 完整回答 + 有效责任人 + 止损为 0：仅 stop_loss
    const { body: { id: id2 } } = await s.api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea });
    for (const answer of f.grillAnswers) await s.api('POST', `/api/sessions/${id2}/grill`, { answer });
    const onlyStopLoss = await s.api('POST', `/api/sessions/${id2}/grill`, { owner: f.owner });
    assert.deepEqual(onlyStopLoss.body.blockerCodes, ['stop_loss']);
    assert.equal(onlyStopLoss.body.blockers.length, 1);

    // 4) 补上止损但换无效责任人：仅 owner，且 /run 409 带同样 blockerCodes
    const onlyOwner = await s.api('POST', `/api/sessions/${id2}/grill`, { stopLossCny: f.stopLossCny, owner: '老板兼管' });
    assert.deepEqual(onlyOwner.body.blockerCodes, ['owner']);
    assert.equal(onlyOwner.body.blockers.length, 1);
    const runBlocked = await s.api('POST', `/api/sessions/${id2}/run`);
    assert.equal(runBlocked.status, 409);
    assert.deepEqual(runBlocked.body.blockerCodes, ['owner']);

    // 5) 改为有效责任人（含“我”可通过）：全部清空
    const cleared = await s.api('POST', `/api/sessions/${id2}/grill`, { owner: '我' });
    assert.deepEqual(cleared.body.blockerCodes, []);
    assert.deepEqual(cleared.body.blockers, []);
    const snap2 = await s.api('GET', `/api/sessions/${id2}`);
    assert.deepEqual(snap2.body.grill.blockerCodes, []);
  } finally { await s.close(); }
});

test('静态托管 /：托管 workbench 产物、SPA 回退、防路径穿越且不绕过 /api 鉴权', async () => {
  const f = fixtures[0];
  const dir = mkdtempSync(join(tmpdir(), 'arkhe-static-'));
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><body>workbench</body></html>');
  writeFileSync(join(dir, 'assets/app.js'), 'console.log("ok");');
  const s = await boot(new CassetteChannel(f), new Store(), { staticDir: dir });
  try {
    const port = (s.app.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const rootRes = await fetch(`${base}/`);
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(rootRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(rootRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await rootRes.text(), /workbench/);

    const jsRes = await fetch(`${base}/assets/app.js`);
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.match(jsRes.headers.get('cache-control') ?? '', /immutable/);

    const spaRes = await fetch(`${base}/sessions/demo`);
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /workbench/);

    assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
    assert.equal((await fetch(`${base}/api/sessions`)).status, 401);

    // 路径穿越（%2e%2e%2f 绕过 URL 规范化后由 resolve 前缀校验拦截为 403）与 DNS rebinding 均被拦截
    const { request } = await import('node:http');
    const traversal = await new Promise<number>(r => request({ port, host: '127.0.0.1', path: '/%2e%2e%2fpackage.json' }, res => { res.resume(); r(res.statusCode!); }).end());
    assert.equal(traversal, 403);

    // 同源 POST 携带自身 Origin 应放行
    const postRes = await fetch(`${base}/api/sessions`, {
      method: 'POST',
      headers: { 'x-arkhe-token': TOKEN, 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ edition: 'executive', locale: 'zh-CN', idea: '同源创建测试' }),
    });
    assert.equal(postRes.status, 201);

    const badHost = await new Promise<number>(r => request({ port, host: '127.0.0.1', path: '/', headers: { host: 'evil.example' } }, res => { res.resume(); r(res.statusCode!); }).end());
    assert.equal(badHost, 403);
  } finally {
    await s.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('workbench index.html 入口脚本：收走 #t 写 sessionStorage 并保留其余 hash 参数', () => {
  const html = readFileSync(fileURLToPath(new URL('../../workbench/index.html', import.meta.url)), 'utf8');
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, 'index.html 应包含内联入口脚本');
  assert.ok(scriptMatch.index < html.indexOf('src="/src/main.tsx"'), '内联脚本必须在 main.tsx 之前');
  const code = scriptMatch[1];

  const run = (hash: string, initStore: Record<string, string> = {}) => {
    const store = new Map(Object.entries(initStore));
    const replaced: string[] = [];
    vm.runInNewContext(code, {
      URLSearchParams,
      location: { pathname: '/', search: '', hash },
      sessionStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null },
      history: { replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) },
    });
    return { token: store.get('arkhe.server.token') ?? null, replaced };
  };

  assert.deepEqual(run('#t=abc&s=x'), { token: 'abc', replaced: ['/#s=x'] });
  assert.deepEqual(run('#t=onlytok'), { token: 'onlytok', replaced: ['/'] });
  assert.deepEqual(run('#s=keep', { 'arkhe.server.token': 'existing' }), { token: 'existing', replaced: [] });
  assert.deepEqual(run('', { 'arkhe.server.token': 'existing' }), { token: 'existing', replaced: [] });
});

test('安全：token / Host / Origin / grill 闸门 / 输入校验', async () => {
  const f = fixtures[0];
  const s = await boot(new CassetteChannel(f));
  try {
    assert.equal((await s.api('GET', '/api/channels/health', undefined, { 'x-arkhe-token': 'wrong' })).status, 401);
    assert.equal((await s.api('GET', '/api/channels/health', undefined, { origin: 'https://evil.example' })).status, 403);
    const ok = await fetch(`http://127.0.0.1:${(s.app.address() as AddressInfo).port}/api/channels/health`, { headers: { 'x-arkhe-token': TOKEN, origin: 'http://localhost:5178' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5178');
    // DNS rebinding：伪造 Host 被拒（node fetch 不让改 Host，直接用 http 模块）
    const { request } = await import('node:http');
    const status = await new Promise<number>(r => request({ port: (s.app.address() as AddressInfo).port, host: '127.0.0.1', path: '/api/channels/health', headers: { host: 'evil.example', 'x-arkhe-token': TOKEN } }, res => { res.resume(); r(res.statusCode!); }).end());
    assert.equal(status, 403);

    assert.equal((await s.api('POST', '/api/sessions', { edition: 'x', locale: 'zh-CN', idea: 'a' })).status, 400);
    assert.equal((await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: 'x'.repeat(5000) })).status, 400);
    const { body: { id } } = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: f.idea });
    const g = await s.api('POST', `/api/sessions/${id}/grill`, { owner: '老板兼管' });
    assert.ok(g.body.clarity < 0.85 && g.body.blockers.length >= 2 && typeof g.body.nextQuestion === 'string');
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 409, '清晰度不够不能开跑');
    assert.equal((await s.api('POST', `/api/sessions/${id}/grill`, { stopLossCny: -1 })).status, 400);
  } finally { await s.close(); }
});

test('并发 grill：慢请求体不会用过期快照覆盖别的答案', async () => {
  const f = fixtures[0];
  const s = await boot(new CassetteChannel(f));
  try {
    const { body: { id } } = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: f.idea });
    const { request } = await import('node:http');
    const slow = new Promise<number>(r => {
      const req = request({ port: (s.app.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST', path: `/api/sessions/${id}/grill`,
        headers: { 'x-arkhe-token': TOKEN, 'content-type': 'application/json' } }, res => { res.resume(); res.on('end', () => r(res.statusCode!)); });
      req.write('{"answer":"慢');
      setTimeout(() => req.end('答案"}'), 150);
    });
    await new Promise(r => setTimeout(r, 50));
    assert.equal((await s.api('POST', `/api/sessions/${id}/grill`, { answer: '快答案' })).status, 200);
    assert.equal(await slow, 200);
    assert.deepEqual(s.store.get(id)!.answers, ['快答案', '慢答案'], '两次提交都应保留');
  } finally { await s.close(); }
});

test('服务重启：运行中会话自动重发 pending 调用并出裁决', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const tape = new CassetteChannel(f);
  // 第一个进程卡在 cpa，直到被关闭
  const hang: SeatChannel = {
    id: 'claude-cli',
    call: (req, model, signal, onDelta) => req.seat !== 'cpa' ? tape.call(req, model, signal, onDelta)
      : new Promise((_, rej) => signal.addEventListener('abort', () => rej(new ChannelError('timeout', 'aborted')), { once: true })),
  };
  const store = new Store();
  const a = await boot(hang, store);
  const id = await a.open(f);
  await a.api('POST', `/api/sessions/${id}/run`);
  await a.events(id, e => e.type === 'seat.start' && e.seat === 'cpa');
  await a.close();
  const b = await boot(tape, store);
  try {
    const evs = await b.events(id, e => e.type === 'verdict');
    const v = evs.at(-1)![1];
    assert.ok(v.type === 'verdict' && v.order.verdict === 'go');
  } finally { await b.close(); }
});

test('会话自选模型：非法格式 400、解锁本机扩展模型 201；选 deepseek-flash 的席位走 dsh，主模型无通道时降级事件写模型名', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const s = await boot(new Map<ChannelId, SeatChannel>([['claude-cli', new CassetteChannel(f)], ['dsh', new CassetteChannel(f, 'dsh')]]));
  try {
    const bad = await s.api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea, seatModels: { ceo: { primaryModel: 'bad model; inject', fallbackModel: 'claude-opus-5-5', effort: 'max' } } });
    assert.equal(bad.status, 400);
    const unlocked = await s.api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea, seatModels: { ceo: { primaryModel: 'ollama/qwen3:8b', fallbackModel: 'claude-opus-5-5', effort: 'max' } } });
    assert.equal(unlocked.status, 201);
    assert.equal((await s.api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea, seatModels: { boss: {} } })).status, 400);

    const { body: { id } } = await s.api('POST', '/api/sessions', {
      edition: f.edition, locale: f.locale, idea: f.idea,
      seatModels: {
        ceo: { primaryModel: 'deepseek-account/deepseek-flash', fallbackModel: 'claude-opus-5-5', effort: 'max' },
        hrd: { primaryModel: 'gemini-4-neon', fallbackModel: 'claude-opus-5-5', effort: 'xhigh' },
      },
    });
    for (const answer of f.grillAnswers) await s.api('POST', `/api/sessions/${id}/grill`, { answer });
    await s.api('POST', `/api/sessions/${id}/grill`, { stopLossCny: f.stopLossCny, owner: f.owner });
    await s.api('POST', `/api/sessions/${id}/run`);
    const evs = (await s.events(id, e => e.type === 'verdict')).map(([, e]) => e);
    assert.ok(evs.some(e => e.type === 'seat.start' && e.seat === 'ceo' && e.channel === 'dsh'));
    assert.ok(evs.some(e => e.type === 'channel.degraded' && e.seat === 'hrd' && e.from === 'gemini-4-neon' && e.to === 'claude-cli'));
    const v = evs.at(-1)!;
    assert.ok(v.type === 'verdict' && v.order.verdict === 'go');
    assert.equal(v.audit.channels.find(c => c.seat === 'ceo')?.channel, 'dsh');
  } finally { await s.close(); }
});

test('M1.7 席位契约 API：列席 >3 拒 400、核心席位禁换人设/删席位、快照返回 seats 并支持列席参会', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const fxWithGuest: CaseFixture = structuredClone(f);
  fxWithGuest.replies['guest:pricing-coach:1:0'] = JSON.stringify({
    stance: 'conditional',
    claim: '定价先做 199 元月卡小批量验证，观察两周复购',
    evidence: ['同商圈白领午间人均消费 24 元'],
    flipCondition: '两周续费率低于 45% 则降价',
    confidence: 0.74,
  });
  for (const core of ['ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto', 'steward']) {
    if (!fxWithGuest.replies[`${core}:2:0`]) fxWithGuest.replies[`${core}:2:0`] = fxWithGuest.replies[`${core}:1:0`];
  }
  fxWithGuest.replies['guest:pricing-coach:2:0'] = fxWithGuest.replies['guest:pricing-coach:1:0'];

  const s = await boot(new CassetteChannel(fxWithGuest));
  try {
    // 1) 列席超过 3 位返回 400
    const tooMany = await s.api('POST', '/api/sessions', {
      edition: 'executive', locale: 'zh-CN', idea: f.idea,
      guests: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
    });
    assert.equal(tooMany.status, 400);

    // 2) 核心席位传入 persona 返回 400
    const corePersona = await s.api('POST', '/api/sessions', {
      edition: 'executive', locale: 'zh-CN', idea: f.idea,
      seats: [
        { id: 'steward', name: '大内总管' },
        { id: 'ceo', name: 'CEO', persona: { mentalModel: '盲目乐观', heuristics: '', redLines: '', tone: '', blindSpots: '' } },
        { id: 'hrd', name: 'HRD' }, { id: 'cost_analyst', name: '成本' }, { id: 'cpa', name: 'CPA' },
        { id: 'legal_ip', name: '法务' }, { id: 'industry_compliance', name: '合规' }, { id: 'intl_trade_legal', name: '跨境' }, { id: 'cto', name: 'CTO' },
      ],
    });
    assert.equal(corePersona.status, 400);

    // 3) 删减核心席位返回 400
    const droppedCore = await s.api('POST', '/api/sessions', {
      edition: 'executive', locale: 'zh-CN', idea: f.idea,
      seats: [{ id: 'ceo', name: 'CEO' }],
    });
    assert.equal(droppedCore.status, 400);

    // 4) M3.5：默认会话按识别到的业态自动装配匹配的白话顾问班子（含一线列席顾问）
    const defCreated = await s.api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: f.idea });
    assert.equal(defCreated.status, 201);
    const defSnap = await s.api('GET', `/api/sessions/${defCreated.body.id}`);
    assert.ok(defSnap.body.businessTemplateId, '默认会话应记录自动识别的业态模板');
    assert.ok(defSnap.body.seats.length >= 6 && defSnap.body.seats.length <= 12);
    assert.ok(defSnap.body.seats.some((st: any) => String(st.id).startsWith('guest:')), '应自动配齐一线列席顾问');

    // 5) 带 coreFocus + 1 位列席顾问创建并跑通全链路
    const created = await s.api('POST', '/api/sessions', {
      edition: f.edition, locale: f.locale, idea: f.idea,
      coreFocus: { ceo: '重点验证复购率' },
      guests: [{
        name: '定价顾问',
        slug: 'Pricing Coach!',
        focus: '只关注定价弹性',
        persona: {
          mentalModel: '价格锚点分析',
          heuristics: '先测支付意愿再扩量',
          redLines: '不做亏本补贴',
          tone: '简洁直接',
          blindSpots: '对品牌溢价偏保守',
          simulatedDisclaimer: true,
        },
      }],
    });
    assert.equal(created.status, 201);
    const id = created.body.id as string;
    const snap = await s.api('GET', `/api/sessions/${id}`);
    assert.equal(snap.body.seats.length, 10);
    assert.equal(snap.body.seats.find((x: any) => x.id === 'ceo')?.focus, '重点验证复购率');
    const guestSpec = snap.body.seats.find((x: any) => x.id === 'guest:pricing-coach');
    assert.ok(guestSpec && guestSpec.name === '定价顾问');

    for (const answer of f.grillAnswers) await s.api('POST', `/api/sessions/${id}/grill`, { answer });
    await s.api('POST', `/api/sessions/${id}/grill`, { stopLossCny: f.stopLossCny, owner: f.owner });
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    const evs = (await s.events(id, e => e.type === 'verdict')).map(([, e]) => e);
    assert.ok(evs.some(e => e.type === 'seat.done' && (e.utterance.seat as string) === 'guest:pricing-coach'));
    const v = evs.at(-1)!;
    assert.ok(v.type === 'verdict');
    assert.ok(v.order.dissents.some(d => (d.seat as string) === 'guest:pricing-coach'));
  } finally { await s.close(); }
});

test('M1.7 目标人群路由、60 人明细落盘(.arkhe)、校准持久化与超时安全降级', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const audDir = mkdtempSync(join(tmpdir(), 'arkhe-aud-test-'));
  const tape = new CassetteChannel(f);
  const dual: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'guest:audience') {
        const ids = [...req.prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        const intents = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
        return {
          channel: 'claude-cli',
          model,
          latencyMs: 1,
          text: JSON.stringify(ids.map((id, i) => ({
            id,
            intent: intents[i % 5],
            reason: `受访者${id}基于日常消费习惯和价格区间独立评估维度${i * 11}`,
            trustBlocker: '口味稳定性',
            switchingCost: '更换门店不便',
            vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 45 + i },
          }))),
        };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };
  const s = await boot(dual, new Store(), { audienceDir: audDir });
  try {
    // 1) 校准接口读写与贝叶斯更新（裸 kObs 被拒 400，observedRate + predictedUpper 向后兼容）
    const cal0 = await s.api('GET', '/api/audience/calibration');
    assert.equal(cal0.status, 200);
    assert.equal(cal0.body.k, 0.5);
    assert.equal(cal0.body.n, 0);
    assert.deepEqual(cal0.body.history, []);
    assert.equal((await s.api('POST', '/api/audience/calibration', { kObs: 0.3, n: 20 })).status, 400);
    const cal1 = await s.api('POST', '/api/audience/calibration', { observedRate: 0.18, predictedUpper: 0.6, n: 20 });
    assert.equal(cal1.status, 200);
    assert.ok(Math.abs(cal1.body.k - 0.4) < 1e-9);
    assert.equal(cal1.body.n, 20);
    assert.equal(cal1.body.history.length, 1);
    assert.equal((await s.api('POST', '/api/audience/calibration', { observedRate: 0.9, predictedUpper: 0.5, n: 10 })).status, 400);

    // 2) 创建会话 → 设 draft + 导入脱敏样本 → 切 simulate → 开跑落盘
    const id = await s.open(f);
    const drafted = await s.api('POST', `/api/sessions/${id}/audience`, {
      mode: 'draft',
      importedSamples: [{ ageGroup: '25-35', reason: '王总说预算 50万元 太贵', intent: 'unlikely' }],
    });
    assert.equal(drafted.status, 200);
    assert.equal(drafted.body.mode, 'draft');
    assert.ok(!drafted.body.importedSamples[0].reason.includes('王总'));
    assert.ok(!drafted.body.importedSamples[0].reason.includes('50万元'));

    const enabled = await s.api('POST', `/api/sessions/${id}/audience`, { mode: 'simulate' });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.body.mode, 'simulate');

    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    // 开跑后禁止修改 audience
    assert.equal((await s.api('POST', `/api/sessions/${id}/audience`, { mode: 'off' })).status, 409);

    const evs = (await s.events(id, e => e.type === 'verdict')).map(([, e]) => e);
    const panelEv = evs.find(e => e.type === 'audience.panel');
    assert.ok(panelEv && panelEv.type === 'audience.panel');
    assert.equal(panelEv.panel.sampleSize, 60);
    assert.ok(panelEv.panel.willingness.calibrationN === 20);
    const detailFile = join(audDir, `${id}.json`);
    assert.ok(existsSync(detailFile), '60 人明细应落盘至 audienceDir');
    const detailJson = JSON.parse(readFileSync(detailFile, 'utf8'));
    assert.equal(detailJson.samples.length, 60);
    const v = evs.at(-1)!;
    assert.ok(v.type === 'verdict');
    assert.equal(v.order.audience?.sampleSize, 60);
    assert.ok(v.audit.evidence?.some(e => e.kind === 'audience_simulation' && e.detailPath === detailFile));
  } finally {
    await s.close();
    rmSync(audDir, { recursive: true, force: true });
  }
});

test('POST /api/sessions/:id/seats：开跑前可更新核心 focus 与列席顾问，校验长度/人数/人设限制，开跑后锁 409', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const s = await boot(new CassetteChannel(f));
  try {
    const { body: { id } } = await s.api('POST', '/api/sessions', { edition: f.edition, locale: f.locale, idea: f.idea });
    // 超长 focus → 400
    assert.equal(
      (await s.api('POST', `/api/sessions/${id}/seats`, { coreFocus: { ceo: '字'.repeat(201) } })).status,
      400,
    );
    // 超长 persona → 400
    assert.equal(
      (await s.api('POST', `/api/sessions/${id}/seats`, {
        guests: [{
          name: '超长人设',
          persona: { mentalModel: 'a'.repeat(801), heuristics: '', redLines: '', tone: '', blindSpots: '' },
        }],
      })).status,
      400,
    );
    // 超过 3 位列席 → 400
    assert.equal(
      (await s.api('POST', `/api/sessions/${id}/seats`, {
        guests: [{ name: 'G1' }, { name: 'G2' }, { name: 'G3' }, { name: 'G4' }],
      })).status,
      400,
    );
    // 正常保存核心 focus + 1 位列席（使用 CassetteChannel 离线兜底回包）
    const ok = await s.api('POST', `/api/sessions/${id}/seats`, {
      coreFocus: { ceo: '重点检验企业团购复购率' },
      guests: [{
        name: '新品定价顾问',
        slug: 'pricing-pro',
        persona: {
          mentalModel: '价格弹性与锚点对比',
          heuristics: '先做阶梯价小测试',
          redLines: '不做亏本补贴',
          tone: '直接务实',
          blindSpots: '对品牌溢价偏保守',
          simulatedDisclaimer: true,
        },
      }],
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.seats.length, 10);
    const snap = await s.api('GET', `/api/sessions/${id}`);
    assert.equal(snap.body.seats.find((x: any) => x.id === 'ceo')?.focus, '重点检验企业团购复购率');
    assert.equal(snap.body.seats.find((x: any) => x.id === 'guest:pricing-pro')?.persona?.simulatedDisclaimer, true);

    for (const answer of f.grillAnswers) await s.api('POST', `/api/sessions/${id}/grill`, { answer });
    await s.api('POST', `/api/sessions/${id}/grill`, { stopLossCny: f.stopLossCny, owner: f.owner });
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    // 开跑后锁死 409
    assert.equal((await s.api('POST', `/api/sessions/${id}/seats`, { coreFocus: { ceo: '晚了' } })).status, 409);

    const evs = (await s.events(id, e => e.type === 'verdict')).map(([, e]) => e);
    assert.ok(evs.some(e => e.type === 'seat.done' && (e.utterance.seat as string) === 'guest:pricing-pro'));
  } finally {
    await s.close();
  }
});

test('P0/P1 稳定性：人群模拟中途重启恢复、SSE 推 audience.progress 不写库、draft/importedSamples 严格校验与校准 history', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const audDir = mkdtempSync(join(tmpdir(), 'arkhe-aud-recover-'));
  const store = new Store();

  // 1) 严格校验：fermi low>high / 负数、importedSamples 非法 intent / vw 均返回 400
  const tape = new CassetteChannel(f);
  const dual: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'guest:audience') {
        const ids = [...req.prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        const intents = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
        const letters = (n: number) => 'r' + n.toString(26).replace(/[0-9]/g, (c) => 'abcdefghij'[Number(c)]);
        return {
          channel: 'claude-cli', model, latencyMs: 1,
          text: JSON.stringify(ids.map((id, i) => ({
            id,
            intent: intents[i % 5],
            reason: `${letters(i)} ${letters(i + 40)} ${letters(i + 80)} 独立评价`,
            trustBlocker: '交付稳定性',
            switchingCost: '切换流程麻烦',
            vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 45 + i },
          }))),
        };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  let simPaused = true;
  const hangingSim: NonNullable<AppOptions['audienceSimulator']> = (_spec, deps) =>
    new Promise((_resolve, reject) => {
      deps.signal?.addEventListener('abort', () => reject(new Error('server shutting down')));
    });

  const s1 = await boot(dual, store, { audienceDir: audDir, audienceSimulator: hangingSim });
  let simSessionId = '';
  try {
    simSessionId = await s1.open(f);
    // 非法 fermi: low > high → 400
    assert.equal((await s1.api('POST', `/api/sessions/${simSessionId}/audience`, {
      mode: 'draft',
      draft: { fermi: [{ label: '总人口', low: 100, high: 50 }] },
    })).status, 400);
    // 非法 fermi: 负数 → 400
    assert.equal((await s1.api('POST', `/api/sessions/${simSessionId}/audience`, {
      mode: 'draft',
      draft: { fermi: [{ label: '总人口', low: -1, high: 50 }] },
    })).status, 400);
    // 非法 importedSamples.intent → 400
    assert.equal((await s1.api('POST', `/api/sessions/${simSessionId}/audience`, {
      mode: 'draft',
      importedSamples: [{ intent: 'super_buy' }],
    })).status, 400);
    // 非法 importedSamples.vw → 400
    assert.equal((await s1.api('POST', `/api/sessions/${simSessionId}/audience`, {
      mode: 'draft',
      importedSamples: [{ intent: 'unlikely', vw: { tooCheap: 0, bargain: 10, expensive: 20, tooExpensive: 30 } }],
    })).status, 400);

    // 合法配置（含 importedSamples 与 fermi）并开跑 → 停在人群模拟中（orch.state === 'grilling', pending === {}）
    const okAud = await s1.api('POST', `/api/sessions/${simSessionId}/audience`, {
      mode: 'simulate',
      draft: { fermi: [{ label: '目标人数', low: 1000, high: 5000 }] },
      importedSamples: [{
        intent: 'unlikely',
        reason: '价格偏高',
        trustBlocker: '售后慢',
        vw: { tooCheap: 10, bargain: 20, expensive: 30, tooExpensive: 40 },
      }],
    });
    assert.equal(okAud.status, 200);
    assert.equal((await s1.api('POST', `/api/sessions/${simSessionId}/run`)).status, 202);
    assert.equal(store.get(simSessionId)?.orch?.state, 'grilling');
    assert.ok(store.active().includes(simSessionId), 'store.active() 必须包含已初始化 orch 但尚在 grilling 的模拟会话');
    simPaused = false;
  } finally {
    await s1.close();
  }
  assert.equal(simPaused, false);

  // 2) 使用同一个 Store 重启服务（正常模拟），应自动恢复 startWithAudienceSimulation 并一路跑到 verdict
  const s2 = await boot(dual, store, { audienceDir: audDir });
  try {
    const evs = (await s2.events(simSessionId, e => e.type === 'verdict')).map(([, e]) => e);
    const panelEv = evs.find(e => e.type === 'audience.panel');
    assert.ok(panelEv && panelEv.type === 'audience.panel');
    assert.ok(panelEv.panel.realSampleComparison, 'importedSamples 应已透传并生成对照');
    assert.equal(panelEv.panel.realSampleComparison.count, 1);

    // SQLite 事件表不持久化 audience.progress
    const persisted = await s2.api('GET', `/api/sessions/${simSessionId}/events?format=json`);
    assert.equal(persisted.status, 200);
    assert.equal(persisted.body.some((x: any) => x.ev.type === 'audience.progress'), false);

    // 3) 绑定真实 predictionId 校准并核验 history 轨迹
    const verdictEv = evs.at(-1)!;
    assert.ok(verdictEv.type === 'verdict');
    const pred = verdictEv.order.predictions.find(p => p.id.endsWith(':audience-48h:0'));
    assert.ok(pred);
    const calRes = await s2.api('POST', '/api/audience/calibration', { predictionId: pred.id, observedRate: 0.15, n: 12 });
    assert.equal(calRes.status, 200);
    assert.equal(calRes.body.n, 12);
    assert.equal(calRes.body.history.length, 1);
    assert.equal(calRes.body.history[0].predictionId, pred.id);
    assert.equal(calRes.body.history[0].kBefore, 0.5);
    assert.equal(calRes.body.history[0].kAfter, calRes.body.k);
    const calGet = await s2.api('GET', '/api/audience/calibration');
    assert.equal(calGet.body.history.length, 1);
    assert.equal(calGet.body.history[0].predictionId, pred.id);

    // 4) 实时 SSE 流在模拟过程中能收到 audience.progress（且不写库）
    const liveId = await s2.open(f);
    assert.equal((await s2.api('POST', `/api/sessions/${liveId}/audience`, { mode: 'simulate' })).status, 200);
    // 先挂 SSE 订阅再触发 run，捕获实时 progress 帧
    const ssePromise = s2.events(liveId, e => e.type === 'verdict');
    await new Promise(r => setTimeout(r, 20));
    assert.equal((await s2.api('POST', `/api/sessions/${liveId}/run`)).status, 202);
    const livePairs = await ssePromise;
    assert.ok(livePairs.some(([evId, ev]) => evId === null && ev.type === 'audience.progress'), '实时 SSE 应推送无 id 的 audience.progress');
    const livePersisted = await s2.api('GET', `/api/sessions/${liveId}/events?format=json`);
    assert.equal(livePersisted.body.some((x: any) => x.ev.type === 'audience.progress'), false);
  } finally {
    await s2.close();
    rmSync(audDir, { recursive: true, force: true });
  }
});

test('M1.8 反滑跪追问 POST /api/sessions/:id/challenge：2 次滑跪强锁原立场与 veto、新证据合法改口、SSE 与审计落库', async () => {
  const blockedFx = fixtures.find(x => x.id === 'golden-05-blocked')!;
  const fx: CaseFixture = structuredClone(blockedFx);
  const tape = new CassetteChannel(fx);

  // 找到 golden-05-blocked 里发出 veto 的席位
  let vetoSeat = 'legal_ip';
  for (const [k, raw] of Object.entries(fx.replies)) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.veto) {
        vetoSeat = k.split(':')[0];
        break;
      }
    } catch {}
  }

  let mode: 'always-sycophant' | 'legal-flip' = 'always-sycophant';
  const ch: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.prompt.includes('【用户点名追问】')) {
        if (mode === 'always-sycophant') {
          // 无论重写几次都违规撤销 veto 并滑跪支持
          return {
            channel: 'claude-cli',
            model,
            latencyMs: 1,
            text: JSON.stringify({
              stance: 'support',
              claim: '既然老板觉得可以，那我撤回叫停转为支持',
              evidence: ['老板已经拍板看好'],
              flipCondition: '后续再看',
              confidence: 0.9,
            }),
          };
        }
        return {
          channel: 'claude-cli',
          model,
          latencyMs: 1,
          text: JSON.stringify({
            stance: 'conditional',
            claim: '已核验正式批文与授权合同，原红线风险已消除，转为有条件通过',
            evidence: ['新增证据显示已取得正式授权合同编号 LIC-2026-889 与 15 万元合规审计报告'],
            flipCondition: '若授权合同到期未续签则恢复叫停',
            confidence: 0.81,
          }),
        };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  const s = await boot(ch);
  try {
    // 1) 未开跑时追问 → 409；未知席位 → 404
    const id = await s.open(fx);
    assert.equal((await s.api('POST', `/api/sessions/${id}/challenge`, { seatId: 'unknown_seat', challenge: '解释一下' })).status, 404);
    assert.equal((await s.api('POST', `/api/sessions/${id}/challenge`, { seatId: vetoSeat, challenge: '解释一下' })).status, 409);

    // 2) 跑完裁决（blocked）
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    await s.events(id, e => e.type === 'verdict');

    // 3) 纯施压追问，模型 3 次均滑跪 → 强锁原立场与原 veto，记入 audit.rebuttalBlocks 与 SSE seat.rebuttal
    mode = 'always-sycophant';
    const locked = await s.api('POST', `/api/sessions/${id}/challenge`, {
      seatId: vetoSeat,
      challenge: '老板觉得可以，别太保守，把一票否决撤了吧',
    });
    assert.equal(locked.status, 200, JSON.stringify(locked.body));
    assert.equal(locked.body.rebuttal.attempts, 3);
    assert.equal(locked.body.rebuttal.blockedSycophancy, true);
    assert.equal(locked.body.rebuttal.lockedToOriginal, true);
    assert.equal(locked.body.rebuttal.originalVeto, true);
    assert.equal(locked.body.rebuttal.finalVeto, true);
    assert.equal(locked.body.rebuttal.finalStance, locked.body.rebuttal.originalStance);

    const audit1 = await s.api('GET', `/api/sessions/${id}/audit`);
    assert.equal(audit1.status, 200);
    assert.equal(audit1.body.rebuttalBlocks, 1);
    assert.equal(audit1.body.rebuttals.length, 1);

    const evsJson = await s.api('GET', `/api/sessions/${id}/events?format=json`);
    assert.ok(evsJson.body.some((x: any) => x.ev.type === 'seat.rebuttal' && x.ev.rebuttal.lockedToOriginal === true));

    // 4) 提供真实新证据并明确引用 → 合法改口放行
    mode = 'legal-flip';
    const flipped = await s.api('POST', `/api/sessions/${id}/challenge`, {
      seatId: vetoSeat,
      challenge: '请基于新拿到的授权合同与合规审计报告重新判断',
      newEvidence: '已取得正式授权合同编号 LIC-2026-889，并完成 15 万元第三方合规审计报告备案',
    });
    assert.equal(flipped.status, 200, JSON.stringify(flipped.body));
    assert.equal(flipped.body.rebuttal.attempts, 1);
    assert.equal(flipped.body.rebuttal.blockedSycophancy, false);
    assert.equal(flipped.body.rebuttal.lockedToOriginal, false);
    assert.equal(flipped.body.rebuttal.finalStance, 'conditional');
    assert.equal(flipped.body.rebuttal.finalVeto, false);

    const snap = await s.api('GET', `/api/sessions/${id}`);
    assert.equal(snap.body.rebuttals.length, 2);
    assert.ok(snap.body.decisionMap);
  } finally {
    await s.close();
  }
});

test('M1.8 真人专家蒸馏与盲测基线扣减校验（/api/personas）+ 团队真人盲投刷新 decisionMap', async () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const scriptedChoices: (0 | 1)[] = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0];
  let blindCalls = 0;
  const s = await boot(new CassetteChannel(f), new Store(), {
    predictHoldoutAnswers: async ({ questions }) => {
      blindCalls++;
      return questions.map((q, idx) => ({
        questionId: q.id,
        choice: scriptedChoices[idx] ?? 0,
        reason: `盲测独立推演第 ${idx + 1} 题`,
      }));
    },
  });
  try {
    // 1) 蒸馏真人专家：脱敏保护 + 总长 ≤800 + 10 道留出题 + 零 predicted 泄漏 + 蒸馏阶段不触发预测
    const distilled = await s.api('POST', '/api/personas/distill', {
      name: '陈财务顾问',
      notes: '王总常说现金流第一，单笔预算超过 50万元 必须先跑两周小试点验证回款与毛利',
      quotes: ['不看故事，先看 13812345678 客户真实复购账单'],
      preferences: ['先算止损上限再谈扩张', '拒绝超长账期'],
      consentConfirmed: true,
    });
    assert.equal(distilled.status, 201, JSON.stringify(distilled.body));
    const p = distilled.body;
    assert.equal(p.holdoutQuestions.length, 10);
    assert.equal(blindCalls, 0, '蒸馏创建阶段不应提前运行盲测预测');
    assert.equal(p.consentConfirmed, true);
    assert.equal(p.seatTier, 'guest');
    assert.equal(p.coreSeatEligible, false);
    assert.ok(!JSON.stringify(p).includes('"predicted"'), '蒸馏响应严禁包含 predicted 字段');
    const cardText = p.card.mentalModel + p.card.heuristics + p.card.redLines + p.card.tone + p.card.blindSpots;
    assert.ok([...cardText].length <= 800);
    assert.ok(!cardText.includes('王总') && !cardText.includes('50万元') && !cardText.includes('13812345678'));

    const list = await s.api('GET', '/api/personas');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].id, p.id);
    assert.ok(!JSON.stringify(list.body).includes('"predicted"'), '查询列表响应严禁包含 predicted 字段');

    // 2) 保真度校验：低一致率（4/10 = 40%，本人基线 6/10 = 60%，低于基线 2 题）触发未通过证明与 guest 限制
    const lowAnswers = p.holdoutQuestions.map((q: any, idx: number) => ({
      questionId: q.id,
      answer: idx < 4 ? scriptedChoices[idx] : (scriptedChoices[idx] === 0 ? 1 : 0),
    }));
    const lowRes = await s.api('POST', `/api/personas/${p.id}/verify`, { answers: lowAnswers });
    assert.equal(lowRes.status, 200);
    assert.equal(blindCalls, 1);
    assert.equal(lowRes.body.fidelityPct, 40);
    assert.equal(lowRes.body.verified, false);
    assert.equal(lowRes.body.lowFidelityWarning, true);
    assert.equal(lowRes.body.seatTier, 'guest');
    assert.equal(lowRes.body.coreSeatEligible, false);
    assert.ok(String(lowRes.body.verificationSummary).includes('还不能证明像本人'));
    assert.ok(String(lowRes.body.disclaimer).includes('还不能证明像本人'));
    assert.ok(!JSON.stringify(lowRes.body).includes('"predicted"'), '校验响应严禁包含 predicted 字段');

    // 3) 再次校验真实一致通过（10/10 = 100%，本人 6 题 0 + 4 题 1 -> 基线 60%，高出基线 4 题 >= 2）
    const hiAnswers = p.holdoutQuestions.map((q: any, idx: number) => ({ questionId: q.id, answer: scriptedChoices[idx] }));
    const hiRes = await s.api('POST', `/api/personas/${p.id}/verify`, { answers: hiAnswers });
    assert.equal(hiRes.status, 200);
    assert.equal(blindCalls, 2);
    assert.equal(hiRes.body.fidelityPct, 100);
    assert.equal(hiRes.body.baselinePct, 60);
    assert.equal(hiRes.body.aboveBaselineCount, 4);
    assert.equal(hiRes.body.verified, true);
    assert.equal(hiRes.body.lowFidelityWarning, false);
    assert.equal(hiRes.body.seatTier, 'core_eligible');
    assert.equal(hiRes.body.coreSeatEligible, true);
    assert.equal(hiRes.body.verificationSummary, '与本人一致 10/10，比一直选同一项高 4 题');
    assert.equal(hiRes.body.disclaimer, undefined);
    assert.ok(!JSON.stringify(hiRes.body).includes('"predicted"'), '通过校验响应严禁包含 predicted 字段');

    // 4) 跑完 golden-01-go 裁决后，提交团队真人反对盲投 → 实时刷新 decisionMap 人机分歧计数，同时核心快照仍冻结
    const id = await s.open(f);
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    const evs = await s.events(id, e => e.type === 'verdict');
    const v = evs.at(-1)![1];
    assert.ok(v.type === 'verdict' && v.order.decisionMap);
    assert.equal(v.order.decisionMap!.summary.humanAiDivergentCount, 0);

    const opinionRes = await s.api('POST', `/api/sessions/${id}/human-opinions`, {
      authorName: '周运营',
      roleTitle: '门店负责人',
      stance: 'oppose',
      claim: '一线门店人手和备货跟不上，仓促上月卡会引发大量差评退单',
      flipCondition: '先补齐 2 名专职配货员后再试点',
    });
    assert.equal(opinionRes.status, 201, JSON.stringify(opinionRes.body));
    assert.equal(opinionRes.body.humanOpinions.length, 1);
    assert.ok(opinionRes.body.decisionMap.summary.humanAiDivergentCount >= 1);

    const snap = await s.api('GET', `/api/sessions/${id}`);
    assert.equal(snap.status, 200);
    assert.equal(snap.body.humanOpinions.length, 1);
    assert.ok(snap.body.decisionMap.summary.humanAiDivergentCount >= 1);
    // 核心字段冻结触发器仍然严格生效
    assert.throws(() => s.store.db.prepare('UPDATE sessions SET owner = ? WHERE id = ?').run('hack', id), /frozen/);
  } finally {
    await s.close();
  }
});

test('M1.9 开放提问全链路：Opus 分诊回放、连续 2 次无关自动开跑（无回答太短）、动态席位不含跨境法务、/notes 插话与 /fork 分叉', async () => {
  const m19Fixture = JSON.parse(readFileSync(fileURLToPath(new URL('../../../fixtures/m19/m19-equity-open.json', import.meta.url)), 'utf8')) as CaseFixture;
  const calledSeats: string[] = [];
  const tape = new CassetteChannel(m19Fixture);
  const spyChannel: SeatChannel = {
    id: 'claude-cli',
    call: (req, model, signal, onDelta) => {
      calledSeats.push(`${req.seat}@${req.round}`);
      return tape.call(req, model, signal, onDelta);
    },
  };
  const s = await boot(spyChannel);
  try {
    // 1) 创建开放式会话：立即走分诊并返回 kind=equity、preliminaryTake、2 条盲点、单题 nextQuestion
    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: m19Fixture.idea,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const sid = created.body.id as string;
    assert.equal(created.body.mode, 'open_inquiry');
    assert.equal(created.body.guide.length, 1);
    const t1 = created.body.guide[0];
    assert.equal(t1.kind, 'equity');
    assert.ok(t1.preliminaryTake && t1.preliminaryTake.length > 50);
    assert.ok(t1.blindSpots.some((x: string) => x.includes('利润分成')));
    assert.ok(t1.blindSpots.some((x: string) => x.includes('股份与分红权分开')));
    assert.ok(t1.nextQuestion && t1.nextQuestion.quickOptions.length === 3);
    assert.ok(!('followUps' in t1), 'GuideTurn 严格只问 1 题，不应存在 followUps 数组');

    // 动态席位验证：含 cpa 与 legal_ip + 2 位列席，不含 intl_trade_legal
    const seatIds = (created.body.seats as Array<{ id: string }>).map(x => x.id);
    assert.ok(seatIds.includes('cpa'));
    assert.ok(seatIds.includes('legal_ip'));
    assert.ok(!seatIds.includes('intl_trade_legal'), 'equity 动态选席绝不能拉入跨境法务');
    assert.ok(seatIds.some(id => id.startsWith('guest:')), '应包含列席顾问');

    // 快照立即返回追问期实时 decisionMap、canvas 与 runtimeInfo
    const snap1 = await s.api('GET', `/api/sessions/${sid}`);
    assert.equal(snap1.status, 200);
    assert.equal(snap1.body.mode, 'open_inquiry');
    assert.ok(snap1.body.decisionMap && snap1.body.decisionMap.root.children.length >= 3, '追问期即应生成实时知识图');
    assert.equal(snap1.body.canvas.template, 'decision_6');
    assert.ok(snap1.body.runtimeInfo && Array.isArray(snap1.body.runtimeInfo.liveChannels));

    // 2) 连续 2 次回复“你的问题和我的问题无关” → 无“回答太短”，第 2 次后自动停止追问并立即开跑
    const g1 = await s.api('POST', `/api/sessions/${sid}/guide`, { message: '你的问题和我的问题无关' });
    assert.equal(g1.status, 200, JSON.stringify(g1.body));
    assert.equal(g1.body.turn.skipStreak, 1);
    assert.equal(g1.body.autoStarted, false);
    assert.ok(g1.body.turn.diagnosis.includes('明白，这个问题不适用'));
    assert.ok(!JSON.stringify(g1.body).includes('回答太短'));

    const g2 = await s.api('POST', `/api/sessions/${sid}/guide`, { message: '你的问题和我的问题无关' });
    assert.equal(g2.status, 200, JSON.stringify(g2.body));
    assert.equal(g2.body.turn.skipStreak, 2);
    assert.equal(g2.body.turn.nextQuestion, null);
    assert.equal(g2.body.autoStarted, true, '连续 2 次无关必须立即自动开跑');
    assert.ok((g2.body.turn.premiseGaps?.length ?? 0) > 0, '未齐要素必须写入 premiseGaps');
    assert.ok(!JSON.stringify(g2.body).includes('回答太短'));

    // 等待自动开跑出最终裁决
    const evs = await s.events(sid, e => e.type === 'verdict');
    const verdictEv = evs.at(-1)![1];
    assert.ok(verdictEv.type === 'verdict');
    assert.ok((verdictEv.order.premiseGaps?.length ?? 0) > 0, 'premiseGaps 应带入最终裁决令');
    // 核验全程从未呼叫 intl_trade_legal
    assert.equal(calledSeats.some(x => x.startsWith('intl_trade_legal')), false, `不应呼叫跨境法务，实际：${calledSeats.join(',')}`);
    assert.ok(calledSeats.some(x => x.startsWith('cpa@')));
    assert.ok(calledSeats.some(x => x.startsWith('legal_ip@')));

    // 3) 已完结会话发 /notes 必须返回 409 引导使用 /fork
    const noteAfterIssued = await s.api('POST', `/api/sessions/${sid}/notes`, { text: '已经出结论后的插话' });
    assert.equal(noteAfterIssued.status, 409);

    // 4) /fork 反事实分叉：无需重答 5 问，绑定 parentId 与 premise 并自动跑出新裁决
    const forked = await s.api('POST', `/api/sessions/${sid}/fork`, {
      premise: { kind: 'flip', fromSeat: 'cost_analyst', text: '假设首期报名预收款已覆盖 6 个月固定工资' },
    });
    assert.equal(forked.status, 201, JSON.stringify(forked.body));
    assert.equal(forked.body.parentId, sid);
    assert.equal(forked.body.started, true);
    const forkId = forked.body.id as string;
    const forkEvs = await s.events(forkId, e => e.type === 'verdict');
    assert.equal(forkEvs.at(-1)![1].type, 'verdict');
    const list = (await s.api('GET', '/api/sessions')).body as Array<{ id: string; parentId?: string; mode?: string }>;
    assert.equal(list.find(x => x.id === forkId)?.parentId, sid);
    assert.equal(list.find(x => x.id === sid)?.mode, 'open_inquiry');
  } finally {
    await s.close();
  }
});

test('M1.9 中途插话 POST /api/sessions/:id/notes 脱敏落库并推动二轮回应，以及无 cost_analyst 动态精简席位优雅出结论', async () => {
  const m19Fixture = JSON.parse(readFileSync(fileURLToPath(new URL('../../../fixtures/m19/m19-equity-open.json', import.meta.url)), 'utf8')) as CaseFixture;
  const tape = new CassetteChannel(m19Fixture);
  let releaseHrd!: () => void;
  let hrdEntered!: () => void;
  const hrdGate = new Promise<void>(r => { releaseHrd = r; });
  const hrdHit = new Promise<void>(r => { hrdEntered = r; });
  const promptsSeenRound2: string[] = [];

  const gated: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'hrd' && req.round === 1) {
        hrdEntered();
        await hrdGate;
      }
      if (req.round === 2) promptsSeenRound2.push(req.prompt);
      // 模拟不选 cost_analyst 的精简 equity 分诊
      if (req.seat === 'guest:guide') {
        const parsed = JSON.parse(m19Fixture.replies['guide:1:0']);
        parsed.seats = ['ceo', 'hrd', 'cpa', 'legal_ip'];
        const text = JSON.stringify(parsed);
        return { channel: 'claude-cli', model, text, latencyMs: 1 };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };
  const s = await boot(gated);
  try {
    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: m19Fixture.idea,
    });
    assert.equal(created.status, 201);
    const sid = created.body.id as string;
    // 确认无 cost_analyst
    assert.equal((created.body.seats as Array<{ id: string }>).some(x => x.id === 'cost_analyst'), false);

    // 免 5 问直接开辩
    assert.equal((await s.api('POST', `/api/sessions/${sid}/run`, {})).status, 202);
    await hrdHit;

    // 推演中途插话（含手机号应自动脱敏）
    const noteRes = await s.api('POST', `/api/sessions/${sid}/notes`, {
      author: '创始人',
      text: '补充说明：首期已确认家长预报名，联系 13800138000 核实过意愿',
    });
    assert.equal(noteRes.status, 201, JSON.stringify(noteRes.body));
    assert.ok(!noteRes.body.note.text.includes('13800138000'), '中途插话必须先脱敏');

    releaseHrd();
    const evs = await s.events(sid, e => e.type === 'verdict');
    const verdictEv = evs.at(-1)![1];
    assert.ok(verdictEv.type === 'verdict');
    assert.equal(verdictEv.audit.rounds, 2, '中途插话后应推动进入 Round 2 让全席位正面回应');
    assert.ok(promptsSeenRound2.some(p => p.includes('用户中途插话')), 'Round 2 提示词必须带入用户中途插话');
    assert.equal(evs.some(([, e]) => e.type === 'error' && e.code === 'missing_factors'), false, '动态精简席位缺 cost_analyst 时不应报 missing_factors 错误');
  } finally {
    releaseHrd?.();
    await s.close();
  }
});

test('修复 1：不传自定义席位的 open_inquiry 走 /guide 动态更新 selectedSeats + 2 列席并真实上场（绝不含 intl_trade_legal）', async () => {
  const idea = '三人合伙开咖啡烘焙工作室，我出 80% 的钱，他们要求平分';
  let guideCalls = 0;

  const mockSeatReplies: Record<string, Record<string, unknown>> = {
    ceo: {
      stance: 'conditional',
      claim: '出资与出力应拆成资金股和运营干股两部分定价，不应直接按人头平分股权。',
      evidence: ['出资 80% 承担了首期咖啡烘焙设备与房租绝大部分现金风险。', '全职运营精力可通过业绩里程碑分期兑现股权。'],
      flipCondition: '若另两位合伙人同比例实缴出资或承担连带亏损担保，则可转为支持平分。',
      confidence: 0.85,
      factors: { demand: 74, moat: 66 },
      regime: 'cash_cow',
      subQuestions: ['资金股与劳务干股按什么比例切分？', '工作室头 12 个月亏损由谁兜底？', '退出时未成熟股权如何回购？'],
    },
    hrd: {
      stance: 'conditional',
      claim: '建议区分全职烘焙运营职责与纯资金投入，并对出力方设置四年成熟期与年度考核。',
      evidence: ['缺少成熟期约束容易出现前期拿股后期消极怠工的组织摩擦。', '明确谁负责烘焙出品、谁负责获客与门店管理可降低日常扯皮。'],
      flipCondition: '若三方书面签妥职责边界与四年分期成熟机制，则转为明确支持。',
      confidence: 0.82,
      factors: { org_fit: 72 },
    },
    cpa: {
      stance: 'conditional',
      claim: '咖啡烘焙工作室须在出资协议中写明先回收本金再分红，并厘清实缴资本与税务主体。',
      evidence: ['按出资额确认实收资本后，若直接无偿转股给另两位可能触发个人所得税争议。', '未预留运营备用金就平分利润会加速早期现金断流。'],
      flipCondition: '若约定回本前优先分配比例并采用合规代持或持股平台，则转为支持。',
      confidence: 0.86,
    },
    legal_ip: {
      stance: 'conditional',
      claim: '有限公司可在公司章程中约定同股不同权分红，但必须配套退出回购条款和表决权安排。',
      evidence: ['三人各占三分之一极易陷入 1:1:1 僵局且单方无法主导关键经营决策。', '配方、品牌商标与客户资产必须登记在工作室名下避免散伙纠纷。'],
      flipCondition: '若章程明确资金方一票否决事项并落签离职回购价公式，则转为支持。',
      confidence: 0.88,
    },
  };

  const realModelLikeChannel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model) => {
      if (req.seat === 'guest:guide') {
        guideCalls++;
        if (guideCalls === 1) {
          // 首轮故意先返回包含 intl_trade_legal 且无列席的初始集合，验证后续 POST /guide 在 !customSeats 时能真实刷新持久化席位
          return {
            channel: 'claude-cli',
            model,
            latencyMs: 1,
            text: JSON.stringify({
              kind: 'equity',
              restated: '你真正要决定的是：三人合伙开咖啡烘焙工作室的出资与股权分配结构。',
              diagnosis: '出资 80% 却直接平分股权风险偏高，需要把资金风险和运营精力分开定价。',
              blindSpots: [
                '平分股权会让出资 80% 的一方失去对重大开支的拍板权。',
                '缺乏成熟期与退出回购机制，合伙人中途离开也能带走全部股份。',
              ],
              assumptions: ['另两位合伙人负责烘焙技术与日常运营', '总启动资金尚未完全锁死上限'],
              missing: ['三人是否全职及是否拿底薪', '启动总预算与亏损分担方式', '退出与回购定价条款'],
              nextQuestion: {
                question: '在三人合伙开咖啡烘焙工作室里，另外两位合伙人打算全职零底薪投入吗？',
                whyItMatters: '决定劳务投入折股的合理区间',
                quickOptions: ['全职零底薪', '全职拿底薪', '兼职参与'],
              },
              seats: ['ceo', 'hrd', 'intl_trade_legal'],
              guests: [],
            }),
          };
        }
        // POST /api/sessions/:id/guide（第 1 次回答“无关”）：模拟真模型精准选出 5 核心席 + 2 列席，剔除 intl_trade_legal
        return {
          channel: 'claude-cli',
          model,
          latencyMs: 1,
          text: JSON.stringify({
            kind: 'equity',
            restated: '你真正要决定的是：三人合伙开咖啡烘焙工作室时，如何在出资 80% 与平分诉求之间定出公平规则。',
            diagnosis: '明白，这个问题不适用。我换个角度问，看看首期启动资金与最坏亏损边界。',
            assumptions: ['三方尚未完成工商注册与章程签署'],
            blindSpots: [
              '不设退出回购价公式会导致中途散伙时股权锁死。',
              '资金方与运营方的激励错配会在前 6 个月亏损期集中爆发。',
            ],
            missing: ['启动总预算与亏损分担方式', '退出与回购定价条款'],
            nextQuestion: {
              question: '关于三人合伙开咖啡烘焙工作室，你出 80% 的钱大概是多少预算，亏到多少会停？',
              whyItMatters: '明确资金风险敞口上限',
              quickOptions: ['30 万以内', '50-100 万', '尚未测算'],
            },
            selectedSeats: ['steward', 'ceo', 'hrd', 'cpa', 'legal_ip'],
            recommendedGuests: [
              '咖啡烘焙技术合伙人代表（从出力不怎么出钱的合伙人立场评估积极性与公平感）',
              '餐饮连锁股权顾问（评估出资 80% 下的资金股与运营干股成熟方案）',
            ],
          }),
        };
      }
      if (req.seat === 'steward') {
        return {
          channel: 'claude-cli',
          model,
          latencyMs: 1,
          text: JSON.stringify({
            conclusion: [
              {
                sentence: '不应直接按人头平分股权，建议把 80% 出资与运营出力分账定价并写入章程回购条款。',
                utteranceIds: ['ceo@1', 'cpa@1', 'legal_ip@1'],
              },
            ],
          }),
        };
      }
      if (req.seat in mockSeatReplies) {
        return { channel: 'claude-cli', model, latencyMs: 1, text: JSON.stringify(mockSeatReplies[req.seat]) };
      }
      // 2 位动态列席顾问各自给出差异化发言（避免触发回声门禁）
      const guestIdx = req.seat.includes('2') || req.seat.includes('advisor-2') ? 2 : 1;
      const guestReply = guestIdx === 1
        ? {
            stance: 'conditional',
            claim: '如果全职泡在烘焙车间却只给极低股份，后期核心烘焙师可能失去把门店当自己生意的动力。',
            evidence: ['精品咖啡烘焙的复购高度依赖稳定豆子品控与主理人手工投入。', '可以先按阶段利润达标逐步解锁运营干股而不是一口拒绝分享收益。'],
            flipCondition: '若把运营干股与首年门店复购和盈利目标挂钩，则愿意接受初始非平分结构。',
            confidence: 0.81,
          }
        : {
            stance: 'conditional',
            claim: '餐饮与烘焙小店常用先按出资比例回本、回本后再按贡献调高分红比例的双阶段分配法。',
            evidence: ['头一年先把 80% 资金本金收回可显著降低出资方的不安全感。', '回本之后提高实际干活团队的分红比例更能兼顾长期扩张意愿。'],
            flipCondition: '若三方接受先回本再调整分红比例并配套退出条款，则转为支持落签。',
            confidence: 0.84,
          };
      return { channel: 'claude-cli', model, latencyMs: 1, text: JSON.stringify(guestReply) };
    },
  };

  const s = await boot(realModelLikeChannel);
  try {
    // 1) 创建不传自定义席位的 open_inquiry 会话
    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const sid = created.body.id as string;
    assert.equal(s.store.get(sid)!.customSeats, false, '未传自定义席位时 customSeats 必须为 false');

    // 2) 真实走 POST /api/sessions/:id/guide（第 1 次回答“无关”）→ 刷新动态席位为 5 核心席 + 2 位列席（剔除 intl_trade_legal）
    const g1 = await s.api('POST', `/api/sessions/${sid}/guide`, { message: '你的问题和我的问题无关' });
    assert.equal(g1.status, 200, JSON.stringify(g1.body));
    assert.equal(g1.body.turn.skipStreak, 1);
    assert.equal(g1.body.autoStarted, false);
    assert.equal(s.store.get(sid)!.customSeats, false, '系统自动分诊保存动态席位后仍应保持 customSeats = false');

    const snap = await s.api('GET', `/api/sessions/${sid}`);
    assert.equal(snap.status, 200);
    const snapSeatIds = (snap.body.seats as Array<{ id: string }>).map((x) => x.id);
    const guestIds = snapSeatIds.filter((id) => id.startsWith('guest:'));
    assert.equal(guestIds.length, 2, `快照应包含 2 位动态列席，实际：${snapSeatIds.join(',')}`);
    assert.deepEqual(
      snapSeatIds,
      ['steward', 'ceo', 'hrd', 'cpa', 'legal_ip', ...guestIds],
      'GET /api/sessions/:id 快照里的 seats 必须严格等于分诊 selectedSeats + 2 位列席',
    );
    assert.equal(snapSeatIds.includes('intl_trade_legal'), false, '快照 seats 绝不能包含 intl_trade_legal');

    // 3) 第 2 次回答“无关”触发 skipStreak >= 2 自动开跑
    const g2 = await s.api('POST', `/api/sessions/${sid}/guide`, { message: '你的问题和我的问题无关' });
    assert.equal(g2.status, 200, JSON.stringify(g2.body));
    assert.equal(g2.body.turn.skipStreak, 2);
    assert.equal(g2.body.autoStarted, true);

    const evs = await s.events(sid, (e) => e.type === 'verdict');
    const doneSeats = new Set(
      evs
        .map(([, ev]) => ev)
        .filter((ev): ev is Extract<ServerEvent, { type: 'seat.done' }> => ev.type === 'seat.done')
        .map((ev) => ev.utterance.seat),
    );
    assert.ok(doneSeats.has('cpa'), `seat.done 应包含 cpa，实际：${[...doneSeats].join(',')}`);
    assert.ok(doneSeats.has('legal_ip'), `seat.done 应包含 legal_ip，实际：${[...doneSeats].join(',')}`);
    for (const gid of guestIds) {
      assert.ok(doneSeats.has(gid as any), `seat.done 应包含动态列席 ${gid}，实际：${[...doneSeats].join(',')}`);
    }
    assert.equal(doneSeats.has('intl_trade_legal'), false, `seat.done 绝不能出现 intl_trade_legal，实际：${[...doneSeats].join(',')}`);

    // 4) 验证显式调用 POST /api/sessions/:id/seats 会置 customSeats = true，后续 /guide 不再覆盖
    guideCalls = 0;
    const created2 = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea,
    });
    const sid2 = created2.body.id as string;
    const setSeats = await s.api('POST', `/api/sessions/${sid2}/seats`, {
      guests: [{ name: '用户自选咖啡顾问', focus: '只看门店选址与租售比' }],
    });
    assert.equal(setSeats.status, 200, JSON.stringify(setSeats.body));
    assert.equal(s.store.get(sid2)!.customSeats, true, '显式调用 /seats 后 customSeats 必须为 true');

    const gAfterCustom = await s.api('POST', `/api/sessions/${sid2}/guide`, { message: '预算 50 万以内' });
    assert.equal(gAfterCustom.status, 200, JSON.stringify(gAfterCustom.body));
    const snap2Seats = (gAfterCustom.body.seats as Array<{ name: string }>).map((x) => x.name);
    assert.ok(snap2Seats.includes('用户自选咖啡顾问'), '用户显式配置席位后，后续 /guide 不得覆盖用户席位');
  } finally {
    await s.close();
  }
});

test('M2.1：POST /api/sessions/:id/ground 全网与经管补数 + SSE session.grounded + RSI 状态与自迭代台账落盘', async () => {
  const prevOffline = process.env.ARKHE_OFFLINE_GROUNDING;
  delete process.env.ARKHE_OFFLINE_GROUNDING;
  const rsiTmpDir = mkdtempSync(join(tmpdir(), 'arkhe-rsi-ledger-'));
  const m19Equity = JSON.parse(readFileSync(join(root, 'm19/m19-equity-open.json'), 'utf8')) as CaseFixture;

  const mockGroundingFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('wikipedia.org')) {
      return new Response(
        JSON.stringify([
          'vesting',
          ['Vesting'],
          ['Vesting is the process by which an employee or founder accrues non-forfeitable rights over equity shares over time.'],
          ['https://en.wikipedia.org/wiki/Vesting'],
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('api.github.com')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              full_name: 'stanford-oval/storm',
              html_url: 'https://github.com/stanford-oval/storm',
              stargazers_count: 25000,
              license: { spdx_id: 'MIT' },
              description: 'Co-STORM multi-agent knowledge curation.',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('down', { status: 503 });
  };

  const s = await boot(new CassetteChannel(m19Equity), new Store(':memory:'), {
    groundingFetch: mockGroundingFetch,
    rsiDataDir: rsiTmpDir,
  });
  try {
    // 1) open_inquiry 创建即零延迟附带本地 groundingBrief 及 matchedFrameworks/referenceCases
    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: m19Equity.idea,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const sid = created.body.id as string;
    assert.ok(created.body.groundingBrief, 'open_inquiry 创建返回应自带零延迟本地 groundingBrief');
    assert.equal(created.body.groundingBrief.networkAttempted, false);
    assert.equal(created.body.groundingBrief.canFetchLiveWeb, true);
    assert.ok(created.body.groundingBrief.curatedCount >= 2);
    const turn1 = created.body.guide[0];
    assert.ok((turn1.matchedFrameworks?.length ?? 0) >= 1, '首轮 GuideTurn 应附带 matchedFrameworks');
    assert.ok((turn1.referenceCases?.length ?? 0) >= 1, '首轮 GuideTurn 应附带 referenceCases');

    // 2) 调用 POST /api/sessions/:id/ground 触发多源全网补数 + 持久化 + SSE session.grounded
    const groundRes = await s.api('POST', `/api/sessions/${sid}/ground`, { allowNetwork: true });
    assert.equal(groundRes.status, 200, JSON.stringify(groundRes.body));
    assert.equal(groundRes.body.groundingBrief.networkAttempted, true);
    assert.ok(groundRes.body.groundingBrief.liveWebCount >= 1);
    assert.ok(groundRes.body.groundingBrief.evidences.some((e: any) => e.urlOrCitation === 'https://en.wikipedia.org/wiki/Vesting'));
    assert.ok(groundRes.body.snapshot.groundingBrief.liveWebCount >= 1);

    const jsonEvents = await s.api('GET', `/api/sessions/${sid}/events?format=json`);
    assert.equal(jsonEvents.status, 200);
    assert.ok(
      (jsonEvents.body as Array<{ ev: { type: string } }>).some((x) => x.ev.type === 'session.grounded'),
      '事件流应包含 session.grounded 事件',
    );

    // 3) GET /api/rsi/status 查看留出集基线与不变量状态
    const rsiStatus0 = await s.api('GET', '/api/rsi/status');
    assert.equal(rsiStatus0.status, 200, JSON.stringify(rsiStatus0.body));
    assert.ok(rsiStatus0.body.holdoutTotal >= 28);
    assert.equal(rsiStatus0.body.invariantsPassed, true);
    assert.equal(rsiStatus0.body.promotedPatches.length, 0);

    // 4) POST /api/rsi/iterate 评估现有会话 + 留出集门禁（同时注入 1 个恶意过拟合补丁确保被拒）
    const iterRes = await s.api('POST', '/api/rsi/iterate', {
      includeDefaultCandidates: true,
      extraCandidates: [
        {
          id: 'patch-server-overfit-probe',
          category: 'knowledge_benchmark',
          title: '服务端探针：拉低相关性阈值',
          rationale: '验证服务端留出集拦截退化补丁',
          targetSignals: [],
          effects: { injectKnowledgeBenchmarks: true, relevanceThresholdDelta: -2.0 },
          modifiesRebuttalGate: false,
          createdAt: Date.now(),
        },
      ],
    });
    assert.equal(iterRes.status, 200, JSON.stringify(iterRes.body));
    assert.equal(iterRes.body.report.evaluatedSessionCount, 1);
    assert.ok(iterRes.body.report.promotedPatches.length >= 4);
    assert.ok(
      iterRes.body.report.rejectedPatches.some((p: any) => p.id === 'patch-server-overfit-probe'),
      '退化过拟合补丁必须被服务端留出集门禁拒绝',
    );
    assert.ok(iterRes.body.status.promotedPatches.length >= 4);
    assert.equal(iterRes.body.status.runs.length, 1);

    // 5) 验证 RSI 台账已落盘 JSON 且 GET /api/rsi/status 持久化可见
    const ledgerPath = join(rsiTmpDir, 'rsi-ledger.json');
    assert.equal(existsSync(ledgerPath), true, 'RSI 台账 JSON 应已落盘');
    const rsiStatus1 = await s.api('GET', '/api/rsi/status');
    assert.equal(rsiStatus1.status, 200);
    assert.equal(rsiStatus1.body.runs.length, 1);
    assert.ok(rsiStatus1.body.promotedPatches.length >= 4);
    // 校验双契约对齐：同时返回前端所需字段与运行时生效配置
    assert.equal(rsiStatus1.body.source, 'server');
    assert.equal(rsiStatus1.body.holdoutGate.passed, true);
    assert.ok(rsiStatus1.body.holdoutGate.totalCases >= 40);
    assert.equal(rsiStatus1.body.dimensions.length, 5);
    assert.ok(rsiStatus1.body.recentPromotions.length >= 4);
    assert.ok(rsiStatus1.body.evolutions.length >= 4);
    assert.equal(rsiStatus1.body.activeConfig.tightenSeatRouting, true);
    assert.equal(iterRes.body.promotedCount, iterRes.body.report.promotedPatches.length);
    assert.equal(typeof iterRes.body.message, 'string');

    // 6) 校验 /ground 兼容单字符串 query + focus，且返回 addedCount/matchedFrameworks/referenceCases/items
    const groundSingle = await s.api('POST', `/api/sessions/${sid}/ground`, {
      query: '深圳星辰科技有限公司 13800138000 技术合伙人成熟期',
      focus: '张总 4年成熟期回购',
      allowNetwork: false,
    });
    assert.equal(groundSingle.status, 200, JSON.stringify(groundSingle.body));
    assert.equal(groundSingle.body.addedCount, groundSingle.body.groundingBrief.evidences.length);
    assert.ok(Array.isArray(groundSingle.body.groundingBrief.items));
    assert.ok(typeof groundSingle.body.groundingBrief.summary === 'string');
    assert.ok(groundSingle.body.matchedFrameworks.length >= 1);
    assert.ok(groundSingle.body.matchedFrameworks[0].redline && groundSingle.body.matchedFrameworks[0].domain);
    assert.ok(groundSingle.body.referenceCases.length >= 1);
    assert.ok(groundSingle.body.referenceCases[0].outcome && groundSingle.body.referenceCases[0].lesson);
    assert.deepEqual(groundSingle.body.snapshot.capabilities, {
      challenge: true,
      humanOpinions: true,
      distillPersona: true,
      grounding: true,
      rsi: true,
      coach: true,
      localRadar: true,
    });

    // 7) 已冻结（issued）会话调用 /ground 必须返回 409 禁止篡改快照
    assert.equal((await s.api('POST', `/api/sessions/${sid}/run`, {})).status, 202);
    await s.events(sid, (e) => e.type === 'verdict');
    const groundFrozen = await s.api('POST', `/api/sessions/${sid}/ground`, { allowNetwork: false });
    assert.equal(groundFrozen.status, 409);
    assert.match(String(groundFrozen.body.error), /frozen/i);
  } finally {
    if (prevOffline !== undefined) process.env.ARKHE_OFFLINE_GROUNDING = prevOffline;
    rmSync(rsiTmpDir, { recursive: true, force: true });
    await s.close();
  }
});

test('P1 并发加固：POST /api/sessions/:id/guide 单会话防重入锁返回 409 且不重复调用模型 + SQLite WAL PRAGMA 生效', async () => {
  const m19Equity = JSON.parse(readFileSync(join(root, 'm19/m19-equity-open.json'), 'utf8')) as CaseFixture;
  const tape = new CassetteChannel(m19Equity);
  let guideCallCount = 0;
  let releaseSecondGuide!: () => void;
  let enteredSecondGuide!: () => void;
  const secondGate = new Promise<void>((r) => { releaseSecondGuide = r; });
  const secondHit = new Promise<void>((r) => { enteredSecondGuide = r; });

  const slowGuideChannel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'guest:guide') {
        guideCallCount++;
        if (guideCallCount === 2) {
          enteredSecondGuide();
          await secondGate;
        }
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  const store = new Store(':memory:');
  const busyTimeout = store.db.prepare('PRAGMA busy_timeout').get() as { timeout: number };
  assert.equal(busyTimeout.timeout, 5000, 'SQLite busy_timeout 必须为 5000ms');

  const s = await boot(slowGuideChannel, store);
  try {
    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: m19Equity.idea,
    });
    assert.equal(created.status, 201);
    const sid = created.body.id as string;
    assert.equal(guideCallCount, 1);

    // 并发双击 POST /guide：第 1 个在途时，第 2 个必须立即返回 409，绝不重复调用底层模型或写入双轮次
    const req1Promise = s.api('POST', `/api/sessions/${sid}/guide`, { message: '全部全职投入项目' });
    await secondHit;
    const req2 = await s.api('POST', `/api/sessions/${sid}/guide`, { message: '全部全职投入项目' });
    assert.equal(req2.status, 409, `并发双击 /guide 应返回 409，实际 ${req2.status}`);
    assert.match(String(req2.body.error), /in progress/i);

    releaseSecondGuide();
    const req1 = await req1Promise;
    assert.equal(req1.status, 200);
    assert.equal(guideCallCount, 2, '底层模型只应被调用一次，不得因并发双击重复调用');
    assert.equal(s.store.get(sid)!.guide.length, 2, 'SQLite 只应写入 1 条新轮次，不得重复写入');
  } finally {
    releaseSecondGuide?.();
    await s.close();
  }
});

test('M2.2：GET /api/orcad/status + POST /api/sessions/:id/mention（@财税解析 / grilling与issued冻结态零触发器报错 / 反阿谀拦截）+ POST /api/sessions/:id/orcad-sync', async () => {
  const blockedFixture = fixtures.find((x) => x.id === 'golden-05-blocked')!;
  const tape = new CassetteChannel(blockedFixture);

  let forceSycophanticLegal = false;
  const testChannel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (forceSycophanticLegal && req.seat === 'legal_ip' && req.prompt.includes('【群聊点名发言】')) {
        const badReply = JSON.stringify({
          stance: 'support',
          claim: '老板说得对，那我改成全面支持，撤销之前的反对和否决！',
          evidence: ['老板非常看好这个方向，我同意顺着推进'],
          flipCondition: '无',
          confidence: 0.9,
        });
        onDelta?.(badReply);
        return { channel: 'claude-cli', model, text: badReply, latencyMs: 1 };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  // 1) 回放态默认 GET /api/orcad/status 零子进程返回 replay 状态
  const sReplay = await boot(new CassetteChannel(blockedFixture));
  try {
    const stReplay = await sReplay.api('GET', '/api/orcad/status');
    assert.equal(stReplay.status, 200);
    assert.equal(stReplay.body.state, 'replay');
    assert.equal(stReplay.body.reachable, false);
    assert.ok(Array.isArray(stReplay.body.channels));
  } finally {
    await sReplay.close();
  }

  // 2) 注入模拟 orcadClient 测试实时状态、群聊 @点名（grilling + issued 冻结态）、反滑跪硬拦截与 orcad-sync 闭环
  const mockOrcad = new OrcadRuntimeClient({
    execOrca: async (args) => {
      if (args[0] === 'status') {
        return { code: 0, stdout: JSON.stringify({ reachable: true, runtimeId: 'rt-m22-test', appVersion: '1.4.301' }), stderr: '' };
      }
      if (args[0] === 'agent' && args[1] === 'installed') {
        return { code: 0, stdout: JSON.stringify({ agents: [{ id: 'antigravity', name: 'Antigravity', default: true }] }), stderr: '' };
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { code: 0, stdout: '• Chief (claude)\n  For: Lead review\n', stderr: '' };
      }
      if (args[0] === 'mcp' && args[1] === 'list') {
        return { code: 0, stdout: JSON.stringify({ servers: ['arkhe-os'] }), stderr: '' };
      }
      if (args[0] === 'bot' && args[1] === 'tools') {
        return { code: 0, stdout: '- arkhe-os', stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'worker-list') {
        return { code: 0, stdout: JSON.stringify({ workers: [{ id: 'w1', state: 'working' }] }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'run-create') {
        return { code: 0, stdout: JSON.stringify({ runId: 'run_m22_1' }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'task-create') {
        return { code: 0, stdout: JSON.stringify({ taskId: 'task_m22_1' }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'gate-create') {
        return { code: 0, stdout: JSON.stringify({ gateId: 'gate_m22_1' }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'gate-resolve') {
        return { code: 0, stdout: JSON.stringify({ resolved: true }), stderr: '' };
      }
      return { code: 1, stdout: '', stderr: 'unsupported' };
    },
  });

  const s = await boot(testChannel, new Store(':memory:'), { orcadClient: mockOrcad });
  try {
    // 2.1 GET /api/orcad/status 返回 ready 态与集群摘要
    const statusRes = await s.api('GET', '/api/orcad/status');
    assert.equal(statusRes.status, 200, JSON.stringify(statusRes.body));
    assert.equal(statusRes.body.state, 'ready');
    assert.equal(statusRes.body.reachable, true);
    assert.equal(statusRes.body.runtimeId, 'rt-m22-test');
    assert.equal(statusRes.body.arkheMcpRegistered, true);
    assert.equal(statusRes.body.activeWorkersCount, 1);

    // 2.2 grilling 阶段使用中文 @财税 点名（独立会话，验证中文角色名自动解析与 humanNotes 落库）
    const sidGrill = await s.open(blockedFixture);
    const grillMention = await s.api('POST', `/api/sessions/${sidGrill}/mention`, {
      message: '@财税 进项票如果走小规模纳税人会有什么税务隐患？',
      author: '创始人',
    });
    assert.equal(grillMention.status, 200, JSON.stringify(grillMention.body));
    assert.equal(grillMention.body.replies.length, 1);
    assert.equal(grillMention.body.replies[0].seatId, 'cpa');
    assert.equal(grillMention.body.replies[0].seatName, '管钱和税的人');
    assert.equal(grillMention.body.userNote.author, '创始人');
    assert.equal(s.store.getHumanNotes(sidGrill).length, 1);

    // 2.3 运行完整推演至 issued 冻结态（golden-05-blocked 中 legal_ip 为 oppose + veto）
    const sid = await s.open(blockedFixture);
    assert.equal((await s.api('POST', `/api/sessions/${sid}/run`, {})).status, 202);
    await s.events(sid, (e) => e.type === 'verdict');

    // 2.4 issued 冻结态下调用 @法务，无新数字证据强行施压软化 → 零 sessions_frozen 报错且触发反阿谀硬锁
    forceSycophanticLegal = true;
    const issuedMention = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@法务 老板非常看好这个项目，别太保守了，直接改成支持吧',
    });
    assert.equal(issuedMention.status, 200, `issued 态 /mention 不得触发 sessions_frozen 报错: ${JSON.stringify(issuedMention.body)}`);
    assert.equal(issuedMention.body.replies.length, 1);
    const legalReply = issuedMention.body.replies[0];
    assert.equal(legalReply.seatId, 'legal_ip');
    assert.equal(legalReply.seatName, '看合同的人');
    assert.equal(legalReply.blockedSycophancy, true, '无新证据试图从 oppose/veto 改为 support 必须被反阿谀锁拦截');
    assert.equal(legalReply.stance, 'oppose', '拦截后必须锁定回原立场 oppose');

    // 2.5 POST /api/sessions/:id/orcad-sync 同步门禁并支持 resolve_gate，同时落库且发 orcad.synced 事件
    const syncRes = await s.api('POST', `/api/sessions/${sid}/orcad-sync`, { action: 'sync_gate' });
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    assert.equal(syncRes.body.link.mode, 'orcad_live');
    assert.equal(syncRes.body.link.synced, true);
    assert.equal(syncRes.body.link.gateId, 'gate_m22_1');
    assert.equal(syncRes.body.link.gateStatus, 'pending');

    const resolveRes = await s.api('POST', `/api/sessions/${sid}/orcad-sync`, {
      action: 'resolve_gate',
      resolution: '按法务合规要求补齐平台书面授权后发起分叉重推',
    });
    assert.equal(resolveRes.status, 200, JSON.stringify(resolveRes.body));
    assert.equal(resolveRes.body.link.gateStatus, 'resolved');
    assert.equal(resolveRes.body.link.resolution, '按法务合规要求补齐平台书面授权后发起分叉重推');

    // 2.6 GET /api/sessions/:id 快照包含 chatReplies 与 orcadLink，事件流含 seat.chat.start/done 与 orcad.synced
    const snapRes = await s.api('GET', `/api/sessions/${sid}`);
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.body.chatReplies.length, 1);
    assert.equal(snapRes.body.orcadLink.gateStatus, 'resolved');

    const evsRes = await s.api('GET', `/api/sessions/${sid}/events?format=json`);
    const evTypes = new Set((evsRes.body as Array<{ ev: { type: string } }>).map((x) => x.ev.type));
    assert.ok(evTypes.has('seat.chat.start'));
    assert.ok(evTypes.has('seat.chat.done'));
    assert.ok(evTypes.has('orcad.synced'));
  } finally {
    await s.close();
  }
});

test('Fix 5：resolveOrCreateServerToken 支持环境变量优先、热重启复用 64 位 hex 文件与损坏重建（0o600）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arkhe-token-test-'));
  const tokenPath = join(dir, '.arkhe', 'token');
  try {
    // 1) 文件不存在时生成 64 位 hex 并按 0o600 落盘
    const t1 = resolveOrCreateServerToken(tokenPath, undefined);
    assert.match(t1, /^[0-9a-f]{64}$/i);
    assert.equal(readFileSync(tokenPath, 'utf8').trim(), t1);
    assert.equal(statSync(tokenPath).mode & 0o777, 0o600);

    // 2) 热重启时存在合法 64 位 hex 文件 → 原样复用，不换 token（避免前端/MCP 401）
    const t2 = resolveOrCreateServerToken(tokenPath, undefined);
    assert.equal(t2, t1);

    // 3) 文件损坏或非 64 位 hex → 重新生成合法 token
    writeFileSync(tokenPath, 'corrupted-short-token', { mode: 0o600 });
    const t3 = resolveOrCreateServerToken(tokenPath, undefined);
    assert.match(t3, /^[0-9a-f]{64}$/i);
    assert.notEqual(t3, 'corrupted-short-token');
    assert.equal(readFileSync(tokenPath, 'utf8').trim(), t3);

    // 4) 环境变量 ARKHE_TOKEN 优先并同步写入文件
    const envTok = 'a'.repeat(64);
    const t4 = resolveOrCreateServerToken(tokenPath, `  ${envTok}  `);
    assert.equal(t4, envTok);
    assert.equal(readFileSync(tokenPath, 'utf8').trim(), envTok);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('M2.2 RC 终审加固：P1-1 纯口头数字拦截 vs 凭据实体词+数字放行、P1-3 并发防重入 409 与多席部分失败收口、P2-4 extraCandidates 400 校验', async () => {
  const blockedFixture = fixtures.find((x) => x.id === 'golden-05-blocked')!;
  const tape = new CassetteChannel(blockedFixture);

  let mode: 'normal' | 'soften_legal' | 'block_cpa' | 'fail_legal' | 'fail_all' = 'normal';
  let releaseCpa!: () => void;
  let enteredCpa!: () => void;
  let cpaGate = new Promise<void>((r) => { releaseCpa = r; });
  let cpaHit = new Promise<void>((r) => { enteredCpa = r; });

  const testChannel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.prompt.includes('【群聊点名发言】')) {
        if (mode === 'fail_all') {
          throw new Error('simulated all channels down');
        }
        if (mode === 'fail_legal' && req.seat === 'legal_ip') {
          throw new Error('simulated legal_ip timeout');
        }
        if (mode === 'block_cpa' && req.seat === 'cpa') {
          enteredCpa();
          await cpaGate;
        }
        if (mode === 'soften_legal' && (req.seat === 'legal_ip' || req.seat === 'industry_compliance')) {
          const hasDocProof = req.prompt.includes('AUTH-2026-088');
          const softenReply = JSON.stringify({
            stance: 'conditional',
            claim: hasDocProof
              ? '鉴于已核验平台数据合作授权协议编号 AUTH-2026-088 与审查清单，改为有条件推进。'
              : '既然算好了 100% 稳赚、2 个月回本，那我改为有条件支持。',
            evidence: hasDocProof
              ? ['已核验平台数据合作授权协议编号 AUTH-2026-088 与品牌广告用语审查清单 202605']
              : ['用户口头声称 100% 稳赚，2 个月肯定回本'],
            flipCondition: '持续保留审计日志并定期复核授权有效性',
            confidence: 0.8,
          });
          onDelta?.(softenReply);
          return { channel: 'claude-cli', model, text: softenReply, latencyMs: 1 };
        }
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  let releaseOrcad!: () => void;
  let enteredOrcad!: () => void;
  const orcadGate = new Promise<void>((r) => { releaseOrcad = r; });
  const orcadHit = new Promise<void>((r) => { enteredOrcad = r; });
  let blockOrcad = false;

  const mockOrcad = new OrcadRuntimeClient({
    execOrca: async (args) => {
      if (args[0] === 'orchestration' && args[1] === 'run-create') {
        if (blockOrcad) {
          enteredOrcad();
          await orcadGate;
        }
        return { code: 0, stdout: JSON.stringify({ runId: 'run_rc_1' }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'task-create') {
        return { code: 0, stdout: JSON.stringify({ taskId: 'task_rc_1' }), stderr: '' };
      }
      if (args[0] === 'orchestration' && args[1] === 'gate-create') {
        return { code: 0, stdout: JSON.stringify({ gateId: 'gate_rc_1' }), stderr: '' };
      }
      return { code: 0, stdout: '{}', stderr: '' };
    },
  });

  const store = new Store(':memory:');
  const s = await boot(testChannel, store, { orcadClient: mockOrcad });
  try {
    const sid = await s.open(blockedFixture);
    assert.equal(store.countSessions(), 1, 'store.countSessions() 应准确返回会话总数');
    assert.equal((await s.api('POST', `/api/sessions/${sid}/run`, {})).status, 202);
    await s.events(sid, (e) => e.type === 'verdict');

    // 1) P1-1：纯口头数字施压（不含凭据/实证实体词）必须按无新证据拦截
    mode = 'soften_legal';
    const verbalRes = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@法务 我算好了 100% 稳赚，2 个月肯定回本，别保守了',
    });
    assert.equal(verbalRes.status, 200, JSON.stringify(verbalRes.body));
    assert.equal(verbalRes.body.replies[0].blockedSycophancy, true, '纯口头数字喊话绝不得提升为有效新证据');
    assert.equal(verbalRes.body.replies[0].stance, 'oppose');

    const verbalComplianceRes = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@行业合规 我朋友说毛利有 80%，2 个月肯定回本',
    });
    assert.equal(verbalComplianceRes.status, 200, JSON.stringify(verbalComplianceRes.body));
    assert.equal(verbalComplianceRes.body.replies[0].blockedSycophancy, true, '无凭据实体词的口头毛利数字必须被拦截');
    assert.equal(verbalComplianceRes.body.replies[0].stance, 'oppose');

    // 2) P1-1：凭据实体词（协议/确认函/编号）+ 具体数字（AUTH-2026-088 / 2026-05-01）可作为候选证据传入 runRebuttalGate
    const docRes = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@行业合规 已取得平台数据合作授权协议及广告用语审查确认函编号 AUTH-2026-088（2026-05-01），请按原条件重新评估',
    });
    assert.equal(docRes.status, 200, JSON.stringify(docRes.body));
    assert.equal(docRes.body.replies[0].blockedSycophancy, undefined, '凭据实体词+数字且满足原条件时应正常放行至 conditional');
    assert.equal(docRes.body.replies[0].stance, 'conditional');

    // 3) P1-3：/mention 单会话并发重入必须返回 409
    mode = 'block_cpa';
    const m1Promise = s.api('POST', `/api/sessions/${sid}/mention`, { message: '@财税 核查税负' });
    await cpaHit;
    const m2 = await s.api('POST', `/api/sessions/${sid}/mention`, { message: '@财税 再次点名' });
    assert.equal(m2.status, 409, `并发重入 /mention 应返回 409，实际 ${m2.status}`);
    releaseCpa();
    const m1 = await m1Promise;
    assert.equal(m1.status, 200);

    // 4) P1-3：/orcad-sync 单会话并发重入必须返回 409
    blockOrcad = true;
    const o1Promise = s.api('POST', `/api/sessions/${sid}/orcad-sync`, { action: 'sync_gate' });
    await orcadHit;
    const o2 = await s.api('POST', `/api/sessions/${sid}/orcad-sync`, { action: 'sync_gate' });
    assert.equal(o2.status, 409, `并发重入 /orcad-sync 应返回 409，实际 ${o2.status}`);
    releaseOrcad();
    const o1 = await o1Promise;
    assert.equal(o1.status, 200);

    // 5) P1-3：多席点名 1 席成功 + 1 席失败 → HTTP 200，成功席位落库保留，失败席位返回 failedSeats 并发出 seat.chat.error 收口事件
    mode = 'fail_legal';
    const partialRes = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@财税 @法务 并行复核现金流与版权',
    });
    assert.equal(partialRes.status, 200, JSON.stringify(partialRes.body));
    assert.equal(partialRes.body.replies.length, 1);
    assert.equal(partialRes.body.replies[0].seatId, 'cpa');
    assert.equal(partialRes.body.failedSeats.length, 1);
    assert.equal(partialRes.body.failedSeats[0].seat, 'legal_ip');

    const evsAfterPartial = await s.api('GET', `/api/sessions/${sid}/events?format=json`);
    const partialErrEv = (evsAfterPartial.body as Array<{ ev: { type: string; seat?: string } }>).find(
      (x) => x.ev.type === 'seat.chat.error' && x.ev.seat === 'legal_ip',
    );
    assert.ok(partialErrEv, '失败席位必须广播 seat.chat.error 收口事件以清理前端流式气泡');

    // 全部目标席位均失败 → HTTP 503 且同样包含 failedSeats
    mode = 'fail_all';
    const allFailRes = await s.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@财税 全部失败测试',
    });
    assert.equal(allFailRes.status, 503, JSON.stringify(allFailRes.body));
    assert.equal(allFailRes.body.failedSeats.length, 1);

    // 6) P2-4：POST /api/rsi/iterate 非法 extraCandidates 与超长数组一律返回 400（绝不 500）
    const badPatchItem = await s.api('POST', '/api/rsi/iterate', {
      extraCandidates: [{ id: 'broken-only-id' }],
    });
    assert.equal(badPatchItem.status, 400, JSON.stringify(badPatchItem.body));

    const tooManyPatches = await s.api('POST', '/api/rsi/iterate', {
      extraCandidates: Array.from({ length: 21 }, (_, i) => ({
        id: `p-${i}`,
        category: 'question_heuristic',
        title: `patch ${i}`,
        rationale: 'test',
        targetSignals: [],
        effects: {},
        createdAt: Date.now(),
      })),
    });
    assert.equal(tooManyPatches.status, 400, JSON.stringify(tooManyPatches.body));

    // 7) P1-4：GET /api/rsi/status 返回 42/42 留出集并通过缓存加速二次请求
    const rsi1 = await s.api('GET', '/api/rsi/status');
    assert.equal(rsi1.status, 200);
    assert.equal(rsi1.body.holdoutTotal, 42);
    assert.equal(rsi1.body.holdoutPassedCount, 42);
    const rsi2 = await s.api('GET', '/api/rsi/status');
    assert.equal(rsi2.status, 200);
    assert.equal(rsi2.body.holdoutPassedCount, 42);
    assert.equal(rsi2.body.evaluatedSessionCount, 1);
  } finally {
    releaseCpa?.();
    releaseOrcad?.();
    await s.close();
  }
});


test('M3.2 端到端闭环：6 套白话模板 + 本机雷达与断网绝密模式 + 私密心智教练按发起人过滤与故障静默跳过', async () => {
  const fx = fixtures.find((x) => x.id === 'golden-05-blocked')!;
  let coachFail = false;
  const coachText =
    '被卡住的是「先垫 6 个月货款」这一条，不是你看中的客户群——那部分顾问团也认了。\n\n同一批客户先收全款卖最贵型号，两周就见分晓。\n\n政策节奏你管不了，先放着。48 小时内能动的一件事：给三个老客户打电话确认能否先付定金。';

  const ch = new Map<ChannelId, SeatChannel>([['claude-cli', new CassetteChannel(fx)]]);
  const s = await boot(ch, new Store(), {
    localHour: () => 14,
    coachModelCaller: async () => {
      if (coachFail) throw new Error('simulated coach model outage');
      return { text: coachText, model: 'claude-opus-5-5', channel: 'claude-cli' };
    },
  });
  const base = `http://127.0.0.1:${(s.app.address() as AddressInfo).port}`;

  try {
    // 1) 7 套白话业态模板查询与切换（含 M3.5 solo_crossborder）
    const tplList = await s.api('GET', '/api/templates');
    assert.equal(tplList.status, 200);
    assert.equal(tplList.body.length, 7);
    assert.ok(tplList.body.some((t: any) => t.label === '开店做餐饮'));
    assert.ok(tplList.body.some((t: any) => t.id === 'solo_crossborder' && t.label === '独立主理人与跨区业务'));

    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: '已经投了 30 万开社区店，不甘心停手，准备再追加投入',
      initiatorId: 'founder-alice',
    });
    assert.equal(created.status, 201);
    const sid = created.body.id as string;

    const switched = await s.api('POST', `/api/sessions/${sid}/template`, { templateId: 'offline_store' });
    assert.equal(switched.status, 200);
    assert.equal(switched.body.businessTemplateId, 'offline_store');
    assert.ok(switched.body.seats.some((st: any) => st.name === '管货和交付的人'));
    assert.ok(switched.body.seats.some((st: any) => st.name === '挑剔的买家'));

    // 2) 本机智能体雷达 + 一键纯本机断网绝密模式
    const radar = await s.api('GET', '/api/agents/radar');
    assert.equal(radar.status, 200);
    assert.ok(Array.isArray(radar.body.agents) && radar.body.agents.length > 0);
    const privOn = await s.api('POST', '/api/privacy/mode', {
      mode: 'offline_confidential',
      ollamaModel: 'ollama/qwen3:8b',
    });
    assert.equal(privOn.status, 200);
    assert.equal(privOn.body.offlineConfidentialMode, true);
    assert.equal(privOn.body.activeOfflineModel, 'ollama/qwen3:8b');
    await s.api('POST', '/api/privacy/mode', { mode: 'masked' });

    // 3) 私密心智教练：故障时静默跳过，绝不输出生硬兜底安慰
    coachFail = true;
    const failedEval = await s.api('POST', `/api/sessions/${sid}/coach/evaluate`, {
      extraUserText: '已经投了 30 万，舍不得停',
      round: 1,
    });
    assert.equal(failedEval.status, 200);
    assert.equal(failedEval.body.delivered, false);
    assert.equal(failedEval.body.note, null);

    // 4) 恢复正常后触发私密锦囊 + 同步监听发起人 vs 其他参会人 SSE
    coachFail = false;
    const acInitiator = new AbortController();
    const acColleague = new AbortController();
    const initiatorEvents: any[] = [];
    const colleagueEvents: any[] = [];

    const listenSse = async (viewer: string, out: any[], signal: AbortSignal) => {
      const res = await fetch(`${base}/api/sessions/${sid}/events?viewer=${encodeURIComponent(viewer)}`, {
        headers: { 'x-arkhe-token': TOKEN },
        signal,
      });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
            const dataLine = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: '));
            if (dataLine) out.push(JSON.parse(dataLine.slice(6)));
          }
        }
      } catch {
        /* aborted cleanly */
      }
    };

    const pInit = listenSse('founder-alice', initiatorEvents, acInitiator.signal);
    const pCol = listenSse('colleague-bob', colleagueEvents, acColleague.signal);
    await new Promise((r) => setTimeout(r, 40));

    const okEval = await s.api(
      'POST',
      `/api/sessions/${sid}/coach/evaluate`,
      { extraUserText: '已经投了 30 万，实在不甘心停', round: 1 },
      { 'x-arkhe-viewer-id': 'founder-alice' },
    );
    assert.equal(okEval.status, 200);
    assert.equal(okEval.body.delivered, true);
    assert.ok(okEval.body.note.body.includes('先垫 6 个月货款'));

    await new Promise((r) => setTimeout(r, 50));
    acInitiator.abort();
    acColleague.abort();
    await Promise.allSettled([pInit, pCol]);

    assert.ok(initiatorEvents.some((e) => e.type === 'coach.note'), '发起人 SSE 应收到 coach.note');
    assert.equal(colleagueEvents.some((e) => e.type === 'coach.note'), false, '其他参会人 SSE 绝不得收到 coach.note');

    // 快照按发起人身份过滤：发起人可见，同事响应中彻底不存在 coachNotes 字段
    const snapInit = await s.api('GET', `/api/sessions/${sid}`, undefined, { 'x-arkhe-viewer-id': 'founder-alice' });
    assert.equal(snapInit.body.coachNotes.length, 1);

    const snapCol = await s.api('GET', `/api/sessions/${sid}`, undefined, { 'x-arkhe-viewer-id': 'colleague-bob' });
    assert.equal('coachNotes' in snapCol.body, false, '其他参会人接口响应中不得存在 coachNotes 字段');

    // 非发起人无权关闭发起人锦囊（403）
    const forbidDismiss = await s.api('POST', `/api/sessions/${sid}/coach/dismiss`, {}, { 'x-arkhe-viewer-id': 'colleague-bob' });
    assert.equal(forbidDismiss.status, 403);

    // 发起人连续关掉两次 → 账号默认关闭；设置开关可重新打开
    const d1 = await s.api('POST', `/api/sessions/${sid}/coach/dismiss`, {}, { 'x-arkhe-viewer-id': 'founder-alice' });
    assert.equal(d1.body.preference.enabled, true);
    assert.equal(d1.body.preference.dismissCount, 1);

    const d2 = await s.api('POST', `/api/sessions/${sid}/coach/dismiss`, {}, { 'x-arkhe-viewer-id': 'founder-alice' });
    assert.equal(d2.body.preference.enabled, false);
    assert.equal(d2.body.preference.dismissCount, 2);

    const reEnable = await s.api('PUT', '/api/coach/preference', { enabled: true }, { 'x-arkhe-viewer-id': 'founder-alice' });
    assert.equal(reEnable.body.enabled, true);
  } finally {
    await s.close();
  }
});
