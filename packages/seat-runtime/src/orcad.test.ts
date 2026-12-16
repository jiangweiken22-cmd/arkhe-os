import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChannelBinding, ChannelId, RuntimeChannelInfo, SeatCallRequest, SeatChannel } from '@arkhe/shared-contracts';
import {
  ChannelError,
  ORCAD_MODEL_TARGETS,
  OrcadChannel,
  OrcadRuntimeClient,
  Router,
  parseOrcaBotList,
  unwrapOrcaJson,
  type ExecOrcaFn,
} from './index.js';

const sampleReq = (over: Partial<SeatCallRequest> = {}): SeatCallRequest => ({
  sessionId: 'sess-orcad-1',
  seat: 'ceo',
  anonProposalId: 'ANON-PROP-ORCAD1',
  system: 'SYS_PROMPT',
  prompt: 'USER_PROMPT',
  round: 1,
  attempt: 0,
  ...over,
});

const sig = () => new AbortController().signal;

const sampleChannels: RuntimeChannelInfo[] = [
  { id: 'claude-cli', model: 'claude-opus-5-5', state: 'closed', isReplay: false },
  { id: 'orcad', model: 'gemini-4-neon', state: 'closed', isReplay: false },
];

test('OrcadRuntimeClient：isReplay=true 零子进程立即返回 replay 状态', async () => {
  let calls = 0;
  const execOrca: ExecOrcaFn = async () => {
    calls++;
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const client = new OrcadRuntimeClient({ execOrca, now: () => 123456 });
  const status = await client.getStatus(sampleChannels, { isReplay: true });
  assert.equal(calls, 0, 'replay 态禁止派生任何子进程');
  assert.equal(status.state, 'replay');
  assert.equal(status.reachable, false);
  assert.equal(status.checkedAt, 123456);
  assert.equal(status.channels.length, 2);
});

test('OrcadRuntimeClient：实时 CLI JSON/文本解析 + 15s TTL 缓存 + 离线优雅降级', async () => {
  let nowMs = 10_000;
  let execCount = 0;
  let online = true;
  const execOrca: ExecOrcaFn = async (args) => {
    execCount++;
    if (!online) return { code: 1, stdout: '', stderr: 'connection refused' };
    const cmd = args.slice(0, 2).join(' ');
    if (args[0] === 'status') {
      return {
        code: 0,
        stdout: JSON.stringify({
          reachable: true,
          runtime: { id: 'rt-local-01', version: '1.4.301' },
          app: { version: '1.4.301' },
        }),
        stderr: '',
      };
    }
    if (cmd === 'agent installed') {
      return {
        code: 0,
        stdout: JSON.stringify({
          agents: [
            { id: 'antigravity', name: 'Antigravity', default: true },
            { id: 'claude', name: 'Claude Code' },
            { id: 'dsh', name: 'DeepSeek Harness' },
          ],
        }),
        stderr: '',
      };
    }
    if (cmd === 'bot list') {
      return {
        code: 0,
        stdout: [
          '• Chief Coordinator (claude)',
          '  Address: bot-chief',
          '  For: Coordinate multi-agent strategy reviews',
          '',
          '• Night Watcher (dsh, paused)',
          '  For: Monitor nightly benchmarks',
        ].join('\n'),
        stderr: '',
      };
    }
    if (cmd === 'mcp list') {
      return {
        code: 0,
        stdout: JSON.stringify({ servers: [{ name: 'arkhe-os' }, { name: 'context7' }] }),
        stderr: '',
      };
    }
    if (cmd === 'bot tools') {
      return { code: 0, stdout: '- arkhe-os\n- figma', stderr: '' };
    }
    if (cmd === 'orchestration worker-list') {
      return {
        code: 0,
        stdout: JSON.stringify({
          workers: [
            { id: 'w1', state: 'working' },
            { id: 'w2', state: 'waiting' },
            { id: 'w3', state: 'stopped' },
          ],
        }),
        stderr: '',
      };
    }
    return { code: 1, stdout: '', stderr: 'unknown' };
  };

  const client = new OrcadRuntimeClient({ execOrca, now: () => nowMs });
  const st1 = await client.getStatus(sampleChannels);
  assert.equal(st1.reachable, true);
  assert.equal(st1.state, 'ready');
  assert.equal(st1.runtimeId, 'rt-local-01');
  assert.equal(st1.appVersion, '1.4.301');
  assert.equal(st1.agents.length, 3);
  assert.equal(st1.agents[0].default, true);
  assert.equal(st1.bots.length, 2);
  assert.equal(st1.bots[0].id, 'bot-chief');
  assert.equal(st1.bots[0].agent, 'claude');
  assert.match(st1.bots[0].roleSummary, /Coordinate multi-agent/);
  assert.equal(st1.bots[1].paused, true);
  assert.equal(st1.arkheMcpRegistered, true);
  assert.ok(st1.mcpServers.includes('arkhe-os'));
  assert.ok(st1.mcpServers.includes('figma'));
  assert.equal(st1.activeWorkersCount, 2);

  // 15s 内命中缓存不重复调用 CLI
  const callsAfterFirst = execCount;
  nowMs += 5_000;
  const stCached = await client.getStatus(sampleChannels);
  assert.equal(execCount, callsAfterFirst, '15s TTL 内应复用缓存');
  assert.equal(stCached.runtimeId, 'rt-local-01');

  // 超过 15s 且离线时优雅降级 offline
  nowMs += 20_000;
  online = false;
  const stOffline = await client.getStatus(sampleChannels);
  assert.equal(stOffline.reachable, false);
  assert.equal(stOffline.state, 'offline');
  assert.equal(stOffline.activeWorkersCount, 0);
});

test('OrcadRuntimeClient：syncSessionGate / resolveSessionGate 实时同步与离线本地台账回退', async () => {
  const seenCmds: string[][] = [];
  let failCli = false;
  const execOrca: ExecOrcaFn = async (args) => {
    seenCmds.push(args);
    if (failCli) return { code: 1, stdout: '', stderr: 'daemon offline' };
    if (args[1] === 'run-create') return { code: 0, stdout: JSON.stringify({ runId: 'run_live_001' }), stderr: '' };
    if (args[1] === 'task-create') return { code: 0, stdout: JSON.stringify({ taskId: 'task_live_002' }), stderr: '' };
    if (args[1] === 'gate-create') return { code: 0, stdout: JSON.stringify({ gateId: 'gate_live_003' }), stderr: '' };
    if (args[1] === 'gate-resolve') return { code: 0, stdout: JSON.stringify({ ok: true }), stderr: '' };
    return { code: 1, stdout: '', stderr: 'unsupported' };
  };

  const client = new OrcadRuntimeClient({ execOrca, now: () => 5000 });
  const liveLink = await client.syncSessionGate({
    sessionId: 'sess-sync-1',
    title: '写字楼现磨咖啡月卡',
    state: 'issued',
    question: '是否批准试单并锁定止损线？',
    options: ['批准试单', '暂缓执行'],
  });
  assert.equal(liveLink.mode, 'orcad_live');
  assert.equal(liveLink.synced, true);
  assert.equal(liveLink.runId, 'run_live_001');
  assert.equal(liveLink.taskId, 'task_live_002');
  assert.equal(liveLink.gateId, 'gate_live_003');
  assert.equal(liveLink.gateStatus, 'pending');
  assert.ok(seenCmds.some((c) => c[1] === 'gate-create' && c.includes('--options')));

  const resolved = await client.resolveSessionGate({
    existing: liveLink,
    resolution: '批准先小规模试单 2 周',
  });
  assert.equal(resolved.gateStatus, 'resolved');
  assert.equal(resolved.synced, true);
  assert.equal(resolved.resolution, '批准先小规模试单 2 周');

  // 离线或非 0 退出时回退确定性本地台账，绝不抛错
  failCli = true;
  const fallbackLink = await client.syncSessionGate({
    sessionId: 'sess-sync-2',
    title: '离线降级测试',
    state: 'grilling',
    question: '是否继续？',
  });
  assert.equal(fallbackLink.mode, 'local_ledger');
  assert.equal(fallbackLink.synced, false);
  assert.match(fallbackLink.runId, /^orca-local-run-/);
  assert.match(fallbackLink.taskId, /^orca-local-task-/);
  assert.match(fallbackLink.gateId ?? '', /^orca-local-gate-/);
  assert.equal(fallbackLink.gateStatus, 'pending');

  // parseOrcaBotList JSON 与文本兼容
  assert.equal(parseOrcaBotList(JSON.stringify([{ id: 'b1', name: 'Bot1', agent: 'claude', roleSummary: 'R' }])).length, 1);
});

test('OrcadChannel：会话池复用（launch→send→wait→read）与 5 模型映射 + 错误转 ChannelError 触发 Router 熔断降级', async () => {
  assert.equal(Object.keys(ORCAD_MODEL_TARGETS).length, 5);
  assert.equal(ORCAD_MODEL_TARGETS['gemini-4-neon'].agent, 'antigravity');
  assert.equal(ORCAD_MODEL_TARGETS['gemini-carbon-max'].providerModel, 'gemini-4-carbon');
  assert.equal(ORCAD_MODEL_TARGETS['minimax-m4'].agent, 'minimax-code');
  assert.equal(ORCAD_MODEL_TARGETS['claude-opus-5-5'].agent, 'claude');
  assert.equal(ORCAD_MODEL_TARGETS['deepseek-account/deepseek-flash'].agent, 'dsh');

  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-orcad-pool-test-'));
  try {
    let launchCalls = 0;
    let sendCalls = 0;
    let mode: 'ok' | 'wait_timeout' | 'send_exit' = 'ok';

    const execOrca: ExecOrcaFn = async (args) => {
      if (args[0] === 'agent' && args[1] === 'launch') {
        launchCalls++;
        assert.ok(args.includes('--worktree'));
        assert.ok(args.includes(`path:${workDir}`));
        return { code: 0, stdout: JSON.stringify({ orcaSessionId: `orca_session_id:pool-${launchCalls}` }), stderr: '' };
      }
      if (args[0] === 'agent' && args[1] === 'send') {
        sendCalls++;
        if (mode === 'send_exit') return { code: 1, stdout: '', stderr: 'session gone' };
        assert.match(args[3], /禁止调用任何工具/);
        return { code: 0, stdout: JSON.stringify({ requestId: `req-${sendCalls}` }), stderr: '' };
      }
      if (args[0] === 'agent' && args[1] === 'wait') {
        if (mode === 'wait_timeout') return { code: 2, stdout: JSON.stringify({ status: 'timed_out' }), stderr: '' };
        return { code: 0, stdout: JSON.stringify({ status: 'done' }), stderr: '' };
      }
      if (args[0] === 'agent' && args[1] === 'read') {
        return {
          code: 0,
          stdout: JSON.stringify({
            messages: [
              { role: 'user', text: 'hi' },
              { role: 'assistant', text: `reply-#${sendCalls}` },
            ],
          }),
          stderr: '',
        };
      }
      return { code: 1, stdout: '', stderr: 'unexpected' };
    };

    const ch = new OrcadChannel({ workspaceDir: workDir, execOrca });
    const deltas: string[] = [];
    const r1 = await ch.call(sampleReq(), 'gemini-4-neon', sig(), (t) => deltas.push(t));
    const r2 = await ch.call(sampleReq(), 'gemini-4-neon', sig());
    assert.equal(launchCalls, 1, '同 agent+model 应复用会话池，只 launch 一次');
    assert.equal(sendCalls, 2);
    assert.equal(r1.text, 'reply-#1');
    assert.equal(r2.text, 'reply-#2');
    assert.equal(r1.channel, 'orcad');
    assert.deepEqual(deltas, ['reply-#1']);

    // wait 返回 exit code 2 → ChannelError('timeout')
    mode = 'wait_timeout';
    await assert.rejects(
      ch.call(sampleReq(), 'gemini-4-neon', sig()),
      (e: unknown) => e instanceof ChannelError && e.kind === 'timeout',
    );

    // send 失败 → 抛 ChannelError('exit') 并配合 Router 熔断降级至备用通道
    mode = 'send_exit';
    const fallbackCh: SeatChannel = {
      id: 'dsh',
      call: async (_r, model) => ({ channel: 'dsh', model, text: 'dsh-fallback', latencyMs: 1 }),
    };
    const binding: ChannelBinding = {
      role: 'ceo',
      primary: 'orcad',
      fallbacks: ['dsh'],
      model: 'gemini-4-neon',
      timeoutMs: 5_000,
    };
    let clock = 0;
    const router = new Router(
      new Map<ChannelId, SeatChannel>([['orcad', ch], ['dsh', fallbackCh]]),
      [binding],
      () => clock,
      undefined,
      { ceo: { primaryModel: 'gemini-4-neon', fallbackModel: 'deepseek-account/deepseek-flash', effort: 'xhigh' } },
    );

    // 连续 3 次失败后 orcad 熔断 open，期间全部平滑降级到 dsh
    for (let i = 0; i < 3; i++) {
      const out = await router.call(sampleReq(), sig());
      assert.equal(out.result.channel, 'dsh');
      assert.equal(out.degradedFrom, 'orcad');
    }
    assert.equal(router.health().find((h) => h.id === 'orcad')!.state, 'open');

    // 60s 后恢复，orcad 重新走主通道原生返回 gemini-4-neon
    mode = 'ok';
    clock = 60_000;
    const recovered = await router.call(sampleReq(), sig());
    assert.equal(recovered.result.channel, 'orcad');
    assert.equal(recovered.result.model, 'gemini-4-neon');
    assert.equal(recovered.degradedFrom, undefined);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('unwrapOrcaJson & OrcadRuntimeClient：真实 Orca 1.4.301 RPC 信封解包、bot tools --bot 回退与 worker 终态过滤', async () => {
  assert.deepEqual(
    unwrapOrcaJson(JSON.stringify({ id: 'rpc-1', ok: true, result: { foo: 'bar' }, _meta: { runtimeId: 'rt-1' } })),
    { foo: 'bar' },
  );
  assert.equal(
    unwrapOrcaJson(JSON.stringify({ id: 'rpc-2', ok: false, error: { message: 'boom' } })),
    undefined,
  );
  assert.deepEqual(unwrapOrcaJson(JSON.stringify({ flat: 123 })), { flat: 123 });
  assert.deepEqual(unwrapOrcaJson(JSON.stringify({ ok: true })), { ok: true });

  const seenCmds: string[][] = [];
  const execOrca: ExecOrcaFn = async (args) => {
    seenCmds.push(args);
    const cmd = args.slice(0, 2).join(' ');
    if (args[0] === 'status') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'local-status',
          ok: true,
          result: {
            target: { kind: 'local' },
            app: { running: true, pid: 30196 },
            runtime: {
              state: 'ready',
              reachable: true,
              runtimeId: '888075b6-5085-4ca5-8c5d-efc97af44d8a',
              appVersion: '1.4.301',
            },
          },
          _meta: { runtimeId: '888075b6-5085-4ca5-8c5d-efc97af44d8a' },
        }),
        stderr: '',
      };
    }
    if (cmd === 'agent installed') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'rpc-agents-uuid',
          ok: true,
          result: {
            agents: [
              { id: 'claude', name: 'Claude', default: false },
              { id: 'gemini', name: 'Gemini', default: true },
              { id: 'antigravity', name: 'Antigravity', default: false },
              { id: 'dsh', name: 'DeepSeek Harness', default: false },
            ],
          },
        }),
        stderr: '',
      };
    }
    if (cmd === 'bot list') {
      return {
        code: 0,
        stdout: [
          '"bot:Carbon 旗舰五梯队集群" (gemini, paused)  id address: bot:fb0e90b9-c4b1-4a83-bd4d-b03227aa42dc',
          '  For: "我是你的 Carbon 旗舰全栈集群总控……"',
          '  Linked: nothing (whether each app is installed there is unknown)',
          '  Chats: 14 (Home plus 13 others; list them with: orca bot chats --bot "Carbon 旗舰五梯队集群")',
          '',
          '"bot:Gemini 4-Carbon" (gemini, you)  id address: bot:079a258f-5fc9-46f6-aa78-64bdf1341561',
          '  For: "统筹，广度思考，分配"',
          '',
          'bot:Antigravity-Neon (antigravity)  id address: bot:8eb1c0d1-7f97-4b91-9cb6-f0bde17c64f6',
          '  For: "开发，检测"',
          '',
          '',
          'Hand work to a bot (it takes over): orca orchestration send --to bot:<name>',
          'Ask one: orca orchestration send --to bot:<name> --type question',
          'Titles only help humans scan the list.',
          'On a paired server, pass --on <server>.',
          'A bot on another computer: put its `--on <server>` before `--to`, as its "On:" line shows.',
        ].join('\n'),
        stderr: '',
      };
    }
    if (cmd === 'mcp list') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'rpc-mcp-uuid',
          ok: true,
          result: {
            servers: [
              { id: 'uuid-1', name: 'codegraph', transport: 'command' },
              { id: 'uuid-2', name: 'local-tools', transport: 'command' },
            ],
          },
        }),
        stderr: '',
      };
    }
    if (cmd === 'bot tools') {
      if (!args.includes('--bot')) {
        // 模拟守护进程在 tmpdir() 下不带 --bot 时返回非 0
        return { code: 1, stdout: '', stderr: 'not inside a bot workspace' };
      }
      assert.equal(args[args.indexOf('--bot') + 1], 'Gemini 4-Carbon');
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'rpc-bot-tools-uuid',
          ok: true,
          result: {
            agent: 'gemini',
            own: [
              { name: 'cua-driver', detail: '/Users/ken/.local/bin/cua-driver mcp', remote: false },
              { name: 'arkhe-os', detail: 'node --disable-warning=ExperimentalWarning /Users/ken/arkhe-os/apps/mcp/dist/index.js', remote: false },
            ],
            inherited: [
              { name: 'context7', detail: 'npx context7', remote: false },
            ],
          },
        }),
        stderr: '',
      };
    }
    if (cmd === 'orchestration worker-list') {
      return {
        code: 0,
        stdout: JSON.stringify({
          id: 'rpc-workers-uuid',
          ok: true,
          result: {
            workers: [
              { dispatchId: 'ctx_live_1', taskId: 'task_1', state: 'ready', liveness: 'live', terminalState: 'active' },
              { dispatchId: 'ctx_done_1', taskId: 'task_2', state: 'succeeded', liveness: 'exited', terminalState: 'released' },
              { dispatchId: 'ctx_done_2', taskId: 'task_3', state: 'succeeded', liveness: 'unverifiable' },
              { dispatchId: 'ctx_exited_1', taskId: 'task_4', state: 'ready', liveness: 'exited', terminalState: 'active' },
              { dispatchId: 'ctx_rel_1', taskId: 'task_5', state: 'working', liveness: 'live', terminalState: 'released' },
            ],
          },
        }),
        stderr: '',
      };
    }
    return { code: 1, stdout: '', stderr: 'unexpected' };
  };

  const client = new OrcadRuntimeClient({ execOrca, now: () => 20_000 });
  const status = await client.getStatus(sampleChannels);
  assert.equal(status.reachable, true);
  assert.equal(status.state, 'ready');
  assert.equal(status.runtimeId, '888075b6-5085-4ca5-8c5d-efc97af44d8a', '不得把外层 id: "local-status" 误当 runtimeId');
  assert.equal(status.appVersion, '1.4.301');
  assert.equal(status.agents.length, 4);
  assert.equal(status.agents.find((a) => a.id === 'gemini')?.default, true);

  // bots 解析：去引号、去 bot: 前缀、提 id address、过滤 you/paused、去 For 引号、跳过末尾 CLI 帮助行
  assert.equal(status.bots.length, 3);
  assert.deepEqual(status.bots[0], {
    id: 'bot:fb0e90b9-c4b1-4a83-bd4d-b03227aa42dc',
    name: 'Carbon 旗舰五梯队集群',
    agent: 'gemini',
    roleSummary: '我是你的 Carbon 旗舰全栈集群总控……',
    paused: true,
  });
  assert.deepEqual(status.bots[1], {
    id: 'bot:079a258f-5fc9-46f6-aa78-64bdf1341561',
    name: 'Gemini 4-Carbon',
    agent: 'gemini',
    roleSummary: '统筹，广度思考，分配',
  });
  assert.deepEqual(status.bots[2], {
    id: 'bot:8eb1c0d1-7f97-4b91-9cb6-f0bde17c64f6',
    name: 'Antigravity-Neon',
    agent: 'antigravity',
    roleSummary: '开发，检测',
  });

  // bot tools 自动补跑 --bot "Gemini 4-Carbon" 并同时合并 mcp list + own + inherited
  assert.equal(status.arkheMcpRegistered, true);
  assert.ok(status.mcpServers.includes('codegraph'));
  assert.ok(status.mcpServers.includes('arkhe-os'));
  assert.ok(status.mcpServers.includes('cua-driver'));
  assert.ok(status.mcpServers.includes('context7'));
  assert.ok(seenCmds.some((c) => c[0] === 'bot' && c[1] === 'tools' && c.includes('--bot')));

  // 仅统计真正活跃的 worker（排除 succeeded / exited / released）
  assert.equal(status.activeWorkersCount, 1);
});

test('OrcadChannel & syncSessionGate：真实 RPC 信封解包严防外层 id 误夺并精准读取 entries 中 assistant 文本', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-orcad-envelope-test-'));
  try {
    const seenSendSessions: string[] = [];
    const seenWaitReqs: string[] = [];
    const execOrca: ExecOrcaFn = async (args) => {
      if (args[0] === 'agent' && args[1] === 'launch') {
        return {
          code: 0,
          stdout: JSON.stringify({
            id: 'outer-rpc-launch-id',
            ok: true,
            result: { orcaSessionId: '65eb20e1-6268-4bf2-a4da-92ed0baee626' },
            _meta: { runtimeId: '888075b6-5085-4ca5-8c5d-efc97af44d8a' },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'agent' && args[1] === 'send') {
        seenSendSessions.push(args[2]);
        return {
          code: 0,
          stdout: JSON.stringify({
            id: 'outer-rpc-send-id',
            ok: true,
            result: { requestId: 'req-real-uuid-42' },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'agent' && args[1] === 'wait') {
        seenWaitReqs.push(args[2]);
        return {
          code: 0,
          stdout: JSON.stringify({
            id: 'outer-rpc-wait-id',
            ok: true,
            result: { state: 'completed' },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'agent' && args[1] === 'read') {
        return {
          code: 0,
          stdout: JSON.stringify({
            id: 'outer-rpc-read-id',
            ok: true,
            result: {
              entries: [
                { kind: 'message', role: 'user', text: 'question' },
                { kind: 'tool', name: 'execute', state: 'completed', text: 'tool-noise' },
                { kind: 'message', role: 'assistant', text: '真实信封回复内容' },
                { kind: 'tool', name: 'cleanup', state: 'completed', text: 'tail-tool-noise' },
              ],
            },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'orchestration' && args[1] === 'run-create') {
        return {
          code: 0,
          stdout: JSON.stringify({ id: 'outer-rpc-run-id', ok: true, result: { runId: 'run_real_99' } }),
          stderr: '',
        };
      }
      if (args[0] === 'orchestration' && args[1] === 'task-create') {
        return {
          code: 0,
          stdout: JSON.stringify({ id: 'outer-rpc-task-id', ok: true, result: { task: { id: 'task_real_88' } } }),
          stderr: '',
        };
      }
      if (args[0] === 'orchestration' && args[1] === 'gate-create') {
        return {
          code: 0,
          stdout: JSON.stringify({ id: 'outer-rpc-gate-id', ok: true, result: { id: 'gate_real_77' } }),
          stderr: '',
        };
      }
      return { code: 1, stdout: '', stderr: 'unexpected' };
    };

    const ch = new OrcadChannel({ workspaceDir: workDir, execOrca });
    const res = await ch.call(sampleReq(), 'gemini-4-neon', sig());
    assert.deepEqual(seenSendSessions, ['65eb20e1-6268-4bf2-a4da-92ed0baee626'], '必须解包并支持裸 UUID orcaSessionId，不得误用 outer-rpc-launch-id');
    assert.deepEqual(seenWaitReqs, ['req-real-uuid-42'], '必须解包 requestId，不得误用 outer-rpc-send-id');
    assert.equal(res.text, '真实信封回复内容');

    // 验证当 result 缺少 id 时严禁回退误夺外层信封 id
    const missingInnerClient = new OrcadRuntimeClient({
      execOrca: async () => ({
        code: 0,
        stdout: JSON.stringify({ id: 'outer-rpc-should-never-leak', ok: true, result: {} }),
        stderr: '',
      }),
      now: () => 1000,
    });
    const fallback = await missingInnerClient.syncSessionGate({
      sessionId: 'sess-no-leak',
      title: '防外层ID泄露测试',
      state: 'grilling',
    });
    assert.equal(fallback.mode, 'local_ledger');
    assert.notEqual(fallback.runId, 'outer-rpc-should-never-leak');

    // 验证 syncSessionGate 真实信封提取 runId / taskId / gateId
    const liveClient = new OrcadRuntimeClient({ execOrca, now: () => 2000 });
    const link = await liveClient.syncSessionGate({
      sessionId: 'sess-envelope-1',
      title: '信封同步验证',
      state: 'issued',
      question: '是否放行？',
    });
    assert.equal(link.mode, 'orcad_live');
    assert.equal(link.runId, 'run_real_99');
    assert.equal(link.taskId, 'task_real_88');
    assert.equal(link.gateId, 'gate_real_77');
    assert.equal(link.gateStatus, 'pending');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
