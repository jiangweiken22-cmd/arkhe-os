// 本地推演服务：HTTP + SSE，只绑 127.0.0.1。编排是纯函数 step()，这里只做 I/O：持久化、调通道、推流。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import { evaluateProblemCharter, isValidDedicatedOwner, validateSeatModelBinding } from '@arkhe/core-engine';
import { initOrchestration, step, type OrchestrationInput } from '@arkhe/core-engine/orchestrator';
import type { ChannelBinding, ChannelId, Edition, Locale, SeatCallRequest, SeatChannel, SeatRole, ServerEvent, SessionSource } from '@arkhe/shared-contracts';
import { AllChannelsDownError, CassetteChannel, ClaudeCliChannel, DshChannel, MODEL_CHANNEL, Router, type CaseFixture, type SeatModelChoice } from '@arkhe/seat-runtime';
import { Store, type SessionRow } from './store.js';

const EDITIONS: readonly Edition[] = ['executive', 'spark'];
const LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW', 'en-US'];
const SOURCES: readonly SessionSource[] = ['web', 'mcp'];
const SEATS: readonly SeatRole[] = ['steward', 'ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip', 'industry_compliance', 'intl_trade_legal', 'cto'];
const MAX_TEXT = 4000;

/** Grill Me 固定题库，等权；答满且止损线、责任人有效后清晰度才能到 85%。 */
const GRILL: Record<Locale, string>[] = [
  { 'zh-CN': '谁会为它付钱？已经有过真实付款或试单吗？', 'zh-TW': '誰會為它付錢？已經有過真實付款或試單嗎？', 'en-US': 'Who will pay for this? Any real payments or trial orders yet?' },
  { 'zh-CN': '现在靠哪些人、设备或产能来交付？', 'zh-TW': '現在靠哪些人、設備或產能來交付？', 'en-US': 'Which people, equipment or capacity will deliver it today?' },
  { 'zh-CN': '东西怎么送到客户手里？每单成本多少？', 'zh-TW': '東西怎麼送到客戶手上？每單成本多少？', 'en-US': 'How does it reach customers, and what does each order cost?' },
  { 'zh-CN': '账期、发票和税务上有什么要求？', 'zh-TW': '帳期、發票和稅務上有什麼要求？', 'en-US': 'What payment terms, invoicing or tax requirements apply?' },
  { 'zh-CN': '预算多少？出现什么信号就停？', 'zh-TW': '預算多少？出現什麼訊號就停？', 'en-US': 'What is the budget, and which signal makes you stop?' },
];

export type BlockerCode = 'owner' | 'stop_loss' | 'clarity';

export const DEFAULT_BINDINGS: ChannelBinding[] = SEATS.map(role => ({
  role, primary: 'claude-cli', fallbacks: ['dsh'], model: 'claude-opus-5-5', timeoutMs: 120_000,
}));

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export interface AppOptions {
  store: Store; router: Router; token: string;
  bindings?: ChannelBinding[]; now?: () => number;
  /** 允许跨域调用的前端源（workbench dev server） */
  origins?: string[];
  /** 在 / 托管的前端构建产物目录（apps/workbench/dist） */
  staticDir?: string;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export function createApp(o: AppOptions): Server {
  const { store, router, token } = o;
  const bindings = o.bindings ?? DEFAULT_BINDINGS;
  const now = o.now ?? Date.now;
  const origins = new Set(o.origins ?? ['http://localhost:5178', 'http://127.0.0.1:5178']);
  const subs = new Map<string, Set<(id: number | null, ev: ServerEvent) => void>>();
  const abort = new AbortController();

  const publish = (sid: string, id: number | null, ev: ServerEvent) => { for (const f of subs.get(sid) ?? []) f(id, ev); };
  const record = (sid: string, ev: ServerEvent) => publish(sid, store.append(sid, ev), ev);

  /** step → 落库（同一事务）→ 推流 → 执行 call_seat。node:sqlite 同步，单线程下天然按会话串行。 */
  function drive(sid: string, input: OrchestrationInput) {
    const prev = store.get(sid)!.orch!;
    const { next, effects } = step(prev, input);
    const evs = effects.flatMap(e => (e.kind === 'emit' ? [e.event] : []));
    const ids = store.tx(() => {
      if (next !== prev) store.saveOrch(sid, next, now());
      if (next.state === 'issued' && prev.state !== 'issued') store.insertPredictions(next.predictions);
      return evs.map(e => store.append(sid, e));
    });
    evs.forEach((e, i) => publish(sid, ids[i], e));
    for (const e of effects) if (e.kind === 'call_seat') void call(sid, e.req);
  }

  async function call(sid: string, req: SeatCallRequest) {
    const b = bindings.find(x => x.role === req.seat)!;
    const row = store.get(sid)!;
    const choice = row.seatModels[req.seat];
    const locale = row.locale;
    // 自选了模型的席位，主通道按主模型算；主模型没有通道（如 gemini-4-neon）时写主模型名。
    const from = choice ? MODEL_CHANNEL[choice.primaryModel] ?? choice.primaryModel : b.primary;
    const base = { seat: req.seat, round: req.round, attempt: req.attempt } as const;
    record(sid, { type: 'seat.start', seat: req.seat, round: req.round, channel: from });
    try {
      // ponytail: seat.delta 只推实时流、不落库，断线续传看不到中间增量，只看到 seat.done。
      const { result, degradedFrom } = await router.call(req, abort.signal, text => publish(sid, null, { type: 'seat.delta', seat: req.seat, text }), choice);
      if (degradedFrom) {
        const reason = router.health().find(h => h.id === from)?.lastError ?? `${from} unavailable`;
        record(sid, { type: 'channel.degraded', seat: req.seat, from, to: result.channel, reason, userReason: degradedUserReason(locale, false) });
      }
      drive(sid, { type: 'seat_result', ...base, result, ...(degradedFrom ? { degradedFrom } : {}), now: now() });
    } catch (e: any) {
      if (abort.signal.aborted) return;
      const down = e instanceof AllChannelsDownError;
      const reason = down ? e.errors.join('; ') : String(e?.message ?? e);
      if (down) record(sid, { type: 'channel.degraded', seat: req.seat, from, to: null, reason, userReason: degradedUserReason(locale, true) });
      // 该席位所有通道都失败就挂起（保留已完成发言，等用户 resume），不按缺席继续，
      // 否则断网时会把后面几个席位全记成缺席。
      drive(sid, { type: 'seat_failed', ...base, reason, allChannelsOpen: down, now: now() });
    }
  }

  function grillStatus(r: SessionRow) {
    const questions = GRILL.map((q, i) => ({ id: `g${i + 1}`, layer: 1 as const, weight: 20, prompt: { executive: q, spark: q }, answer: r.answers[i] }));
    const c = evaluateProblemCharter(r.idea, questions, r.stopLossCny, r.owner, r.locale);
    const blockerCodes: BlockerCode[] = [];
    if (!c.unlocked) {
      if (!isValidDedicatedOwner(r.owner)) blockerCodes.push('owner');
      if (!(Number.isFinite(r.stopLossCny) && r.stopLossCny > 0)) blockerCodes.push('stop_loss');
      if (c.clarityScore < 85) blockerCodes.push('clarity');
    }
    return {
      clarity: c.clarityScore / 100,
      nextQuestion: r.answers.length < GRILL.length ? GRILL[r.answers.length][r.locale] : null,
      blockers: c.unlocked ? [] : c.redlineAssumptions,
      blockerCodes,
    };
  }

  const session = (id: string) => {
    const r = store.get(id);
    if (!r) throw new HttpError(404, 'session not found');
    return r;
  };

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const m = (re: RegExp) => re.exec(url.pathname);
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };
    let g: RegExpExecArray | null;

    if (req.method === 'GET' && url.pathname === '/api/sessions') return json(200, store.list());
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)$/))) {
      const r = session(g[1]);
      return json(200, {
        id: r.id,
        edition: r.edition,
        locale: r.locale,
        idea: r.idea,
        questions: GRILL.map(q => q[r.locale]),
        answers: r.answers,
        stopLossCny: r.stopLossCny,
        owner: r.owner,
        state: r.orch?.state ?? 'grilling',
        source: r.source,
        grill: grillStatus(r),
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/sessions') {
      const b = await body(req);
      if (!EDITIONS.includes(b.edition) || !LOCALES.includes(b.locale)) throw new HttpError(400, 'edition / locale invalid');
      const source: SessionSource = b.source === undefined ? 'web' : b.source;
      if (!SOURCES.includes(source)) throw new HttpError(400, 'source invalid');
      const idea = text(b.idea, 'idea');
      const seatModels = parseSeatModels(b.seatModels);
      const id = randomUUID();
      store.create({ id, edition: b.edition, locale: b.locale, idea, stopLossCny: 0, owner: '', seatModels, source }, now());
      return json(201, { id, state: 'grilling', source });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/grill$/))) {
      const b = await body(req); // 先读完请求体，再同步读库-校验-写回，中间不让出事件循环
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, 'grill closed: session already running');
      if (b.answer !== undefined) r.answers = [...r.answers, text(b.answer, 'answer')].slice(0, GRILL.length);
      if (b.stopLossCny !== undefined) {
        if (typeof b.stopLossCny !== 'number' || !Number.isFinite(b.stopLossCny) || b.stopLossCny < 0) throw new HttpError(400, 'stopLossCny invalid');
        r.stopLossCny = b.stopLossCny;
      }
      if (b.owner !== undefined) r.owner = text(b.owner, 'owner', 200);
      store.saveGrill(r.id, r.answers, r.stopLossCny, r.owner, now());
      return json(200, grillStatus(r));
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/run$/))) {
      const r = session(g[1]);
      if (r.orch) throw new HttpError(409, `already ${r.orch.state}`);
      const st = grillStatus(r);
      if (st.blockers.length) return json(409, st);
      store.saveOrch(r.id, initOrchestration({
        sessionId: r.id, edition: r.edition, locale: r.locale, idea: r.idea,
        stopLossCny: r.stopLossCny, owner: r.owner, grillAnswers: r.answers,
      }), now());
      drive(r.id, { type: 'start', now: now() });
      return json(202, { id: r.id });
    }
    if (req.method === 'POST' && (g = m(/^\/api\/sessions\/([\w-]+)\/resume$/))) {
      const r = session(g[1]);
      if (r.orch?.state !== 'suspended') throw new HttpError(409, `not suspended: ${r.orch?.state ?? 'grilling'}`);
      drive(r.id, { type: 'resume', now: now() });
      return json(202, { id: r.id });
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/events$/))) {
      const sid = session(g[1]).id;
      const last = Number(req.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? 0) || 0;
      if (url.searchParams.get('format') === 'json') {
        return json(200, store.eventsAfter(sid, last).map(e => ({ id: e.id, ev: JSON.parse(e.data) as ServerEvent })));
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
      // 回放与订阅在同一同步段内完成，中间不会漏事件
      for (const e of store.eventsAfter(sid, last)) res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
      const write = (id: number | null, ev: ServerEvent) => res.write(`${id === null ? '' : `id: ${id}\n`}data: ${JSON.stringify(ev)}\n\n`);
      if (!subs.has(sid)) subs.set(sid, new Set());
      subs.get(sid)!.add(write);
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
      req.on('close', () => { clearInterval(ping); subs.get(sid)?.delete(write); });
      return;
    }
    if (req.method === 'GET' && (g = m(/^\/api\/sessions\/([\w-]+)\/audit$/))) {
      const r = session(g[1]);
      if (!r.orch?.audit) throw new HttpError(409, `no audit yet: ${r.orch?.state ?? 'grilling'}`);
      return json(200, r.orch.audit);
    }
    if (req.method === 'GET' && url.pathname === '/api/channels/health') return json(200, router.health());
    if (req.method === 'PUT' && url.pathname === '/api/bindings') throw new HttpError(501, 'bindings are fixed at startup in M1');
    if (req.method === 'POST' && (g = m(/^\/api\/predictions\/([^/]+)\/resolve$/))) {
      const b = await body(req);
      if (b.outcome !== 0 && b.outcome !== 1) throw new HttpError(400, 'outcome must be 0 or 1');
      const p = store.resolvePrediction(decodeURIComponent(g[1]), b.outcome, now());
      if (!p) throw new HttpError(409, 'prediction not found or already resolved');
      return json(200, p);
    }
    throw new HttpError(404, 'not found');
  }

  const server = createServer(async (req, res) => {
    const port = (server.address() as AddressInfo).port;
    const origin = req.headers.origin;
    const selfOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
    try {
      // 防 DNS rebinding：Host 只认本机；防跨站：Origin 只认白名单（含本服务同源）。
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) throw new HttpError(403, 'bad host');
      if (origin !== undefined) {
        if (!origins.has(origin) && !selfOrigins.has(origin)) throw new HttpError(403, 'bad origin');
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, PUT', 'access-control-allow-headers': 'content-type, x-arkhe-token, last-event-id', 'access-control-max-age': '600' });
        return res.end();
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
      if (!isApi && o.staticDir) {
        serveStatic(req, res, url.pathname, o.staticDir);
        return;
      }
      // EventSource 不能带自定义头，SSE 允许用 ?token=
      const given = req.headers['x-arkhe-token'] ?? (url.pathname.endsWith('/events') ? url.searchParams.get('token') : null);
      if (typeof given !== 'string' || !safeEqual(given, token)) throw new HttpError(401, 'bad token');
      await route(req, res, url);
    } catch (e: any) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status === 500 ? 'internal error' : e.message }));
    }
  });
  server.on('close', () => abort.abort());

  // 重启恢复：运行中会话的 pending 调用重新发出（请求已存在快照里）。
  server.once('listening', () => {
    for (const sid of store.active()) for (const p of Object.values(store.get(sid)!.orch!.pending)) if (p) void call(sid, p.req);
  });
  return server;
}

function degradedUserReason(locale: Locale, allDown: boolean): string {
  if (allDown) {
    if (locale === 'en-US') return 'Local model channels are temporarily unreachable (CLI tool or local gateway is not running). Completed statements are saved and you can resume once recovered.';
    if (locale === 'zh-TW') return '本機模型通道暫時連不上（命令列工具或本機閘道沒起來）。已經出的發言都保住了，恢復後可以接著跑';
    return '本机模型通道暂时连不上（命令行工具或本地网关没起来）。已经出的发言都保住了，恢复后可以接着跑';
  }
  if (locale === 'en-US') return 'Primary model channel is temporarily unavailable; automatically switched to the backup channel.';
  if (locale === 'zh-TW') return '主模型通道暫時連不上，已自動切到備用通道繼續';
  return '主模型通道暂时连不上，已自动切到备用通道继续';
}

/** 席位面板的自选模型：键必须是席位，值必须过白名单；只拷贝已知字段。 */
function parseSeatModels(v: unknown): Partial<Record<SeatRole, SeatModelChoice>> {
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'seatModels must be an object');
  const out: Partial<Record<SeatRole, SeatModelChoice>> = {};
  for (const [seat, c] of Object.entries(v as Record<string, any>)) {
    if (!SEATS.includes(seat as SeatRole)) throw new HttpError(400, `seatModels: unknown seat ${seat}`);
    const choice = { primaryModel: c?.primaryModel, fallbackModel: c?.fallbackModel, effort: c?.effort };
    const errors = validateSeatModelBinding(choice);
    if (errors.length) throw new HttpError(400, `seatModels.${seat}: ${errors.join('; ')}`);
    out[seat as SeatRole] = choice;
  }
  return out;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function text(v: unknown, name: string, max = MAX_TEXT): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `${name} must be a non-empty string ≤ ${max} chars`);
  return v.trim();
}

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > 64 * 1024) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new HttpError(400, 'body must be a JSON object'); }
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string, staticDir: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'bad path'); }
  if (decoded.includes('\0')) throw new HttpError(400, 'bad path');
  const root = resolve(staticDir);
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  let file = resolve(root, rel);
  if (file !== root && !file.startsWith(root + sep)) throw new HttpError(403, 'forbidden');
  let st = statSync(file, { throwIfNoEntry: false });
  if (st?.isDirectory()) {
    file = join(file, 'index.html');
    st = statSync(file, { throwIfNoEntry: false });
  }
  if (!st?.isFile()) {
    if (!extname(rel)) {
      const indexFile = join(root, 'index.html');
      const idx = statSync(indexFile, { throwIfNoEntry: false });
      if (idx?.isFile()) { file = indexFile; st = idx; }
    }
  }
  if (!st?.isFile()) throw new HttpError(404, 'not found');
  const buf = readFileSync(file);
  const ext = extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'content-length': String(buf.length),
    'cache-control': ext === '.html' ? 'no-cache' : rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

export function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin'
    ? ['open', [url]]
    : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** 入口：`ARKHE_CASSETTE=fixtures/golden/golden-01-go.json` 用录制回放，否则走真实 claude-cli + DSH。 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.ARKHE_PORT ?? 8787);
  mkdirSync('.arkhe', { recursive: true, mode: 0o700 });
  const channels = new Map<ChannelId, SeatChannel>();
  if (process.env.ARKHE_CASSETTE) {
    const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
    const cassettePath = existsSync(process.env.ARKHE_CASSETTE) ? process.env.ARKHE_CASSETTE : resolve(repoRoot, process.env.ARKHE_CASSETTE);
    const fx: CaseFixture = JSON.parse(readFileSync(cassettePath, 'utf8'));
    channels.set('claude-cli', new CassetteChannel(fx));
  } else {
    channels.set('claude-cli', new ClaudeCliChannel());
    channels.set('dsh', new DshChannel());
  }
  const token = randomBytes(32).toString('hex');
  writeFileSync('.arkhe/token', token, { mode: 0o600 });
  const defaultStatic = fileURLToPath(new URL('../../workbench/dist', import.meta.url));
  const staticDir = process.env.ARKHE_STATIC_DIR ?? (existsSync(defaultStatic) ? defaultStatic : undefined);
  const app = createApp({
    store: new Store('.arkhe/arkhe.db'), router: new Router(channels, DEFAULT_BINDINGS), token,
    ...(staticDir ? { staticDir } : {}),
    ...(process.env.ARKHE_ORIGINS ? { origins: process.env.ARKHE_ORIGINS.split(',') } : {}),
  });
  app.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/#t=${token}`;
    console.log(`arkhe server ${url}  token → .arkhe/token`);
    if (process.env.ARKHE_NO_OPEN !== '1') openBrowser(url);
  });
}
