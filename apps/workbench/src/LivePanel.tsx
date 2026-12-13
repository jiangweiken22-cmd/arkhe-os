import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Send, Server } from 'lucide-react';
import type { ChannelHealth, EditionMode, LocaleCode, ModelChannelBinding, SeatRole, ServerEvent, VerdictOrder } from '@arkhe/shared-contracts';
import type { WorkbenchUiCopy } from './uiCopy';

type LiveCopy = WorkbenchUiCopy['live'][EditionMode];
type SeatModelChoice = Pick<ModelChannelBinding, 'primaryModel' | 'fallbackModel' | 'effort'>;
type GrillStatus = { clarity: number; nextQuestion: string | null; blockers: string[] };
type RowBody =
  | { kind: 'state'; from: string; to: string }
  | { kind: 'start'; seat: SeatRole; channel: string; round: number }
  | { kind: 'done'; seat: SeatRole; stance: string; claim: string }
  | { kind: 'reject'; seat: SeatRole; attempt: number; reasons: string[] }
  | { kind: 'degraded'; seat: SeatRole; from: string; to: string | null; reason: string }
  | { kind: 'error'; code: string; message: string };
type Row = RowBody & { key: string };

const DEFAULT_URL = 'http://127.0.0.1:8787';
const URL_KEY = 'arkhe.server.url';
const TOKEN_KEY = 'arkhe.server.token';
const HEALTH_INTERVAL_MS = 10_000;
const BLOCK = { display: 'block', borderRadius: '8px', padding: '6px 8px', marginTop: '4px' } as const;
const LINE = { fontSize: '12px' } as const;
const FLEX = { display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' } as const;

/** 席位面板 seatId → 服务端 SeatRole；legal_ip / industry_compliance / intl_trade_legal 不传，由服务端默认处理。 */
const SEAT_MAP: Array<[string, SeatRole[]]> = [
  ['chief_of_staff', ['steward']],
  ['ceo_strategist', ['ceo']],
  ['cfo_cpa_auditor', ['cost_analyst', 'cpa']],
  ['cto_lead_eng', ['cto']],
  ['hr_procurement_social_swarm', ['hrd']],
];

export function toServerSeatModels(bindings: ModelChannelBinding[]): Partial<Record<SeatRole, SeatModelChoice>> {
  const out: Partial<Record<SeatRole, SeatModelChoice>> = {};
  for (const [seatId, roles] of SEAT_MAP) {
    const b = bindings.find((x) => x.seatId === seatId);
    if (!b) continue;
    for (const role of roles) out[role] = { primaryModel: b.primaryModel, fallbackModel: b.fallbackModel, effort: b.effort };
  }
  return out;
}

export interface LivePanelProps {
  copy: LiveCopy; edition: EditionMode; locale: LocaleCode;
  ideaTitle: string; maxLoss: number; dedicatedOwner: string; seatBindings: ModelChannelBinding[];
}

export function LivePanel({ copy, edition, locale, ideaTitle, maxLoss, dedicatedOwner, seatBindings }: LivePanelProps) {
  const [url, setUrl] = useState(() => localStorage.getItem(URL_KEY) ?? DEFAULT_URL);
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? '');
  const [health, setHealth] = useState<ChannelHealth[]>([]);
  const [healthError, setHealthError] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [grill, setGrill] = useState<GrillStatus | null>(null);
  const [answer, setAnswer] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [speaking, setSpeaking] = useState<{ seat: SeatRole; text: string } | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [verdict, setVerdict] = useState<VerdictOrder | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seenIds = useRef(new Set<string>());
  const seq = useRef(0);
  const base = url.replace(/\/+$/, '');

  const request = useCallback(async (path: string, body?: unknown, method: 'GET' | 'POST' = 'POST') => {
    const res = await fetch(base + path, { method, headers: { 'x-arkhe-token': token, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`) as Error & { data?: unknown };
      err.data = data;
      throw err;
    }
    return data;
  }, [base, token]);

  const push = (body: RowBody) => setRows((prev) => [...prev, { ...body, key: `r${seq.current++}` }]);

  // 通道健康：填好 token 后每 10 秒轮询一次，卸载时清掉定时器。
  useEffect(() => {
    if (!token) return setHealth([]);
    let alive = true;
    const poll = async () => {
      try {
        const list = await request('/api/channels/health', undefined, 'GET');
        if (alive) { setHealth(list); setHealthError(''); }
      } catch (e) {
        if (alive) setHealthError((e as Error).message);
      }
    };
    void poll();
    const timer = setInterval(poll, HEALTH_INTERVAL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [token, request]);

  // 推演流：/run 之后订阅 SSE；断线由浏览器自动重连并带 Last-Event-ID，这里按事件 id 去重。
  useEffect(() => {
    if (!streaming || !sessionId) return;
    const es = new EventSource(`${base}/api/sessions/${sessionId}/events?token=${encodeURIComponent(token)}`);
    es.onmessage = (e: MessageEvent) => {
      let ev: ServerEvent;
      try { ev = JSON.parse(e.data); } catch { push({ kind: 'error', code: 'bad-event', message: String(e.data).slice(0, 120) }); return; }
      // seat.delta 帧没有 id，按规范 lastEventId 会沿用上一个事件的 id，所以只对落库事件去重。
      const id = e.lastEventId;
      if (ev.type !== 'seat.delta' && id) { if (seenIds.current.has(id)) return; seenIds.current.add(id); }
      switch (ev.type) {
        case 'state': push({ kind: 'state', from: ev.from, to: ev.to }); setSuspended(ev.to === 'suspended'); if (ev.to === 'suspended') setSpeaking(null); break;
        case 'seat.start': push({ kind: 'start', seat: ev.seat, channel: ev.channel, round: ev.round }); setSpeaking({ seat: ev.seat, text: '' }); break;
        case 'seat.delta': setSpeaking((p) => ({ seat: ev.seat, text: (p?.seat === ev.seat ? p.text : '') + ev.text })); break;
        case 'seat.done':
          push({ kind: 'done', seat: ev.utterance.seat, stance: ev.utterance.stance, claim: ev.utterance.claim.slice(0, 120) });
          setSpeaking((p) => (p?.seat === ev.utterance.seat ? null : p));
          break;
        case 'gate.reject': push({ kind: 'reject', seat: ev.seat, attempt: ev.attempt, reasons: ev.reasons }); break;
        case 'channel.degraded': push({ kind: 'degraded', seat: ev.seat, from: ev.from, to: ev.to, reason: ev.reason }); break;
        case 'verdict': setVerdict(ev.order); setSpeaking(null); setStreaming(false); break; // 总管不发 seat.done，这里清掉它的实时文本
        case 'error': push({ kind: 'error', code: ev.code, message: ev.message }); break;
      }
    };
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setError('SSE closed'); };
    return () => es.close();
  }, [streaming, sessionId, base, token]);

  // 所有请求失败（网络错误、非 2xx）都把服务端 error 字段或状态码显示出来，不吞掉。
  const act = async (fn: () => Promise<void>, onError?: (e: Error & { data?: unknown }) => void) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { onError?.(e as Error & { data?: unknown }); setError((e as Error).message); } finally { setBusy(false); }
  };

  const createSession = () => act(async () => {
    const s = await request('/api/sessions', { edition, locale, idea: ideaTitle, seatModels: toServerSeatModels(seatBindings) });
    setStreaming(false); // 关掉旧 EventSource
    seenIds.current.clear();
    setRows([]);
    setSpeaking(null);
    setVerdict(null);
    setSuspended(false);
    setSessionId(s.id);
    setGrill(await request(`/api/sessions/${s.id}/grill`, {}));
  });

  const syncCharter = async () => setGrill(await request(`/api/sessions/${sessionId}/grill`, { stopLossCny: maxLoss, owner: dedicatedOwner }));

  // 先落下答案状态，再同步止损线/责任人；同步失败时界面停在“已答完”，可改表单后点重新同步
  const submitAnswer = () => act(async () => {
    const g = await request(`/api/sessions/${sessionId}/grill`, { answer });
    setAnswer('');
    setGrill(g);
    if (g.nextQuestion === null) await syncCharter();
  });

  const startRun = () => act(async () => {
    await request(`/api/sessions/${sessionId}/run`, {});
    setStreaming(true);
  }, (e) => {
    const data = e.data as GrillStatus | undefined;
    if (data && typeof data.clarity === 'number') setGrill(data); // 409：清晰度不够，回填服务端返回的 blockers
  });

  const resume = () => act(async () => {
    await request(`/api/sessions/${sessionId}/resume`, {});
    setSuspended(false);
  });

  const canRun = !!sessionId && !!grill && grill.blockers.length === 0 && !streaming && !verdict;
  const clarityPct = grill ? Math.round(grill.clarity * 100) : 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title"><Server size={15} /> {copy.title}</div>
        <span className={`tag ${healthError ? 'tag-danger' : 'tag-ok'}`}>{copy.health}</span>
      </div>
      <label className="field-label">{copy.serverUrl}</label>
      <input className="text-input" value={url} onChange={(e) => { setUrl(e.target.value); localStorage.setItem(URL_KEY, e.target.value); }} />
      <label className="field-label">{copy.token}</label>
      <input className="text-input" type="password" value={token} onChange={(e) => { setToken(e.target.value); sessionStorage.setItem(TOKEN_KEY, e.target.value); }} />
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '9px' }}>{copy.tokenHint}</div>
      <div style={FLEX}>
        {health.map((h) => (
          <span key={h.id} className={`tag ${h.state === 'closed' ? 'tag-ok' : h.state === 'half_open' ? 'tag-warn' : 'tag-danger'}`} title={h.lastError ?? ''}>{h.id} · {h.state}</span>
        ))}
        {healthError && <span className="tag tag-danger">{healthError}</span>}
      </div>
      <div style={FLEX}>
        <button type="button" className="seg-btn active" disabled={busy || !token} onClick={createSession}>{copy.create}</button>
        <button type="button" className="seg-btn" disabled={!canRun || busy} onClick={startRun}><Play size={13} /> {copy.run}</button>
        {suspended && <button type="button" className="seg-btn" disabled={busy} onClick={resume}><RefreshCw size={13} /> {copy.resume}</button>}
      </div>

      {grill && (
        <div className="mini-card">
          <div className="field-label">{copy.clarity} · {clarityPct}%</div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${clarityPct}%`, background: grill.blockers.length ? 'var(--danger)' : 'var(--ok)' }} /></div>
          {grill.nextQuestion && <div style={{ ...LINE, fontWeight: 600, marginBottom: '6px' }}>{grill.nextQuestion}</div>}
          {grill.blockers.map((b, i) => <div key={i} className="tag tag-danger" style={BLOCK}>{b}</div>)}
          {!grill.nextQuestion && !streaming && !verdict && (
            <button type="button" className="seg-btn" disabled={busy} onClick={() => act(syncCharter)}><RefreshCw size={13} /> {copy.resync}</button>
          )}
          {grill.nextQuestion && (
            <>
              <label className="field-label">{copy.answer}</label>
              <textarea className="text-area" value={answer} onChange={(e) => setAnswer(e.target.value)} />
              <button type="button" className="seg-btn" disabled={busy || !answer.trim()} onClick={submitAnswer}><Send size={13} /> {copy.submit}</button>
            </>
          )}
        </div>
      )}

      {speaking && (
        <div className="mini-card">
          <div className="field-label">{copy.speaking} · {copy.seatNames[speaking.seat]}</div>
          <div style={{ ...LINE, whiteSpace: 'pre-wrap' }}>{speaking.text}</div>
        </div>
      )}

      {rows.length > 0 && (
        <>
          <div className="field-label">{copy.stream}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto' }}>{rows.map((r) => renderRow(r, copy))}</div>
        </>
      )}

      {verdict && (
        <div className="mini-card" style={{ marginTop: '8px' }}>
          <div className="panel-head">
            <div className="panel-title">{copy.verdictTitle}</div>
            <span className={`tag ${verdictTagClass(verdict.verdict)}`}>{copy.verdictNames[verdict.verdict]}</span>
          </div>
          <div className="kpi-row">
            <Kpi label={copy.score} value={verdict.quant ? verdict.quant.score.toFixed(1) : '—'} />
            <Kpi label={copy.stopLoss} value={verdict.stopLossCny.toLocaleString()} small />
            <Kpi label={copy.owner} value={verdict.owner} small />
          </div>
          <div className="kpi-row" style={{ marginBottom: 0 }}>
            <Kpi label={copy.review} value={`T+30 ${verdict.reviewDates.t30} / T+90 ${verdict.reviewDates.t90}`} small />
            <Kpi label={copy.dissents} value={String(verdict.dissents.length)} />
            <Kpi label={copy.predictions} value={String(verdict.predictions.length)} />
          </div>
        </div>
      )}

      {error && <div className="tag tag-danger" style={{ ...BLOCK, marginTop: '8px', whiteSpace: 'pre-wrap' }}>{error}</div>}
    </section>
  );
}

function Kpi({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return <div className="kpi-box"><div className="kpi-label">{label}</div><div className="kpi-num" style={small ? LINE : undefined}>{value}</div></div>;
}

function verdictTagClass(v: VerdictOrder['verdict']): string {
  return v === 'go' ? 'tag-ok' : v === 'pilot' ? 'tag-accent' : v === 'watch' ? 'tag-warn' : 'tag-danger';
}

function renderRow(r: Row, copy: LiveCopy) {
  const seat = (s: SeatRole) => copy.seatNames[s];
  switch (r.kind) {
    case 'state': return <div key={r.key} className="tag tag-accent">{r.from} → {r.to}</div>;
    case 'start': return <div key={r.key} style={LINE}><strong>{seat(r.seat)}</strong> · {r.channel} · R{r.round}</div>;
    case 'done': return <div key={r.key} style={LINE}><strong>{seat(r.seat)}</strong> <span className="tag tag-ok">{r.stance}</span> {r.claim}</div>;
    case 'reject': return <div key={r.key} style={LINE}><span className="tag tag-warn">{seat(r.seat)} #{r.attempt}</span> {r.reasons.join('; ')}</div>;
    case 'degraded':
      return <div key={r.key} style={LINE}><span className={`tag ${r.to === null ? 'tag-danger' : 'tag-warn'}`}>{seat(r.seat)}: {r.from} → {r.to ?? copy.allDown}</span> {r.reason}</div>;
    case 'error': return <div key={r.key} className="tag tag-danger">{r.code}: {r.message}</div>;
  }
}
