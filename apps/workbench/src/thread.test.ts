import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AudiencePanelSummary, SeatId, ServerEvent } from '@arkhe/shared-contracts';
import {
  buildThread,
  segments,
  type EventRecord,
  type NoteEntry,
  type OwnerAskItem,
  type ProcessItem,
  type ReadyItem,
  type SeatEntry,
  type SessionSnapshot,
  type StopLossItem,
  type VerdictItem,
} from './thread.js';

const e2eDir = fileURLToPath(new URL('../../../fixtures/recordings/', import.meta.url));
const QUESTIONS = [
  '谁会为它付钱？已经有过真实付款或试单吗？',
  '现在靠哪些人、设备或产能来交付？',
  '东西怎么送到客户手里？每单成本多少？',
  '账期、发票和税务上有什么要求？',
  '预算多少？出现什么信号就停？',
];

function loadFixture(name: 'real-01' | 'fault-01') {
  const g = JSON.parse(readFileSync(`${e2eDir}${name}.grill.json`, 'utf8')) as {
    sessionId: string;
    idea: string;
    answers: string[];
  };
  const records: EventRecord[] = readFileSync(`${e2eDir}${name}.events.ndjson`, 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const { id, ...ev } = JSON.parse(line) as { id: number } & ServerEvent<SeatId>;
      return { id, ev: ev as ServerEvent<SeatId> };
    });
  const snap: SessionSnapshot = {
    id: g.sessionId,
    edition: 'executive',
    locale: 'zh-CN',
    idea: g.idea,
    questions: QUESTIONS,
    answers: g.answers,
    stopLossCny: 20000,
    owner: '林舟，自习室店长',
    state: 'issued',
    grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] },
  };
  return { snap, records };
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(obj);
  }
  return obj;
}

test('R0–R3 通用断言：前缀一致、纯函数不可变、条目顺序与 composer', () => {
  for (const name of ['real-01', 'fault-01'] as const) {
    const { snap, records } = loadFixture(name);
    deepFreeze(snap);
    deepFreeze(records);

    const full = buildThread(snap, records);
    const fullAgain = buildThread(snap, records);
    assert.deepEqual(fullAgain, full, `${name} R1 两次调用结果必须深度相等`);

    // R0 前缀一致
    let lastPrefix = buildThread(snap, []);
    for (let k = 0; k <= records.length; k++) {
      lastPrefix = buildThread(snap, records.slice(0, k));
    }
    assert.deepEqual(lastPrefix, full, `${name} R0 前缀重算与一次性喂入深度相等`);

    // R2 条目顺序
    assert.equal(full.items.length, 17);
    assert.deepEqual(
      full.items.map((i) => i.kind),
      [
        'user',
        'grill_q', 'user',
        'grill_q', 'user',
        'grill_q', 'user',
        'grill_q', 'user',
        'grill_q', 'user',
        'stop_loss',
        'owner_ask',
        'user',
        'ready',
        'process',
        'verdict',
      ]
    );
    const sl = full.items.find((i): i is StopLossItem => i.kind === 'stop_loss')!;
    assert.equal(sl.status, 'confirmed');
    assert.equal(sl.amount, 20000);

    // R3 composer & autoRun
    assert.deepEqual(full.composer, { mode: 'rerun' });
    assert.equal(full.autoRun, false);
  }
});

test('real-01（27 事件）：A1–A9 与全部 9 个关键中间态', () => {
  const { snap, records } = loadFixture('real-01');
  assert.equal(records.length, 27);
  const full = buildThread(snap, records);
  const p = full.items.find((i): i is ProcessItem => i.kind === 'process')!;
  const v = full.items.find((i): i is VerdictItem => i.kind === 'verdict')!;

  // A1
  assert.equal(p.status, 'done');
  assert.equal(p.rounds, 1);
  assert.equal(p.seatsDone, 9);
  assert.equal(p.endedAt! - p.startedAt!, 284423);

  // A2
  assert.equal(p.entries.length, 10);
  assert.deepEqual(
    p.entries.map((e) => (e.type === 'seat' ? e.seat : `note(${e.code})`)),
    ['ceo', 'hrd', 'cost_analyst', 'note(rewrite)', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto', 'steward']
  );

  // A3 & A4
  const costRows = p.entries.filter((e): e is SeatEntry => e.type === 'seat' && e.seat === 'cost_analyst');
  assert.equal(costRows.length, 1);
  assert.equal(costRows[0].latencyMs, 102929);
  assert.equal(costRows[0].utterance?.attempt, 1);
  const rewriteNote = p.entries.find((e): e is NoteEntry => e.type === 'note' && e.code === 'rewrite')!;
  assert.deepEqual(rewriteNote.reasons, ['cash 的 optimistic/base/pessimistic 各需 12 个数字']);

  // A5
  const bySeat = Object.fromEntries(
    p.entries.filter((e): e is SeatEntry => e.type === 'seat').map((e) => [e.seat, e])
  );
  assert.equal(bySeat.ceo.latencyMs, 31780);
  assert.equal(bySeat.hrd.latencyMs, 23086);
  assert.equal(bySeat.cpa.latencyMs, 33413);
  assert.equal(bySeat.legal_ip.latencyMs, 34140);
  assert.equal(bySeat.industry_compliance.latencyMs, 34176);
  assert.equal(bySeat.intl_trade_legal.latencyMs, 17221);
  assert.equal(bySeat.cto.latencyMs, 35563);
  assert.equal(bySeat.steward.latencyMs, 23456);

  // A6
  for (const e of Object.values(bySeat)) assert.equal(e.degradedFrom, null);
  assert.equal(bySeat.intl_trade_legal.utterance?.stance, 'support');
  for (const seat of ['ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'cto'] as const) {
    assert.equal(bySeat[seat].utterance?.stance, 'conditional');
  }

  // A7–A9
  assert.equal(v.verdict, 'watch');
  assert.equal(v.score, 55);
  assert.equal(v.investPct, 0);
  assert.equal(v.investCny, 0);
  assert.equal(v.stopLossCny, 20000);
  assert.equal(v.dissents.length, 1);
  assert.equal(v.dissents[0].seat, 'intl_trade_legal');
  assert.equal(v.flips.length, 8);
  assert.equal(v.reasons.length, 3);
  assert.equal(v.moreCount, 12);
  assert.equal(v.predictionCount, 21);
  assert.deepEqual(v.reviewDates, { t30: '2027-01-12', t90: '2027-03-13' });
  assert.ok(v.snapshotHash.startsWith('c4edd9bd308e'));

  // 关键中间态
  const at = (k: number) => buildThread(snap, records.slice(0, k));
  const proc = (k: number) => at(k).items.find((i): i is ProcessItem => i.kind === 'process');

  // k = 0
  assert.equal(proc(0), undefined);
  assert.deepEqual(at(0).composer, { mode: 'running' });
  assert.equal(at(0).autoRun, false);

  // k = 2
  assert.equal(proc(2)!.status, 'running');
  assert.deepEqual(proc(2)!.current, { kind: 'phase', state: 'decomposing' });
  assert.equal(proc(2)!.seatsDone, 0);

  // k = 3
  assert.deepEqual(proc(3)!.current, { kind: 'seats', seats: ['ceo'] });

  // k = 9
  assert.deepEqual(proc(9)!.current, { kind: 'seats', seats: ['cost_analyst'] });
  assert.equal(proc(9)!.seatsDone, 2);

  // k = 13
  assert.deepEqual(proc(13)!.current, { kind: 'phase', state: 'deliberating' });
  assert.equal(proc(13)!.seatsDone, 4);

  // k = 17
  assert.deepEqual(proc(17)!.current, {
    kind: 'seats',
    seats: ['legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'],
  });

  // k = 21
  assert.equal(proc(21)!.seatsDone, 8);

  // k = 24
  assert.deepEqual(proc(24)!.current, { kind: 'phase', state: 'summarizing' });

  // k = 26
  const t26 = at(26);
  const p26 = t26.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal(p26.status, 'done');
  assert.equal(p26.current, null);
  assert.equal(t26.items.some((i) => i.kind === 'verdict'), false);
  assert.deepEqual(t26.composer, { mode: 'running' });
});

test('fault-01（31 事件）：F1–F7 挂起与恢复全链路', () => {
  const { snap, records } = loadFixture('fault-01');
  assert.equal(records.length, 31);
  const at = (k: number) => buildThread(snap, records.slice(0, k));

  // F1: k = 4
  const t4 = at(4);
  const p4 = t4.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal((p4.entries[0] as SeatEntry).status, 'waiting');
  assert.equal(t4.items.some((i) => i.kind === 'suspended'), false);

  // F2: k = 5
  const t5 = at(5);
  const susp = t5.items.at(-2)!;
  assert.equal(susp.kind, 'suspended');
  assert.equal(susp.reason, 'claude-cli: spawn claude ENOENT; dsh: dsh: fetch failed');
  const p5 = t5.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal(p5.status, 'suspended');
  assert.deepEqual(p5.current, { kind: 'phase', state: 'suspended' });
  assert.deepEqual(t5.composer, { mode: 'suspended' });

  // F3: k = 6
  const t6 = at(6);
  assert.equal(t6.items.some((i) => i.kind === 'suspended'), false);
  const p6 = t6.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal(p6.status, 'running');
  const resumed = p6.entries.find((e): e is NoteEntry => e.type === 'note' && e.code === 'resumed')!;
  assert.equal(resumed.pausedMs, 30198);

  // F4: k = 7
  const p7 = at(7).items.find((i): i is ProcessItem => i.kind === 'process')!;
  const ceoRows7 = p7.entries.filter((e): e is SeatEntry => e.type === 'seat' && e.seat === 'ceo');
  assert.equal(ceoRows7.length, 1);
  assert.equal(ceoRows7[0].status, 'running');

  // F5–F7: full
  const full = buildThread(snap, records);
  const p = full.items.find((i): i is ProcessItem => i.kind === 'process')!;
  const v = full.items.find((i): i is VerdictItem => i.kind === 'verdict')!;
  assert.equal(p.entries.length, 11);
  const ceoIdx = p.entries.findIndex((e) => e.type === 'seat' && e.seat === 'ceo');
  const resumedIdx = p.entries.findIndex((e) => e.type === 'note' && e.code === 'resumed');
  assert.ok(ceoIdx >= 0 && ceoIdx < resumedIdx);
  assert.equal((p.entries[ceoIdx] as SeatEntry).latencyMs, 23811);
  assert.equal(v.verdict, 'watch');
  assert.equal(v.score, 52);
  assert.equal(v.moreCount, 6);
  assert.equal(v.predictionCount, 21);
  assert.ok(v.snapshotHash.startsWith('5c9124ed6ed4'));
  assert.equal(p.endedAt! - p.startedAt!, 321059);
  assert.equal(p.endedAt! - p.startedAt! - resumed.pausedMs!, 290861);
});

test('Grill 阶段 G1–G8 与 blocked 场景', () => {
  const { snap: realSnap, records } = loadFixture('real-01');
  const base: SessionSnapshot = {
    id: 'x',
    edition: 'executive',
    locale: 'zh-CN',
    idea: realSnap.idea,
    questions: QUESTIONS,
    answers: [],
    stopLossCny: 0,
    owner: '',
    state: 'grilling',
    grill: { clarity: 0, nextQuestion: QUESTIONS[0], blockers: [], blockerCodes: ['owner', 'stop_loss', 'clarity'] },
  };

  // G1
  const g1 = buildThread(base, []);
  assert.deepEqual(g1.items.map((i) => i.kind), ['user', 'grill_q']);
  assert.deepEqual(g1.composer, { mode: 'answer', index: 0 });
  assert.equal(g1.autoRun, false);

  // G2
  const g2 = buildThread(
    { ...base, answers: realSnap.answers.slice(0, 2), grill: { ...base.grill, clarity: 0.42 } },
    []
  );
  const qs = g2.items.filter((i) => i.kind === 'grill_q');
  assert.equal(qs.length, 3);
  assert.deepEqual(qs.map((q) => q.clarity), [null, null, 0.42]);

  // G3
  const g3 = buildThread({ ...base, answers: realSnap.answers }, []);
  const sl3 = g3.items.at(-1)!;
  assert.equal(sl3.kind, 'stop_loss');
  assert.equal(sl3.status, 'proposed');
  assert.equal(sl3.amount, 20000);
  assert.equal(sl3.source, '2 万元');
  assert.deepEqual(g3.composer, { mode: 'stop_loss' });

  // G4
  const g4 = buildThread({ ...base, answers: [...realSnap.answers.slice(0, 4), '看情况'] }, []);
  const sl4 = g4.items.at(-1)!;
  assert.equal(sl4.kind, 'stop_loss');
  assert.equal(sl4.status, 'ask');
  assert.equal(sl4.amount, null);

  // G5
  const g5 = buildThread(
    { ...base, answers: realSnap.answers, stopLossCny: 20000, grill: { ...base.grill, blockerCodes: ['owner'] } },
    []
  );
  assert.deepEqual(g5.items.slice(-2).map((i) => i.kind), ['stop_loss', 'owner_ask']);
  assert.equal((g5.items.at(-2) as StopLossItem).status, 'confirmed');
  assert.deepEqual(g5.composer, { mode: 'owner' });

  // G6
  const g6 = buildThread(
    {
      ...base,
      answers: realSnap.answers,
      stopLossCny: 20000,
      owner: '老板兼管',
      grill: { ...base.grill, blockerCodes: ['owner'] },
    },
    []
  );
  assert.deepEqual(g6.items.slice(-3).map((i) => i.kind), ['owner_ask', 'user', 'owner_ask']);
  const lastG6 = g6.items.at(-1)!;
  assert.equal(lastG6.kind === 'owner_ask' && lastG6.retry, true);
  assert.deepEqual(g6.composer, { mode: 'owner' });

  // blocked（止损和责任人齐了，但 clarity 未过）
  const gb = buildThread(
    {
      ...base,
      answers: realSnap.answers,
      stopLossCny: 20000,
      owner: '林舟',
      grill: { clarity: 0.6, nextQuestion: null, blockers: ['清晰度不足 85%'], blockerCodes: ['clarity'] },
    },
    []
  );
  assert.equal(gb.items.at(-1)!.kind, 'blocked');
  assert.deepEqual(gb.composer, { mode: 'blocked' });
  assert.equal(gb.autoRun, false);

  // G7
  const g7Snap: SessionSnapshot = {
    ...base,
    answers: realSnap.answers,
    stopLossCny: 20000,
    owner: '林舟',
    state: 'grilling',
    grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] },
  };
  const g7 = buildThread(g7Snap, []);
  assert.equal(g7.items.at(-1)!.kind, 'ready');
  assert.equal(g7.autoRun, true);
  assert.deepEqual(g7.composer, { mode: 'running' });

  // G8
  const g8 = buildThread(g7Snap, records.slice(0, 1));
  assert.equal(g8.autoRun, false);
});

test('deltas D1–D2、segments 脱敏切分与 error/round2/degraded 映射', () => {
  const { snap, records } = loadFixture('real-01');
  const d1 = buildThread(snap, records.slice(0, 3), { ceo: 'x'.repeat(100) });
  const p1 = d1.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal((p1.entries[0] as SeatEntry).preview?.length, 60);

  const d2 = buildThread(snap, records.slice(0, 4), { ceo: 'x'.repeat(100) });
  const p2 = d2.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal((p2.entries[0] as SeatEntry).preview, null);

  assert.deepEqual(segments('预算 [AMOUNT_1] 给 [ORG_2]'), [
    { t: 'text', v: '预算 ' },
    { t: 'mask' },
    { t: 'text', v: ' 给 ' },
    { t: 'mask' },
  ]);

  const synth = buildThread(snap, [
    { id: 1, ev: { type: 'state', from: 'grilling', to: 'deliberating', at: 100 } },
    { id: 2, ev: { type: 'seat.start', seat: 'ceo', round: 1, channel: 'claude-cli' } },
    { id: 3, ev: { type: 'channel.degraded', seat: 'ceo', from: 'claude-cli', to: 'dsh', reason: 'timeout' } },
    { id: 4, ev: { type: 'error', code: 'seat_failed', message: 'ceo 调用失败：timeout' } },
    { id: 5, ev: { type: 'error', code: 'missing_factors', message: '缺少：demand' } },
    { id: 6, ev: { type: 'error', code: 'stale_input', message: 'ignore me' } },
    { id: 7, ev: { type: 'error', code: 'unknown_err', message: 'toast me' } },
    { id: 8, ev: { type: 'state', from: 'veto_review', to: 'deliberating', at: 200 } },
  ]);
  const ps = synth.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal(ps.rounds, 2);
  const ceoRow = ps.entries[0] as SeatEntry;
  assert.equal(ceoRow.degradedFrom, 'claude-cli');
  assert.equal(ceoRow.status, 'absent');
  assert.deepEqual(
    ps.entries.filter((e): e is NoteEntry => e.type === 'note').map((n) => n.code),
    ['degraded', 'absent', 'missing_factors', 'round2']
  );
  const errItems = synth.items.filter((i) => i.kind === 'error');
  assert.deepEqual(errItems, [{ kind: 'error', id: 'e:7', code: 'unknown_err', message: 'toast me' }]);
  assert.ok(synth.items.indexOf(errItems[0]) > synth.items.indexOf(ps));
});

test('Commit 1 契约对齐：双轨白话 uiReasons/userReason、guest:* 列席、audience.panel 与 4 个收拢字段', () => {
  const { snap: realSnap } = loadFixture('real-01');
  const base: SessionSnapshot = {
    id: 'm17-test',
    edition: 'executive',
    locale: 'zh-CN',
    idea: realSnap.idea,
    questions: QUESTIONS,
    answers: realSnap.answers,
    stopLossCny: 20000,
    owner: '林舟',
    state: 'grilling',
    seats: [
      { id: 'steward', name: '大内总管' },
      { id: 'ceo', name: 'CEO 战略官' },
      { id: 'hrd', name: '人力与采购' },
      { id: 'cost_analyst', name: '成本分析师' },
      { id: 'cpa', name: '财税合规官' },
      { id: 'legal_ip', name: '法务与知识产权' },
      { id: 'industry_compliance', name: '行业合规官' },
      { id: 'intl_trade_legal', name: '跨境法务官' },
      { id: 'cto', name: 'CTO 首席技术官' },
      { id: 'guest:pricing-pro', name: '定价专家（风格模拟）' },
    ],
    grill: { clarity: 0.92, nextQuestion: null, blockers: [], blockerCodes: [] },
  };

  // 1) StopLossItem.candidates / ReadyItem.clarity / seatTotal=10
  const preRun = buildThread(base, []);
  const sl = preRun.items.find((i): i is StopLossItem => i.kind === 'stop_loss')!;
  assert.ok(sl.candidates >= 1);
  const ready = preRun.items.find((i): i is ReadyItem => i.kind === 'ready')!;
  assert.equal(ready.clarity, 0.92);
  assert.equal(ready.seatTotal, 10);
  assert.equal(preRun.audience, null);

  // 2) OwnerAskItem.reason
  const badOwner = buildThread(
    {
      ...base,
      owner: '老板兼管',
      grill: { clarity: 0.9, nextQuestion: null, blockers: ['必须指定具体负责人'], blockerCodes: ['owner'] },
    },
    [],
  );
  const retryAsk = badOwner.items.find((i): i is OwnerAskItem => i.kind === 'owner_ask' && i.retry)!;
  assert.equal(retryAsk.reason, '必须指定具体负责人');

  // 3) uiReasons / userReason / ProcessItem.pausedAt / guest:* / audience.panel
  const mockPanel: AudiencePanelSummary = {
    mode: 'simulate',
    simulated: true,
    label: '模拟，非实证',
    sampleSize: 60,
    inMarketCount: 42,
    intentDist: { certain: 8, probable: 14, maybe: 16, unlikely: 12, never: 10, total: 60 },
    willingness: { lower: 0.12, upper: 0.36, k: 0.35, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
    priceRange: { pmc: 299, pme: 699, opp: 499, currency: 'CNY' },
    topAlternatives: ['咖啡馆'],
    topTrustBlockers: ['担心噪音'],
    warnings: [],
    resampled: false,
    deepDives: [],
    sources: [],
  };

  const guestUtterance = {
    id: 'guest:pricing-pro@1#0',
    sessionId: 'm17-test',
    seq: 2,
    round: 1 as const,
    seat: 'guest:pricing-pro' as const,
    attempt: 0 as const,
    stance: 'conditional' as const,
    claim: '建议将月卡拆分为工作日早鸟与全天两档测试弹性',
    evidence: ['周边联合办公日卡均价 59 元'],
    flipCondition: '若首月 599 元档续费率高于 60% 则维持单档',
    confidence: 0.78,
    gate: { schemaOk: true, echo: { max: 0.1 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'dsh' as const,
    model: 'deepseek-flash',
    createdAt: 150,
  };

  const pausedThread = buildThread(
    base,
    [
      { id: 1, ev: { type: 'audience.panel', panel: mockPanel } },
      { id: 2, ev: { type: 'state', from: 'grilling', to: 'deliberating', at: 100 } },
      { id: 3, ev: { type: 'seat.start', seat: 'guest:pricing-pro', round: 1, channel: 'dsh' } },
      {
        id: 4,
        ev: {
          type: 'gate.reject',
          seat: 'guest:pricing-pro',
          attempt: 0,
          reasons: ['claim 不能为空'],
          uiReasons: ['这一位没写出可用的结论，正在让它重写'],
        },
      },
      {
        id: 5,
        ev: {
          type: 'channel.degraded',
          seat: 'guest:pricing-pro',
          from: 'claude-cli',
          to: 'dsh',
          reason: 'claude ENOENT',
          userReason: '主模型通道暂时连不上，已自动切到备用通道继续',
        },
      },
      { id: 6, ev: { type: 'seat.done', utterance: guestUtterance } },
      {
        id: 7,
        ev: {
          type: 'channel.degraded',
          seat: 'ceo',
          from: 'claude-cli',
          to: null,
          reason: 'claude ENOENT; dsh down',
          userReason: '本机模型通道暂时连不上，已保存发言',
        },
      },
      { id: 8, ev: { type: 'state', from: 'deliberating', to: 'suspended', at: 260 } },
    ],
    { 'guest:pricing-pro': '流式预览文本' },
  );

  assert.deepEqual(pausedThread.audience, mockPanel);
  const proc = pausedThread.items.find((i): i is ProcessItem => i.kind === 'process')!;
  assert.equal(proc.pausedAt, 260);
  const guestRow = proc.entries.find((e): e is SeatEntry => e.type === 'seat' && e.seat === 'guest:pricing-pro')!;
  assert.equal(guestRow.status, 'done');
  assert.equal(guestRow.utterance?.id, 'guest:pricing-pro@1#0');
  const rewrite = proc.entries.find((e): e is NoteEntry => e.type === 'note' && e.code === 'rewrite')!;
  assert.deepEqual(rewrite.reasons, ['claim 不能为空']);
  assert.deepEqual(rewrite.uiReasons, ['这一位没写出可用的结论，正在让它重写']);
  const degraded = proc.entries.find((e): e is NoteEntry => e.type === 'note' && e.code === 'degraded')!;
  assert.equal(degraded.message, '主模型通道暂时连不上，已自动切到备用通道继续');
  const susp = pausedThread.items.find((i) => i.kind === 'suspended')!;
  assert.equal(susp.kind === 'suspended' && susp.reason, '本机模型通道暂时连不上，已保存发言');
});
