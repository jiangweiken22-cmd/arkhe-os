import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SeatCallRequest, ServerEvent } from '@arkhe/shared-contracts';
import { initOrchestration, step, type Orchestration, type OrchestrationInput } from './orchestrator.js';

interface Fixture {
  id: string; edition: 'executive' | 'spark'; locale: 'zh-CN' | 'zh-TW' | 'en-US'; idea: string; grillAnswers: string[];
  stopLossCny: number; owner: string; replies: Record<string, string>; failChannels?: Record<string, string>;
  expect: { verdict: string; rounds: number; minRewrites?: number; minFailedGates?: number; suspended?: boolean };
}
const root = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const fixtures: Fixture[] = ['golden', 'adversarial'].flatMap(d =>
  readdirSync(root + d).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(`${root}${d}/${f}`, 'utf8'))));

const NOW = Date.UTC(2026, 11, 13);

/** 脚本化驱动：按 `${seat}:${round}:${attempt}` 回放；suspendAt 命中的那次调用报全通道 open，随后 resume */
function drive(f: Fixture, opts: { suspendAt?: string } = {}) {
  let s: Orchestration = initOrchestration({ sessionId: `S-${f.id}`, edition: f.edition, locale: f.locale, idea: f.idea, stopLossCny: f.stopLossCny, owner: f.owner, grillAnswers: f.grillAnswers });
  const events: ServerEvent[] = [];
  const reqs: SeatCallRequest[] = [];
  let t = NOW, suspended = false;
  const queue: OrchestrationInput[] = [{ type: 'start', now: t }];
  for (let guard = 0; queue.length; guard++) {
    assert.ok(guard < 500, '驱动死循环');
    const r = step(s, queue.shift()!);
    s = r.next;
    for (const e of r.effects) {
      if (e.kind === 'emit') { events.push(e.event); continue; }
      const { seat, round, attempt } = e.req;
      reqs.push(e.req);
      const key = `${seat}:${round}:${attempt}`;
      t += 1000;
      if (key === opts.suspendAt && !suspended) {
        suspended = true;
        queue.push({ type: 'seat_failed', seat, round, attempt, reason: 'all open', allChannelsOpen: true, now: t });
        queue.push({ type: 'resume', now: t + 60_000 });
      } else if (f.failChannels?.[key] || !(key in f.replies)) {
        queue.push({ type: 'seat_failed', seat, round, attempt, reason: f.failChannels?.[key] ?? 'exit', allChannelsOpen: false, now: t });
      } else {
        queue.push({ type: 'seat_result', seat, round, attempt, now: t, result: { channel: 'claude-cli', model: 'cassette', text: f.replies[key], latencyMs: 1 } });
      }
    }
  }
  return { s, events, reqs };
}

for (const f of fixtures) {
  test(`fixture ${f.id}`, () => {
    const { s, events, reqs } = drive(f, f.expect.suspended ? { suspendAt: 'cpa:1:0' } : {});
    assert.equal(s.state, 'issued');
    const v = events.find(e => e.type === 'verdict');
    assert.ok(v && v.type === 'verdict');
    assert.equal(v.order.verdict, f.expect.verdict);
    assert.equal(v.audit.rounds, f.expect.rounds);
    assert.ok(v.audit.rewrites >= (f.expect.minRewrites ?? 0), `rewrites=${v.audit.rewrites}`);
    assert.ok(v.audit.failedGates >= (f.expect.minFailedGates ?? 0), `failedGates=${v.audit.failedGates}`);
    if (f.expect.suspended) assert.ok(s.path.includes('suspended'));
    if (v.order.verdict === 'blocked') assert.equal(v.order.quant, null);
    // M1_SEAT_REPLY §5：因子缺失 → watch、quant=null、error{missing_factors}
    const missing = events.some(e => e.type === 'error' && e.code === 'missing_factors');
    assert.equal(missing, f.id === 'adv-02-jargon');
    if (missing) { assert.equal(v.order.quant, null); assert.equal(v.order.verdict, 'watch'); }
    // 零前视：seq 严格递增；每个因子都来自裁决之前
    const seqs = s.utterances.map(u => u.seq);
    assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
    for (const fa of v.order.quant?.factors ?? []) assert.ok(fa.asOfSeq <= s.seq);
    // 溯源：每句结论 ≥1 条真实 utteranceId；vetoes/dissents/flip 指向真实发言
    const ids = new Set(s.utterances.map(u => u.id));
    assert.ok(v.audit.conclusion.length > 0);
    for (const c of v.audit.conclusion) { assert.ok(c.utteranceIds.length >= 1); for (const id of c.utteranceIds) assert.ok(ids.has(id), id); }
    for (const x of [...v.audit.vetoes, ...v.audit.dissents, ...v.audit.flipThresholds]) assert.ok(ids.has(x.utteranceId));
    // 预测锁定时间 = 出单时间
    for (const p of v.order.predictions) assert.ok(p.lockedAt < p.dueAt);
    // 每个 call_seat 的 prompt 已脱敏（不残留 grill 原文里的金额等）
    for (const r of reqs) assert.ok(!/\d+\s?万元/.test(r.prompt));
    // 确定性：同一输入跑两次结果完全一致
    const again = drive(f, f.expect.suspended ? { suspendAt: 'cpa:1:0' } : {});
    assert.equal(again.s.order!.snapshotHash, s.order!.snapshotHash);
    assert.deepEqual(again.events, events);
  });
}

test('全通道 open → suspended → resume → issued，保留已完成发言', () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const { s, events } = drive(f, { suspendAt: 'legal_ip:1:0' });
  assert.equal(s.state, 'issued');
  const states = events.flatMap(e => e.type === 'state' ? [e.to] : []);
  const i = states.indexOf('suspended');
  assert.ok(i > 0 && states[i + 1] === 'deliberating');
  assert.equal(new Set(s.utterances.map(u => u.id)).size, s.utterances.length, '恢复后不重复记发言');
  assert.equal(s.order!.verdict, 'go');
});

test('异议：否决专席放行不算异议；多轮只看每席最后一轮', () => {
  const watch = drive(fixtures.find(x => x.id === 'adv-02-jargon')!).s.order!;
  assert.equal(watch.verdict, 'watch');
  assert.ok(!watch.dissents.some(d => d.seat === 'intl_trade_legal' || d.seat === 'cto'), JSON.stringify(watch.dissents));
  const pilot = drive(fixtures.find(x => x.id === 'golden-02-pilot-round2')!).s.order!;
  assert.equal(pilot.verdict, 'pilot');
  assert.ok(!pilot.dissents.some(d => d.utteranceId === 'cto@1'), '第 1 轮已改判的 cto 不应残留');
  assert.equal(new Set(pilot.dissents.map(d => d.seat)).size, pilot.dissents.length, '每席至多一条异议');
});

test('step 不原地修改输入；非法输入发 error 不抛', () => {
  const s0 = initOrchestration({ sessionId: 'S', edition: 'executive', locale: 'zh-CN', idea: '老板非常看好的点子', stopLossCny: 1, owner: 'o' });
  const snap = JSON.stringify(s0);
  const r = step(s0, { type: 'start', now: NOW });
  assert.equal(JSON.stringify(s0), snap);
  assert.ok(!r.next.proposal.includes('老板非常看好'));
  const bad = step(r.next, { type: 'resume', now: NOW });
  assert.equal(bad.next, r.next);
  assert.ok(bad.effects.some(e => e.kind === 'emit' && e.event.type === 'error'));
});
