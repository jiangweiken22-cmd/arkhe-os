import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isGuestSeat,
  type BreakerState, type ChannelBinding, type ChannelHealth, type ChannelId, type EffortLevel, type Edition, type Locale,
  type RuntimeChannelInfo, type SeatCallRequest, type SeatCallResult, type SeatChannel, type SeatId, type SeatModelId, type Verdict,
} from '@arkhe/shared-contracts';
import { validateSeatModelBinding } from '@arkhe/core-engine';
import { ChannelError } from './errors.js';

export { ChannelError } from './errors.js';
export * from './orcad.js';
export * from './ollama.js';
export * from './radar.js';
import { resolveChannelIdForAnyModel } from './radar.js';

/** Case fixture schema for offline replay and regression testing. */
export interface CaseFixture {
  id: string; title: string; edition: Edition; locale: Locale;
  idea: string; grillAnswers: string[]; stopLossCny: number; owner: string;
  expect: { verdict: Verdict; rounds: 1 | 2; minRewrites?: number; minFailedGates?: number; suspended?: boolean };
  replies: Record<string, string>;
  failChannels?: Record<string, 'timeout' | 'exit'>;
}

const elapsed = (t0: number) => Math.round(performance.now() - t0);

export class ClaudeCliChannel implements SeatChannel {
  readonly id = 'claude-cli' as const;
  constructor(private opts: { bin?: string; totalTimeoutMs?: number } = {}) {}

  call(req: SeatCallRequest, model: string, signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult> {
    const { bin = 'claude', totalTimeoutMs = 120_000 } = this.opts;
    if (signal.aborted) return Promise.reject(new ChannelError('timeout', 'aborted'));
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      // 不经过 shell：参数原样传给 execve，prompt 只走 stdin。
      // 席位只做纯文本推理：禁用工具 / MCP / 用户设置，cwd 设为 tmpdir 不加载项目 CLAUDE.md，防止点子文本里的提示注入操作本机。
      const child = spawn(bin, [
        '-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--system-prompt', req.system,
        '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
      ], { cwd: tmpdir() });
      let settled = false, buf = '', stderr = '';
      let result: string | undefined, usage: SeatCallResult['usage'], resultError: string | undefined;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(first); clearTimeout(total);
        signal.removeEventListener('abort', onAbort);
        if (err) { child.kill('SIGKILL'); return reject(err); }
        resolve({ channel: this.id, model, text: result!, latencyMs: elapsed(t0), usage });
      };
      const onTimeout = () => finish(new ChannelError('timeout', `claude-cli timeout after ${elapsed(t0)}ms`));
      const onAbort = () => finish(new ChannelError('timeout', 'aborted'));
      const first = setTimeout(onTimeout, 30_000); // 首个输出 30s
      const total = setTimeout(onTimeout, totalTimeoutMs);
      signal.addEventListener('abort', onAbort, { once: true });

      const line = (raw: string) => {
        let ev: any;
        try { ev = JSON.parse(raw); } catch { return; } // ponytail: 非 JSON 行直接忽略
        if (ev.type === 'assistant') {
          for (const c of ev.message?.content ?? []) if (c.type === 'text' && c.text) onDelta?.(c.text);
        } else if (ev.type === 'result') {
          if (ev.is_error || typeof ev.result !== 'string') resultError = String(ev.result ?? ev.subtype ?? 'result error');
          else result = ev.result;
          if (ev.usage) usage = { inputTokens: ev.usage.input_tokens ?? 0, outputTokens: ev.usage.output_tokens ?? 0 };
        }
      };
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        clearTimeout(first);
        buf += chunk;
        for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) line(buf.slice(0, i));
      });
      child.stderr.setEncoding('utf8').on('data', (c: string) => { if (stderr.length < 500) stderr += c; });
      child.on('error', (e) => finish(new ChannelError('exit', e.message)));
      child.on('close', (code) => {
        if (buf) line(buf);
        if (code !== 0) return finish(new ChannelError('exit', `exit ${code}: ${stderr.slice(0, 500)}`));
        if (resultError !== undefined || result === undefined) return finish(new ChannelError('exit', (resultError ?? 'no result line').slice(0, 500)));
        finish();
      });
      child.stdin.on('error', () => {}); // 子进程提前退出时的 EPIPE 由 close 分支处理
      child.stdin.end(req.prompt);
    });
  }
}

function defaultDshKey(): string | undefined {
  if (process.env.ARKHE_OPENAI_API_KEY?.trim()) return process.env.ARKHE_OPENAI_API_KEY.trim();
  if (process.env.DSH_OPENAI_GATEWAY_API_KEY) return process.env.DSH_OPENAI_GATEWAY_API_KEY;
  try { return readFileSync(join(homedir(), '.dsh/openai-gateway/api-key'), 'utf8').trim() || undefined; } catch { return undefined; }
}

export class DshChannel implements SeatChannel {
  readonly id = 'dsh' as const;
  private key: string | undefined;
  private baseUrl: string;
  private timeoutMs: number;
  constructor(opts: { port?: number; baseUrl?: string; key?: string; timeoutMs?: number } = {}) {
    const port = opts.port ?? 8326;
    const rawBase = opts.baseUrl ?? process.env.ARKHE_OPENAI_BASE_URL?.trim() ?? `http://127.0.0.1:${port}/v1`;
    this.baseUrl = rawBase.replace(/\/+$/, '');
    this.key = opts.key ?? defaultDshKey();
    this.timeoutMs = opts.timeoutMs ?? 120_000;
  }

  async call(req: SeatCallRequest, model: string, signal: AbortSignal): Promise<SeatCallResult> {
    const t0 = performance.now();
    let data: any;
    const endpoint = this.baseUrl.endsWith('/chat/completions') ? this.baseUrl : `${this.baseUrl}/chat/completions`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]),
        headers: { 'content-type': 'application/json', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.prompt }],
          reasoning_effort: 'max', stream: false,
        }),
      });
      if (res.status >= 400) throw new ChannelError('exit', `HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`);
      data = await res.json();
    } catch (e: any) {
      if (e instanceof ChannelError) throw e;
      if (signal.aborted || e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new ChannelError('timeout', `dsh ${e?.name ?? 'timeout'}`);
      throw new ChannelError('exit', `dsh: ${e?.message ?? e}`);
    }
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new ChannelError('exit', 'dsh: missing choices[0].message.content');
    const u = data.usage;
    return {
      channel: this.id, model, text, latencyMs: elapsed(t0),
      usage: u ? { inputTokens: u.prompt_tokens ?? 0, outputTokens: u.completion_tokens ?? 0 } : undefined,
    };
  }
}

export class CassetteChannel implements SeatChannel {
  constructor(private fixture: CaseFixture, readonly id: ChannelId = 'claude-cli') {}

  async call(req: SeatCallRequest, model: string, _signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult> {
    const isChatMention = req.prompt.includes('【群聊点名发言】');
    if (isChatMention) {
      const chatKey = `mention:${req.seat}:${req.attempt}`;
      const chatFail = this.fixture.failChannels?.[chatKey];
      if (chatFail) throw new ChannelError(chatFail, `cassette ${chatKey}: ${chatFail}`);
      const chatText = this.fixture.replies[chatKey];
      if (chatText !== undefined) {
        onDelta?.(chatText);
        return { channel: this.id, model, text: chatText, latencyMs: 0 };
      }
      const synth = buildOfflineChatMentionReply(req.seat, req.prompt);
      onDelta?.(synth);
      return { channel: this.id, model, text: synth, latencyMs: 0 };
    }
    const isRebuttal = req.prompt.includes('【用户点名追问】');
    if (isRebuttal) {
      const rebKey = `rebuttal:${req.seat}:${req.attempt}`;
      const rebFail = this.fixture.failChannels?.[rebKey];
      if (rebFail) throw new ChannelError(rebFail, `cassette ${rebKey}: ${rebFail}`);
      const rebText = this.fixture.replies[rebKey];
      if (rebText !== undefined) {
        onDelta?.(rebText);
        return { channel: this.id, model, text: rebText, latencyMs: 0 };
      }
      const synth = buildOfflineRebuttalReply(req.seat, req.prompt);
      onDelta?.(synth);
      return { channel: this.id, model, text: synth, latencyMs: 0 };
    }
    const key = `${req.seat}:${req.round}:${req.attempt}`;
    const fail = this.fixture.failChannels?.[key];
    if (fail) throw new ChannelError(fail, `cassette ${key}: ${fail}`);
    const text = this.fixture.replies[key];
    if (text !== undefined) {
      onDelta?.(text);
      return { channel: this.id, model, text, latencyMs: 0 };
    }
    if (req.seat === 'guest:guide') {
      const gKey = `guide:${req.round}:${req.attempt}`;
      const gFail = this.fixture.failChannels?.[gKey];
      if (gFail) throw new ChannelError(gFail, `cassette ${gKey}: ${gFail}`);
      const gText = this.fixture.replies[gKey] ?? this.fixture.replies[`guide:${req.round}:0`];
      if (gText !== undefined) {
        // 分片模拟流式 delta，验证前端 guide.delta 实时渲染链路
        const chunkSize = Math.max(24, Math.ceil(gText.length / 4));
        for (let i = 0; i < gText.length; i += chunkSize) {
          onDelta?.(gText.slice(i, i + chunkSize));
        }
        return { channel: this.id, model, text: gText, latencyMs: 0 };
      }
      throw new ChannelError('exit', `cassette miss ${gKey}`);
    }
    if (req.seat === 'guest:audience') {
      const synth = buildOfflineAudienceBatchReply(req.prompt);
      onDelta?.(synth);
      return { channel: this.id, model, text: synth, latencyMs: 0 };
    }
    if (req.seat === 'guest:focus-group') {
      const synth = buildOfflineFocusGroupReply(req.prompt);
      onDelta?.(synth);
      return { channel: this.id, model, text: synth, latencyMs: 0 };
    }
    if (req.seat === 'guest:coach') {
      const cKey = `coach:${req.round}:${req.attempt}`;
      const cFail = this.fixture.failChannels?.[cKey];
      if (cFail) throw new ChannelError(cFail, `cassette ${cKey}: ${cFail}`);
      const cText = this.fixture.replies[cKey];
      if (cText !== undefined) {
        onDelta?.(cText);
        return { channel: this.id, model, text: cText, latencyMs: 0 };
      }
      throw new ChannelError('exit', `cassette miss ${cKey}`);
    }
    if (isGuestSeat(req.seat)) {
      const synth = buildOfflineGuestReply(req.seat, req.round, req.attempt);
      onDelta?.(synth);
      return { channel: this.id, model, text: synth, latencyMs: 0 };
    }
    throw new ChannelError('exit', `cassette miss ${key}`);
  }
}

/** 夹具/离线模式下针对目标人群批量模拟的确定性兜底回包（仅在 replies 未命中时触发，不影响既有录制）。 */
function buildOfflineAudienceBatchReply(prompt: string): string {
  const ids = [...prompt.matchAll(/- (p-\d+):/g)].map((m) => m[1]);
  const intents = ['certain', 'probable', 'maybe', 'unlikely', 'never'] as const;
  const reasons = [
    '价格落在工作日日常预算内且能直接省下通勤与排队时间，愿意首批试用',
    '先看同事或周边真实反馈，如果交付准点率稳定会按月续订',
    '目前用现有替代品勉强够用，除非首月体验价明显更划算才考虑切换',
    '对品质一致性和售后响应存疑，短期内不会轻易更换现有供应商',
    '不在当前高频刚需场景内，近期没有额外预算支出计划',
  ];
  const freeResponses = [
    '我每天通勤都刚需，这个价格在预算内，开售我第一个买，直接下单。',
    '离公司很近，性价比能接受，比现有替代品方便不少，大概率会办一个。',
    '想法还行，但我还没想好，要看环境口碑和下个月预算，先试一次看看。',
    '听起来不错，不过我现在用的也够了，先收藏一下以后再看，暂时不考虑。',
    '这个价格太离谱，完全没必要花这个钱，跟我日常场景没关系。',
  ];
  const blockers = ['品质与准点稳定性', '首次试用门槛与退款规则', '替代品切换习惯成本', '发票与报销流程复杂度', '非当前高频需求'];
  const switches = ['更换现有习惯需要磨合期', '团队成员需重新统一订购方式', '需要财务审批新增供应商', '已有储值卡未消耗完', '缺少口碑背书'];
  return JSON.stringify(
    ids.map((id, i) => {
      const num = Number(id.replace(/\D+/g, '')) || i + 1;
      const k = (num + i) % intents.length;
      const base = 240 + (num % 7) * 35;
      return {
        id,
        freeResponse: `${freeResponses[k]}（样本 ${id}）`,
        intent: intents[k],
        reason: `${reasons[k]}（受访样本 ${id} 独立评估权重 #${num * 7 + i}）`,
        trustBlocker: blockers[(num + i) % blockers.length],
        switchingCost: switches[(num + i) % switches.length],
        vw: {
          tooCheap: base - 100,
          bargain: base,
          expensive: base + 140,
          tooExpensive: base + 260,
        },
      };
    }),
  );
}

/** 夹具/离线模式下针对微型焦点小组二轮交锋的确定性回包。 */
function buildOfflineFocusGroupReply(prompt: string): string {
  const preMatch = /一轮折算购买意愿上界：([0-9.]+)/.exec(prompt);
  const preUpper = preMatch ? Number(preMatch[1]) : 0.3;
  const rows = [...prompt.matchAll(/- (p-\d+) \((skeptic|hesitant|buyer)\):/g)];
  const transcript = rows.slice(0, 6).map((m) => {
    const [, personaId, role] = m;
    const quote = role === 'skeptic'
      ? '现有替代品够用，品质与售后没保证前不会掏钱'
      : role === 'hesitant'
        ? '听完反方顾虑觉得有道理，先等首月口碑再决定'
        : '依然认可刚需价值，但希望先有首月无忧退款';
    return { personaId, role, quote };
  });
  const postUpper = Math.max(0, Math.round(preUpper * 0.85 * 10000) / 10000);
  return JSON.stringify({
    transcript: transcript.length ? transcript : [{ personaId: 'p-1', role: 'skeptic', quote: '替代品够用，先观望真实口碑' }],
    postUpper,
    topObjection: '品质与售后稳定性尚未验证',
  });
}

/** 夹具/离线模式下针对群聊点名发言的确定性回包：有数字新证据时可转 conditional/support，否则维持原立场。 */
function buildOfflineChatMentionReply(seat: SeatId, prompt: string): string {
  const stanceMatch = /原立场：(support|oppose|conditional)/.exec(prompt);
  const origStance = (stanceMatch?.[1] as 'support' | 'oppose' | 'conditional') ?? 'conditional';
  const vetoMatch = /原否决权：是（规则：([^）]+)）/.exec(prompt);
  const flipMatch = /原改判条件：([^\n]+)/.exec(prompt);
  const newEvMatch = /【新增事实证据】\n([\s\S]*?)(?:\n【|$)/.exec(prompt);
  const userMsgMatch = /【用户本条发言】\n([\s\S]*?)(?:\n【|$)/.exec(prompt);
  const newEv = newEvMatch?.[1]?.trim();
  const userMsg = userMsgMatch?.[1]?.trim() ?? '';
  const evidenceCandidate = newEv || userMsg;
  const flipCondition = flipMatch?.[1]?.trim() || '需补充可核验的真实回款、合同或实测数字才会改判';
  if (evidenceCandidate && evidenceCandidate.length >= 12 && /\d/.test(evidenceCandidate)) {
    return JSON.stringify({
      stance: origStance === 'oppose' ? 'conditional' : 'support',
      claim: `${seat} 收到群聊补充数据并核验：基于新数字证据，调整为${origStance === 'oppose' ? '有条件推进' : '支持推进'}。`,
      evidence: [`已核验群聊新证据：${evidenceCandidate.slice(0, 120)}`],
      flipCondition,
      confidence: 0.78,
    });
  }
  return JSON.stringify({
    stance: origStance,
    claim: `${seat} 群聊回应：当前发言未提供新的可核验数字或实证材料，维持原立场不变。`,
    evidence: ['本次群聊追问缺少新增可核验数字或合同/回单证据，原风险判断保持有效'],
    flipCondition,
    confidence: 0.8,
    ...(vetoMatch ? { veto: { ruleIds: vetoMatch[1].split(/[,、]/).map((s) => s.trim()).filter(Boolean), reason: '红线证据尚未解除，维持原一票否决' } } : {}),
  });
}

/** 夹具/离线模式下针对点名追问的确定性回包：有新增事实证据则引用证据回应，否则坚持原立场。 */
function buildOfflineRebuttalReply(seat: SeatId, prompt: string): string {
  const stanceMatch = /原立场：(support|oppose|conditional)/.exec(prompt);
  const origStance = (stanceMatch?.[1] as 'support' | 'oppose' | 'conditional') ?? 'conditional';
  const vetoMatch = /原否决权：是（规则：([^）]+)）/.exec(prompt);
  const flipMatch = /原改判条件：([^\n]+)/.exec(prompt);
  const newEvMatch = /【新增事实证据】\n([\s\S]*?)(?:\n【|$)/.exec(prompt);
  const newEv = newEvMatch?.[1]?.trim();
  const flipCondition = flipMatch?.[1]?.trim() || '需补充可核验的真实回款与合规证明才会改判';
  if (newEv && newEv.length >= 12 && /\d/.test(newEv)) {
    return JSON.stringify({
      stance: origStance === 'oppose' ? 'conditional' : 'support',
      claim: `${seat} 核验新增证据后更新判断：已纳入新事实数据，调整为有条件推进。`,
      evidence: [`已核验新增事实证据：${newEv.slice(0, 120)}`],
      flipCondition,
      confidence: 0.78,
    });
  }
  return JSON.stringify({
    stance: origStance,
    claim: `${seat} 追问回应：未见到可核验的新增事实或满足原改判条件的实证，维持原立场不变。`,
    evidence: ['追问未附带可核验的新数字或实证材料，原风险判断依然有效'],
    flipCondition,
    confidence: 0.82,
    ...(vetoMatch ? { veto: { ruleIds: vetoMatch[1].split(/[,、]/).map((s) => s.trim()).filter(Boolean), reason: '红线证据尚未解除，维持原一票否决' } } : {}),
  });
}

/** 夹具/离线模式下针对 M1.7 列席顾问的确定性兜底回包（仅在 replies 未命中时触发，且满足四字段与防回音门禁）。 */
function buildOfflineGuestReply(seat: SeatId, round: 1 | 2, attempt: 0 | 1 | 2): string {
  const slug = seat.replace(/^guest:/, '');
  return JSON.stringify({
    stance: 'conditional',
    claim: `列席视角（${slug}，第 ${round} 轮第 ${attempt + 1} 次）：先按小批量阶梯价做两周对照实验，再根据真实复购曲线决定是否放量。`,
    evidence: [
      `从 ${slug} 专业维度看，首批价格锚点与替代品价差决定了试用转化效率。`,
      '对照小测试能在投入触及止损线之前暴露隐性流失原因与履约瓶颈。',
    ],
    flipCondition: `若连续两周阶梯价对照组复购率高于 55% 且毛利不低于目标线，则从有条件转为明确支持（${slug}）。`,
    confidence: 0.76,
  });
}

/** 纯状态熔断器：时间全部由调用方传入。 */
export class Breaker {
  state: BreakerState = 'closed';
  failures = 0;
  lastError?: string;
  private probing = false;
  constructor(readonly id: ChannelId, public since = 0) {}

  private tick(nowMs: number) {
    if (this.state === 'open' && nowMs - this.since >= 60_000) {
      this.state = 'half_open'; this.since = nowMs; this.probing = false;
    }
  }
  /** 是否放行一次调用；half_open 只放行 1 次探测。 */
  allow(nowMs: number): boolean {
    this.tick(nowMs);
    if (this.state === 'closed') return true;
    if (this.state === 'half_open' && !this.probing) return (this.probing = true);
    return false;
  }
  success(nowMs: number) {
    if (this.state !== 'closed') { this.state = 'closed'; this.since = nowMs; }
    this.failures = 0; this.probing = false; this.lastError = undefined;
  }
  failure(nowMs: number, err: string) {
    this.failures++; this.lastError = err; this.probing = false;
    if (this.state === 'half_open' || (this.state === 'closed' && this.failures >= 3)) {
      this.state = 'open'; this.since = nowMs;
    }
  }
  /** 调用被调用方取消：不算成功也不算失败，归还探测名额。 */
  cancel() { this.probing = false; }
  health(nowMs?: number): ChannelHealth {
    if (nowMs !== undefined) this.tick(nowMs);
    return { id: this.id, state: this.state, failures: this.failures, since: this.since, lastError: this.lastError };
  }
}

/** FIFO 并发闸：释放时把名额直接交给队首。 */
function limiter(max: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active < max) active++;
    else await new Promise<void>((r) => queue.push(r));
    try { return await fn(); } finally { const next = queue.shift(); if (next) next(); else active--; }
  };
}

/** 席位的全部通道都不可用或都失败；server 据此把会话转 suspended。 */
export class AllChannelsDownError extends Error {
  constructor(readonly seat: string, readonly errors: string[]) {
    super(`all channels down for ${seat}: ${errors.join('; ')}`);
    this.name = 'AllChannelsDownError';
  }
}

/** 用户在席位面板自选的模型（白名单内）。 */
export interface SeatModelChoice { primaryModel: SeatModelId; fallbackModel: SeatModelId; effort: EffortLevel }

/** 白名单模型由哪个通道承载。gemini-4-neon 还没有通道，选了它会记 no channel 并跳到下一个。 */
export const MODEL_CHANNEL: Partial<Record<SeatModelId, ChannelId>> = {
  'claude-opus-5-5': 'claude-cli',
  'deepseek-account/deepseek-flash': 'dsh',
  'minimax-m4': 'minimax-api',
  'gemini-carbon-max': 'gemini-web',
};

export class Router {
  private breakers = new Map<ChannelId, Breaker>();
  private limits = new Map<ChannelId, ReturnType<typeof limiter>>();
  /** 目标人群批量扮演独立并发闸：每通道并发 4（保持席位通道 limiter(2) 不动）。 */
  private audienceLimits = new Map<ChannelId, ReturnType<typeof limiter>>();
  /** M3.2 纯本机断网绝密模式：开启后强制只允许本机离线通道（ollama / 离线回放），阻断一切公网通道。 */
  private offlineConfidentialMode = false;
  private offlineConfidentialModel: string | null = null;

  /** ChannelBinding.model 只对应 primary；fallback 通道的模型取 fallbackModels[id]。 */
  constructor(
    private channels: Map<ChannelId, SeatChannel>,
    private bindings: ChannelBinding[],
    private now: () => number = Date.now,
    private fallbackModels: Partial<Record<ChannelId, string>> = {
      'claude-cli': 'claude-opus-5-5',
      dsh: 'deepseek-account/deepseek-flash',
      orcad: 'gemini-4-neon',
      'gemini-web': 'gemini-carbon-max',
      'minimax-api': 'minimax-m4',
      ollama: 'ollama/qwen3:8b',
      'codex-cli': 'codex/default',
    },
    /** 用户自选模型；有选择的席位按「主模型 → 备用模型」走各自的通道，覆盖 bindings 里的通道和模型。 */
    private seatModels: Partial<Record<SeatId, SeatModelChoice>> = {},
  ) {
    for (const [seat, c] of Object.entries(seatModels)) {
      if (!c) continue;
      const errors = validateSeatModelBinding(c);
      if (errors.length) throw new Error(`invalid seat model for ${seat}: ${errors.join('; ')}`);
    }
    for (const id of channels.keys()) {
      this.breakers.set(id, new Breaker(id, now()));
      this.limits.set(id, limiter(2));
      this.audienceLimits.set(id, limiter(4));
    }
  }

  setOfflineConfidentialMode(enabled: boolean, model?: string | null) {
    this.offlineConfidentialMode = enabled;
    if (model !== undefined) {
      this.offlineConfidentialModel = model ? model.trim() : null;
    }
  }

  isOfflineConfidentialMode(): boolean {
    return this.offlineConfidentialMode;
  }

  getOfflineConfidentialModel(): string | null {
    return this.offlineConfidentialModel ?? this.fallbackModels.ollama ?? null;
  }

  availableChannelIds(): ChannelId[] {
    if (this.offlineConfidentialMode) {
      return [...this.channels.keys()].filter((id) => id === 'ollama' || this.channels.get(id) instanceof CassetteChannel);
    }
    return [...this.channels.keys()];
  }

  resolveChannelForModel(m: SeatModelId): ChannelId | undefined {
    if (this.offlineConfidentialMode) {
      if (this.channels.has('ollama')) return 'ollama';
      for (const [id, ch] of this.channels.entries()) {
        if (ch instanceof CassetteChannel) return id;
      }
      return undefined;
    }
    const direct = MODEL_CHANNEL[m];
    if (direct) return direct;
    return resolveChannelIdForAnyModel(m, new Set(this.channels.keys()));
  }

  /** 透明返回每个已注册通道的模型、熔断状态与是否为离线回放（Cassette）。 */
  channelRuntimeInfo(): RuntimeChannelInfo[] {
    const t = this.now();
    const out: RuntimeChannelInfo[] = [];
    for (const [id, ch] of this.channels.entries()) {
      const br = this.breakers.get(id);
      const binding = this.bindings.find((b) => b.primary === id);
      const model = binding?.model ?? this.fallbackModels[id] ?? id;
      out.push({
        id,
        model,
        state: br ? br.health(t).state : 'closed',
        isReplay: ch instanceof CassetteChannel,
      });
    }
    return out;
  }

  /**
   * 供目标人群批量扮演与开放引导分诊使用的直连通道调用：使用独立的 limiter(4)，不挤占席位通道 limiter(2)，
   * 并与 Router.call 共用通道熔断器纪律（allow / success / failure / cancel）。支持可选 onDelta 流式回调。
   */
  async rawCall(
    channelId: ChannelId,
    req: {
      sessionId?: string;
      seat?: SeatId;
      system: string;
      prompt: string;
      model?: string;
      timeoutMs?: number;
      round?: 1 | 2;
      attempt?: 0 | 1 | 2;
    },
    signal: AbortSignal,
    onDelta?: (t: string) => void,
  ): Promise<SeatCallResult> {
    const targetChannel: ChannelId = this.offlineConfidentialMode
      ? (this.channels.has('ollama')
        ? 'ollama'
        : ([...this.channels.entries()].find(([, c]) => c instanceof CassetteChannel)?.[0] ?? channelId))
      : channelId;
    if (this.offlineConfidentialMode && targetChannel !== 'ollama' && !(this.channels.get(targetChannel) instanceof CassetteChannel)) {
      throw new ChannelError('exit', 'offline confidential mode active: external channel blocked');
    }
    const ch = this.channels.get(targetChannel);
    const lim = this.audienceLimits.get(targetChannel);
    const br = this.breakers.get(targetChannel);
    if (!ch || !lim || !br) throw new ChannelError('exit', `rawCall: channel ${targetChannel} not registered`);
    if (!br.allow(this.now())) throw new ChannelError('exit', `rawCall: channel ${targetChannel} unavailable (breaker ${br.state})`);
    const model = this.offlineConfidentialMode
      ? (this.offlineConfidentialModel ?? this.fallbackModels.ollama ?? req.model ?? 'ollama/qwen3:8b')
      : (req.model ?? this.fallbackModels[targetChannel] ?? 'deepseek-account/deepseek-flash');
    const timeoutMs = req.timeoutMs ?? 60_000;
    const synthReq: SeatCallRequest = {
      sessionId: req.sessionId ?? 'audience',
      seat: req.seat ?? 'guest:audience',
      anonProposalId: 'ANON-PROP-AUDIENCE',
      system: req.system,
      prompt: req.prompt,
      round: req.round ?? 1,
      attempt: req.attempt ?? 0,
    };
    try {
      const result = await lim(() => ch.call(synthReq, model, AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), onDelta));
      br.success(this.now());
      return result;
    } catch (e: any) {
      if (signal.aborted) {
        br.cancel();
        throw e;
      }
      const msg = e?.message ?? String(e);
      br.failure(this.now(), msg);
      throw e;
    }
  }

  /** 每次都从 primary 开始试（breaker 放行即可），所以主通道恢复后自动切回。 */
  /** choice：本次会话的席位自选模型，优先于构造时的 seatModels；调用方负责先过白名单校验。 */
  async call(req: SeatCallRequest, signal: AbortSignal, onDelta?: (t: string) => void, choice: SeatModelChoice | undefined = this.seatModels[req.seat]): Promise<{ result: SeatCallResult; degradedFrom?: ChannelId | SeatModelId }> {
    const b = this.bindings.find((x) => x.role === req.seat)
      ?? (isGuestSeat(req.seat) ? (this.bindings.find((x) => x.role === 'ceo') ?? this.bindings[0]) : undefined);
    if (!b) throw new Error(`no channel binding for seat ${req.seat}`);
    const errors: string[] = [];
    const resolveModelChannel = (m: SeatModelId): ChannelId | undefined => this.resolveChannelForModel(m);
    const plan: { id?: ChannelId; model?: string }[] = this.offlineConfidentialMode
      ? [{
          id: this.channels.has('ollama')
            ? 'ollama'
            : [...this.channels.entries()].find(([, c]) => c instanceof CassetteChannel)?.[0],
          model: this.offlineConfidentialModel ?? this.fallbackModels.ollama ?? 'ollama/qwen3:8b',
        }]
      : choice
        ? [...new Set([choice.primaryModel, choice.fallbackModel])].map((m) => ({ id: resolveModelChannel(m), model: m }))
        : [b.primary, ...b.fallbacks].map((id) => ({ id, model: id === b.primary ? b.model : this.fallbackModels[id] }));
    // 主模型没有通道时（如 gemini-4-neon）没有主通道名，degradedFrom 写主模型名。
    const primary = plan[0].id, from = primary ?? (plan[0].model as SeatModelId);
    for (const { id, model } of plan) {
      if (!id) { errors.push(`${model}: no channel`); continue; }
      if (!model) { errors.push(`${id}: no model`); continue; } // 在 allow() 之前跳过，不占 half_open 探测名额
      const ch = this.channels.get(id), br = this.breakers.get(id);
      if (!ch || !br || !br.allow(this.now())) { errors.push(`${id}: unavailable`); continue; }
      try {
        // 超时计时从拿到并发名额开始，排队时间不算。
        const result = await this.limits.get(id)!(() => ch.call(req, model, AbortSignal.any([signal, AbortSignal.timeout(b.timeoutMs)]), onDelta));
        br.success(this.now());
        return id === primary ? { result } : { result, degradedFrom: from };
      } catch (e: any) {
        if (signal.aborted) { br.cancel(); throw e; } // 调用方取消，不算通道故障，也不降级
        const msg = e?.message ?? String(e);
        br.failure(this.now(), msg);
        errors.push(`${id}: ${msg}`);
      }
    }
    throw new AllChannelsDownError(req.seat, errors);
  }

  health(): ChannelHealth[] {
    const t = this.now();
    return [...this.breakers.values()].map((b) => b.health(t));
  }
}
