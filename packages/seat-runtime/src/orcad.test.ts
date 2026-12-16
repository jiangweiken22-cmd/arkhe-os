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
