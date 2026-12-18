import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ChannelId, SeatCallRequest, SeatChannel } from '@arkhe/shared-contracts';
import { CassetteChannel, Router, type CaseFixture } from '@arkhe/seat-runtime';
import { createApp, DEFAULT_BINDINGS } from '@arkhe/server/dist/server.js';
import { Store } from '@arkhe/server/dist/store.js';
import { formatVerdictMarkdown } from './format.js';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const mcpEntry = fileURLToPath(new URL('./index.js', import.meta.url));
const goldenGo: CaseFixture = JSON.parse(readFileSync(join(repoRoot, 'fixtures/golden/golden-01-go.json'), 'utf8'));
const m19Equity: CaseFixture = JSON.parse(readFileSync(join(repoRoot, 'fixtures/m19/m19-equity-open.json'), 'utf8'));

function getText(res: Awaited<ReturnType<Client['callTool']>>): string {
  const content = res.content as Array<{ type: string; text?: string }>;
  return content.map((c) => c.text ?? '').join('\n');
}

async function bootHarness(channel: SeatChannel) {
  const token = randomBytes(16).toString('hex');
  const store = new Store(':memory:');
  const channels = new Map<ChannelId, SeatChannel>([['claude-cli', channel]]);
  const app = createApp({ store, router: new Router(channels, DEFAULT_BINDINGS), token });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const port = (app.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tmpDir = mkdtempSync(join(tmpdir(), 'arkhe-mcp-test-'));
  mkdirSync(join(tmpDir, '.arkhe'), { recursive: true });
  const tokenFile = join(tmpDir, '.arkhe/token');
  writeFileSync(tokenFile, token, { mode: 0o600 });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--disable-warning=ExperimentalWarning', mcpEntry],
    env: {
      ...process.env,
      ARKHE_URL: baseUrl,
      ARKHE_TOKEN_FILE: tokenFile,
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'arkhe-mcp-test-client', version: '0.1.0' });
  await client.connect(transport);

  return {
    baseUrl,
    token,
    store,
    client,
    close: async () => {
      await client.close();
      await new Promise<void>((r) => app.close(() => r()));
      rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('MCP stdio：工具说明防宿主代答 + start_decision → 5 次 answer → 确认 → 轮询 get_result 到 Markdown 裁决卡', async () => {
  const tape = new CassetteChannel(goldenGo);
  let releaseCto!: () => void;
  let ctoStarted!: () => void;
  const ctoGate = new Promise<void>((r) => { releaseCto = r; });
  const ctoHit = new Promise<void>((r) => { ctoStarted = r; });
  const gated: SeatChannel = {
    id: 'claude-cli',
    call: async (req: SeatCallRequest, model, signal, onDelta) => {
      if (req.seat === 'cto') {
        ctoStarted();
        await ctoGate;
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  const h = await bootHarness(gated);
  try {
    // 1) 工具列表与防宿主代答说明
    const { tools } = await h.client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));
    assert.ok(byName.has('start_decision'));
    assert.ok(byName.has('answer'));
    assert.ok(byName.has('get_result'));
    for (const name of ['start_decision', 'answer']) {
      const desc = byName.get(name)!.description ?? '';
      assert.match(desc, /用户原话/);
      assert.match(desc, /不得代答/);
      assert.match(desc, /止损线/);
      assert.match(desc, /责任人/);
    }

    // 2) start_decision（显式 business_pitch）立即返回会话 id 与第 1/5 问，且会话 source 记为 mcp
    const startedText = getText(
      await h.client.callTool({ name: 'start_decision', arguments: { idea: goldenGo.idea, mode: 'business_pitch' } }),
    );
    const idMatch = /会话已创建：([\w-]+)/.exec(startedText);
    assert.ok(idMatch, `未返回会话 id：${startedText}`);
    const id = idMatch[1];
    assert.match(startedText, /第 1\/5 问/);

    const listRes = await fetch(`${h.baseUrl}/api/sessions`, { headers: { 'x-arkhe-token': h.token } });
    const list = (await listRes.json()) as Array<{ id: string; source: string }>;
    assert.equal(list.find((s) => s.id === id)?.source, 'mcp');

    const snapRes = await fetch(`${h.baseUrl}/api/sessions/${id}`, { headers: { 'x-arkhe-token': h.token } });
    const snap = (await snapRes.json()) as { source: string };
    assert.equal(snap.source, 'mcp');

    // 3) 5 次 answer 提交原话回答
    for (let i = 0; i < 5; i++) {
      const reply = getText(await h.client.callTool({ name: 'answer', arguments: { id, text: goldenGo.grillAnswers[i] } }));
      if (i < 4) {
        assert.match(reply, new RegExp(`第 ${i + 2}/5 问`));
      } else {
        assert.match(reply, /待确认止损线/);
      }
    }

    // 4) 明确确认止损线与责任人 → 自动开跑并立即返回
    const stopLossReply = getText(
      await h.client.callTool({ name: 'answer', arguments: { id, text: String(goldenGo.stopLossCny) } }),
    );
    assert.match(stopLossReply, /止损线已锁定/);
    assert.match(stopLossReply, /待确认责任人/);

    const runReply = getText(await h.client.callTool({ name: 'answer', arguments: { id, text: goldenGo.owner } }));
    assert.match(runReply, /已启动 9 位成员推演/);

    // 5) 推演中途（cto 被 gate 卡住）：get_result 立即返回进度文本
    await ctoHit;
    const progressText = getText(await h.client.callTool({ name: 'get_result', arguments: { id } }));
    assert.match(progressText, /推演中：/);
    const countMatch = /(\d+)\/(\d+) 位/.exec(progressText);
    assert.ok(countMatch, `期望进度含 N/M 位，实际：${progressText}`);
    assert.ok(Number(countMatch[1]) <= Number(countMatch[2]), '已完成席位数不得大于总席位数');
    assert.ok(Number(countMatch[2]) >= 9);
    assert.match(progressText, new RegExp(`${h.baseUrl}/#s=${id}`));
    assert.ok(!progressText.includes('# 源策裁决卡'));

    // 6) 放行 cto 并轮询 get_result 直到拿到 Markdown 裁决卡
    releaseCto();
    let finalMd = '';
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      finalMd = getText(await h.client.callTool({ name: 'get_result', arguments: { id } }));
      if (finalMd.includes('# 源策裁决卡')) break;
      await new Promise((r) => setTimeout(r, 30));
    }

    assert.match(finalMd, /# 源策裁决卡 · 可以做/);
    assert.match(finalMd, /本卡由对话助手整理/);
    assert.match(finalMd, /## 核心理由/);
    assert.match(finalMd, /## 关键数字/);
    assert.match(finalMd, /综合分：/);
    assert.match(finalMd, /止损线：¥/);
    assert.match(finalMd, /## 不同意见/);
    assert.match(finalMd, /## 什么情况下结论会变/);
    assert.match(finalMd, /## 决策分歧地图/);
    assert.match(finalMd, /```mermaid/);
    assert.match(finalMd, /flowchart TD/);
    assert.match(finalMd, new RegExp(`负责人：${goldenGo.owner}`));
    assert.match(finalMd, new RegExp(`完整过程与审计记录：${h.baseUrl}/#s=${id}`));
  } finally {
    releaseCto();
    await h.close();
  }
});

test('MCP stdio：第 5 问抽到金额后支持用户回复“确认”，以及无效责任人拦截重试', async () => {
  const h = await bootHarness(new CassetteChannel(goldenGo));
  try {
    const started = getText(
      await h.client.callTool({ name: 'start_decision', arguments: { idea: goldenGo.idea, mode: 'business_pitch' } }),
    );
    const id = /会话已创建：([\w-]+)/.exec(started)![1];

    for (let i = 0; i < 4; i++) {
      await h.client.callTool({ name: 'answer', arguments: { id, text: goldenGo.grillAnswers[i] } });
    }
    const q5 = getText(
      await h.client.callTool({
        name: 'answer',
        arguments: { id, text: '试点预算 2 万元用于改造，若三个月内月卡少于 15 张就停。' },
      }),
    );
    assert.match(q5, /¥20,000/);

    // 用户显式回复“确认”接受候选止损线
    const confirmStop = getText(await h.client.callTool({ name: 'answer', arguments: { id, text: '确认' } }));
    assert.match(confirmStop, /止损线已锁定为 ¥20,000/);

    // 无效责任人被拦截提示重填
    const badOwner = getText(await h.client.callTool({ name: 'answer', arguments: { id, text: '老板兼管' } }));
    assert.match(badOwner, /责任人未通过校验/);

    // 换有效责任人后自动开跑
    const okOwner = getText(await h.client.callTool({ name: 'answer', arguments: { id, text: goldenGo.owner } }));
    assert.match(okOwner, /已启动 9 位成员推演/);
  } finally {
    await h.close();
  }
});

test('MCP stdio：默认 open_inquiry 开放提问动态引导 → 连续 2 次无关触发自动开跑 → 轮询 get_result 拿到含决策地图的 Markdown 裁决卡', async () => {
  const h = await bootHarness(new CassetteChannel(m19Equity));
  try {
    // 1) 不传 mode 调用 start_decision：默认进入 open_inquiry，返回 preliminaryTake、blindSpots 与单题追问（无 第 1/5 问）
    const startedText = getText(
      await h.client.callTool({ name: 'start_decision', arguments: { idea: m19Equity.idea } }),
    );
    const idMatch = /会话已创建：([\w-]+)/.exec(startedText);
    assert.ok(idMatch, `未返回会话 id：${startedText}`);
    const id = idMatch[1];

    assert.ok(!startedText.includes('第 1/5 问'), `默认 open_inquiry 不应输出第 1/5 问：${startedText}`);
    assert.match(startedText, /复述：/);
    assert.match(startedText, /初步看法：.*把分钱方式收拢成/);
    assert.match(startedText, /关键盲点：/);
    assert.match(startedText, /利润分成/);
    assert.match(startedText, /股份与分红权分开/);
    assert.match(startedText, /还差要素/);
    assert.match(startedText, /当前追问：.*全职投入这个项目/);
    assert.match(startedText, /快捷选项：.*全部全职/);
    assert.match(startedText, new RegExp(`网页页面：${h.baseUrl}/#s=${id}`));

    const snapRes = await fetch(`${h.baseUrl}/api/sessions/${id}`, { headers: { 'x-arkhe-token': h.token } });
    const snap = (await snapRes.json()) as { mode: string; source: string };
    assert.equal(snap.mode, 'open_inquiry');
    assert.equal(snap.source, 'mcp');

    // 2) 第 1 次回复“你的问题和我的问题无关”：返回诊断、还差要素轻提示与下一条单题追问，不提前开跑
    const skip1 = getText(
      await h.client.callTool({ name: 'answer', arguments: { id, text: '你的问题和我的问题无关' } }),
    );
    assert.match(skip1, /明白，这个问题不适用/);
    assert.match(skip1, /还差要素/);
    assert.match(skip1, /当前追问：/);
    assert.match(skip1, /快捷选项：/);
    assert.ok(!skip1.includes('回答太短'));
    assert.ok(!skip1.includes('已启动'));

    // 3) 第 2 次回复“你的问题和我的问题无关”：触发自动开跑并返回动态席位推演提示 + get_result 轮询指引
    const skip2 = getText(
      await h.client.callTool({ name: 'answer', arguments: { id, text: '你的问题和我的问题无关' } }),
    );
    assert.match(skip2, /已启动 .*动态席位推演/);
    assert.match(skip2, /get_result\(id\)/);
    assert.match(skip2, new RegExp(`网页页面：${h.baseUrl}/#s=${id}`));
    assert.ok(!skip2.includes('回答太短'));

    // 4) 轮询 get_result 拿到含决策分歧地图的 Markdown 裁决卡
    let finalMd = '';
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      finalMd = getText(await h.client.callTool({ name: 'get_result', arguments: { id } }));
      if (finalMd.includes('# 源策裁决卡')) break;
      await new Promise((r) => setTimeout(r, 30));
    }

    assert.match(finalMd, /# 源策裁决卡/);
    assert.match(finalMd, /本卡由对话助手整理/);
    assert.match(finalMd, /## 核心理由/);
    assert.match(finalMd, /## 决策分歧地图/);
    assert.match(finalMd, /```mermaid/);
    assert.match(finalMd, /flowchart TD/);
    assert.match(finalMd, new RegExp(`完整过程与审计记录：${h.baseUrl}/#s=${id}`));
  } finally {
    await h.close();
  }
});

test('formatVerdictMarkdown：存在 order.audience 时展示人群模拟小节（含意愿区间、价格区间与黄牌）', () => {
  const md = formatVerdictMarkdown(
    {
      id: 's-aud',
      edition: 'executive',
      locale: 'zh-CN',
      idea: '写字楼咖啡月卡',
      questions: [],
      answers: [],
      stopLossCny: 20000,
      owner: '林舟',
      state: 'issued',
      source: 'mcp',
      grill: { clarity: 1, nextQuestion: null, blockers: [], blockerCodes: [] },
    },
    {
      sessionId: 's-aud',
      verdict: 'pilot',
      quant: null,
      stopLossCny: 20000,
      owner: '林舟',
      reviewDates: { t30: '2027-01-13', t90: '2027-03-14' },
      dissents: [],
      predictions: [],
      snapshotHash: 'abcdef1234567890',
      audience: {
        mode: 'simulate',
        simulated: true,
        label: '模拟，非实证',
        sampleSize: 60,
        inMarketCount: 45,
        intentDist: { certain: 12, probable: 18, maybe: 10, unlikely: 5, never: 15, total: 60 },
        willingness: { lower: 0.11, upper: 0.22, k: 0.5, calibrationN: 0, calibratedLabel: '经验初值（未校准）' },
        priceRange: { pmc: 15, pme: 32, opp: 22, currency: 'CNY' },
        topAlternatives: ['门店咖啡'],
        topTrustBlockers: ['口味'],
        warnings: [{ code: 'reason_echo', message: '受访者理由雷同度偏高' }],
        resampled: true,
        deepDives: [],
        sources: [],
      },
    },
    {
      sessionId: 's-aud',
      path: ['grilling', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [],
      flipThresholds: [],
      dissents: [],
      conclusion: [{ sentence: '可以先小规模试。', utteranceIds: ['ceo@1'] }],
      channels: [],
    },
    'http://127.0.0.1:8787',
  );
  assert.match(md, /## 人群模拟（模拟，非实证）/);
  assert.match(md, /购买意愿区间：11%–22%/);
  assert.match(md, /可接受价格区间：15–32 CNY（最优价 22 CNY）/);
  assert.match(md, /黄牌提示：受访者理由雷同度偏高/);
});

test('MCP stdio M2.1：start_decision 展示经管框架/案例/补数提示 + ground_decision 与 get_rsi_status 工具端到端闭环', async () => {
  const h = await bootHarness(new CassetteChannel(m19Equity));
  try {
    // 1) 工具列表应包含 ground_decision 与 get_rsi_status
    const { tools } = await h.client.listTools();
    const names = new Set(tools.map((t) => t.name));
    assert.ok(names.has('ground_decision'), '应暴露 ground_decision MCP 工具');
    assert.ok(names.has('get_rsi_status'), '应暴露 get_rsi_status MCP 工具');

    // 2) start_decision 输出应展示参考经管框架、正反商业案例与外部补数提示
    const startedText = getText(
      await h.client.callTool({ name: 'start_decision', arguments: { idea: m19Equity.idea } }),
    );
    const id = /会话已创建：([\w-]+)/.exec(startedText)![1];
    assert.match(startedText, /参考经管框架：/);
    assert.match(startedText, /正反商业案例：/);
    assert.match(startedText, /ground_decision\(id\)/);

    // 3) 调用 ground_decision（allowNetwork: false 离线确定性验证）返回结构化证据摘要
    const groundedText = getText(
      await h.client.callTool({
        name: 'ground_decision',
        arguments: { id, allowNetwork: false },
      }),
    );
    assert.match(groundedText, /# 源策外部补数与经管证据摘要/);
    assert.match(groundedText, /经管权威语料/);
    assert.match(groundedText, /已识别信息缺口/);
    assert.match(groundedText, new RegExp(`网页页面：${h.baseUrl}/#s=${id}`));

    // 4) 调用 get_rsi_status（先只读查询，再 iterate: true 触发自迭代校验）
    const statusBefore = getText(
      await h.client.callTool({ name: 'get_rsi_status', arguments: {} }),
    );
    assert.match(statusBefore, /# 源策 RSI 防过拟合自迭代状态/);
    assert.match(statusBefore, /硬不变量门禁（反滑跪 \/ 防死锁）：全部通过/);
    assert.match(statusBefore, /已晋升补丁数：0 条/);

    const statusAfter = getText(
      await h.client.callTool({ name: 'get_rsi_status', arguments: { iterate: true } }),
    );
    assert.match(statusAfter, /## 本轮迭代摘要/);
    assert.match(statusAfter, /## 已晋升补丁/);
    assert.match(statusAfter, /评估会话：1 条/);
  } finally {
    await h.close();
  }
});

test('MCP stdio M2.2：orcad_status 与 ask_advisor 工具端到端闭环', async () => {
  const h = await bootHarness(new CassetteChannel(m19Equity));
  try {
    // 1) 工具列表应暴露 orcad_status 与 ask_advisor
    const { tools } = await h.client.listTools();
    const names = new Set(tools.map((t) => t.name));
    assert.ok(names.has('orcad_status'), '应暴露 orcad_status MCP 工具');
    assert.ok(names.has('ask_advisor'), '应暴露 ask_advisor MCP 工具');

    // 2) 调用 orcad_status 查看运行时与通道健康度（Cassette 回放态毫秒级返回）
    const orcadText = getText(await h.client.callTool({ name: 'orcad_status', arguments: {} }));
    assert.match(orcadText, /# 源策 orcad 运行时与多模型通道状态/);
    assert.match(orcadText, /离线回放态/);
    assert.match(orcadText, /claude-cli/);

    // 3) 创建会话并调用 ask_advisor 直接 @点名 财税与法务专家发言
    const startedText = getText(
      await h.client.callTool({ name: 'start_decision', arguments: { idea: m19Equity.idea } }),
    );
    const id = /会话已创建：([\w-]+)/.exec(startedText)![1];

    const advisorText = getText(
      await h.client.callTool({
        name: 'ask_advisor',
        arguments: {
          id,
          message: '@财税 @法务 四年成熟期与回购条款有哪些必须提前写死的红线？',
        },
      }),
    );
    assert.match(advisorText, /# 源策专家群聊实时回复/);
    assert.match(advisorText, /管钱和税的人（`cpa`）/);
    assert.match(advisorText, /看合同的人（`legal_ip`）/);
    assert.match(advisorText, /核心判断/);
    assert.match(advisorText, /改判条件/);
    assert.match(advisorText, new RegExp(`网页页面：${h.baseUrl}/#s=${id}`));
  } finally {
    await h.close();
  }
});
