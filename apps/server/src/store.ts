// SQLite 持久化（node:sqlite，无第三方依赖）。事件只追加；裁决后会话快照冻结；预测锁定后不可改。
import { DatabaseSync } from 'node:sqlite';
import { calibrateK, DEFAULT_CALIBRATION_K } from '@arkhe/core-engine';
import type { Orchestration } from '@arkhe/core-engine/orchestrator';
import {
  defaultCoreSeats,
  type AudienceDraft, type Edition, type HoldoutQuestion, type HumanOpinion, type Locale, type PersonaCard,
  type Prediction, type SeatId, type SeatRebuttalRecord, type SeatSpec, type ServerEvent,
  type SessionSource, type SessionState, type StoredPersona, type Verdict,
} from '@arkhe/shared-contracts';
import type { SeatModelChoice } from '@arkhe/seat-runtime';

export interface SessionRow {
  id: string; edition: Edition; locale: Locale; idea: string;
  stopLossCny: number; owner: string; answers: string[]; orch: Orchestration | null;
  /** 会话创建时随请求带来的席位自选模型，创建后不再改 */
  seatModels: Partial<Record<SeatId, SeatModelChoice>>;
  /** 会话来源：web（默认）或 mcp */
  source: SessionSource;
  /** 本次会话的完整席位定义（9 核心席位 + 0..3 列席顾问） */
  seats: SeatSpec[];
  /** 目标人群模拟配置（默认 null 即 mode='off'） */
  audience: AudienceDraft | null;
  /** 团队真人同场盲投意见列表 */
  humanOpinions: HumanOpinion[];
}

export interface AudienceCalibrationEntry {
  at: number;
  kBefore: number;
  kAfter: number;
  kObs: number;
  n: number;
  predictionId?: string;
}

export interface AudienceCalibrationRow {
  scope: string;
  k: number;
  n: number;
  updatedAt: number;
  history: AudienceCalibrationEntry[];
}

export interface SessionSummary {
  id: string;
  idea: string;
  state: SessionState;
  updatedAt: number;
  verdict: Verdict | null;
  source: SessionSource;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, edition TEXT NOT NULL, locale TEXT NOT NULL, idea TEXT NOT NULL,
  stop_loss REAL NOT NULL DEFAULT 0, owner TEXT NOT NULL DEFAULT '', answers TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'grilling', orch TEXT, seat_models TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'web', seats TEXT NOT NULL DEFAULT '[]',
  audience TEXT, human_opinions_json TEXT NOT NULL DEFAULT '[]');
DROP TRIGGER IF EXISTS sessions_frozen;
CREATE TRIGGER sessions_frozen BEFORE UPDATE OF edition, locale, idea, stop_loss, owner, answers, state, orch, seat_models, source, seats, audience ON sessions WHEN OLD.state = 'issued'
  BEGIN SELECT RAISE(ABORT, 'session issued: snapshot frozen'); END;
CREATE TABLE IF NOT EXISTS events(session_id TEXT NOT NULL, id INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(session_id, id));
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TABLE IF NOT EXISTS predictions(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, seat TEXT, statement TEXT NOT NULL, prob REAL NOT NULL,
  locked_at INTEGER NOT NULL, due_at INTEGER NOT NULL, outcome INTEGER, resolved_at INTEGER);
CREATE TRIGGER IF NOT EXISTS predictions_locked BEFORE UPDATE OF prob, statement, locked_at, due_at ON predictions
  BEGIN SELECT RAISE(ABORT, 'prediction locked'); END;
CREATE TABLE IF NOT EXISTS audience_calibration(
  scope TEXT PRIMARY KEY, k REAL NOT NULL, n INTEGER NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0,
  history TEXT NOT NULL DEFAULT '[]');
INSERT OR IGNORE INTO audience_calibration(scope, k, n, updated_at, history) VALUES ('global', 0.5, 0, 0, '[]');
CREATE TABLE IF NOT EXISTS personas(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL,
  card_json TEXT NOT NULL, holdout_json TEXT NOT NULL,
  fidelity_pct REAL, low_fidelity_warning INTEGER NOT NULL DEFAULT 0,
  disclaimer TEXT, consent_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS session_rebuttals(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
`;

export class Store {
  readonly db: DatabaseSync;
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL;' + SCHEMA);
    // 旧库没有 seat_models / updated_at / source / seats / audience / human_opinions_json 列：幂等补齐。
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN seat_models TEXT NOT NULL DEFAULT '{}'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'web'"); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN seats TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN audience TEXT'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN human_opinions_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec("ALTER TABLE audience_calibration ADD COLUMN history TEXT NOT NULL DEFAULT '[]'"); } catch {}
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  create(
    r: Omit<SessionRow, 'answers' | 'orch' | 'source' | 'seats' | 'audience' | 'humanOpinions'> & { source?: SessionSource; seats?: SeatSpec[]; audience?: AudienceDraft | null },
    updatedAt = Date.now(),
  ) {
    const seats = r.seats?.length ? r.seats : defaultCoreSeats(r.locale, r.edition);
    this.db.prepare('INSERT INTO sessions(id, edition, locale, idea, stop_loss, owner, seat_models, updated_at, source, seats, audience) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.id, r.edition, r.locale, r.idea, r.stopLossCny, r.owner, JSON.stringify(r.seatModels), updatedAt, r.source ?? 'web', JSON.stringify(seats), r.audience ? JSON.stringify(r.audience) : null);
  }

  list(): SessionSummary[] {
    const rows = this.db.prepare('SELECT id, idea, state, updated_at, orch, source FROM sessions ORDER BY updated_at DESC, rowid DESC').all() as {
      id: string; idea: string; state: SessionState; updated_at: number; orch: string | null; source: SessionSource;
    }[];
    return rows.map(r => {
      const orch = r.orch ? JSON.parse(r.orch) as Orchestration : null;
      return {
        id: r.id,
        idea: r.idea,
        state: r.state,
        updatedAt: r.updated_at,
        verdict: orch?.order?.verdict ?? null,
        source: r.source ?? 'web',
      };
    });
  }

  get(id: string): SessionRow | undefined {
    const r = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!r) return undefined;
    const parsedSeats = r.seats ? JSON.parse(r.seats) as SeatSpec[] : [];
    const seats = Array.isArray(parsedSeats) && parsedSeats.length ? parsedSeats : defaultCoreSeats(r.locale, r.edition);
    let humanOpinions: HumanOpinion[] = [];
    if (r.human_opinions_json) {
      try {
        const parsed = JSON.parse(r.human_opinions_json);
        if (Array.isArray(parsed)) humanOpinions = parsed as HumanOpinion[];
      } catch {}
    }
    return {
      id: r.id, edition: r.edition, locale: r.locale, idea: r.idea, stopLossCny: r.stop_loss, owner: r.owner,
      answers: JSON.parse(r.answers), orch: r.orch ? JSON.parse(r.orch) : null, seatModels: JSON.parse(r.seat_models),
      source: (r.source as SessionSource) ?? 'web',
      seats,
      audience: r.audience ? (JSON.parse(r.audience) as AudienceDraft) : null,
      humanOpinions,
    };
  }

  addHumanOpinion(sessionId: string, opinion: HumanOpinion): HumanOpinion[] {
    const cur = this.getHumanOpinions(sessionId);
    const next = [...cur, opinion];
    this.db.prepare('UPDATE sessions SET human_opinions_json = ? WHERE id = ?')
      .run(JSON.stringify(next), sessionId);
    return next;
  }

  getHumanOpinions(sessionId: string): HumanOpinion[] {
    const row = this.db.prepare('SELECT human_opinions_json FROM sessions WHERE id = ?').get(sessionId) as { human_opinions_json?: string } | undefined;
    if (!row?.human_opinions_json) return [];
    try {
      const parsed = JSON.parse(row.human_opinions_json);
      return Array.isArray(parsed) ? (parsed as HumanOpinion[]) : [];
    } catch {
      return [];
    }
  }

  addRebuttal(sessionId: string, rebuttal: SeatRebuttalRecord<SeatId>): SeatRebuttalRecord<SeatId>[] {
    this.db.prepare('INSERT INTO session_rebuttals(id, session_id, data, created_at) VALUES (?, ?, ?, ?)')
      .run(rebuttal.id, sessionId, JSON.stringify(rebuttal), rebuttal.createdAt);
    return this.getRebuttals(sessionId);
  }

  getRebuttals(sessionId: string): SeatRebuttalRecord<SeatId>[] {
    const rows = this.db.prepare('SELECT data FROM session_rebuttals WHERE session_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(sessionId) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as SeatRebuttalRecord<SeatId>);
  }

  private mapPersonaRow(row: Record<string, any>): StoredPersona {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      card: JSON.parse(row.card_json) as PersonaCard,
      holdoutQuestions: JSON.parse(row.holdout_json) as HoldoutQuestion[],
      ...(row.fidelity_pct !== null && row.fidelity_pct !== undefined ? { fidelityPct: Number(row.fidelity_pct) } : {}),
      ...(row.low_fidelity_warning ? { lowFidelityWarning: true } : { lowFidelityWarning: false }),
      ...(row.disclaimer ? { disclaimer: String(row.disclaimer) } : {}),
      consentConfirmed: Boolean(row.consent_confirmed),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  savePersona(p: StoredPersona): void {
    this.db.prepare(
      'INSERT INTO personas(id, name, slug, card_json, holdout_json, fidelity_pct, low_fidelity_warning, disclaimer, consent_confirmed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      p.id, p.name, p.slug, JSON.stringify(p.card), JSON.stringify(p.holdoutQuestions),
      p.fidelityPct ?? null, p.lowFidelityWarning ? 1 : 0, p.disclaimer ?? null,
      p.consentConfirmed ? 1 : 0, p.createdAt, p.updatedAt,
    );
  }

  listPersonas(): StoredPersona[] {
    const rows = this.db.prepare('SELECT * FROM personas ORDER BY updated_at DESC, rowid DESC').all() as Record<string, any>[];
    return rows.map((r) => this.mapPersonaRow(r));
  }

  getPersona(id: string): StoredPersona | undefined {
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ?').get(id) as Record<string, any> | undefined;
    return row ? this.mapPersonaRow(row) : undefined;
  }

  updatePersonaVerification(
    id: string,
    holdoutQuestions: HoldoutQuestion[],
    fidelityPct: number,
    lowFidelityWarning: boolean,
    disclaimer: string | undefined,
    updatedAt: number,
  ): StoredPersona | undefined {
    const r = this.db.prepare(
      'UPDATE personas SET holdout_json = ?, fidelity_pct = ?, low_fidelity_warning = ?, disclaimer = ?, updated_at = ? WHERE id = ?',
    ).run(JSON.stringify(holdoutQuestions), fidelityPct, lowFidelityWarning ? 1 : 0, disclaimer ?? null, updatedAt, id);
    if (r.changes === 0) return undefined;
    return this.getPersona(id);
  }

  saveAudience(id: string, audience: AudienceDraft | null, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET audience = ?, updated_at = ? WHERE id = ?')
      .run(audience ? JSON.stringify(audience) : null, updatedAt, id);
  }

  saveSeats(id: string, seats: SeatSpec[], seatModels: Partial<Record<SeatId, SeatModelChoice>>, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET seats = ?, seat_models = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(seats), JSON.stringify(seatModels), updatedAt, id);
  }

  getAudienceCalibration(scope = 'global'): AudienceCalibrationRow {
    const row = this.db.prepare('SELECT scope, k, n, updated_at, history FROM audience_calibration WHERE scope = ?').get(scope) as {
      scope: string; k: number; n: number; updated_at: number; history?: string;
    } | undefined;
    if (!row) return { scope, k: DEFAULT_CALIBRATION_K, n: 0, updatedAt: 0, history: [] };
    let history: AudienceCalibrationEntry[] = [];
    if (row.history) {
      try {
        const parsed = JSON.parse(row.history);
        if (Array.isArray(parsed)) history = parsed as AudienceCalibrationEntry[];
      } catch {}
    }
    return { scope: row.scope, k: row.k, n: row.n, updatedAt: row.updated_at, history };
  }

  updateAudienceCalibration(
    kObs: number,
    nObs: number,
    scope = 'global',
    updatedAt = Date.now(),
    predictionId?: string,
  ): AudienceCalibrationRow {
    const cur = this.getAudienceCalibration(scope);
    const nextK = calibrateK(cur.k, kObs, nObs);
    const safeN = Math.max(0, Math.floor(nObs));
    const nextN = cur.n + safeN;
    const entry: AudienceCalibrationEntry = {
      at: updatedAt,
      kBefore: cur.k,
      kAfter: nextK,
      kObs,
      n: safeN,
      ...(predictionId ? { predictionId } : {}),
    };
    const history = [...cur.history, entry];
    this.db.prepare(
      'INSERT INTO audience_calibration(scope, k, n, updated_at, history) VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope) DO UPDATE SET k = excluded.k, n = excluded.n, updated_at = excluded.updated_at, history = excluded.history',
    ).run(scope, nextK, nextN, updatedAt, JSON.stringify(history));
    return { scope, k: nextK, n: nextN, updatedAt, history };
  }

  saveGrill(id: string, answers: string[], stopLossCny: number, owner: string, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET answers = ?, stop_loss = ?, owner = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(answers), stopLossCny, owner, updatedAt, id);
  }

  saveOrch(id: string, o: Orchestration, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET state = ?, orch = ?, updated_at = ? WHERE id = ?')
      .run(o.state, JSON.stringify(o), updatedAt, id);
  }

  /** 返回该会话内单调递增的事件 id（SSE 的 Last-Event-ID） */
  append(sessionId: string, ev: ServerEvent<SeatId>): number {
    const { n } = this.db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM events WHERE session_id = ?').get(sessionId) as { n: number };
    this.db.prepare('INSERT INTO events(session_id, id, data) VALUES (?, ?, ?)').run(sessionId, n, JSON.stringify(ev));
    return n;
  }

  eventsAfter(sessionId: string, after: number): { id: number; data: string }[] {
    return this.db.prepare('SELECT id, data FROM events WHERE session_id = ? AND id > ? ORDER BY id')
      .all(sessionId, after) as { id: number; data: string }[];
  }

  /** 进行中（已初始化 orch 且非 issued / suspended）的会话：重启后恢复模拟或重发 pending 调用 */
  active(): string[] {
    return (this.db.prepare(`SELECT id FROM sessions WHERE orch IS NOT NULL AND state NOT IN ('issued', 'suspended')`)
      .all() as { id: string }[]).map(r => r.id);
  }

  getPrediction(id: string): Prediction<SeatId> | undefined {
    const p = this.db.prepare('SELECT * FROM predictions WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!p) return undefined;
    return {
      id: p.id, sessionId: p.session_id, ...(p.seat ? { seat: p.seat } : {}), statement: p.statement, prob: p.prob,
      lockedAt: p.locked_at, dueAt: p.due_at,
      ...(p.outcome !== null && p.outcome !== undefined ? { outcome: p.outcome } : {}),
      ...(p.resolved_at !== null && p.resolved_at !== undefined ? { resolvedAt: p.resolved_at } : {}),
    };
  }

  /** 只能回填一次；返回 undefined 表示不存在或已回填 */
  resolvePrediction(id: string, outcome: 0 | 1, now: number): Prediction<SeatId> | undefined {
    const r = this.db.prepare('UPDATE predictions SET outcome = ?, resolved_at = ? WHERE id = ? AND outcome IS NULL').run(outcome, now, id);
    if (r.changes === 0) return undefined;
    const p = this.db.prepare('SELECT * FROM predictions WHERE id = ?').get(id) as Record<string, any>;
    return {
      id: p.id, sessionId: p.session_id, ...(p.seat ? { seat: p.seat } : {}), statement: p.statement, prob: p.prob,
      lockedAt: p.locked_at, dueAt: p.due_at, outcome: p.outcome, resolvedAt: p.resolved_at,
    };
  }

  insertPredictions(ps: readonly Prediction<SeatId>[]) {
    const ins = this.db.prepare('INSERT INTO predictions(id, session_id, seat, statement, prob, locked_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const p of ps) ins.run(p.id, p.sessionId, p.seat ?? null, p.statement, p.prob, p.lockedAt, p.dueAt);
  }
}
