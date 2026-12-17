import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChannelBinding, ChannelId, OrcadRuntimeStatus, SeatCallRequest, SeatChannel } from '@arkhe/shared-contracts';
import { OllamaChannel, Router, scanLocalAgentEcosystem } from './index.js';

const req = (over: Partial<SeatCallRequest> = {}): SeatCallRequest => ({
  sessionId: 's-radar',
  seat: 'ceo',
  anonProposalId: 'ANON-PROP-RADAR',
  system: 'SYS',
  prompt: 'PROMPT',
  round: 1,
  attempt: 0,
  ...over,
});

class StubChannel implements SeatChannel {
  calls = 0;
  lastModel = '';
  constructor(readonly id: ChannelId) {}
  async call(_req: SeatCallRequest, model: string) {
    this.calls++;
    this.lastModel = model;
    return { channel: this.id, model, text: `ok:${this.id}:${model}`, latencyMs: 1 };
  }
}

test('M3.2 本机全生态智能体雷达：扫描 Orca Bots / Claude 自定义 / Codex / DSH 8326 / 豆包与 MiniMax / Ollama 11434 并按专长配席', async () => {
  const fakeClaudeDir = mkdtempSync(join(tmpdir(), 'arkhe-claude-agents-'));
  writeFileSync(
    join(fakeClaudeDir, 'finance-auditor.md'),
    '---\ndescription: 财务与现金流算账专家\n---\n专门算账和查税\n',
    'utf8',
  );

  const fakeOrcad: OrcadRuntimeStatus = {
    reachable: true,
    state: 'ready',
    runtimeId: 'rt-1',
    appVersion: '1.4.301',
    agents: [{ id: 'claude', name: 'Claude' }],
    bots: [
      { id: 'bot-carbon', name: 'Gemini 4-Carbon', agent: 'gemini', roleSummary: '战略统筹与总控调度' },
      { id: 'bot-paused', name: 'Paused Helper', agent: 'codex', roleSummary: '暂停中', paused: true },
    ],
    mcpServers: ['arkhe-os'],
    arkheMcpRegistered: true,
    activeWorkersCount: 0,
    channels: [],
    checkedAt: 1000,
  };

  const mockFetch = (async (input: any) => {
    const url = String(input);
    if (url.includes(':8326/v1/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'deepseek-account/deepseek-flash' }, { id: 'deepseek-r1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes(':11434/api/tags')) {
      return new Response(JSON.stringify({ models: [{ name: 'qwen3:8b' }, { name: 'deepseek-r1:14b' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const report = await scanLocalAgentEcosystem({
    orcadStatus: fakeOrcad,
    claudeAgentsDir: fakeClaudeDir,
    fetchImpl: mockFetch,
    probeBinary: async (bin) => bin === 'claude' || bin === 'codex' || bin === 'mmx',
    pathExists: (p) => p === fakeClaudeDir || p.includes('Doubao.app') || p.includes('MiniMax Code.app'),
    now: () => 123456,
  });

  assert.equal(report.countsBySource.orca_bot, 1, '暂停中的 Bot 不应计入');
  assert.ok(report.countsBySource.claude_agent >= 2, '应包含 claude CLI 与自定义 md 代理');
  assert.equal(report.countsBySource.codex_cli, 1);
  assert.equal(report.countsBySource.dsh_gateway, 2);
  assert.equal(report.countsBySource.doubao_minimax, 2);
  assert.equal(report.countsBySource.ollama_local, 2);
  assert.equal(report.ollamaReachable, true);
  assert.deepEqual(report.ollamaModels, ['qwen3:8b', 'deepseek-r1:14b']);
  assert.ok(report.agents.some((a) => a.modelId === 'ollama/qwen3:8b' && a.isOfflineLocal));
  assert.ok(report.recommendedSeatBindings.cost_analyst.primaryModel.length > 0);
  assert.ok(report.recommendedSeatBindings.audience.primaryModel.length > 0);
});

test('M3.2 OllamaChannel + 一键纯本机断网绝密模式：阻断一切云端通道并强制走本机 Ollama', async () => {
  let calledUrl = '';
  let calledBody: any = null;
  const ollama = new OllamaChannel({
    port: 11434,
    fetchImpl: (async (url: any, init: any) => {
      calledUrl = String(url);
      calledBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({ message: { content: '纯本机离线推理结果' }, prompt_eval_count: 12, eval_count: 24 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch,
  });

  const cloud = new StubChannel('claude-cli');
  const dsh = new StubChannel('dsh');
  const binding: ChannelBinding = { role: 'ceo', primary: 'claude-cli', fallbacks: ['dsh'], model: 'claude-opus-5-5', timeoutMs: 5000 };

  const router = new Router(
    new Map<ChannelId, SeatChannel>([
      ['claude-cli', cloud],
      ['dsh', dsh],
      ['ollama', ollama],
    ]),
    [binding],
  );

  // 普通模式下可以自由路由到本机解锁的新模型（如 ollama/qwen3:8b）
  const directOllama = await router.call(
    req(),
    new AbortController().signal,
    undefined,
    { primaryModel: 'ollama/qwen3:8b', fallbackModel: 'claude-opus-5-5', effort: 'max' },
  );
  assert.equal(directOllama.result.channel, 'ollama');
  assert.equal(calledUrl, 'http://127.0.0.1:11434/api/chat');
  assert.equal(calledBody.model, 'qwen3:8b');
  assert.equal(cloud.calls, 0);

  // 开启「一键纯本机断网绝密模式」：即使会话选的是云端模型，也绝对不碰 claude-cli / dsh
  router.setOfflineConfidentialMode(true, 'ollama/deepseek-r1:14b');
  assert.deepEqual(router.availableChannelIds(), ['ollama']);

  const confidentialRes = await router.call(
    req(),
    new AbortController().signal,
    undefined,
    { primaryModel: 'claude-opus-5-5', fallbackModel: 'deepseek-account/deepseek-flash', effort: 'max' },
  );
  assert.equal(confidentialRes.result.channel, 'ollama');
  assert.equal(calledBody.model, 'deepseek-r1:14b');
  assert.equal(cloud.calls, 0, '绝密模式下严禁触发任何云端通道');
  assert.equal(dsh.calls, 0, '绝密模式下严禁触发任何外部网关通道');

  // rawCall 在绝密模式下同样强制走本机 Ollama
  const rawConfidential = await router.rawCall('dsh', { system: 'S', prompt: 'P' }, new AbortController().signal);
  assert.equal(rawConfidential.channel, 'ollama');
  assert.equal(dsh.calls, 0);
});
