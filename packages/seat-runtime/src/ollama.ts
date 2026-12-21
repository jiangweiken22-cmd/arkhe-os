import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import type { SeatCallRequest, SeatCallResult, SeatChannel } from '@arkhe/shared-contracts';
import { ChannelError } from './errors.js';

const elapsed = (t0: number) => Math.round(performance.now() - t0);

/** 去掉 ollama/ 或 ollama: 前缀，得到本机 Ollama /api/chat 接受的模型名。 */
export function stripOllamaModelPrefix(model: string): string {
  return model.replace(/^ollama[/:]/i, '').trim() || model;
}

/**
 * 本机纯离线 Ollama 通道（仅连 127.0.0.1，零公网外发），
 * 支撑 M3.2「一键纯本机断网绝密模式」。
 */
function normalizeOllamaHost(raw: string | undefined, fallbackPort: number): string {
  const trimmed = raw?.trim();
  if (!trimmed) return `http://127.0.0.1:${fallbackPort}`;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

export class OllamaChannel implements SeatChannel {
  readonly id = 'ollama' as const;
  private readonly host: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: { port?: number; host?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {}) {
    const port = opts.port ?? 11434;
    const envHost = opts.port === undefined ? (process.env.ARKHE_OLLAMA_HOST ?? process.env.OLLAMA_HOST) : undefined;
    this.host = normalizeOllamaHost(opts.host ?? envHost, port);
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async call(req: SeatCallRequest, model: string, signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult> {
    const t0 = performance.now();
    const rawModel = stripOllamaModelPrefix(model);
    let data: any;
    try {
      const res = await this.fetchImpl(`${this.host}/api/chat`, {
        method: 'POST',
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: rawModel,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.prompt },
          ],
          stream: false,
        }),
      });
      if (res.status >= 400) {
        throw new ChannelError('exit', `ollama HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
      }
      data = await res.json();
    } catch (e: any) {
      if (e instanceof ChannelError) throw e;
      if (signal.aborted || e?.name === 'TimeoutError' || e?.name === 'AbortError') {
        throw new ChannelError('timeout', `ollama ${e?.name ?? 'timeout'}`);
      }
      throw new ChannelError('exit', `ollama: ${e?.message ?? e}`);
    }
    const text = data?.message?.content ?? data?.response;
    if (typeof text !== 'string' || !text.trim()) {
      throw new ChannelError('exit', 'ollama: empty message.content');
    }
    onDelta?.(text);
    const inputTokens = typeof data?.prompt_eval_count === 'number' ? data.prompt_eval_count : 0;
    const outputTokens = typeof data?.eval_count === 'number' ? data.eval_count : 0;
    return {
      channel: this.id,
      model: model.startsWith('ollama/') ? model : `ollama/${rawModel}`,
      text,
      latencyMs: elapsed(t0),
      ...(inputTokens || outputTokens ? { usage: { inputTokens, outputTokens } } : {}),
    };
  }
}

/**
 * 本机 Codex CLI 通道（无 shell，纯文本推理模式，cwd 隔离在 tmpdir）。
 */
export class CodexCliChannel implements SeatChannel {
  readonly id = 'codex-cli' as const;
  private readonly bin: string;
  private readonly timeoutMs: number;

  constructor(opts: { bin?: string; timeoutMs?: number } = {}) {
    this.bin = opts.bin ?? 'codex';
    this.timeoutMs = opts.timeoutMs ?? 120_000;
  }

  call(req: SeatCallRequest, model: string, signal: AbortSignal, onDelta?: (t: string) => void): Promise<SeatCallResult> {
    if (signal.aborted) return Promise.reject(new ChannelError('timeout', 'aborted'));
    const t0 = performance.now();
    const cleanModel = model.replace(/^codex[/:]/i, '').trim();
    const args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only'];
    if (cleanModel && cleanModel !== 'default') {
      args.push('-m', cleanModel);
    }
    const combinedPrompt = `${req.system}\n\n---\n\n${req.prompt}`;
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, args, { cwd: tmpdir() });
      let settled = false;
      let stdout = '';
      let stderr = '';
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        if (err) {
          try { child.kill('SIGKILL'); } catch {}
          return reject(err);
        }
        const text = stdout.trim();
        if (!text) return reject(new ChannelError('exit', 'codex-cli returned empty output'));
        onDelta?.(text);
        resolve({ channel: this.id, model, text, latencyMs: elapsed(t0) });
      };
      const onAbort = () => finish(new ChannelError('timeout', 'codex-cli aborted'));
      const timer = setTimeout(() => finish(new ChannelError('timeout', `codex-cli timeout after ${this.timeoutMs}ms`)), this.timeoutMs);
      signal.addEventListener('abort', onAbort, { once: true });

      child.stdout.setEncoding('utf8').on('data', (c: string) => {
        if (stdout.length < 512_000) stdout += c;
      });
      child.stderr.setEncoding('utf8').on('data', (c: string) => {
        if (stderr.length < 64_000) stderr += c;
      });
      child.on('error', (e) => finish(new ChannelError('exit', e.message)));
      child.on('close', (code) => {
        if (code !== 0) return finish(new ChannelError('exit', `codex exit ${code}: ${stderr.slice(0, 400)}`));
        finish();
      });
      child.stdin.on('error', () => {});
      child.stdin.end(combinedPrompt);
    });
  }
}
