import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { ChannelId, SeatChannel } from '@arkhe/shared-contracts';
import { CassetteChannel, Router, type CaseFixture } from '@arkhe/seat-runtime';
import { createApp, DEFAULT_BINDINGS, type AppOptions } from './server.js';
import { Store } from './store.js';
import {
  evaluateHoldoutVerification,
  fallbackPredictHoldoutAnswers,
  HOLDOUT_QUESTION_BANK,
} from './personaHoldout.js';

const goldenGo: CaseFixture = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/golden/golden-01-go.json', import.meta.url)), 'utf8'),
);
const TOKEN = 'p'.repeat(64);

function assertNoPredictedKey(value: unknown, path = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoPredictedKey(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assert.notEqual(k, 'predicted', `响应体中严禁出现 predicted 字段，发现于 ${path}.${k}`);
      assertNoPredictedKey(v, `${path}.${k}`);
    }
  }
}

async function bootApp(extra: Partial<AppOptions> = {}, ch: SeatChannel = new CassetteChannel(goldenGo)) {
  const store = new Store(':memory:');
  const channels = new Map<ChannelId, SeatChannel>([['claude-cli', ch]]);
  const app = createApp({
    store,
    router: new Router(channels, DEFAULT_BINDINGS),
    token: TOKEN,
    ...extra,
  });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'x-arkhe-token': TOKEN, 'content-type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const raw = await res.text();
    return { status: res.status, raw, body: JSON.parse(raw) as any };
  };
  return { store, api, close: () => new Promise<void>((r) => app.close(() => r())) };
}

test('M1.8 蒸馏题库：10 题、>=3 道反稳妥偏置题，且每次蒸馏记录均衡随机选项交换映射', async () => {
  assert.equal(HOLDOUT_QUESTION_BANK.length, 10, '留出题库应扩充至 10 道题');
  const antiCaution = HOLDOUT_QUESTION_BANK.filter((q) => q.biasCategory === 'anti_caution');
  assert.ok(antiCaution.length >= 3, `应至少包含 3 道反稳妥偏置题，实际 ${antiCaution.length}`);

  const s = await bootApp();
  try {
    const swapSignatures = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const res = await s.api('POST', '/api/personas/distill', {
        name: `顾问样本${i + 1}`,
        notes: '现金流优先，也看重窗口期快速试错',
        consentConfirmed: true,
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.holdoutQuestions.length, 10);
      const swapMap = s.store.getPersonaOptionSwapMap(res.body.id);
      assert.ok(swapMap, '服务端应持久化记录该次蒸馏的选项交换映射');
      const swapValues = Object.values(swapMap);
      assert.equal(swapValues.length, 10);
      assert.equal(swapValues.filter(Boolean).length, 5, '10 道题中应有 5 题选项交换，消除选项 0 位置偏置');
      for (const q of res.body.holdoutQuestions) {
        const tpl = HOLDOUT_QUESTION_BANK.find((t) => t.id === q.id)!;
        if (swapMap[q.id]) {
          assert.deepEqual(q.options, [tpl.options[1], tpl.options[0]]);
        } else {
          assert.deepEqual(q.options, [tpl.options[0], tpl.options[1]]);
        }
      }
      swapSignatures.add(res.body.holdoutQuestions.map((q: any) => (swapMap[q.id] ? '1' : '0')).join(''));
    }
    assert.ok(swapSignatures.size >= 2, '多次蒸馏的选项交换顺序应随机变化而非固定');
  } finally {
    await s.close();
  }
});

test('核心用例 1 — 稳妥偏置拦截：假分身永远答 0、本人 9/10 选 0 -> 90% vs 90% 基线，高出 0 题未通过证明且禁为核心席位', async () => {
  let predictorInvocations = 0;
  let capturedInput: unknown;
  const s = await bootApp({
    predictHoldoutAnswers: async (input) => {
      predictorInvocations++;
      capturedInput = input;
      return input.questions.map((q) => ({
        questionId: q.id,
        choice: 0 as const,
        reason: '假分身机械永远选 0',
      }));
    },
  });
  try {
    const distill = await s.api('POST', '/api/personas/distill', {
      name: '稳妥偏置测试分身',
      notes: '注重止损与回款，谨慎推进每个项目',
      consentConfirmed: true,
    });
    assert.equal(distill.status, 201);
    assert.equal(predictorInvocations, 0, '提交本人答案前绝不应运行分身预测');
    const personaId: string = distill.body.id;

    // 本人 10 题中有 9 题选 0、1 题选 1
    const humanAnswers = distill.body.holdoutQuestions.map((q: any, idx: number) => ({
      questionId: q.id,
      answer: idx < 9 ? 0 : 1,
    }));
    const verify = await s.api('POST', `/api/personas/${personaId}/verify`, { answers: humanAnswers });
    assert.equal(verify.status, 200);
    assert.equal(predictorInvocations, 1, '提交本人答案后才应运行一次分身盲测预测');
    // 断言盲测入参绝不含 humanAnswer
    assert.ok(!JSON.stringify(capturedInput).includes('humanAnswer'), '盲测通道入参严禁携带本人答案');

    assert.equal(verify.body.matchCount, 9);
    assert.equal(verify.body.totalQuestions, 10);
    assert.equal(verify.body.fidelityPct, 90);
    assert.equal(verify.body.baselineMatches, 9);
    assert.equal(verify.body.baselinePct, 90);
    assert.equal(verify.body.aboveBaselineCount, 0);
    assert.equal(verify.body.verified, false);
    assert.equal(verify.body.lowFidelityWarning, true);
    assert.equal(verify.body.seatTier, 'guest');
    assert.equal(verify.body.coreSeatEligible, false);
    assert.equal(verify.body.verificationSummary, '与本人一致 9/10，比一直选同一项高 0 题（还不能证明像本人）');
    assert.ok(String(verify.body.disclaimer).includes('还不能证明像本人'));

    // 禁止被选为或晋升为核心席位（创建会话 & 修改班子配置两处均拦截）
    const coreAttemptOnCreate = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: goldenGo.idea,
      corePersonas: { ceo: personaId },
    });
    assert.equal(coreAttemptOnCreate.status, 400);
    assert.ok(String(coreAttemptOnCreate.body.error).includes('还不能证明像本人'));

    const created = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: goldenGo.idea,
    });
    assert.equal(created.status, 201);
    const sid: string = created.body.id;

    const coreAttemptOnSeats = await s.api('POST', `/api/sessions/${sid}/seats`, {
      seats: [
        { id: 'steward', name: '大内总管' },
        { id: 'ceo', name: 'CEO', personaId },
        { id: 'hrd', name: 'HRD' },
        { id: 'cost_analyst', name: '成本' },
        { id: 'cpa', name: 'CPA' },
        { id: 'legal_ip', name: '法务' },
        { id: 'industry_compliance', name: '合规' },
        { id: 'intl_trade_legal', name: '跨境' },
        { id: 'cto', name: 'CTO' },
      ],
    });
    assert.equal(coreAttemptOnSeats.status, 400);
    assert.ok(String(coreAttemptOnSeats.body.error).includes('还不能证明像本人'));

    const promoteGuestAttempt = await s.api('POST', `/api/sessions/${sid}/seats`, {
      guests: [{ name: '稳妥偏置测试分身', personaId, role: 'core' }],
    });
    assert.equal(promoteGuestAttempt.status, 400);
    assert.ok(String(promoteGuestAttempt.body.error).includes('还不能证明像本人'));

    // 但允许作为无否决权列席（guest）入席
    const guestAllowed = await s.api('POST', `/api/sessions/${sid}/seats`, {
      guests: [{ name: '稳妥偏置测试分身', personaId, persona: verify.body.card }],
    });
    assert.equal(guestAllowed.status, 200);
  } finally {
    await s.close();
  }
});

test('核心用例 2 — 真实一致通过：假分身与本人 10/10 一致、本人 6 个 0 + 4 个 1 -> 100% vs 60% 基线，高出 4 题通过', async () => {
  const humanPattern: (0 | 1)[] = [0, 0, 1, 0, 1, 0, 1, 0, 1, 0]; // 6 个 0，4 个 1
  const s = await bootApp({
    predictHoldoutAnswers: async ({ questions }) =>
      questions.map((q, idx) => ({
        questionId: q.id,
        choice: humanPattern[idx],
        reason: `结合人设卡判断第 ${idx + 1} 题选 ${humanPattern[idx]}`,
      })),
  });
  try {
    const distill = await s.api('POST', '/api/personas/distill', {
      name: '高保真合伙人分身',
      notes: '算账严谨但在渠道窗口期敢果断签标杆点位，重实证也重速度',
      consentConfirmed: true,
    });
    assert.equal(distill.status, 201);
    const personaId: string = distill.body.id;

    // 未核验前不可选为核心席位
    const beforeVerifyCore = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: goldenGo.idea,
      corePersonas: { ceo: personaId },
    });
    assert.equal(beforeVerifyCore.status, 400);

    const answers = distill.body.holdoutQuestions.map((q: any, idx: number) => ({
      questionId: q.id,
      answer: humanPattern[idx],
    }));
    const verify = await s.api('POST', `/api/personas/${personaId}/verify`, { answers });
    assert.equal(verify.status, 200);
    assert.equal(verify.body.matchCount, 10);
    assert.equal(verify.body.totalQuestions, 10);
    assert.equal(verify.body.fidelityPct, 100);
    assert.equal(verify.body.baselineMatches, 6);
    assert.equal(verify.body.baselinePct, 60);
    assert.equal(verify.body.aboveBaselineCount, 4);
    assert.equal(verify.body.verified, true);
    assert.equal(verify.body.lowFidelityWarning, false);
    assert.equal(verify.body.seatTier, 'core_eligible');
    assert.equal(verify.body.coreSeatEligible, true);
    assert.equal(verify.body.verificationSummary, '与本人一致 10/10，比一直选同一项高 4 题');
    assert.equal(verify.body.disclaimer, undefined);

    // 核验通过后允许作为核心席位关联分身
    const coreAllowed = await s.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: goldenGo.idea,
      corePersonas: { ceo: personaId },
    });
    assert.equal(coreAllowed.status, 201, JSON.stringify(coreAllowed.body));
    assert.equal(coreAllowed.body.seats.find((x: any) => x.id === 'ceo')?.personaId, personaId);
  } finally {
    await s.close();
  }
});

test('核心用例 3 — 无预测泄漏：蒸馏、列表、详情与校验接口 JSON 响应均递归不含 predicted 字段', async () => {
  const s = await bootApp({
    predictHoldoutAnswers: async ({ questions }) =>
      questions.map((q, idx) => ({
        questionId: q.id,
        choice: (idx % 2) as 0 | 1,
        reason: '盲测作答理由',
      })),
  });
  try {
    const distill = await s.api('POST', '/api/personas/distill', {
      name: '防泄漏测试分身',
      notes: '注重复购与现金流安全垫',
      consentConfirmed: true,
    });
    assert.equal(distill.status, 201);
    assertNoPredictedKey(distill.body);
    assert.ok(!distill.raw.includes('"predicted"'), '蒸馏原始响应文本不应包含 predicted 键');

    const list = await s.api('GET', '/api/personas');
    assert.equal(list.status, 200);
    assertNoPredictedKey(list.body);
    assert.ok(!list.raw.includes('"predicted"'), '列表原始响应文本不应包含 predicted 键');

    const detail = await s.api('GET', `/api/personas/${distill.body.id}`);
    assert.equal(detail.status, 200);
    assertNoPredictedKey(detail.body);
    assert.ok(!detail.raw.includes('"predicted"'), '详情原始响应文本不应包含 predicted 键');

    const verify = await s.api('POST', `/api/personas/${distill.body.id}/verify`, {
      answers: distill.body.holdoutQuestions.map((q: any, idx: number) => ({
        questionId: q.id,
        answer: (idx % 2) as 0 | 1,
      })),
    });
    assert.equal(verify.status, 200);
    assertNoPredictedKey(verify.body);
    assert.ok(!verify.raw.includes('"predicted"'), '校验原始响应文本不应包含 predicted 键');

    const listAfter = await s.api('GET', '/api/personas');
    assert.equal(listAfter.status, 200);
    assertNoPredictedKey(listAfter.body);
    assert.ok(!listAfter.raw.includes('"predicted"'), '校验后查询列表不应包含 predicted 键');
  } finally {
    await s.close();
  }
});

test('边界验证与默认席位通道：8/10 高出 2 题通过、自定义 SeatChannel 盲测解析、离线 Cassette 安全兜底', async () => {
  // 1) 精确边界：8/10 vs 6/10 基线 -> 高出 2 题通过
  const passBoundary = evaluateHoldoutVerification(
    [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 1, 1, 1, 1, 0],
  );
  assert.equal(passBoundary.matchCount, 8);
  assert.equal(passBoundary.baselineMatches, 6);
  assert.equal(passBoundary.aboveBaselineCount, 2);
  assert.equal(passBoundary.verified, true);
  assert.equal(passBoundary.verificationSummary, '与本人一致 8/10，比一直选同一项高 2 题');

  // 2) 精确边界：8/10 vs 7/10 基线 -> 高出 1 题未通过
  const failBoundary = evaluateHoldoutVerification(
    [0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    [0, 0, 0, 0, 0, 0, 1, 1, 1, 0],
  );
  assert.equal(failBoundary.matchCount, 8);
  assert.equal(failBoundary.baselineMatches, 7);
  assert.equal(failBoundary.aboveBaselineCount, 1);
  assert.equal(failBoundary.verified, false);
  assert.equal(failBoundary.seatTier, 'guest');
  assert.equal(failBoundary.verificationSummary, '与本人一致 8/10，比一直选同一项高 1 题（还不能证明像本人）');

  // 3) 离线人设兜底对称性：交换选项顺序后选择结果应精确翻转，不偏向选项 0
  const card = {
    mentalModel: '现金流和回款优先，先小步试点验证',
    heuristics: '拒绝 120 天超长账期',
    redLines: '触碰合规红线立刻叫停',
    tone: '直接务实',
    blindSpots: '偏保守',
    simulatedDisclaimer: true,
  };
  const qNormal = [{ id: 'hq-2', scenario: HOLDOUT_QUESTION_BANK[1].scenario, options: HOLDOUT_QUESTION_BANK[1].options }];
  const qSwapped = [{ id: 'hq-2', scenario: HOLDOUT_QUESTION_BANK[1].scenario, options: [HOLDOUT_QUESTION_BANK[1].options[1], HOLDOUT_QUESTION_BANK[1].options[0]] as const }];
  const pNormal = fallbackPredictHoldoutAnswers({ personaId: 'p1', name: '测试', card, questions: qNormal })[0];
  const pSwapped = fallbackPredictHoldoutAnswers({ personaId: 'p1', name: '测试', card, questions: qSwapped })[0];
  assert.notEqual(pNormal.choice, pSwapped.choice, '选项互换后离线兜底预测应随选项内容对称翻转');

  // 4) 默认生产预测器调用 SeatChannel（盲测提示词绝不含本人答案）
  let receivedPrompt = '';
  const fakeModelChannel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model) => {
      if (req.seat === 'guest:persona-blind-test') {
        receivedPrompt = req.prompt;
        const ids = [...req.prompt.matchAll(/\[(hq-\d+)\]/g)].map((m) => m[1]);
        return {
          channel: 'claude-cli',
          model,
          latencyMs: 1,
          text: JSON.stringify({
            answers: ids.map((questionId, idx) => ({
              questionId,
              choice: idx < 6 ? 0 : 1,
              reason: `根据人设卡选 ${idx < 6 ? 0 : 1}`,
            })),
          }),
        };
      }
      return new CassetteChannel(goldenGo).call(req, model, new AbortController().signal);
    },
  };
  const sModel = await bootApp({}, fakeModelChannel);
  try {
    const d = await sModel.api('POST', '/api/personas/distill', { name: '通道盲测分身', notes: '现金流第一', consentConfirmed: true });
    const v = await sModel.api('POST', `/api/personas/${d.body.id}/verify`, {
      answers: d.body.holdoutQuestions.map((q: any, idx: number) => ({ questionId: q.id, answer: idx < 6 ? 0 : 1 })),
    });
    assert.equal(v.status, 200);
    assert.ok(receivedPrompt.includes('【分身盲测作答】'));
    assert.ok(!receivedPrompt.includes('humanAnswer') && !receivedPrompt.includes('本人答案'));
    assert.equal(v.body.fidelityPct, 100);
    assert.equal(v.body.aboveBaselineCount, 4);
    assert.equal(v.body.verified, true);
    assertNoPredictedKey(v.body);
  } finally {
    await sModel.close();
  }

  // 5) 离线 CassetteChannel 无真实模型 Key 时安全降级不崩溃
  const sOffline = await bootApp();
  try {
    const d = await sOffline.api('POST', '/api/personas/distill', { name: '离线兜底分身', notes: '合规与回款优先', consentConfirmed: true });
    const v = await sOffline.api('POST', `/api/personas/${d.body.id}/verify`, {
      answers: d.body.holdoutQuestions.map((q: any, idx: number) => ({ questionId: q.id, answer: (idx % 2) as 0 | 1 })),
    });
    assert.equal(v.status, 200);
    assert.equal(typeof v.body.fidelityPct, 'number');
    assert.equal(typeof v.body.baselinePct, 'number');
    assert.equal(typeof v.body.verificationSummary, 'string');
    assertNoPredictedKey(v.body);
  } finally {
    await sOffline.close();
  }
});
