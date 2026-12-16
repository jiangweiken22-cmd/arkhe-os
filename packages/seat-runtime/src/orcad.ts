import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  ChannelId,
  OrcadAgentSummary,
  OrcadBotSummary,
  OrcadRuntimeStatus,
  OrcadSessionLink,
  RuntimeChannelInfo,
  SeatCallRequest,
  SeatCallResult,
  SeatChannel,
  SeatModelId,
  SessionState,
} from '@arkhe/shared-contracts';
import { ChannelError } from './errors.js';

export interface OrcaExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type ExecOrcaFn = (args: string[], signal?: AbortSignal) => Promise<OrcaExecResult>;

export interface OrcadModelTarget {
  agent: string;
  providerModel: string;
  effort: string;
}

/** 覆盖 SEAT_MODEL_WHITELIST 全部 5 个白名单模型的 orcad 原生 Agent 路由映射表。 */
export const ORCAD_MODEL_TARGETS: Record<SeatModelId, OrcadModelTarget> = {
  'gemini-4-neon': { agent: 'antigravity', providerModel: 'gemini-4-neon', effort: 'xhigh' },
  'gemini-carbon-max': { agent: 'gemini', providerModel: 'gemini-4-carbon', effort: 'max' },
  'minimax-m4': { agent: 'minimax-code', providerModel: 'minimax/MiniMax-M4', effort: 'max' },
  'claude-opus-5-5': { agent: 'claude', providerModel: 'claude-opus-5-5', effort: 'max' },
  'deepseek-account/deepseek-flash': { agent: 'dsh', providerModel: '["deepseek-account","deepseek-flash"]', effort: 'high' },
};

const elapsed = (t0: number) => Math.round(performance.now() - t0);

function resolveOrcaBin(override?: string): string {
  const b = override?.trim() || process.env.ORCA_CLI_COMMAND?.trim();
  return b || 'orca';
}

function shortHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

/** 官方公开 `orca` CLI 无 shell 执行器（cwd 固定为 tmpdir，支持单命令超时与外部 AbortSignal）。 */
export function createDefaultExecOrca(opts: { bin?: string; defaultTimeoutMs?: number } = {}): ExecOrcaFn {
  const defaultTimeoutMs = opts.defaultTimeoutMs ?? 8_000;
  return (args: string[], signal?: AbortSignal): Promise<OrcaExecResult> => {
    const bin = resolveOrcaBin(opts.bin);
    if (signal?.aborted) {
      return Promise.reject(new ChannelError('timeout', 'orca cli aborted'));
    }
    return new Promise<OrcaExecResult>((resolve, reject) => {
      const child = spawn(bin, args, { cwd: tmpdir() });
      let settled = false;
      let stdout = '';
      let stderr = '';

      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };

      const finishOk = (res: OrcaExecResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(res);
      };

      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        try { child.kill('SIGKILL'); } catch {}
        reject(err);
      };

      const onAbort = () => finishErr(new ChannelError('timeout', `orca ${args[0] ?? ''} aborted`));
      const timer = setTimeout(
        () => finishErr(new ChannelError('timeout', `orca ${args[0] ?? ''} timeout after ${defaultTimeoutMs}ms`)),
        defaultTimeoutMs,
      );
      signal?.addEventListener('abort', onAbort, { once: true });

      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (stdout.length < 512_000) stdout += chunk;
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        if (stderr.length < 64_000) stderr += chunk;
      });
      child.on('error', (err) => {
        finishOk({ code: 127, stdout, stderr: stderr || err.message });
      });
      child.on('close', (code) => {
        finishOk({ code: code ?? 1, stdout, stderr });
      });
    });
  };
}

function tryParseJson(raw: string): any {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    // 兼容前置提示行后跟随 JSON 的 CLI 输出
    const objStart = trimmed.indexOf('{');
    const arrStart = trimmed.indexOf('[');
    const start = objStart >= 0 && arrStart >= 0 ? Math.min(objStart, arrStart) : Math.max(objStart, arrStart);
    if (start > 0) {
      try { return JSON.parse(trimmed.slice(start)); } catch {}
    }
    return undefined;
  }
}

/** 统一解包 Orca CLI `--json` 的 `{ id, ok, result }` RPC 信封，同时兼容扁平 JSON。 */
export function unwrapOrcaJson(raw: string): any {
  const parsed = tryParseJson(raw);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.ok === 'boolean') {
    if (!parsed.ok) return undefined;
    if ('result' in parsed) return parsed.result;
  }
  return parsed;
}

function stripOuterQuotes(value: string): string {
  const s = value.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function parseInstalledAgents(raw: string): OrcadAgentSummary[] {
  const data = unwrapOrcaJson(raw);
  const list: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.agents)
      ? data.agents
      : Array.isArray(data?.installed)
        ? data.installed
        : Array.isArray(data?.items)
          ? data.items
          : [];
  const out: OrcadAgentSummary[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      const id = item.trim();
      if (!seen.has(id)) {
        seen.add(id);
        out.push({ id, name: id });
      }
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, any>;
    const id = String(o.id ?? o.agent ?? o.slug ?? o.name ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(o.name ?? o.displayName ?? o.label ?? id).trim() || id;
    const isDefault = Boolean(o.default ?? o.isDefault);
    out.push({ id, name, ...(isDefault ? { default: true } : {}) });
  }
  return out;
}

function isBotListHelpLine(s: string): boolean {
  return (
    /^(?:no bots|bots:|available bots)/i.test(s)
    || /^(?:a bot on another computer|titles only help|ask one|ask a bot|hand work to a bot|status never wakes|on a paired server)/i.test(s)
    || /\borca\s+(?:orchestration|bot)\s+/i.test(s)
  );
}

export function parseOrcaBotList(raw: string): OrcadBotSummary[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const rawJson = tryParseJson(trimmed);
  if (rawJson !== undefined) {
    const json = unwrapOrcaJson(trimmed);
    if (!json) return [];
    const arr: unknown[] = Array.isArray(json)
      ? json
      : Array.isArray(json?.bots)
        ? json.bots
        : Array.isArray(json?.items)
          ? json.items
          : [];
    const out: OrcadBotSummary[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, any>;
      const rawName = String(o.name ?? o.displayName ?? o.id ?? '').trim();
      const name = stripOuterQuotes(stripOuterQuotes(rawName).replace(/^bot\s*:/i, '').trim());
      const id = String(o.id ?? o.address ?? name).trim();
      if (!id && !name) continue;
      const agent = String(o.agent ?? o.runtime ?? o.provider ?? 'unknown').trim() || 'unknown';
      const roleSummary = stripOuterQuotes(String(o.roleSummary ?? o.for ?? o.description ?? o.purpose ?? '').trim());
      const paused = Boolean(o.paused || o.status === 'paused');
      out.push({ id: id || name, name: name || id, agent, roleSummary, ...(paused ? { paused: true } : {}) });
    }
    return out;
  }

  // 解析 `orca bot list --environment local` 文本块：支持名称、agent、paused、id address 与 `For:` 职责简介
  const lines = trimmed.split(/\r?\n/);
  const bots: OrcadBotSummary[] = [];
  let cur: OrcadBotSummary | null = null;

  const flush = () => {
    if (cur && cur.name) bots.push(cur);
    cur = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const s = line.trim();
    if (!s) {
      flush();
      continue;
    }

    // 缩进续行或明确的元数据键行
    const isIndented = /^\s{2,}|\t/.test(line);
    const forMatch = /^for\s*[:：]\s*(.+)$/i.exec(s);
    if (forMatch && cur) {
      const cleanedFor = stripOuterQuotes(forMatch[1]);
      cur.roleSummary = cur.roleSummary ? `${cur.roleSummary} ${cleanedFor}` : cleanedFor;
      continue;
    }
    const agentMeta = /^agent\s*[:：]\s*([a-z0-9._/-]+)/i.exec(s);
    if (agentMeta && cur) {
      cur.agent = agentMeta[1].trim();
      continue;
    }
    const addrMeta = /^(?:id\s+address|id|address|handle)\s*[:：]\s*(\S+)/i.exec(s);
    if (addrMeta && cur) {
      cur.id = addrMeta[1].trim();
      continue;
    }
    const statusMeta = /^(?:status|state)\s*[:：]\s*(.+)$/i.exec(s);
    if (statusMeta && cur) {
      if (/paused/i.test(statusMeta[1])) cur.paused = true;
      continue;
    }
    if (isIndented && cur) {
      // 其他缩进描述行（如 Linked: / Chats:），忽略非关键字段
      continue;
    }

    // 过滤表头与末尾 CLI 帮助提示行，严禁解析成假 Bot
    if (isBotListHelpLine(s)) {
      flush();
      continue;
    }

    // 新 bot 首行，如: `"bot:Gemini 4-Carbon" (gemini, you)  id address: bot:...` 或 `• Architect (claude, paused)`
    flush();
    const cleaned = s.replace(/^[-*•]\s+/, '');
    const paused = /\bpaused\b|已暂停/i.test(cleaned);

    let name = cleaned;
    let agent = 'unknown';
    let id = '';
    let roleSummary = '';

    const inlineIdAddr = /\bid\s+address\s*[:：]\s*(\S+)/i.exec(name);
    if (inlineIdAddr) {
      id = inlineIdAddr[1].trim();
      name = `${name.slice(0, inlineIdAddr.index)} ${name.slice(inlineIdAddr.index + inlineIdAddr[0].length)}`.trim();
    }

    const inlineFor = /\bfor\s*[:：]\s*(.+)$/i.exec(name);
    if (inlineFor) {
      roleSummary = stripOuterQuotes(inlineFor[1]);
      name = name.slice(0, inlineFor.index).replace(/[\s|—-]+$/, '').trim();
    }

    const parenMatch = /\(([^)]+)\)/.exec(name);
    if (parenMatch) {
      const inner = parenMatch[1];
      const idInParen = /\bid\s*[:=]\s*([^\s,;]+)/i.exec(inner);
      if (idInParen && !id) id = idInParen[1].trim();
      const agentInParen = /\bagent\s*[:=]\s*([^\s,;]+)/i.exec(inner);
      if (agentInParen) {
        agent = agentInParen[1].trim();
      } else {
        const parts = inner
          .split(/[,;/|]/)
          .map((p) => p.trim())
          .filter((p) => p && !/^(?:paused|you)$/i.test(p) && !/^id\s*[:=]/i.test(p));
        if (parts[0]) agent = parts[0];
      }
      name = name.replace(parenMatch[0], '').trim();
    }

    const bracketMatch = /\[([^\]]+)\]/.exec(name);
    if (bracketMatch) {
      const inner = bracketMatch[1].trim();
      if (!/^(?:paused|you)$/i.test(inner) && agent === 'unknown') agent = inner;
      name = name.replace(bracketMatch[0], '').trim();
    }

    // 清理残余分隔符、状态标记、外层引号及 `bot:` 前缀
    name = name.replace(/\s*(?:[—–|]+|\bpaused\b)\s*$/i, '').trim();
    name = stripOuterQuotes(name);
    name = name.replace(/^bot\s*:/i, '').trim();
    name = stripOuterQuotes(name);
    if (!name) continue;
    if (!id) {
      id = name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-').replace(/^-|-$/g, '') || name;
    }
    cur = { id, name, agent, roleSummary, ...(paused ? { paused: true } : {}) };
  }
  flush();
  return bots;
}

function parseMcpServerNames(mcpListStdout: string, ...botToolsStdouts: string[]): { servers: string[]; arkheRegistered: boolean } {
  const names = new Set<string>();
  let detailMatchedArkhe = false;
  const add = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) names.add(v.trim());
  };

  const collectCollection = (arr: unknown) => {
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === 'string') {
          add(item);
        } else if (item && typeof item === 'object') {
          const o = item as Record<string, any>;
          const label = o.name ?? o.id ?? o.server;
          add(label);
          const detail = typeof o.detail === 'string' ? o.detail : '';
          if (detail && /(?:arkhe-(?:os|mcp)|apps\/mcp)/i.test(detail)) {
            detailMatchedArkhe = true;
            if (!label) add('arkhe-os');
          }
        }
      }
    } else if (arr && typeof arr === 'object') {
      for (const key of Object.keys(arr)) add(key);
    }
  };

  const inspectJson = (raw: string): boolean => {
    const rawParsed = tryParseJson(raw);
    if (rawParsed === undefined) return false;
    const data = unwrapOrcaJson(raw);
    if (!data) return true;
    if (Array.isArray(data)) {
      collectCollection(data);
      return true;
    }
    if (typeof data === 'object') {
      for (const key of ['servers', 'mcpServers', 'tools', 'items', 'own', 'inherited'] as const) {
        if (key in data && data[key] != null) {
          collectCollection(data[key]);
        }
      }
    }
    return true;
  };

  inspectJson(mcpListStdout);
  for (const botToolsStdout of botToolsStdouts) {
    if (!botToolsStdout) continue;
    const wasJson = inspectJson(botToolsStdout);
    if (!wasJson) {
      // 兼容 `orca bot tools` 纯文本输出
      for (const line of botToolsStdout.split(/\r?\n/)) {
        const m = /^\s*[-*•]?\s*([a-z0-9][a-z0-9._-]{1,60})(?:\s+[\(\[—:|]|\s*$)/i.exec(line);
        if (m && !/^(?:mcp|tools|own|inherited|server|servers|none|no)$/i.test(m[1])) {
          add(m[1]);
        }
      }
    }
  }

  const servers = [...names];
  const allBotToolsText = botToolsStdouts.join('\n');
  const arkheRegistered =
    detailMatchedArkhe
    || servers.some((s) => /arkhe-(?:os|mcp)/i.test(s))
    || /\barkhe-(?:os|mcp)\b/i.test(mcpListStdout)
    || /\barkhe-(?:os|mcp)\b/i.test(allBotToolsText);

  return { servers, arkheRegistered };
}

function parseActiveWorkersCount(raw: string): number {
  const data = unwrapOrcaJson(raw);
  if (!data) return 0;
  if (typeof data.activeCount === 'number' && Number.isFinite(data.activeCount)) {
    return Math.max(0, Math.floor(data.activeCount));
  }
  const list: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.workers)
      ? data.workers
      : Array.isArray(data?.items)
        ? data.items
        : [];
  const terminalStates = new Set(['stopped', 'done', 'settled', 'killed', 'abandoned', 'failed', 'completed', 'succeeded']);
  let count = 0;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, any>;
    const liveness = String(o.liveness ?? '').toLowerCase();
    const terminalState = String(o.terminalState ?? '').toLowerCase();
    if (liveness === 'exited' || terminalState === 'released') continue;
    const st = String(o.state ?? o.status ?? '').toLowerCase();
    if (!st || !terminalStates.has(st)) count++;
  }
  return count;
}

function extractIdFromJson(raw: string, keys: readonly string[], regexFallback?: RegExp): string | null {
  const data = unwrapOrcaJson(raw);
  if (data && typeof data === 'object') {
    for (const k of keys) {
      const parts = k.split('.');
      let cur: any = data;
      for (const p of parts) cur = cur?.[p];
      if (typeof cur === 'string' && cur.trim()) return cur.trim();
    }
  }
  if (regexFallback) {
    const rawJson = tryParseJson(raw);
    if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson) && rawJson.ok === false) {
      return null;
    }
    const m = regexFallback.exec(raw);
    if (m?.[0]) return m[0];
  }
  return null;
}

export interface OrcadRuntimeClientOptions {
  execOrca?: ExecOrcaFn;
  bin?: string;
  cacheTtlMs?: number;
  commandTimeoutMs?: number;
  autoStartServe?: boolean;
  pollIntervalMs?: number;
  pollAttempts?: number;
  now?: () => number;
}

export interface SyncSessionGateInput {
  sessionId: string;
  title: string;
  state: SessionState;
  question?: string;
  options?: string[];
  existing?: OrcadSessionLink | null;
  isReplay?: boolean;
}

export interface ResolveSessionGateInput {
  existing: OrcadSessionLink;
  resolution: string;
  isReplay?: boolean;
}

export class OrcadRuntimeClient {
  private readonly exec: ExecOrcaFn;
  private readonly binOverride?: string;
  private readonly cacheTtlMs: number;
  private readonly autoStartServe: boolean;
  private readonly pollIntervalMs: number;
  private readonly pollAttempts: number;
  private readonly now: () => number;
  private cachedStatus: OrcadRuntimeStatus | null = null;

  constructor(opts: OrcadRuntimeClientOptions = {}) {
    this.binOverride = opts.bin;
    this.exec = opts.execOrca ?? createDefaultExecOrca({ bin: opts.bin, defaultTimeoutMs: opts.commandTimeoutMs ?? 8_000 });
    this.cacheTtlMs = opts.cacheTtlMs ?? 15_000;
    this.autoStartServe = opts.autoStartServe ?? false;
    this.pollIntervalMs = opts.pollIntervalMs ?? 300;
    this.pollAttempts = opts.pollAttempts ?? 10;
    this.now = opts.now ?? Date.now;
  }

  private async safeExec(args: string[]): Promise<OrcaExecResult> {
    try {
      return await this.exec(args);
    } catch (e: any) {
      return { code: e instanceof ChannelError && e.kind === 'timeout' ? 124 : 1, stdout: '', stderr: String(e?.message ?? e) };
    }
  }

  async getStatus(
    channels: RuntimeChannelInfo[],
    opts: { isReplay?: boolean; forceRefresh?: boolean } = {},
  ): Promise<OrcadRuntimeStatus> {
    if (opts.isReplay) {
      return {
        reachable: false,
        state: 'replay',
        runtimeId: null,
        appVersion: null,
        agents: [],
        bots: [],
        mcpServers: [],
        arkheMcpRegistered: false,
        activeWorkersCount: 0,
        channels: [...channels],
        checkedAt: this.now(),
      };
    }

    const t = this.now();
    if (!opts.forceRefresh && this.cachedStatus && t - this.cachedStatus.checkedAt < this.cacheTtlMs) {
      return { ...this.cachedStatus, channels: [...channels] };
    }

    const [statusRes, agentsRes, botsRes, mcpRes, botToolsRes, workersRes] = await Promise.all([
      this.safeExec(['status', '--environment', 'local', '--json']),
      this.safeExec(['agent', 'installed', '--environment', 'local', '--json']),
      this.safeExec(['bot', 'list', '--environment', 'local']),
      this.safeExec(['mcp', 'list', '--environment', 'local', '--json']),
      this.safeExec(['bot', 'tools', '--environment', 'local', '--json']),
      this.safeExec(['orchestration', 'worker-list', '--environment', 'local', '--json']),
    ]);

    const statusPayload = statusRes.code === 0 ? unwrapOrcaJson(statusRes.stdout) : undefined;
    const rawRuntimeId = statusPayload && typeof statusPayload === 'object'
      ? (
        statusPayload.runtime?.runtimeId
        ?? statusPayload.runtimeId
        ?? statusPayload.runtime?.id
        ?? statusPayload.daemon?.id
        ?? (statusPayload.id !== 'local-status' ? statusPayload.id : null)
        ?? null
      )
      : null;
    const runtimeId = typeof rawRuntimeId === 'string' && rawRuntimeId.trim() && rawRuntimeId.trim() !== 'local-status'
      ? rawRuntimeId.trim()
      : null;
    const rawAppVersion = statusPayload && typeof statusPayload === 'object'
      ? (
        statusPayload.runtime?.appVersion
        ?? statusPayload.appVersion
        ?? statusPayload.app?.version
        ?? statusPayload.runtime?.version
        ?? statusPayload.version
        ?? null
      )
      : null;
    const appVersion = typeof rawAppVersion === 'string' && rawAppVersion.trim()
      ? rawAppVersion.trim()
      : null;

    let reachable = false;
    if (statusRes.code === 0) {
      if (statusPayload && typeof statusPayload === 'object') {
        if (typeof statusPayload.reachable === 'boolean') reachable = statusPayload.reachable;
        else if (typeof statusPayload.runtime?.reachable === 'boolean') reachable = statusPayload.runtime.reachable;
        else if (typeof statusPayload.ready === 'boolean') reachable = statusPayload.ready;
        else if (typeof statusPayload.ok === 'boolean') reachable = statusPayload.ok;
        else if (
          statusPayload.state === 'ready'
          || statusPayload.status === 'ready'
          || statusPayload.runtime?.state === 'ready'
          || statusPayload.runtime?.status === 'ready'
        ) reachable = true;
        else reachable = Boolean(runtimeId || appVersion || Object.keys(statusPayload).length > 0);
      } else if (statusRes.stdout.trim()) {
        const rawStatusJson = tryParseJson(statusRes.stdout);
        if (!(rawStatusJson && typeof rawStatusJson === 'object' && rawStatusJson.ok === false)) {
          reachable = true;
        }
      }
    }

    const agents = agentsRes.code === 0 ? parseInstalledAgents(agentsRes.stdout) : [];
    const bots = botsRes.code === 0 ? parseOrcaBotList(botsRes.stdout) : [];
    const mcpStdout = mcpRes.code === 0 ? mcpRes.stdout : '';
    const botToolsStdouts: string[] = [];
    if (botToolsRes.code === 0 && botToolsRes.stdout) {
      botToolsStdouts.push(botToolsRes.stdout);
    }
    let parsedMcp = parseMcpServerNames(mcpStdout, ...botToolsStdouts);

    if (botToolsRes.code !== 0 || !parsedMcp.arkheRegistered) {
      const envBot = process.env.ARKHE_ORCA_BOT?.trim();
      const targetBotName = envBot
        || bots.find((b) => !b.paused && /gemini 4-carbon/i.test(b.name))?.name
        || bots.find((b) => /gemini 4-carbon/i.test(b.name))?.name
        || bots.find((b) => !b.paused)?.name;
      if (targetBotName) {
        const botToolsFallbackRes = await this.safeExec([
          'bot', 'tools', '--bot', targetBotName, '--environment', 'local', '--json',
        ]);
        if (botToolsFallbackRes.code === 0 && botToolsFallbackRes.stdout) {
          botToolsStdouts.push(botToolsFallbackRes.stdout);
          parsedMcp = parseMcpServerNames(mcpStdout, ...botToolsStdouts);
        }
      }
    }

    const { servers: mcpServers, arkheRegistered: arkheMcpRegistered } = parsedMcp;
    const activeWorkersCount = workersRes.code === 0 ? parseActiveWorkersCount(workersRes.stdout) : 0;

    const result: OrcadRuntimeStatus = {
      reachable,
      state: reachable ? 'ready' : 'offline',
      runtimeId,
      appVersion,
      agents,
      bots,
      mcpServers,
      arkheMcpRegistered,
      activeWorkersCount,
      channels: [...channels],
      checkedAt: this.now(),
    };
    this.cachedStatus = result;
    return result;
  }

  async ensureServeRunning(): Promise<boolean> {
    const initial = await this.getStatus([], { forceRefresh: true });
    if (initial.reachable) return true;

    const allowStart = this.autoStartServe || process.env.ARKHE_ORCAD_AUTOSTART === '1';
    if (!allowStart) return false;

    const bin = resolveOrcaBin(this.binOverride);
    try {
      const child = spawn(bin, ['serve', '--no-pairing', '--refuse-public', '--bind', '127.0.0.1'], {
        cwd: tmpdir(),
        detached: true,
        stdio: 'ignore',
      });
      child.on('error', () => {});
      child.unref();
    } catch {
      return false;
    }

    for (let i = 0; i < this.pollAttempts; i++) {
      await new Promise((r) => setTimeout(r, this.pollIntervalMs));
      const probe = await this.getStatus([], { forceRefresh: true });
      if (probe.reachable) return true;
    }
    return false;
  }

  async syncSessionGate(input: SyncSessionGateInput): Promise<OrcadSessionLink> {
    const hash = shortHash(input.sessionId);
    const summary = `[ArkheOS ${input.sessionId.slice(0, 8)}] ${input.title.slice(0, 120)} (state=${input.state})`;
    const buildLocalFallback = (): OrcadSessionLink => {
      const gateId = input.question
        ? (input.existing?.gateId ?? `orca-local-gate-${shortHash(`${input.sessionId}:${input.question}`)}`)
        : (input.existing?.gateId ?? null);
      return {
        sessionId: input.sessionId,
        mode: 'local_ledger',
        synced: false,
        runId: input.existing?.runId || `orca-local-run-${hash}`,
        taskId: input.existing?.taskId || `orca-local-task-${hash}`,
        gateId,
        gateStatus: input.question ? 'pending' : (input.existing?.gateStatus ?? 'none'),
        ...(input.existing?.resolution ? { resolution: input.existing.resolution } : {}),
        summary,
        updatedAt: this.now(),
      };
    };

    if (input.isReplay) return buildLocalFallback();

    let runId = input.existing?.mode === 'orcad_live' && input.existing.runId ? input.existing.runId : '';
    if (!runId) {
      const runRes = await this.safeExec([
        'orchestration', 'run-create', '--environment', 'local',
        '--objective', input.title.slice(0, 200), '--json',
      ]);
      if (runRes.code !== 0) return buildLocalFallback();
      const extracted = extractIdFromJson(runRes.stdout, ['runId', 'run.id', 'id', 'data.id'], /run_[\w-]+/);
      if (!extracted) return buildLocalFallback();
      runId = extracted;
    }

    let taskId = input.existing?.mode === 'orcad_live' && input.existing.taskId ? input.existing.taskId : '';
    if (!taskId) {
      const taskRes = await this.safeExec([
        'orchestration', 'task-create', '--environment', 'local',
        '--run', runId, '--task-title', input.title.slice(0, 120), '--spec', summary, '--json',
      ]);
      if (taskRes.code !== 0) return buildLocalFallback();
      const extracted = extractIdFromJson(taskRes.stdout, ['taskId', 'task.id', 'id', 'data.id'], /task_[\w-]+/);
      if (!extracted) return buildLocalFallback();
      taskId = extracted;
    }

    let gateId: string | null = input.existing?.mode === 'orcad_live' ? input.existing.gateId : null;
    let gateStatus: OrcadSessionLink['gateStatus'] = input.existing?.gateStatus ?? 'none';

    if (input.question) {
      const gateArgs = [
        'orchestration', 'gate-create', '--environment', 'local',
        '--task', taskId, '--question', input.question.slice(0, 400),
      ];
      if (input.options?.length) {
        gateArgs.push('--options', JSON.stringify(input.options));
      }
      gateArgs.push('--json');
      const gateRes = await this.safeExec(gateArgs);
      if (gateRes.code !== 0) return buildLocalFallback();
      const extracted = extractIdFromJson(gateRes.stdout, ['gateId', 'gate.id', 'id', 'data.id'], /gate_[\w-]+/);
      if (!extracted) return buildLocalFallback();
      gateId = extracted;
      gateStatus = 'pending';
    }

    return {
      sessionId: input.sessionId,
      mode: 'orcad_live',
      synced: true,
      runId,
      taskId,
      gateId,
      gateStatus,
      summary,
      updatedAt: this.now(),
    };
  }

  async resolveSessionGate(input: ResolveSessionGateInput): Promise<OrcadSessionLink> {
    if (!input.isReplay && input.existing.mode === 'orcad_live' && input.existing.gateId) {
      const res = await this.safeExec([
        'orchestration', 'gate-resolve', '--environment', 'local',
        '--id', input.existing.gateId, '--resolution', input.resolution.slice(0, 1000), '--json',
      ]);
      if (res.code === 0) {
        const rawJson = tryParseJson(res.stdout);
        if (!(rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson) && rawJson.ok === false)) {
          return {
            ...input.existing,
            synced: true,
            gateStatus: 'resolved',
            resolution: input.resolution,
            updatedAt: this.now(),
          };
        }
      }
    }

    return {
      ...input.existing,
      mode: 'local_ledger',
      synced: false,
      gateStatus: 'resolved',
      resolution: input.resolution,
      updatedAt: this.now(),
    };
  }
}

function extractAssistantText(raw: string): string | null {
  const data = unwrapOrcaJson(raw);
  if (!data) return null;

  const extractContent = (entry: any): string | null => {
    if (!entry) return null;
    if (typeof entry === 'string' && entry.trim()) return entry.trim();
    if (typeof entry.text === 'string' && entry.text.trim()) return entry.text.trim();
    if (typeof entry.content === 'string' && entry.content.trim()) return entry.content.trim();
    if (Array.isArray(entry.content)) {
      const joined = entry.content
        .map((c: any) => (typeof c === 'string' ? c : typeof c?.text === 'string' ? c.text : ''))
        .filter(Boolean)
        .join('');
      if (joined.trim()) return joined.trim();
    }
    if (entry.message) return extractContent(entry.message);
    if (typeof entry.body === 'string' && entry.body.trim()) return entry.body.trim();
    return null;
  };

  if (typeof data.reply === 'string' && data.reply.trim()) return data.reply.trim();
  if (typeof data.text === 'string' && data.text.trim()) return data.text.trim();

  const entries: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(data.entries)
      ? data.entries
      : Array.isArray(data.messages)
        ? data.messages
        : Array.isArray(data.items)
          ? data.items
          : Array.isArray(data.history)
            ? data.history
            : [];

  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i] as Record<string, any>;
    if (!e || typeof e !== 'object') continue;
    const role = String(e.role ?? e.sender ?? e.message?.role ?? e.kind ?? e.type ?? '').toLowerCase();
    if (role === 'assistant' || role === 'agent' || role === 'model') {
      const txt = extractContent(e);
      if (txt) return txt;
    }
  }

  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i] as Record<string, any>;
    if (!e || typeof e !== 'object') continue;
    const kind = String(e.kind ?? e.type ?? '').toLowerCase();
    if (kind === 'tool' || kind === 'tool_call' || kind === 'tool_result') continue;
    const role = String(e.role ?? e.sender ?? e.message?.role ?? kind).toLowerCase();
    if (role === 'user' || role === 'human' || role === 'system' || role === 'tool') continue;
    const txt = extractContent(e);
    if (txt) return txt;
  }

  return null;
}

export interface OrcadChannelOptions {
  id?: ChannelId;
  defaultAgent?: string;
  defaultModel?: string;
  defaultEffort?: string;
  workspaceDir?: string;
  totalTimeoutMs?: number;
  execOrca?: ExecOrcaFn;
  bin?: string;
}

/** 通过官方 `orca agent launch/send/wait/read` CLI 驱动本机 `orcad` 多模型会话池（隔离空工作目录，零工具纯文本推理）。 */
export class OrcadChannel implements SeatChannel {
  readonly id: ChannelId;
  private readonly defaultAgent: string;
  private readonly defaultModel: string;
  private readonly defaultEffort: string;
  private readonly workspaceDir: string;
  private readonly totalTimeoutMs: number;
  private readonly exec: ExecOrcaFn;
  private readonly sessionPool = new Map<string, Promise<string>>();

  constructor(opts: OrcadChannelOptions = {}) {
    this.id = opts.id ?? 'orcad';
    this.defaultAgent = opts.defaultAgent ?? 'antigravity';
    this.defaultModel = opts.defaultModel ?? 'gemini-4-neon';
    this.defaultEffort = opts.defaultEffort ?? 'xhigh';
    this.workspaceDir = opts.workspaceDir ?? join(tmpdir(), 'arkhe-orcad-seat-pool');
    this.totalTimeoutMs = opts.totalTimeoutMs ?? 120_000;
    this.exec = opts.execOrca ?? createDefaultExecOrca({ bin: opts.bin, defaultTimeoutMs: this.totalTimeoutMs });
  }

  private resolveTarget(model: string): OrcadModelTarget {
    if (model in ORCAD_MODEL_TARGETS) {
      return ORCAD_MODEL_TARGETS[model as SeatModelId];
    }
    return {
      agent: this.defaultAgent,
      providerModel: model || this.defaultModel,
      effort: this.defaultEffort,
    };
  }

  private async runCli(args: string[], signal: AbortSignal): Promise<OrcaExecResult> {
    if (signal.aborted) throw new ChannelError('timeout', `orcad ${args[0] ?? ''} aborted`);
    try {
      return await this.exec(args, signal);
    } catch (e: any) {
      if (e instanceof ChannelError) throw e;
      if (signal.aborted || e?.name === 'AbortError' || e?.name === 'TimeoutError') {
        throw new ChannelError('timeout', `orcad ${args[0] ?? ''} timeout: ${e?.message ?? e}`);
      }
      throw new ChannelError('exit', `orcad ${args[0] ?? ''}: ${e?.message ?? e}`);
    }
  }

  private getOrLaunchSession(target: OrcadModelTarget, signal: AbortSignal): Promise<string> {
    const poolKey = `${target.agent}::${target.providerModel}`;
    const existing = this.sessionPool.get(poolKey);
    if (existing) return existing;

    mkdirSync(this.workspaceDir, { recursive: true, mode: 0o700 });
    const launchPromise = (async () => {
      const launchRes = await this.runCli([
        'agent', 'launch',
        '--environment', 'local',
        '--surface', 'chat',
        '--worktree', `path:${this.workspaceDir}`,
        '--agent', target.agent,
        '--model', target.providerModel,
        '--effort', target.effort,
        '--json',
      ], signal);
      if (launchRes.code !== 0) {
        throw new ChannelError('exit', `orcad launch exit ${launchRes.code}: ${launchRes.stderr.slice(0, 400)}`);
      }
      const sessionId = extractIdFromJson(
        launchRes.stdout,
        ['orcaSessionId', 'sessionId', 'session.orcaSessionId', 'session.id', 'outcome.orcaSessionId', 'receipt.orcaSessionId', 'id'],
        /orca_session_id:[\w-]+/,
      );
      if (!sessionId) {
        throw new ChannelError('exit', `orcad launch missing orcaSessionId: ${launchRes.stdout.slice(0, 200)}`);
      }
      return sessionId;
    })();

    this.sessionPool.set(poolKey, launchPromise);
    launchPromise.catch(() => {
      if (this.sessionPool.get(poolKey) === launchPromise) {
        this.sessionPool.delete(poolKey);
      }
    });
    return launchPromise;
  }

  async call(
    req: SeatCallRequest,
    model: string,
    signal: AbortSignal,
    onDelta?: (t: string) => void,
  ): Promise<SeatCallResult> {
    if (signal.aborted) throw new ChannelError('timeout', 'aborted');
    const t0 = performance.now();
    const deadline = t0 + this.totalTimeoutMs;
    const combinedSignal = AbortSignal.any([signal, AbortSignal.timeout(this.totalTimeoutMs)]);
    const target = this.resolveTarget(model);
    const poolKey = `${target.agent}::${target.providerModel}`;

    const orcaSessionId = await this.getOrLaunchSession(target, combinedSignal);

    const payload = [
      '【纯文本无工具推理指令】你正在作为源策（ArkheOS）隔离推理席位运行。只输出纯文本/JSON，禁止调用任何工具、禁止执行命令或读写文件。',
      `【系统设定】\n${req.system}`,
      `【用户输入】\n${req.prompt}`,
    ].join('\n\n');

    const sendRes = await this.runCli([
      'agent', 'send', orcaSessionId, payload, '--environment', 'local', '--json',
    ], combinedSignal);
    if (sendRes.code !== 0) {
      // 会话可能已失效，清理池以便下次重建
      this.sessionPool.delete(poolKey);
      throw new ChannelError('exit', `orcad send exit ${sendRes.code}: ${sendRes.stderr.slice(0, 400)}`);
    }

    const requestId = extractIdFromJson(
      sendRes.stdout,
      ['requestId', 'request.id', 'receipt.requestId', 'id'],
    );
    if (!requestId) {
      throw new ChannelError('exit', `orcad send missing requestId: ${sendRes.stdout.slice(0, 200)}`);
    }

    const remainingMs = Math.max(1000, deadline - performance.now());
    const timeoutSec = Math.max(1, Math.min(600, Math.ceil(remainingMs / 1000)));
    const waitRes = await this.runCli([
      'agent', 'wait', requestId, '--timeout', String(timeoutSec), '--environment', 'local', '--json',
    ], combinedSignal);
    const waitPayload = unwrapOrcaJson(waitRes.stdout);
    const waitState = String(waitPayload?.status ?? waitPayload?.outcome ?? waitPayload?.state ?? '').toLowerCase();
    if (waitRes.code === 2 || waitState === 'timed_out' || waitState === 'timeout') {
      throw new ChannelError('timeout', `orcad wait timed out after ${elapsed(t0)}ms`);
    }
    if (waitRes.code !== 0) {
      throw new ChannelError('exit', `orcad wait exit ${waitRes.code}: ${waitRes.stderr.slice(0, 400)}`);
    }

    const readRes = await this.runCli([
      'agent', 'read', orcaSessionId, '--limit', '5', '--environment', 'local', '--json',
    ], combinedSignal);
    if (readRes.code !== 0) {
      throw new ChannelError('exit', `orcad read exit ${readRes.code}: ${readRes.stderr.slice(0, 400)}`);
    }

    const text = extractAssistantText(readRes.stdout);
    if (!text) {
      throw new ChannelError('exit', 'orcad read: missing assistant reply');
    }

    onDelta?.(text);
    return {
      channel: this.id,
      model,
      text,
      latencyMs: elapsed(t0),
    };
  }
}
