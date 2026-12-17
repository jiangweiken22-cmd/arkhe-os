import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, chmodSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ChannelBinding, ChannelId, SeatCallRequest, SeatChannel } from '@arkhe/shared-contracts';
import {
  AllChannelsDownError, Breaker, CassetteChannel, ChannelError, ClaudeCliChannel, DshChannel, Router, type CaseFixture,
} from './index.js';

const req = (over: Partial<SeatCallRequest> = {}): SeatCallRequest => ({
  sessionId: 's1', seat: 'ceo', anonProposalId: 'ANON-PROP-ABC123', system: 'SYS', prompt: 'PROMPT', round: 1, attempt: 0, ...over,
});
const sig = () => new AbortController().signal;
const isErr = (kind: 'timeout' | 'exit') => (e: unknown) => e instanceof ChannelError && e.kind === kind;

test('Cassette：golden-01 取 ceo:1:0 原文；缺 key 抛 exit；failChannels 生效', async () => {
  const fx: CaseFixture = JSON.parse(readFileSync(new URL('../../../fixtures/golden/golden-01-go.json', import.meta.url), 'utf8'));
  const ch = new CassetteChannel(fx);
  const r = await ch.call(req(), 'm', sig());
  assert.equal(r.text, fx.replies['ceo:1:0']);
  assert.equal(r.channel, 'claude-cli');
  assert.equal(r.latencyMs, 0);
  await assert.rejects(ch.call(req({ seat: 'ceo', round: 2, attempt: 2 }), 'm', sig()), isErr('exit'));
  const dead = new CassetteChannel({ ...fx, failChannels: { 'ceo:1:0': 'timeout' } }, 'dsh');
  assert.equal(dead.id, 'dsh');
  await assert.rejects(dead.call(req(), 'm', sig()), isErr('timeout'));
});

test('Breaker：3 次失败 open；60s 内拒绝；之后 half_open 只放 1 次；探测成功 closed', () => {
  const b = new Breaker('claude-cli');
  b.failure(0, 'e'); b.failure(1, 'e');
  assert.equal(b.health().state, 'closed');
  b.failure(2, 'e');
  assert.deepEqual(b.health(), { id: 'claude-cli', state: 'open', failures: 3, since: 2, lastError: 'e' });
  assert.equal(b.allow(59_999), false);
  assert.equal(b.allow(60_002), true);
  assert.equal(b.health().state, 'half_open');
  assert.equal(b.allow(60_003), false);
  b.failure(60_004, 'probe');                 // 探测失败 → 重新 open
  assert.equal(b.health().state, 'open');
  assert.equal(b.allow(120_003), false);
  assert.equal(b.allow(120_004), true);
  b.success(120_005);
  assert.deepEqual(b.health(), { id: 'claude-cli', state: 'closed', failures: 0, since: 120_005, lastError: undefined });
});

class FakeChannel implements SeatChannel {
  fail = false; calls = 0; inFlight = 0; maxInFlight = 0;
  gate?: Promise<void>;
  constructor(readonly id: ChannelId) {}
  async call(_r: SeatCallRequest, model: string) {
    this.calls++; this.inFlight++; this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      await this.gate;
      if (this.fail) throw new ChannelError('exit', `${this.id} down`);
      return { channel: this.id, model, text: this.id, latencyMs: 1 };
    } finally { this.inFlight--; }
  }
}
const binding: ChannelBinding = { role: 'ceo', primary: 'claude-cli', fallbacks: ['dsh'], model: 'm', timeoutMs: 5_000 };

test('Router：primary 连续失败 3 次后走 fallback 并标 degradedFrom；60s 后切回 primary', async () => {
  const cli = new FakeChannel('claude-cli'), dsh = new FakeChannel('dsh');
  let t = 0;
  const r = new Router(new Map<ChannelId, SeatChannel>([['claude-cli', cli], ['dsh', dsh]]), [binding], () => t);
  cli.fail = true;
  for (let i = 0; i < 3; i++) assert.deepEqual(await r.call(req(), sig()), { result: { channel: 'dsh', model: 'deepseek-account/deepseek-flash', text: 'dsh', latencyMs: 1 }, degradedFrom: 'claude-cli' });
  assert.equal(r.health().find((h) => h.id === 'claude-cli')!.state, 'open');
  const before = cli.calls;
  assert.equal((await r.call(req(), sig())).degradedFrom, 'claude-cli');
  assert.equal(cli.calls, before, 'open 期间不碰 primary');

  cli.fail = false; t = 60_000;
  const back = await r.call(req(), sig());
  assert.equal(back.result.channel, 'claude-cli');
  assert.equal(back.degradedFrom, undefined);
  assert.equal(r.health().find((h) => h.id === 'claude-cli')!.state, 'closed');
});

test('Router：降级到 dsh 时用 fallbackModels 的模型；未配置模型则跳过并记 no model', async () => {
  const cli = new FakeChannel('claude-cli'), dsh = new FakeChannel('dsh');
  cli.fail = true;
  const chans = new Map<ChannelId, SeatChannel>([['claude-cli', cli], ['dsh', dsh]]);
  const r = new Router(chans, [binding], () => 0);
  assert.equal((await r.call(req(), sig())).result.model, 'deepseek-account/deepseek-flash');
  const none = new Router(chans, [binding], () => 0, {});
  await assert.rejects(none.call(req(), sig()), (e) => e instanceof AllChannelsDownError && e.errors.includes('dsh: no model'));
  assert.equal(dsh.calls, 1);
});

test('Router：用户改了备用模型后，主通道故障时降级到用户选的模型；非法模型格式在入口被拒', async () => {
  const cli = new FakeChannel('claude-cli'), dsh = new FakeChannel('dsh'), mm = new FakeChannel('minimax-api');
  cli.fail = true;
  const chans = new Map<ChannelId, SeatChannel>([['claude-cli', cli], ['dsh', dsh], ['minimax-api', mm]]);
  const r = new Router(chans, [binding], () => 0, undefined, { ceo: { primaryModel: 'claude-opus-5-5', fallbackModel: 'minimax-m4', effort: 'max' } });
  assert.deepEqual(await r.call(req(), sig()), { result: { channel: 'minimax-api', model: 'minimax-m4', text: 'minimax-api', latencyMs: 1 }, degradedFrom: 'claude-cli' });
  assert.equal(dsh.calls, 0);
  assert.throws(() => new Router(chans, [binding], () => 0, undefined, { ceo: { primaryModel: 'bad model; inject' as any, fallbackModel: 'minimax-m4', effort: 'max' } }), /primaryModel 格式不合法/);
});

test('Router：主模型没有通道（gemini-4-neon）时降级到备用模型，degradedFrom 写主模型名', async () => {
  const dsh = new FakeChannel('dsh');
  const r = new Router(new Map<ChannelId, SeatChannel>([['dsh', dsh]]), [binding], () => 0, undefined, { ceo: { primaryModel: 'gemini-4-neon', fallbackModel: 'deepseek-account/deepseek-flash', effort: 'max' } });
  assert.deepEqual(await r.call(req(), sig()), { result: { channel: 'dsh', model: 'deepseek-account/deepseek-flash', text: 'dsh', latencyMs: 1 }, degradedFrom: 'gemini-4-neon' });
});

test('Router：注册 orcad 通道时，gemini-4-neon 直接命中 orcad 原生主通道不降级', async () => {
  const orcad = new FakeChannel('orcad');
  const dsh = new FakeChannel('dsh');
  const r = new Router(
    new Map<ChannelId, SeatChannel>([['orcad', orcad], ['dsh', dsh]]),
    [binding],
    () => 0,
    undefined,
    { ceo: { primaryModel: 'gemini-4-neon', fallbackModel: 'deepseek-account/deepseek-flash', effort: 'xhigh' } },
  );
  assert.deepEqual(await r.call(req(), sig()), { result: { channel: 'orcad', model: 'gemini-4-neon', text: 'orcad', latencyMs: 1 } });
  assert.equal(dsh.calls, 0);
});

test('Router：所有通道失败抛 AllChannelsDownError', async () => {
  const cli = new FakeChannel('claude-cli'), dsh = new FakeChannel('dsh');
  cli.fail = dsh.fail = true;
  const r = new Router(new Map<ChannelId, SeatChannel>([['claude-cli', cli], ['dsh', dsh]]), [binding], () => 0);
  await assert.rejects(r.call(req(), sig()), AllChannelsDownError);
});

test('Router：同一通道并发 3 个调用，最大在途 2', async () => {
  const cli = new FakeChannel('claude-cli');
  let open!: () => void;
  cli.gate = new Promise((r) => (open = r));
  const r = new Router(new Map<ChannelId, SeatChannel>([['claude-cli', cli]]), [{ ...binding, fallbacks: [] }], () => 0);
  const all = Promise.all([1, 2, 3].map(() => r.call(req(), sig())));
  await new Promise((r) => setImmediate(r));
  assert.equal(cli.inFlight, 2);
  open();
  assert.equal((await all).length, 3);
  assert.equal(cli.maxInFlight, 2);
  assert.equal(cli.calls, 3);
});

test('Router.rawCall：独立 limiter(4) 并发，不改变席位 limiter(2)', async () => {
  const dsh = new FakeChannel('dsh');
  let open!: () => void;
  dsh.gate = new Promise((r) => (open = r));
  const r = new Router(new Map<ChannelId, SeatChannel>([['dsh', dsh]]), [{ ...binding, primary: 'dsh', fallbacks: [] }], () => 0);
  const all = Promise.all([1, 2, 3, 4, 5, 6].map(() => r.rawCall('dsh', { system: 'S', prompt: 'P' }, sig())));
  await new Promise((res) => setImmediate(res));
  assert.equal(dsh.inFlight, 4);
  open();
  assert.equal((await all).length, 6);
  assert.equal(dsh.maxInFlight, 4);
  assert.deepEqual(r.availableChannelIds(), ['dsh']);
});

test('Router.rawCall：接入熔断器（连续 3 次失败 open、open 期间直拒、60s 后 half_open 探测恢复、取消不计失败）', async () => {
  const dsh = new FakeChannel('dsh');
  let t = 0;
  const r = new Router(new Map<ChannelId, SeatChannel>([['dsh', dsh]]), [{ ...binding, primary: 'dsh', fallbacks: [] }], () => t);

  // 调用方取消不计入失败次数
  const ac = new AbortController();
  dsh.fail = true;
  ac.abort();
  await assert.rejects(r.rawCall('dsh', { system: 'S', prompt: 'P' }, ac.signal));
  assert.equal(r.health().find((h) => h.id === 'dsh')!.failures, 0);

  // 连续 3 次失败进入 open
  for (let i = 0; i < 3; i++) {
    await assert.rejects(r.rawCall('dsh', { system: 'S', prompt: 'P' }, sig()));
  }
  assert.equal(r.health().find((h) => h.id === 'dsh')!.state, 'open');

  // open 期间直接拒绝且不触达底层通道
  const callsBefore = dsh.calls;
  await assert.rejects(r.rawCall('dsh', { system: 'S', prompt: 'P' }, sig()), /breaker open/);
  assert.equal(dsh.calls, callsBefore);

  // 60s 后 half_open 放行探测，成功后回到 closed
  t = 60_000;
  dsh.fail = false;
  const ok = await r.rawCall('dsh', { system: 'S', prompt: 'P' }, sig());
  assert.equal(ok.channel, 'dsh');
  assert.equal(r.health().find((h) => h.id === 'dsh')!.state, 'closed');
});

function fakeBin(body: string) {
  const p = join(mkdtempSync(join(tmpdir(), 'seat-rt-')), 'claude');
  writeFileSync(p, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(p, 0o755);
  return p;
}

test('ClaudeCliChannel：解析 stream-json、usage、onDelta，参数与 stdin 正确', async () => {
  const bin = fakeBin(`
let input = '';
process.stdin.on('data', (c) => (input += c)).on('end', () => {
  const argv = process.argv.slice(2);
  console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hel' }] } }));
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify({ argv, input, cwd: process.cwd() }),
    usage: { input_tokens: 11, output_tokens: 7 } }));
});`);
  const deltas: string[] = [];
  const r = await new ClaudeCliChannel({ bin }).call(req({ system: 'S "x" $HOME' }), 'opus', sig(), (t) => deltas.push(t));
  const out = JSON.parse(r.text);
  assert.deepEqual(out.argv, [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', 'opus', '--system-prompt', 'S "x" $HOME',
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
  ]);
  assert.equal(out.input, 'PROMPT');
  assert.equal(realpathSync(out.cwd), realpathSync(tmpdir()));
  assert.deepEqual(r.usage, { inputTokens: 11, outputTokens: 7 });
  assert.deepEqual(deltas, ['hel']);
  assert.equal(r.channel, 'claude-cli');
});

test('ClaudeCliChannel：超时抛 timeout；非零退出抛 exit', async () => {
  const slow = fakeBin(`setTimeout(() => {}, 60_000);`);
  await assert.rejects(new ClaudeCliChannel({ bin: slow, totalTimeoutMs: 200 }).call(req(), 'm', sig()), isErr('timeout'));
  const bad = fakeBin(`process.stderr.write('boom'); process.exit(3);`);
  await assert.rejects(new ClaudeCliChannel({ bin: bad }).call(req(), 'm', sig()), (e) => isErr('exit')(e) && /boom/.test((e as Error).message));
});

test('DshChannel：请求体、鉴权头、返回解析；HTTP 500 抛 exit', async () => {
  let seen: any;
  let status = 200;
  const srv = createServer((q, s) => {
    let body = '';
    q.on('data', (c) => (body += c)).on('end', () => {
      seen = { url: q.url, auth: q.headers.authorization, body: JSON.parse(body) };
      s.writeHead(status, { 'content-type': 'application/json' });
      s.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  try {
    const ch = new DshChannel({ port, key: 'k1' });
    const r = await ch.call(req(), 'deepseek', sig());
    assert.equal(r.text, 'ok');
    assert.deepEqual(r.usage, { inputTokens: 3, outputTokens: 4 });
    assert.deepEqual(seen, {
      url: '/v1/chat/completions', auth: 'Bearer k1',
      body: { model: 'deepseek', messages: [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'PROMPT' }], reasoning_effort: 'max', stream: false },
    });
    status = 500;
    await assert.rejects(ch.call(req(), 'deepseek', sig()), isErr('exit'));
  } finally { srv.close(); }
});
