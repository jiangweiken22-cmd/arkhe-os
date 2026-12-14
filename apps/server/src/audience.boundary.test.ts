// M1.7 目标人群模拟 · 服务端边界与契约测试（DeepSeek Flash 批量补齐，2026-12-14）
// 标注 [P1契约·待实现] 的一条为「校准必须绑定预测」验收断言：当前 main 上为红，修复落地即绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { ChannelId, SeatChannel, ServerEvent } from '@arkhe/shared-contracts';
import { CassetteChannel, Router, type CaseFixture } from '@arkhe/seat-runtime';
import { createApp, DEFAULT_BINDINGS, type AppOptions } from './server.js';
import { Store } from './store.js';

const root = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const fixtures: CaseFixture[] = ['golden', 'adversarial'].flatMap((d) =>
  readdirSync(root + d).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(`${root}${d}/${f}`, 'utf8'))),
);
const TOKEN = 't'.repeat(64);
const CONTRACT = process.env.AUDIENCE_CONTRACT === '1';
const CONTRACT_SKIP = CONTRACT ? false : '待 Neon 实现：设 AUDIENCE_CONTRACT=1 运行（实现后去掉 skip）';
const f = fixtures.find((x) => x.id === 'golden-01-go')!;

async function boot(ch: SeatChannel, extra: Partial<AppOptions> = {}) {
  const channels = new Map<ChannelId, SeatChannel>([['claude-cli', ch]]);
  const app = createApp({ store: new Store(), router: new Router(channels, DEFAULT_BINDINGS), token: TOKEN, ...extra });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'x-arkhe-token': TOKEN, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const events = async (sid: string, until: (e: ServerEvent) => boolean) => {
    const res = await fetch(`${base}/api/sessions/${sid}/events?token=${TOKEN}`, { headers: { 'last-event-id': '0' } });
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
    } finally {
      await reader.cancel();
    }
  };
  const open = async (fx: CaseFixture) => {
    const { body: { id } } = await api('POST', '/api/sessions', { edition: fx.edition, locale: fx.locale, idea: fx.idea });
    for (const answer of fx.grillAnswers) await api('POST', `/api/sessions/${id}/grill`, { answer });
    const st = await api('POST', `/api/sessions/${id}/grill`, { stopLossCny: fx.stopLossCny, owner: fx.owner });
    assert.deepEqual(st.body.blockers, [], `${fx.id} grill blockers`);
    return id as string;
  };
  return { api, events, open, close: () => new Promise<void>((r) => app.close(() => r())) };
}

/** 假人设通道：guest:audience 走本地构造的受访者 JSON，其余席位走 cassette。 */
function fakeAudienceChannel(fx: CaseFixture): SeatChannel {
  const tape = new CassetteChannel(fx);
  return {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'guest:audience') {
        const ids = [...req.prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
        const intents = ['certain', 'probable', 'maybe', 'unlikely', 'never'];
        return {
          channel: 'claude-cli', model, latencyMs: 1,
          text: JSON.stringify(ids.map((id, i) => ({
            id, intent: intents[i % 5],
            reason: `受访者${id}基于日常消费习惯和价格区间独立评估维度${i * 11}`,
            trustBlocker: '口味稳定性', switchingCost: '更换门店不便',
            vw: { tooCheap: 10 + i, bargain: 18 + i, expensive: 30 + i, tooExpensive: 45 + i },
          }))),
        };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };
}

test('M1.7 边界：人群模拟超时中止 → 降级 panel(sampleSize=0) 且主推演照常完成', async () => {
  const audDir = mkdtempSync(join(tmpdir(), 'arkhe-aud-timeout-'));
  let aborted = false;
  const hanging: NonNullable<AppOptions['audienceSimulator']> = (_spec, deps) =>
    new Promise((_, reject) => {
      deps.signal?.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('audience timeout'));
      });
    });
  const s = await boot(new CassetteChannel(f), { audienceDir: audDir, audienceTimeoutMs: 30, audienceSimulator: hanging });
  try {
    const id = await s.open(f);
    assert.equal((await s.api('POST', `/api/sessions/${id}/audience`, { mode: 'simulate' })).status, 200);
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    const evs = (await s.events(id, (e) => e.type === 'verdict')).map(([, e]) => e);
    const panelEv = evs.find((e) => e.type === 'audience.panel');
    assert.ok(panelEv && panelEv.type === 'audience.panel');
    assert.equal(aborted, true, '超时须通过 signal 中止模拟器');
    assert.equal(panelEv.panel.sampleSize, 0);
    assert.equal(panelEv.panel.willingness.lower, 0);
    assert.ok(panelEv.panel.warnings.some((w) => w.code === 'timeout_degraded'));
    assert.ok(evs.some((e) => e.type === 'seat.done'), '主推演九席应照常完成');
    const v = evs.at(-1)!;
    assert.ok(v.type === 'verdict', '降级后仍须出裁决');
    assert.equal(existsSync(join(audDir, `${id}.json`)), false, '降级时不得写 60 人明细');
  } finally {
    await s.close();
    rmSync(audDir, { recursive: true, force: true });
  }
});

test('M1.7 边界：人群模拟器直接抛错 → 同样安全降级不阻塞主推演', async () => {
  const audDir = mkdtempSync(join(tmpdir(), 'arkhe-aud-throw-'));
  let calls = 0;
  const boom: NonNullable<AppOptions['audienceSimulator']> = async () => {
    calls++;
    throw new Error('dsh 8326 down');
  };
  const s = await boot(new CassetteChannel(f), { audienceDir: audDir, audienceSimulator: boom });
  try {
    const id = await s.open(f);
    await s.api('POST', `/api/sessions/${id}/audience`, { mode: 'simulate' });
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    const evs = (await s.events(id, (e) => e.type === 'verdict')).map(([, e]) => e);
    const panelEv = evs.find((e) => e.type === 'audience.panel');
    assert.ok(panelEv && panelEv.type === 'audience.panel');
    assert.equal(calls, 1);
    assert.equal(panelEv.panel.sampleSize, 0);
    assert.ok(panelEv.panel.warnings.some((w) => w.code === 'timeout_degraded' && /降级/.test(w.message)));
    assert.equal(evs.at(-1)!.type, 'verdict');
  } finally {
    await s.close();
    rmSync(audDir, { recursive: true, force: true });
  }
});

test('M1.7 边界：校准接口参数校验（缺 n / n≤0 / kObs 越界 / observedRate+predictedUpper 分支 / scope 隔离）', async () => {
  const s = await boot(new CassetteChannel(f));
  try {
    assert.equal((await s.api('POST', '/api/audience/calibration', {})).status, 400);
    assert.equal((await s.api('POST', '/api/audience/calibration', { kObs: 0.3, n: 0 })).status, 400);
    assert.equal((await s.api('POST', '/api/audience/calibration', { kObs: 0.3, n: -5 })).status, 400);
    assert.equal((await s.api('POST', '/api/audience/calibration', { kObs: -0.1, n: 5 })).status, 400);
    assert.equal((await s.api('POST', '/api/audience/calibration', { observedRate: 0.3, predictedUpper: 0, n: 5 })).status, 400);

    // observedRate/predictedUpper 分支：kObs = 0.3 / 0.6 = 0.5 → k = (20*0.5 + 10*0.5) / 30 = 0.5
    const viaRate = await s.api('POST', '/api/audience/calibration', { observedRate: 0.3, predictedUpper: 0.6, n: 10 });
    assert.equal(viaRate.status, 200);
    assert.ok(Math.abs(viaRate.body.k - 0.5) < 1e-9);
    assert.equal(viaRate.body.n, 10);

    // scope 隔离：写非 global scope 不影响 global
    const scoped = await s.api('POST', '/api/audience/calibration', { scope: 'executive:zh-CN', kObs: 0.1, n: 5 });
    assert.equal(scoped.status, 200);
    const g = await s.api('GET', '/api/audience/calibration');
    assert.equal(g.body.n, 10);
    const sc = await s.api('GET', '/api/audience/calibration?scope=executive%3Azh-CN');
    assert.equal(sc.body.n, 5);
  } finally {
    await s.close();
  }
});

test('[P1契约·待实现] 校准必须绑定已出结果的人群预测：裸 kObs 被拒 400，predictionId + observedRate 才更新', { skip: CONTRACT_SKIP }, async () => {
  const audDir = mkdtempSync(join(tmpdir(), 'arkhe-aud-bind-'));
  const s = await boot(fakeAudienceChannel(f), { audienceDir: audDir });
  try {
    // 1) 无出处的裸 kObs 不得再能写入校准系数
    const bare = await s.api('POST', '/api/audience/calibration', { kObs: 0.3, n: 20 });
    assert.equal(bare.status, 400, '没有预测出处的 kObs 必须被拒绝');

    // 2) 不存在的预测 id 必须被拒绝
    const fake = await s.api('POST', '/api/audience/calibration', { predictionId: 'no-such-prediction', observedRate: 0.2 });
    assert.ok(fake.status === 400 || fake.status === 404, `伪造 predictionId 应被拒，实际 ${fake.status}`);

    // 3) 跑完一场 simulate 会话拿到 48h 人群预测（id 以 :audience-48h:0 结尾）
    const id = await s.open(f);
    assert.equal((await s.api('POST', `/api/sessions/${id}/audience`, { mode: 'simulate' })).status, 200);
    assert.equal((await s.api('POST', `/api/sessions/${id}/run`)).status, 202);
    const evs = (await s.events(id, (e) => e.type === 'verdict')).map(([, e]) => e);
    const v = evs.at(-1)!;
    assert.ok(v.type === 'verdict');
    const pred = v.order.predictions.find((p) => p.id.endsWith(':audience-48h:0'));
    assert.ok(pred, '裁决令里应有 48h 人群预测');

    // 4) 绑定真实预测 → 接受并累计 n
    const ok = await s.api('POST', '/api/audience/calibration', { predictionId: pred.id, observedRate: 0.2 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(ok.body.n >= 1, 'n 应按真实观测样本累加');
    const after = await s.api('GET', '/api/audience/calibration');
    assert.ok(after.body.n >= 1);
  } finally {
    await s.close();
    rmSync(audDir, { recursive: true, force: true });
  }
});
