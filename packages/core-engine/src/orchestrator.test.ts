import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AudiencePanelSummary, EvidenceRef, Prediction, SeatCallRequest, SeatId, SeatSpec, ServerEvent } from '@arkhe/shared-contracts';
import { initOrchestration, step, type Orchestration, type OrchestrationInput } from './orchestrator.js';
import { systemPrompt } from './prompts.js';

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
function drive(
  f: Fixture,
  opts: {
    suspendAt?: string;
    seats?: SeatSpec[];
    audience?: AudiencePanelSummary;
    audiencePredictions?: Prediction<SeatId>[];
    audienceEvidence?: EvidenceRef[];
  } = {},
) {
  let s: Orchestration = initOrchestration({ sessionId: `S-${f.id}`, edition: f.edition, locale: f.locale, idea: f.idea, stopLossCny: f.stopLossCny, owner: f.owner, grillAnswers: f.grillAnswers, seats: opts.seats });
  const events: ServerEvent<SeatId>[] = [];
  const reqs: SeatCallRequest<SeatId>[] = [];
  let t = NOW, suspended = false;
  const queue: OrchestrationInput[] = [{
    type: 'start',
    now: t,
    ...(opts.audience ? { audience: opts.audience } : {}),
    ...(opts.audiencePredictions ? { audiencePredictions: opts.audiencePredictions } : {}),
    ...(opts.audienceEvidence ? { audienceEvidence: opts.audienceEvidence } : {}),
  }];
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

test('脱敏还原：发往通道的 prompt 不含 ¥50万，seat.done 与 verdict 还原为 ¥50万（含挂起恢复）', () => {
  const base = fixtures.find(x => x.id === 'golden-01-go')!;
  const f: Fixture = structuredClone(base);
  f.idea = `预算 ¥50万 启动：${f.idea}`;

  const ceoReply = JSON.parse(f.replies['ceo:1:0']);
  ceoReply.claim = `在 [AMOUNT_1] 预算内试点可行：${ceoReply.claim}`;
  ceoReply.evidence = [`初始预算上限 [AMOUNT_1]`, ...ceoReply.evidence];
  ceoReply.flipCondition = `若首月投入超过 [AMOUNT_1] 则改判：${ceoReply.flipCondition}`;
  if (Array.isArray(ceoReply.predictions) && ceoReply.predictions[0]) {
    ceoReply.predictions[0].statement = `三个月内在 [AMOUNT_1] 预算内达标`;
  } else {
    ceoReply.predictions = [{ statement: '三个月内在 [AMOUNT_1] 预算内达标', prob: 0.7, dueDays: 90 }];
  }
  f.replies['ceo:1:0'] = JSON.stringify(ceoReply);

  const stewardReply = JSON.parse(f.replies['steward:1:0']);
  stewardReply.conclusion[0].sentence = `围绕 [AMOUNT_1] 预算结论：${stewardReply.conclusion[0].sentence}`;
  f.replies['steward:1:0'] = JSON.stringify(stewardReply);

  // 在 ceo 席位触发一次 suspended → resume，同时验证 pending.redactMap 可随状态序列化保留
  const { s, events, reqs } = drive(f, { suspendAt: 'ceo:1:0' });
  assert.equal(s.state, 'issued');
  assert.ok(s.path.includes('suspended'));

  // 所有发给通道的 prompt 都不应泄露 ¥50万
  assert.ok(reqs.length > 0);
  for (const r of reqs) {
    assert.ok(!r.prompt.includes('¥50万'), `${r.seat} prompt 泄露了原始金额`);
    assert.ok(r.prompt.includes('[AMOUNT_1]'), `${r.seat} prompt 应包含脱敏占位符 [AMOUNT_1]`);
  }

  // seat.done 里的 claim / evidence / flipCondition 已还原为 ¥50万
  const ceoDone = events.find(e => e.type === 'seat.done' && e.utterance.seat === 'ceo');
  assert.ok(ceoDone && ceoDone.type === 'seat.done');
  assert.ok(ceoDone.utterance.claim.includes('¥50万'));
  assert.ok(ceoDone.utterance.evidence[0].includes('¥50万'));
  assert.ok(ceoDone.utterance.flipCondition.includes('¥50万'));
  assert.ok(!JSON.stringify(ceoDone).includes('[AMOUNT_1]'));

  // verdict（含 predictions、flipThresholds、steward conclusion）均已还原为 ¥50万且无占位符残留
  const verdict = events.find(e => e.type === 'verdict');
  assert.ok(verdict && verdict.type === 'verdict');
  assert.ok(verdict.order.predictions.some(p => p.statement.includes('¥50万')));
  assert.ok(verdict.audit.conclusion[0].sentence.includes('¥50万'));
  assert.ok(verdict.audit.flipThresholds.some(ft => ft.condition.includes('¥50万')));
  assert.ok(!JSON.stringify(verdict).includes('[AMOUNT_1]'));
});

test('三态现金进裁决令与审计单：golden 夹具与成本分析师一致，缺三态现金时为 null', () => {
  // 1) golden-01-go（1 轮）与 golden-02-pilot-round2（2 轮，取最新第 2 轮成本分析师三态现金）
  for (const [fid, replyKey, expectedSource] of [
    ['golden-01-go', 'cost_analyst:1:0', 'cost_analyst@1'],
    ['golden-02-pilot-round2', 'cost_analyst:2:0', 'cost_analyst@2'],
  ] as const) {
    const f = fixtures.find(x => x.id === fid)!;
    const expectedCash = JSON.parse(f.replies[replyKey]).cash;
    const { events } = drive(f);
    const v = events.find(e => e.type === 'verdict');
    assert.ok(v && v.type === 'verdict');
    const expected = {
      optimistic: expectedCash.optimistic,
      base: expectedCash.base,
      pessimistic: expectedCash.pessimistic,
      stopLossCny: f.stopLossCny,
      sourceUtteranceId: expectedSource,
    };
    assert.equal(v.order.cashflow?.optimistic.length, 12);
    assert.equal(v.order.cashflow?.base.length, 12);
    assert.equal(v.order.cashflow?.pessimistic.length, 12);
    assert.deepEqual(v.order.cashflow, expected);
    assert.deepEqual(v.audit.cashflow, expected);
    assert.equal(v.audit.stopLossCny, f.stopLossCny);
  }

  // 2) adv-02-jargon（成本分析师门禁全败）→ cashflow 为 null，不编数据
  const jargon = fixtures.find(x => x.id === 'adv-02-jargon')!;
  const jargonVerdict = drive(jargon).events.find(e => e.type === 'verdict');
  assert.ok(jargonVerdict && jargonVerdict.type === 'verdict');
  assert.equal(jargonVerdict.order.cashflow, null);
  assert.equal(jargonVerdict.audit.cashflow, null);
  assert.equal(jargonVerdict.audit.stopLossCny, jargon.stopLossCny);

  // 3) 成本分析师发言通过门禁但未给 cash 字段 → cashflow 为 null，strategicSharpe 为 null
  const noCash: Fixture = structuredClone(fixtures.find(x => x.id === 'golden-01-go')!);
  const costReply = JSON.parse(noCash.replies['cost_analyst:1:0']);
  delete costReply.cash;
  noCash.replies['cost_analyst:1:0'] = JSON.stringify(costReply);
  const noCashVerdict = drive(noCash).events.find(e => e.type === 'verdict');
  assert.ok(noCashVerdict && noCashVerdict.type === 'verdict');
  assert.equal(noCashVerdict.order.cashflow, null);
  assert.equal(noCashVerdict.audit.cashflow, null);
  assert.equal(noCashVerdict.order.quant?.strategicSharpe, null);
  assert.equal(noCashVerdict.audit.stopLossCny, noCash.stopLossCny);
});

test('默认白话：gate.reject 带 uiReasons、missing_factors 白话映射、总管兜底用席位显示名', () => {
  const jargon = fixtures.find(x => x.id === 'adv-02-jargon')!;
  const { events, reqs } = drive(jargon);
  const rejectEv = events.find(e => e.type === 'gate.reject');
  assert.ok(rejectEv && rejectEv.type === 'gate.reject');
  assert.ok(Array.isArray(rejectEv.uiReasons) && rejectEv.uiReasons.length > 0);
  const missingEv = events.find(e => e.type === 'error' && e.code === 'missing_factors');
  assert.ok(missingEv && missingEv.type === 'error');
  assert.match(missingEv.message, /这几项还没拿到：/);
  assert.match(missingEv.message, /先按观望处理，不投钱/);

  const stewardReq = reqs.find(r => r.seat === 'steward');
  assert.ok(stewardReq);
  assert.match(stewardReq.system, /你是本次评估的/);
  assert.match(stewardReq.prompt, /结论倾向：/);
  assert.match(stewardReq.prompt, /对外不要提评分机制、内部流程或角色代号的名字/);

  // 总管通道失败时兜底结论应使用席位显示名而非内部枚举 id
  const fallbackFx: Fixture = structuredClone(fixtures.find(x => x.id === 'golden-01-go')!);
  delete fallbackFx.replies['steward:1:0'];
  const fb = drive(fallbackFx).events.find(e => e.type === 'verdict');
  assert.ok(fb && fb.type === 'verdict');
  assert.ok(fb.audit.conclusion.some(c => c.sentence.startsWith('CEO 战略官：')));
  assert.ok(fb.audit.conclusion.every(c => !/^cost_analyst：|^legal_ip：/.test(c.sentence)));
});

test('M1.7 列席顾问编排：并行调用、越权重写、反对票进不同意见且不改变 5 因子量化分', () => {
  const base = fixtures.find(x => x.id === 'golden-01-go')!;
  const baseRun = drive(base);
  const baseScore = baseRun.s.order!.quant!.score;

  const fx: Fixture = structuredClone(base);
  // 第 0 次尝试越权填 veto 被门禁打回，第 1 次尝试改写成独立反对意见且试图塞入虚假 factors（绝不计入打分）
  fx.replies['guest:pricing:1:0'] = JSON.stringify({
    stance: 'oppose',
    claim: '咖啡加价方案复购太弱',
    evidence: ['同类写字楼门店月卡续费率仅 18%'],
    flipCondition: '连续两周预售月卡超过 60 张',
    confidence: 0.72,
    veto: { ruleIds: ['FAKE'], reason: '我要一票否决' },
  });
  fx.replies['guest:pricing:1:1'] = JSON.stringify({
    stance: 'oppose',
    claim: '订阅定价偏高会导致次月流失翻倍，建议改为按次阶梯卡',
    evidence: ['周边三栋写字楼白领日均咖啡消费 21 元'],
    flipCondition: '实测次月留存率高于 55%',
    confidence: 0.76,
    factors: { demand: 1, moat: 1, cash_safety: 1, odds: 1, org_fit: 1 },
  });
  // 第 2 轮触发时（若有）也给出列席顾问回复，确保不缺席
  fx.replies['guest:pricing:2:0'] = fx.replies['guest:pricing:1:1'];
  for (const core of ['ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto', 'steward']) {
    if (!fx.replies[`${core}:2:0`]) fx.replies[`${core}:2:0`] = fx.replies[`${core}:1:0`];
  }

  const seats: SeatSpec[] = [
    {
      id: 'guest:pricing',
      name: '定价顾问',
      focus: '只盯复购率与客单价弹性',
      persona: {
        mentalModel: '价格锚点与边际留存',
        heuristics: '看次月留存而非首单转化',
        redLines: '毛利低于 40% 不做',
        tone: '冷静克制',
        blindSpots: '偏重数据忽略品牌溢价',
      },
    },
  ];
  const res = drive(fx, { seats });
  assert.equal(res.s.state, 'issued');
  // 越权填 veto 触发门禁打回重写
  assert.ok(res.events.some(e => e.type === 'gate.reject' && e.seat === 'guest:pricing' && e.attempt === 0));
  // 列席顾问发言通过并进入总管证据池
  const stewardReq = res.reqs.find(r => r.seat === 'steward');
  assert.ok(stewardReq?.prompt.includes('guest:pricing@'));
  // 5 因子量化分与无列席时完全一致（列席塞入的 factors=1 绝不参与计分）
  assert.equal(res.s.order!.quant!.score, baseScore);
  // 列席顾问反对票进入不同意见，且无权触发 veto
  assert.equal(res.s.audit!.vetoes.length, 0);
  assert.ok(res.s.order!.dissents.some(d => d.seat === 'guest:pricing'));
});

test('M1.7 目标人群模拟注入：mode=off 事件逐字节兼容，开启后发 audience.panel、注入 ceo/cost_analyst 并落 verdict/audit', () => {
  const f = fixtures.find(x => x.id === 'golden-01-go')!;
  const offRun = drive(f);
  assert.equal(offRun.events.some(e => e.type === 'audience.panel'), false);
  assert.equal('audience' in offRun.s.order!, false);
  assert.equal('evidence' in offRun.s.audit!, false);

  const panel: AudiencePanelSummary = {
    mode: 'simulate',
    simulated: true,
    label: '模拟，非实证',
    sampleSize: 60,
    inMarketCount: 45,
    intentDist: { certain: 10, probable: 15, maybe: 12, unlikely: 8, never: 15, total: 60 },
    willingness: { lower: 0.0938, upper: 0.1875, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
    priceRange: { pmc: 15, pme: 32, opp: 22, currency: 'CNY' },
    topAlternatives: ['连锁门店'],
    topTrustBlockers: ['担心口感不稳定'],
    warnings: [],
    resampled: false,
    deepDives: [],
    sources: [],
  };
  const pred: Prediction<SeatId> = {
    id: `S-${f.id}:audience-48h:0`,
    sessionId: `S-${f.id}`,
    statement: '48 小时预售页真实转化率 ≥ 9%（模拟，非实证）',
    prob: 0.0938,
    lockedAt: NOW,
    dueAt: NOW + 48 * 3_600_000,
  };
  const evRef: EvidenceRef = {
    id: 'audience:test',
    kind: 'audience_simulation',
    summary: '目标人群模拟（模拟，非实证，N=60）',
    simulated: true,
    detailPath: '.arkhe/audience/S-golden-01-go.json',
  };

  const simRun = drive(f, { audience: panel, audiencePredictions: [pred], audienceEvidence: [evRef] });
  assert.equal(simRun.events[0].type, 'audience.panel');
  const ceoReq = simRun.reqs.find(r => r.seat === 'ceo');
  const costReq = simRun.reqs.find(r => r.seat === 'cost_analyst');
  const hrdReq = simRun.reqs.find(r => r.seat === 'hrd');
  const legalReq = simRun.reqs.find(r => r.seat === 'legal_ip');
  const ctoReq = simRun.reqs.find(r => r.seat === 'cto');
  assert.ok(ceoReq?.prompt.includes('模拟，非实证'));
  assert.ok(costReq?.prompt.includes('模拟，非实证'));
  assert.ok(!hrdReq?.prompt.includes('人群模拟证据'));
  assert.ok(legalReq?.prompt.includes('人群反对者画像与顾虑'));
  assert.ok(ctoReq?.prompt.includes('人群反对者画像与顾虑'));
  assert.deepEqual(simRun.s.order!.audience, panel);
  assert.ok(simRun.s.order!.predictions.some(p => p.id === pred.id));
  assert.deepEqual(simRun.s.audit!.evidence, [evRef]);
});

test('P1 反对者摘要注入列席顾问、autoPreMortem 全票一致触发第 2 轮、spark edition 提示词分化', () => {
  // 1) spark vs executive 系统提示词分化
  const sparkCeo = systemPrompt('ceo', 'zh-CN', 'spark');
  const execCeo = systemPrompt('ceo', 'zh-CN', 'executive');
  const sparkSteward = systemPrompt('steward', 'zh-CN', 'spark');
  const execSteward = systemPrompt('steward', 'zh-CN', 'executive');
  assert.match(sparkCeo, /9–12 岁/);
  assert.match(sparkCeo, /启发式追问/);
  assert.match(sparkSteward, /9–12 岁/);
  assert.ok(!execCeo.includes('少年版引导约束'));
  assert.ok(!execSteward.includes('少年版引导约束'));

  // 2) autoPreMortem：默认 false 保持 1 轮，开启 true 且全票 support 自动进入 Round 2 事前验尸红队
  const base = fixtures.find(x => x.id === 'golden-01-go')!;
  const allSupport: Fixture = structuredClone(base);
  for (const [k, raw] of Object.entries(allSupport.replies)) {
    if (k.startsWith('steward:')) continue;
    const obj = JSON.parse(raw);
    obj.stance = 'support';
    allSupport.replies[k] = JSON.stringify(obj);
  }
  for (const core of ['ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto', 'steward']) {
    if (!allSupport.replies[`${core}:2:0`]) allSupport.replies[`${core}:2:0`] = allSupport.replies[`${core}:1:0`];
  }

  const defaultRun = drive(allSupport);
  assert.equal(defaultRun.s.round, 1);

  const panel: AudiencePanelSummary = {
    mode: 'simulate',
    simulated: true,
    label: '模拟，非实证',
    sampleSize: 60,
    inMarketCount: 45,
    intentDist: { certain: 10, probable: 15, maybe: 12, unlikely: 8, never: 15, total: 60 },
    willingness: { lower: 0.1, upper: 0.2, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
    priceRange: { pmc: 15, pme: 32, opp: 22, currency: 'CNY' },
    topAlternatives: ['连锁门店'],
    topTrustBlockers: ['担心口感不稳定'],
    warnings: [],
    resampled: false,
    deepDives: [{ group: 'oppose', sampleId: 'p-1', profile: '一线·25-35·中高（现用：瑞幸）', intent: 'never', reason: '价格不划算' }],
    sources: [],
  };

  allSupport.replies['guest:critic:1:0'] = JSON.stringify({
    stance: 'support',
    claim: '首月体验价在写字楼场景有吸引力，但仍需追踪次月复购曲线。',
    evidence: ['周边写字楼日均咖啡消费稳定在二十元以上'],
    flipCondition: '连续两周复购率低于四成则改判反对',
    confidence: 0.72,
  });
  allSupport.replies['guest:critic:2:0'] = allSupport.replies['guest:critic:1:0'];

  const s0 = initOrchestration({
    sessionId: 'S-premortem',
    edition: allSupport.edition,
    locale: allSupport.locale,
    idea: allSupport.idea,
    stopLossCny: allSupport.stopLossCny,
    owner: allSupport.owner,
    grillAnswers: allSupport.grillAnswers,
    seats: [{ id: 'guest:critic', name: '红队顾问' }],
    audience: panel,
    autoPreMortem: true,
  });

  let s = s0;
  const reqs: SeatCallRequest<SeatId>[] = [];
  const queue: SeatCallRequest<SeatId>[] = [];
  const startRes = step(s, { type: 'start', now: NOW });
  s = startRes.next;
  for (const e of startRes.effects) if (e.kind === 'call_seat') { reqs.push(e.req); queue.push(e.req); }
  while (queue.length) {
    const req = queue.shift()!;
    const text = allSupport.replies[`${req.seat}:${req.round}:${req.attempt}`];
    assert.ok(text, `missing reply ${req.seat}:${req.round}:${req.attempt}`);
    const out = step(s, {
      type: 'seat_result', seat: req.seat, round: req.round, attempt: req.attempt,
      result: { channel: 'claude-cli', model: 'm', text, latencyMs: 1 }, now: NOW,
    });
    s = out.next;
    for (const e of out.effects) if (e.kind === 'call_seat') { reqs.push(e.req); queue.push(e.req); }
  }

  assert.equal(s.state, 'issued');
  assert.equal(s.round, 2, '全票 support + autoPreMortem 应触发 Round 2');
  const ceoR2 = reqs.find(r => r.seat === 'ceo' && r.round === 2);
  const ctoR2 = reqs.find(r => r.seat === 'cto' && r.round === 2);
  const guestR1 = reqs.find(r => r.seat === 'guest:critic' && r.round === 1);
  assert.ok(ceoR2?.prompt.includes('全票一致警报（事前验尸红队）'));
  assert.ok(ctoR2?.prompt.includes('全票一致警报（事前验尸红队）'));
  assert.ok(guestR1?.prompt.includes('人群反对者画像与顾虑') && guestR1?.prompt.includes('担心口感不稳定'));
});
