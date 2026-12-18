import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import {
  buildFiveColumnCompareTable,
  computeCrossProjectCalibration,
  deriveFirstStep48hFromSession,
  formatPlainCny,
  type M34BranchSessionInput,
} from '@arkhe/core-engine';
import {
  unwrapOrcaJson,
  type OrcaExecResult,
  type OrcadRuntimeClient,
} from '@arkhe/seat-runtime';
import type {
  Locale,
  M34BotDispatchPreview,
  M34BotDispatchRecord,
  Prediction,
  SeatId,
} from '@arkhe/shared-contracts';
import type { Store } from './store.js';

export type M34ExecOrcaFn = (bin: string, args: string[], timeoutMs: number) => Promise<OrcaExecResult>;

export interface M34RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  store: Store;
  orcadClient: OrcadRuntimeClient;
  isReplay: boolean;
  readBody: () => Promise<any>;
  now: () => number;
  json: (status: number, payload: unknown) => void;
  /** 可选鉴权守卫：由 server.ts 注入，阻止来宾越权访问跨会话/主机接口 */
  assertHost?: () => void;
  assertSessionAccess?: (sid: string) => void;
  /** 可选注入命令执行器（单测可零子进程验证参数数组转义与失败如实报错） */
  execOrca?: M34ExecOrcaFn;
  orcaBin?: string;
}

const DISPATCH_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS m34_bot_dispatches(
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);`;

function ensureDispatchTable(store: Store): void {
  store.db.exec(DISPATCH_TABLE_SQL);
}

/** 严格无 shell（shell: false）参数数组执行本机 orca CLI，彻底杜绝命令注入。 */
export function defaultExecOrcaSafe(bin: string, args: string[], timeoutMs = 15_000): Promise<OrcaExecResult> {
  return new Promise<OrcaExecResult>((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    const child = spawn(bin, args, { cwd: tmpdir(), shell: false });

    const finish = (res: OrcaExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish({ code: 124, stdout, stderr: stderr || `orca CLI 执行超时（>${timeoutMs}ms）` });
    }, timeoutMs);

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < 256_000) stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < 64_000) stderr += chunk;
    });
    child.on('error', (err) => {
      finish({ code: 127, stdout, stderr: stderr || err.message });
    });
    child.on('close', (code) => {
      finish({ code: code ?? 1, stdout, stderr });
    });
  });
}

function sanitizeSingleLine(raw: string, maxLen: number): string {
  return raw.replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeMultiline(raw: string, maxLen: number): string {
  return raw.replace(/\0+/g, '').trim().slice(0, maxLen);
}

/**
 * 构造 `orca orchestration send` 参数数组：
 * - 全部用户输入严格作为独立 argv 参数传递（零 shell 字符串拼接）；
 * - 防止用户输入以 `-` 开头触发 CLI flag 误解析；
 * - 规范化目标地址为 `bot:<name>`。
 */
export function buildOrcaBotDispatchArgs(input: {
  botName: string;
  title: string;
  brief: string;
  chatMode?: 'new' | 'home';
}): { botAddress: string; args: string[] } {
  const cleanBot = sanitizeSingleLine(input.botName, 120);
  const botAddress = cleanBot.toLowerCase().startsWith('bot:')
    ? `bot:${cleanBot.slice(4).trim()}`
    : `bot:${cleanBot}`;

  const rawTitle = sanitizeSingleLine(input.title, 160);
  const safeTitle = rawTitle.startsWith('-') ? `[源策] ${rawTitle}` : rawTitle;
  const rawBrief = sanitizeMultiline(input.brief, 4000);
  const safeBrief = rawBrief.startsWith('-') ? `任务说明：\n${rawBrief}` : rawBrief;

  const args = [
    'orchestration',
    'send',
    '--environment',
    'local',
    '--to',
    botAddress,
    '--type',
    'handoff',
    ...(input.chatMode === 'home' ? [] : ['--chat', 'new']),
    '--subject',
    safeTitle,
    '--body',
    safeBrief,
    '--json',
  ];
  return { botAddress, args };
}

function extractDispatchIds(rawStdout: string): {
  rpcFailed: boolean;
  rpcError: string | null;
  messageId: string | null;
  chatId: string | null;
} {
  const trimmed = rawStdout.trim();
  if (!trimmed) return { rpcFailed: false, rpcError: null, messageId: null, chatId: null };
  try {
    const raw = JSON.parse(trimmed);
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.ok === false) {
      const msg = typeof raw.error === 'string'
        ? raw.error
        : typeof raw.error?.message === 'string'
          ? raw.error.message
          : typeof raw.message === 'string'
            ? raw.message
            : 'Orca 返回 ok=false';
      return { rpcFailed: true, rpcError: msg, messageId: null, chatId: null };
    }
  } catch {
    // 非纯 JSON 时继续尝试 unwrap
  }
  const data = unwrapOrcaJson(trimmed);
  if (data && typeof data === 'object') {
    const messageId =
      (typeof data.messageId === 'string' && data.messageId.trim())
      || (typeof data.message?.id === 'string' && data.message.id.trim())
      || (typeof data.id === 'string' && data.id.trim())
      || null;
    const chatId =
      (typeof data.chatId === 'string' && data.chatId.trim())
      || (typeof data.chat?.id === 'string' && data.chat.id.trim())
      || null;
    return { rpcFailed: false, rpcError: null, messageId, chatId };
  }
  return { rpcFailed: false, rpcError: null, messageId: null, chatId: null };
}

/**
 * 执行经用户明确确认的 Orca Bot 派活：
 * - confirmed !== true 直接拒绝；
 * - 任何 CLI / RPC 失败都如实返回 `{ ok: false, error }`，绝不假装成功。
 */
export async function executeOrcaBotDispatch(input: {
  sessionId: string;
  botName: string;
  title: string;
  brief: string;
  confirmed: boolean;
  chatMode?: 'new' | 'home';
  isReplay?: boolean;
  execOrca?: M34ExecOrcaFn;
  orcaBin?: string;
  now?: () => number;
}): Promise<
  | { ok: true; record: M34BotDispatchRecord }
  | { ok: false; status: number; error: string }
> {
  if (input.confirmed !== true) {
    return {
      ok: false,
      status: 400,
      error: '派活前必须先给用户看清内容并由用户明确确认（confirmed 必须为 true），禁止静默派出',
    };
  }
  const botName = sanitizeSingleLine(input.botName, 120);
  const title = sanitizeSingleLine(input.title, 160);
  const brief = sanitizeMultiline(input.brief, 4000);
  if (!botName) return { ok: false, status: 400, error: '请选择或填写要派给哪位本机助手' };
  if (!title) return { ok: false, status: 400, error: '任务标题不能为空' };
  if (!brief) return { ok: false, status: 400, error: '派活任务内容不能为空' };

  if (input.isReplay && !input.execOrca) {
    return {
      ok: false,
      status: 503,
      error: '当前处于离线回放模式，未连接真实本机 Orca 助手，无法真正派出任务',
    };
  }

  const bin = input.orcaBin?.trim() || process.env.ORCA_CLI_COMMAND?.trim() || 'orca';
  const exec = input.execOrca ?? defaultExecOrcaSafe;
  const { botAddress, args } = buildOrcaBotDispatchArgs({
    botName,
    title,
    brief,
    chatMode: input.chatMode,
  });

  const res = await exec(bin, args, 15_000);
  if (res.code !== 0) {
    const detail = (res.stderr || res.stdout || `退出码 ${res.code}`).trim().slice(0, 260);
    return {
      ok: false,
      status: 502,
      error: `派活失败，本机助手未接单（退出码 ${res.code}）：${detail}`,
    };
  }

  const parsed = extractDispatchIds(res.stdout);
  if (parsed.rpcFailed) {
    return {
      ok: false,
      status: 502,
      error: `派活失败，Orca 拒绝了请求：${parsed.rpcError ?? '未知原因'}`,
    };
  }

  const ts = (input.now ?? Date.now)();
  const record: M34BotDispatchRecord = {
    id: randomUUID(),
    sessionId: input.sessionId,
    botName: botName.replace(/^bot\s*:/i, '').trim() || botName,
    botAddress,
    title,
    brief,
    confirmedByUser: true,
    confirmedAt: ts,
    messageId: parsed.messageId,
    chatId: parsed.chatId,
    createdAt: ts,
  };
  return { ok: true, record };
}

function collectBranchFamily(store: Store, sessionId: string): {
  rootSessionId: string;
  sessions: M34BranchSessionInput[];
} {
  const rows = store.db
    .prepare('SELECT id, parent_id, updated_at FROM sessions')
    .all() as Array<{ id: string; parent_id: string | null; updated_at: number }>;

  const parentOf = new Map<string, string | null>();
  const childrenOf = new Map<string, string[]>();
  const updatedAtOf = new Map<string, number>();

  for (const r of rows) {
    const pid = typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null;
    parentOf.set(r.id, pid);
    updatedAtOf.set(r.id, Number(r.updated_at) || 0);
    if (pid) {
      const arr = childrenOf.get(pid) ?? [];
      arr.push(r.id);
      childrenOf.set(pid, arr);
    }
  }

  // 向上回溯至根会话（防环）
  let rootId = sessionId;
  const seenUp = new Set<string>([rootId]);
  while (true) {
    const p = parentOf.get(rootId);
    if (!p || !parentOf.has(p) || seenUp.has(p)) break;
    seenUp.add(p);
    rootId = p;
  }

  // 从根会话向下 BFS 收集整个平行分支家族
  const familyIds: string[] = [];
  const queue = [rootId];
  const visited = new Set<string>([rootId]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    familyIds.push(cur);
    for (const childId of childrenOf.get(cur) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }

  const sessions: M34BranchSessionInput[] = [];
  for (const id of familyIds) {
    const row = store.get(id);
    if (!row) continue;
    sessions.push({
      id: row.id,
      idea: row.idea,
      edition: row.edition,
      locale: row.locale,
      parentId: row.parentId,
      premise: row.premise,
      state: row.orch?.state ?? 'grilling',
      stopLossCny: row.stopLossCny,
      owner: row.owner,
      seats: row.seats,
      utterances: row.orch?.utterances ?? [],
      order: row.orch?.order ?? null,
      audit: row.orch?.audit ?? null,
      holdBaseline: row.holdBaseline ?? row.guide.at(-1)?.holdBaseline ?? null,
      ledgerState: row.ledgerState ?? null,
      updatedAt: updatedAtOf.get(id) ?? 0,
    });
  }

  return { rootSessionId: rootId, sessions };
}

export function queryCrossProjectCalibration(store: Store, nowMs: number, locale: Locale = 'zh-CN') {
  const rows = store.db.prepare(
    `SELECT p.id, p.session_id, p.seat, p.statement, p.prob, p.locked_at, p.due_at, p.outcome, p.resolved_at,
            COALESCE(s.idea, '') AS session_idea
     FROM predictions p
     LEFT JOIN sessions s ON s.id = p.session_id
     ORDER BY p.locked_at DESC`,
  ).all() as Array<Record<string, any>>;

  const predictions = rows.map((p) => ({
    id: String(p.id),
    sessionId: String(p.session_id),
    sessionIdea: String(p.session_idea ?? ''),
    ...(p.seat ? { seat: String(p.seat) as SeatId } : {}),
    statement: String(p.statement),
    prob: Number(p.prob),
    lockedAt: Number(p.locked_at),
    dueAt: Number(p.due_at),
    ...(p.outcome === 0 || p.outcome === 1 ? { outcome: p.outcome as 0 | 1 } : {}),
    ...(p.resolved_at !== null && p.resolved_at !== undefined ? { resolvedAt: Number(p.resolved_at) } : {}),
  }));

  return computeCrossProjectCalibration({ predictions, now: nowMs, locale });
}

function listDispatches(store: Store, sessionId: string): M34BotDispatchRecord[] {
  ensureDispatchTable(store);
  const rows = store.db
    .prepare('SELECT data_json FROM m34_bot_dispatches WHERE session_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(sessionId) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as M34BotDispatchRecord);
}

function saveDispatch(store: Store, record: M34BotDispatchRecord): void {
  ensureDispatchTable(store);
  store.db
    .prepare('INSERT INTO m34_bot_dispatches(id, session_id, data_json, created_at) VALUES (?, ?, ?, ?)')
    .run(record.id, record.sessionId, JSON.stringify(record), record.createdAt);
}

/**
 * M3.4 统一路由处理器：挂载在 server.ts 末尾单行注册点。
 * 返回 true 表示已处理该请求，false 表示交由主路由继续处理（返回 404）。
 */
export async function handleM34Routes(ctx: M34RouteContext): Promise<boolean> {
  const { req, url, store, orcadClient, isReplay, readBody, now, json, assertHost, assertSessionAccess } = ctx;
  const pathname = url.pathname;
  let g: RegExpExecArray | null;

  const resolveReqLocale = (fallback: Locale): Locale => {
    const raw = url.searchParams.get('locale') ?? (typeof req.headers['x-arkhe-locale'] === 'string' ? req.headers['x-arkhe-locale'].trim() : null);
    if (raw === 'en-US' || raw === 'zh-TW' || raw === 'zh-CN') return raw;
    return fallback;
  };

  // 1) 多方案并排五列对照表（允许同房间来宾只读查看本房间对比，拒绝跨房间/跨工作区越权）
  if (req.method === 'GET' && (g = /^\/api\/m34\/sessions\/([\w-]+)\/compare$/.exec(pathname))) {
    const sid = g[1];
    assertSessionAccess?.(sid);
    const row = store.get(sid);
    if (!row) {
      json(404, { error: 'session not found' });
      return true;
    }
    const { rootSessionId, sessions } = collectBranchFamily(store, sid);
    const locale = resolveReqLocale(row.locale);
    const table = buildFiveColumnCompareTable({
      rootSessionId,
      currentSessionId: sid,
      sessions,
      locale,
      now: now(),
    });
    json(200, table);
    return true;
  }

  // 2) 跨项目历史预测准头校准（仅房主可查看全工作区历史准头）
  if (req.method === 'GET' && pathname === '/api/m34/calibration') {
    assertHost?.();
    const locale = resolveReqLocale('zh-CN');
    json(200, queryCrossProjectCalibration(store, now(), locale));
    return true;
  }

  // 3) 锁定一条新预测，供后续回填核对准头
  if (req.method === 'POST' && (g = /^\/api\/m34\/sessions\/([\w-]+)\/predictions$/.exec(pathname))) {
    const sid = g[1];
    assertHost?.();
    assertSessionAccess?.(sid);
    const row = store.get(sid);
    if (!row) {
      json(404, { error: 'session not found' });
      return true;
    }
    const b = await readBody();
    const statement = typeof b.statement === 'string' ? sanitizeSingleLine(b.statement, 400) : '';
    const prob = typeof b.prob === 'number' && Number.isFinite(b.prob) ? b.prob : NaN;
    if (!statement) {
      json(400, { error: 'statement must be a non-empty string' });
      return true;
    }
    if (!Number.isFinite(prob) || prob < 0 || prob > 1) {
      json(400, { error: 'prob must be a number within 0..1' });
      return true;
    }
    const dueDays = typeof b.dueDays === 'number' && Number.isFinite(b.dueDays)
      ? Math.max(1, Math.min(365, Math.round(b.dueDays)))
      : 30;
    const ts = now();
    const pred: Prediction<SeatId> = {
      id: `${sid}:manual:${randomUUID().slice(0, 8)}`,
      sessionId: sid,
      ...(typeof b.seat === 'string' && b.seat.trim() ? { seat: b.seat.trim() as SeatId } : {}),
      statement,
      prob,
      lockedAt: ts,
      dueAt: ts + dueDays * 86_400_000,
    };
    store.insertPredictions([pred]);
    json(201, { prediction: pred, calibration: queryCrossProjectCalibration(store, ts) });
    return true;
  }

  // 4) 派活前预览：看清要派什么、派给谁（不触发外发）
  if (req.method === 'GET' && (g = /^\/api\/m34\/sessions\/([\w-]+)\/dispatch\/preview$/.exec(pathname))) {
    const sid = g[1];
    assertHost?.();
    assertSessionAccess?.(sid);
    const row = store.get(sid);
    if (!row) {
      json(404, { error: 'session not found' });
      return true;
    }
    const status = await orcadClient.getStatus([], { isReplay });
    const sessionInput: M34BranchSessionInput = {
      id: row.id,
      idea: row.idea,
      edition: row.edition,
      locale: row.locale,
      parentId: row.parentId,
      premise: row.premise,
      state: row.orch?.state ?? 'grilling',
      stopLossCny: row.stopLossCny,
      owner: row.owner,
      seats: row.seats,
      utterances: row.orch?.utterances ?? [],
      order: row.orch?.order ?? null,
      audit: row.orch?.audit ?? null,
      updatedAt: now(),
    };
    const firstStep = deriveFirstStep48hFromSession(sessionInput) ?? '用最小成本找 3–5 位真实客户验证付费意愿';
    const stopLossRaw = row.orch?.order?.stopLossCny ?? row.stopLossCny;
    const stopLossCny = Number.isFinite(stopLossRaw) && stopLossRaw > 0 ? Math.round(stopLossRaw) : null;
    const owner = row.orch?.order?.owner || row.owner || '待定';
    const shortIdea = sanitizeSingleLine(row.idea, 48);
    const activeBot = status.bots.find((b) => !b.paused) ?? status.bots[0] ?? null;

    const preview: M34BotDispatchPreview = {
      sessionId: row.id,
      orcadReachable: status.reachable,
      availableBots: status.bots,
      recommendedBot: activeBot ? activeBot.name : null,
      title: `48 小时验证：${shortIdea}`,
      firstStep48h: firstStep,
      brief: [
        `议题：${row.idea.trim()}`,
        ...(row.premise?.text ? [`本次设想：${row.premise.text.trim()}`] : []),
        `48 小时第一步：${firstStep}`,
        `负责人：${owner}`,
        `停手底线：${stopLossCny !== null ? formatPlainCny(stopLossCny) : '开工前先锁定上限'}`,
        '安全提醒：涉及对外发消息、花钱下单或不可逆改动前，先回来让用户确认。',
      ].join('\n'),
      stopLossCny,
      owner,
    };
    json(200, preview);
    return true;
  }

  // 5) 确认后派活给本机 Orca Bot（绝不静默派出；失败如实报错）
  if (req.method === 'POST' && (g = /^\/api\/m34\/sessions\/([\w-]+)\/dispatch$/.exec(pathname))) {
    const sid = g[1];
    assertHost?.();
    assertSessionAccess?.(sid);
    const row = store.get(sid);
    if (!row) {
      json(404, { error: 'session not found' });
      return true;
    }
    const b = await readBody();
    const result = await executeOrcaBotDispatch({
      sessionId: sid,
      botName: typeof b.botName === 'string' ? b.botName : '',
      title: typeof b.title === 'string' ? b.title : '',
      brief: typeof b.brief === 'string' ? b.brief : '',
      confirmed: b.confirmed === true,
      chatMode: b.chatMode === 'home' ? 'home' : 'new',
      isReplay,
      execOrca: ctx.execOrca,
      orcaBin: ctx.orcaBin,
      now,
    });
    if (!result.ok) {
      json(result.status, { ok: false, error: result.error });
      return true;
    }
    saveDispatch(store, result.record);
    json(200, { ok: true, dispatch: result.record });
    return true;
  }

  // 6) 查询该会话的已确认派活记录
  if (req.method === 'GET' && (g = /^\/api\/m34\/sessions\/([\w-]+)\/dispatches$/.exec(pathname))) {
    const sid = g[1];
    assertHost?.();
    assertSessionAccess?.(sid);
    const row = store.get(sid);
    if (!row) {
      json(404, { error: 'session not found' });
      return true;
    }
    json(200, { dispatches: listDispatches(store, sid) });
    return true;
  }

  return false;
}
