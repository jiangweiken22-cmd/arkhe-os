import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  M34_COMPARE_COLUMNS,
  M34_UNCOMPUTED_LABEL,
  type ChannelId,
  type SeatChannel,
} from '@arkhe/shared-contracts';
import { CassetteChannel, OrcadRuntimeClient, Router, type CaseFixture } from '@arkhe/seat-runtime';
import { createApp, DEFAULT_BINDINGS } from './server.js';
import { Store } from './store.js';
import {
  buildOrcaBotDispatchArgs,
  executeOrcaBotDispatch,
  type M34ExecOrcaFn,
} from './m34Routes.js';

const EMPTY_FIXTURE: CaseFixture = {
  id: 'm34-test',
  title: 'M3.4 fixture',
  idea: 'test',
  edition: 'executive',
  locale: 'zh-CN',
  stopLossCny: 0,
  owner: '林舟',
  grillAnswers: [],
  expect: { verdict: 'pilot', rounds: 1 },
  replies: {},
};

function startTestServer(opts: { orcadClient?: OrcadRuntimeClient; now?: () => number } = {}) {
  const store = new Store(':memory:');
  const channels = new Map<ChannelId, SeatChannel>([['claude-cli', new CassetteChannel(EMPTY_FIXTURE)]]);
  const router = new Router(channels, DEFAULT_BINDINGS);
  const token = 'test-m34-token';
  const server = createApp({
    store,
    router,
    token,
    ...(opts.orcadClient ? { orcadClient: opts.orcadClient } : {}),
    ...(opts.now ? { now: opts.now } : {}),
  });
  return new Promise<{
    baseUrl: string;
    token: string;
    store: Store;
    close: () => Promise<void>;
  }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        token,
        store,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

async function apiJson(baseUrl: string, token: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-arkhe-token': token,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('M3.4 HTTP：平行分支 + 五列并排对照表，缺失账本数字严格返回 null 与「这项还没算出来」', async () => {
  const srv = await startTestServer({ now: () => 1_700_000_000_000 });
  try {
    const created = await apiJson(srv.baseUrl, srv.token, '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '开一家社区 24h 自习室，先小步试水',
      mode: 'business_pitch',
    });
    assert.equal(created.status, 201);
    const rootId = created.data.id as string;

    const forked = await apiJson(srv.baseUrl, srv.token, `/api/sessions/${rootId}/fork`, {
      premise: { kind: 'assumption', text: '先收 50% 预付定金再装修' },
      autoRun: false,
    });
    assert.equal(forked.status, 201);
    const branchId = forked.data.id as string;

    // 无论是从主方案还是从分叉分支查询，都能取到完整五列对照表
    const cmp = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${branchId}/compare`);
    assert.equal(cmp.status, 200);
    assert.equal(cmp.data.rootSessionId, rootId);
    assert.equal(cmp.data.currentSessionId, branchId);
    assert.deepEqual(cmp.data.columns, [...M34_COMPARE_COLUMNS]);
    // M3.5：第 0 行为「守好老本行（不做这事）」默认对照基准，第 1/2 行为主方案与分支
    assert.equal(cmp.data.rows.length, 3);
    assert.equal(cmp.data.rows[0].isHoldBaseline, true);
    assert.equal(cmp.data.rows[0].investCny, 0);

    for (const row of cmp.data.rows.slice(1)) {
      assert.equal(row.investCny, null);
      assert.equal(row.investDisplay, M34_UNCOMPUTED_LABEL);
      assert.equal(row.worstLossCny, null);
      assert.equal(row.worstLossDisplay, M34_UNCOMPUTED_LABEL);
      assert.equal(row.paybackMonths, null);
      assert.equal(row.paybackDisplay, M34_UNCOMPUTED_LABEL);
      assert.equal(row.opponentsDisplay, M34_UNCOMPUTED_LABEL);
      assert.equal(row.firstStep48h, null);
      assert.equal(row.firstStep48hDisplay, M34_UNCOMPUTED_LABEL);
    }
  } finally {
    await srv.close();
  }
});

test('M3.4 HTTP：跨项目历史准头校准（样本不足明说样本太少，达标后自动算准头）', async () => {
  let clock = 1_700_000_000_000;
  const srv = await startTestServer({ now: () => clock });
  try {
    const s1 = await apiJson(srv.baseUrl, srv.token, '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '项目一：社区现磨咖啡月卡',
      mode: 'business_pitch',
    });
    const s2 = await apiJson(srv.baseUrl, srv.token, '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '项目二：企业报销插件订阅',
      mode: 'business_pitch',
    });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);

    // 创建 6 条跨项目预测
    const predIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const sid = i < 3 ? s1.data.id : s2.data.id;
      const p = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${sid}/predictions`, {
        statement: `跨项目判断 #${i + 1}`,
        prob: 0.8,
        dueDays: 30,
        seat: i % 2 === 0 ? 'ceo' : 'cost_analyst',
      });
      assert.equal(p.status, 201);
      predIds.push(p.data.prediction.id);
    }

    // 只回填 3 条 → 必须明说样本太少，绝不给出准确率
    for (let i = 0; i < 3; i++) {
      const r = await apiJson(srv.baseUrl, srv.token, `/api/predictions/${encodeURIComponent(predIds[i])}/resolve`, {
        outcome: 1,
      });
      assert.equal(r.status, 200);
    }
    const calSmall = await apiJson(srv.baseUrl, srv.token, '/api/m34/calibration');
    assert.equal(calSmall.status, 200);
    assert.equal(calSmall.data.sufficient, false);
    assert.equal(calSmall.data.resolvedCount, 3);
    assert.equal(calSmall.data.accuracyPct, null);
    assert.ok(String(calSmall.data.plainHint).includes('样本太少'));

    // 再回填 3 条（0, 1, 0）→ 共 6 条，命中 4/6 = 67%
    const moreOutcomes: Array<0 | 1> = [0, 1, 0];
    for (let i = 0; i < 3; i++) {
      const r = await apiJson(srv.baseUrl, srv.token, `/api/predictions/${encodeURIComponent(predIds[3 + i])}/resolve`, {
        outcome: moreOutcomes[i],
      });
      assert.equal(r.status, 200);
    }
    const calReady = await apiJson(srv.baseUrl, srv.token, '/api/m34/calibration');
    assert.equal(calReady.status, 200);
    assert.equal(calReady.data.sufficient, true);
    assert.equal(calReady.data.resolvedCount, 6);
    assert.equal(calReady.data.hitCount, 4);
    assert.equal(calReady.data.accuracyPct, 67);
    assert.ok(String(calReady.data.plainHint).includes('67%'));
  } finally {
    await srv.close();
  }
});

test('M3.4 派活安全护栏：未确认绝不派出、参数数组安全转义、CLI 失败如实报错不假装成功', async () => {
  // 1) 未确认（confirmed: false）时直接拒绝，执行器调用次数严格为 0
  let calls = 0;
  const spyExec: M34ExecOrcaFn = async () => {
    calls++;
    return { code: 0, stdout: JSON.stringify({ ok: true, result: { messageId: 'msg_1' } }), stderr: '' };
  };

  const unconfirmed = await executeOrcaBotDispatch({
    sessionId: 's-1',
    botName: '执行小助手',
    title: '48 小时验证',
    brief: '先找 5 个客户问预付款',
    confirmed: false,
    execOrca: spyExec,
  });
  assert.equal(unconfirmed.ok, false);
  if (!unconfirmed.ok) assert.equal(unconfirmed.status, 400);
  assert.equal(calls, 0, '未确认时绝不能调用 CLI');

  // 2) 含 shell 元字符与前导横杠的用户输入：严格作为 argv 元素透传，无 shell 拼接，前导 `-` 被安全前置避免当成 CLI flag
  const capturedArgs: string[][] = [];
  const okExec: M34ExecOrcaFn = async (_bin, args) => {
    capturedArgs.push(args);
    return { code: 0, stdout: JSON.stringify({ id: 'rpc1', ok: true, result: { messageId: 'msg_safe_01', chatId: 'chat_9' } }), stderr: '' };
  };
  const dangerous = buildOrcaBotDispatchArgs({
    botName: 'helper; rm -rf /',
    title: '--evil $(whoami)',
    brief: '-x `id` | cat /etc/passwd',
  });
  assert.equal(dangerous.botAddress, 'bot:helper; rm -rf /');
  assert.ok(dangerous.args.includes('--subject'));
  const subjVal = dangerous.args[dangerous.args.indexOf('--subject') + 1];
  const bodyVal = dangerous.args[dangerous.args.indexOf('--body') + 1];
  assert.equal(subjVal.startsWith('-'), false, '标题前导横杠应被安全包装避免 CLI flag 注入');
  assert.equal(bodyVal.startsWith('-'), false, '正文前导横杠应被安全包装避免 CLI flag 注入');
  assert.ok(subjVal.includes('$(whoami)'), '原文内容完整保留在独立参数元素中');

  const okRes = await executeOrcaBotDispatch({
    sessionId: 's-1',
    botName: '执行小助手',
    title: '48 小时预售测试',
    brief: '找 5 个老客收 99 元体验卡',
    confirmed: true,
    execOrca: okExec,
    now: () => 9999,
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.record.confirmedByUser, true);
    assert.equal(okRes.record.messageId, 'msg_safe_01');
    assert.equal(okRes.record.chatId, 'chat_9');
  }
  assert.equal(capturedArgs.length, 1);

  // 3) CLI 返回非 0 退出码 → 如实报错，绝不假装成功
  const failExit = await executeOrcaBotDispatch({
    sessionId: 's-1',
    botName: '执行小助手',
    title: '48 小时预售测试',
    brief: '测试失败报错',
    confirmed: true,
    execOrca: async () => ({ code: 1, stdout: '', stderr: 'connection refused to local orcad' }),
  });
  assert.equal(failExit.ok, false);
  if (!failExit.ok) {
    assert.equal(failExit.status, 502);
    assert.ok(failExit.error.includes('connection refused'));
  }

  // 4) CLI 返回 JSON ok:false → 同样如实报错，绝不假装成功
  const failRpc = await executeOrcaBotDispatch({
    sessionId: 's-1',
    botName: '执行小助手',
    title: '48 小时预售测试',
    brief: '测试 RPC 拒绝',
    confirmed: true,
    execOrca: async () => ({ code: 0, stdout: JSON.stringify({ ok: false, error: 'bot is paused' }), stderr: '' }),
  });
  assert.equal(failRpc.ok, false);
  if (!failRpc.ok) {
    assert.equal(failRpc.status, 502);
    assert.ok(failRpc.error.includes('bot is paused'));
  }

  // 5) 端到端 HTTP 校验：未确认 400 + 离线回放态确认后如实报 503（且不写假派活记录）
  const srv = await startTestServer();
  try {
    const created = await apiJson(srv.baseUrl, srv.token, '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '派活 HTTP 校验',
      mode: 'business_pitch',
    });
    const sid = created.data.id as string;

    const preview = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${sid}/dispatch/preview`);
    assert.equal(preview.status, 200);
    assert.equal(preview.data.sessionId, sid);

    const noConfirm = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${sid}/dispatch`, {
      botName: '执行小助手',
      title: '测试任务',
      brief: '测试内容',
    });
    assert.equal(noConfirm.status, 400);
    assert.equal(noConfirm.data.ok, false);

    const replayFail = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${sid}/dispatch`, {
      botName: '执行小助手',
      title: '测试任务',
      brief: '测试内容',
      confirmed: true,
    });
    assert.equal(replayFail.status, 503);
    assert.equal(replayFail.data.ok, false);

    const dispatches = await apiJson(srv.baseUrl, srv.token, `/api/m34/sessions/${sid}/dispatches`);
    assert.equal(dispatches.status, 200);
    assert.equal(dispatches.data.dispatches.length, 0, '失败的派活绝不能记作成功记录');
  } finally {
    await srv.close();
  }
});
