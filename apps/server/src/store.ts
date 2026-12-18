// SQLite 持久化（node:sqlite，无第三方依赖）。事件只追加；裁决后会话快照冻结；预测锁定后不可改。
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  calibrateK,
  DEFAULT_CALIBRATION_K,
  type GroundingBrief,
  type RsiCandidatePatch,
  type RsiIterationReport,
} from '@arkhe/core-engine';
import type { Orchestration } from '@arkhe/core-engine/orchestrator';
import {
  defaultCoreSeats,
  type AudienceDraft, type BlindVoteBallot, type BusinessTemplateId, type ChatRoomReplyRecord, type CoachNote, type CoachPreference, type DataFeedAttachment, type Edition, type ForkPremise, type GuideTurn, type HoldBaseline, type HumanOpinion, type Locale,
  type M33ServerEvent, type MaturityStage, type MidRunNote, type NegotiationRehearsal, type OrcadSessionLink, type PartnerNegotiationProfile, type PersonaCard, type PersonaSeatTier, type Prediction, type RoomChatMessage, type RoomParticipant, type RoomParticipantPermission, type SeatId, type SeatRebuttalRecord,
  type SeatSpec, type ServerEvent, type SessionLedgerState, type SessionMode, type SessionSource, type SessionState, type Verdict, type WhiteboardSnapshot,
} from '@arkhe/shared-contracts';
import type { StoredBlindVoteRound } from '@arkhe/core-engine';
import type { SeatModelChoice } from '@arkhe/seat-runtime';
import type {
  HoldoutVerificationResult,
  ServerHoldoutQuestion,
  ServerStoredPersona,
} from './personaHoldout.js';

export type ExtendedServerEvent =
  | ServerEvent<SeatId>
  | M33ServerEvent
  | { type: 'session.grounded'; groundingBrief: GroundingBrief };

export interface RoomInviteRow {
  id: string;
  sessionId: string;
  token: string;
  shortCode: string;
  label?: string;
  defaultPermission: RoomParticipantPermission;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  usedById: string | null;
  usedByName: string | null;
  revokedAt: number | null;
}

export interface RoomParticipantRow extends RoomParticipant {
  accessToken: string;
  kickedAt: number | null;
}

export interface PartnerSurveyRow {
  id: string;
  personaId: string;
  personaName: string;
  token: string;
  locale?: Locale;
  teamChoices?: Record<string, 0 | 1>;
  answersJson?: string | null;
  divergenceJson?: string | null;
  createdAt: number;
  expiresAt: number;
  submittedAt: number | null;
}

export interface WorkspaceTokenRow {
  token: string;
  workspaceId: string;
  workspaceCode: string;
  createdAt: number;
  expiresAt: number;
}

export interface ShareBriefRow {
  id: string;
  token: string;
  sessionId: string;
  maskAmounts: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface SessionWhiteboardRow {
  sessionId: string;
  ydocState: Uint8Array | null;
  sceneJson: string | null;
  snapshot: WhiteboardSnapshot | null;
  updatedAt: number;
}

export interface PromotedRsiPatchRecord extends RsiCandidatePatch {
  promotedAt: number;
}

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
  /** 会话模式：business_pitch（默认兼容）或 open_inquiry（开放式专家思考） */
  mode: SessionMode;
  /** 开放模式 Co-STORM 动态引导记录 */
  guide: GuideTurn[];
  /** 反事实分叉来源父会话 ID */
  parentId: string | null;
  /** 反事实分叉前提 */
  premise: ForkPremise | null;
  /** 推演中真人插话记录 */
  humanNotes: MidRunNote[];
  /** 是否由用户显式自定义席位（true 时自动分诊不再覆盖席位） */
  customSeats: boolean;
  /** 信息缺口外部补数与权威经管语料摘要 */
  groundingBrief: GroundingBrief | null;
  /** 会话发起人身份标识（用于私密心智锦囊服务端身份过滤） */
  initiatorId: string;
  /** 静默匹配或用户切换的 7 大生意模板 ID */
  businessTemplateId: BusinessTemplateId | null;
  /** M3.5 阶段深度（0->0.1 / 0.1->1 / 1->10） */
  maturityStage: MaturityStage | null;
  /** M3.5 「如果不做这事，守好老本行」对照基准 */
  holdBaseline: HoldBaseline | null;
  /** M3.5 12 小工具持久化单账本（含多币种与汇率） */
  ledgerState: SessionLedgerState | null;
  /** M3.5 所属隔离工作区 ID（默认 'default'） */
  workspaceId: string;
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
  mode?: SessionMode;
  parentId?: string;
  premise?: ForkPremise;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, edition TEXT NOT NULL, locale TEXT NOT NULL, idea TEXT NOT NULL,
  stop_loss REAL NOT NULL DEFAULT 0, owner TEXT NOT NULL DEFAULT '', answers TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'grilling', orch TEXT, seat_models TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'web', seats TEXT NOT NULL DEFAULT '[]',
  audience TEXT, human_opinions_json TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'business_pitch', guide_json TEXT NOT NULL DEFAULT '[]',
  parent_id TEXT, premise_json TEXT, human_notes_json TEXT NOT NULL DEFAULT '[]',
  custom_seats INTEGER NOT NULL DEFAULT 0, grounding_json TEXT,
  initiator_id TEXT NOT NULL DEFAULT 'initiator-local', business_template_id TEXT,
  maturity_stage TEXT, hold_baseline_json TEXT, ledger_json TEXT,
  workspace_id TEXT NOT NULL DEFAULT 'default');
DROP TRIGGER IF EXISTS sessions_frozen;
CREATE TRIGGER sessions_frozen BEFORE UPDATE OF edition, locale, idea, stop_loss, owner, answers, state, orch, seat_models, source, seats, audience, custom_seats ON sessions WHEN OLD.state = 'issued'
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
  option_swap_json TEXT NOT NULL DEFAULT '{}',
  verification_meta_json TEXT,
  fidelity_pct REAL, low_fidelity_warning INTEGER NOT NULL DEFAULT 0,
  disclaimer TEXT, consent_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS session_rebuttals(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rsi_runs(
  id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rsi_promoted_patches(
  id TEXT PRIMARY KEY, promoted_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS session_chat_replies(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, reply_json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS session_orcad_links(
  session_id TEXT PRIMARY KEY, link_json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS session_coach_notes(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, initiator_id TEXT NOT NULL,
  data_json TEXT NOT NULL, dismissed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS user_preferences(
  key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS room_invites(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, token TEXT UNIQUE NOT NULL, short_code TEXT NOT NULL,
  label TEXT, default_permission TEXT NOT NULL DEFAULT 'read_only',
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  used_at INTEGER, used_by_id TEXT, used_by_name TEXT, revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS room_participants(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, display_name TEXT NOT NULL, role_title TEXT,
  role TEXT NOT NULL DEFAULT 'guest_human', permission TEXT NOT NULL DEFAULT 'read_only',
  access_token TEXT UNIQUE NOT NULL, joined_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, kicked_at INTEGER);
CREATE TABLE IF NOT EXISTS room_messages(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS blind_vote_rounds(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, question TEXT NOT NULL, duration_sec INTEGER NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open',
  started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, revealed_at INTEGER, created_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blind_vote_ballots(
  round_id TEXT NOT NULL, voter_id TEXT NOT NULL, voter_name TEXT NOT NULL, role_title TEXT,
  stance TEXT NOT NULL, reason TEXT NOT NULL, confidence INTEGER NOT NULL DEFAULT 3, submitted_at INTEGER NOT NULL,
  PRIMARY KEY(round_id, voter_id));
CREATE TABLE IF NOT EXISTS session_data_feeds(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, data_json TEXT NOT NULL, uploaded_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS partner_surveys(
  id TEXT PRIMARY KEY, persona_id TEXT NOT NULL, persona_name TEXT NOT NULL, token TEXT UNIQUE NOT NULL,
  locale TEXT NOT NULL DEFAULT 'zh-CN',
  team_choices_json TEXT, answers_json TEXT, divergence_json TEXT,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, submitted_at INTEGER);
CREATE TABLE IF NOT EXISTS negotiation_rehearsals(
  id TEXT PRIMARY KEY, session_id TEXT, persona_id TEXT NOT NULL, data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces(
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, passcode_hash TEXT NOT NULL, salt TEXT NOT NULL,
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspace_tokens(
  token TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, workspace_code TEXT NOT NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS share_briefs(
  id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, session_id TEXT NOT NULL,
  mask_amounts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS session_whiteboards(
  session_id TEXT PRIMARY KEY, ydoc_state BLOB, scene_json TEXT, updated_at INTEGER NOT NULL DEFAULT 0,
  snapshot_json TEXT);
`;

export class Store {
  readonly db: DatabaseSync;
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;' + SCHEMA);
    // 旧库没有 seat_models / updated_at / source / seats / audience / human_opinions_json 列：幂等补齐。
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN seat_models TEXT NOT NULL DEFAULT '{}'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'web'"); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN seats TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN audience TEXT'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN human_opinions_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'business_pitch'"); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN guide_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN parent_id TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN premise_json TEXT'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN human_notes_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN custom_seats INTEGER DEFAULT 0'); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN grounding_json TEXT'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN initiator_id TEXT NOT NULL DEFAULT 'initiator-local'"); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN business_template_id TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN maturity_stage TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN hold_baseline_json TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE sessions ADD COLUMN ledger_json TEXT'); } catch {}
    try { this.db.exec("ALTER TABLE sessions ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default'"); } catch {}
    try { this.db.exec("ALTER TABLE partner_surveys ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh-CN'"); } catch {}
    try { this.db.exec("ALTER TABLE audience_calibration ADD COLUMN history TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.db.exec("ALTER TABLE personas ADD COLUMN option_swap_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
    try { this.db.exec('ALTER TABLE personas ADD COLUMN verification_meta_json TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE personas ADD COLUMN negotiation_profile_json TEXT'); } catch {}
    try { this.db.exec('ALTER TABLE session_whiteboards ADD COLUMN snapshot_json TEXT'); } catch {}
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  create(
    r: Omit<SessionRow, 'answers' | 'orch' | 'source' | 'seats' | 'audience' | 'humanOpinions' | 'mode' | 'guide' | 'parentId' | 'premise' | 'humanNotes' | 'customSeats' | 'groundingBrief' | 'initiatorId' | 'businessTemplateId' | 'maturityStage' | 'holdBaseline' | 'ledgerState' | 'workspaceId'> & {
      source?: SessionSource;
      seats?: SeatSpec[];
      audience?: AudienceDraft | null;
      mode?: SessionMode;
      guide?: GuideTurn[];
      parentId?: string | null;
      premise?: ForkPremise | null;
      humanNotes?: MidRunNote[];
      answers?: string[];
      customSeats?: boolean;
      groundingBrief?: GroundingBrief | null;
      initiatorId?: string;
      businessTemplateId?: BusinessTemplateId | null;
      maturityStage?: MaturityStage | null;
      holdBaseline?: HoldBaseline | null;
      ledgerState?: SessionLedgerState | null;
      workspaceId?: string;
    },
    updatedAt = Date.now(),
  ) {
    const seats = r.seats?.length ? r.seats : defaultCoreSeats(r.locale, r.edition);
    this.db.prepare(
      'INSERT INTO sessions(id, edition, locale, idea, stop_loss, owner, answers, seat_models, updated_at, source, seats, audience, mode, guide_json, parent_id, premise_json, human_notes_json, custom_seats, grounding_json, initiator_id, business_template_id, maturity_stage, hold_baseline_json, ledger_json, workspace_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      r.id, r.edition, r.locale, r.idea, r.stopLossCny, r.owner,
      JSON.stringify(r.answers ?? []),
      JSON.stringify(r.seatModels),
      updatedAt,
      r.source ?? 'web',
      JSON.stringify(seats),
      r.audience ? JSON.stringify(r.audience) : null,
      r.mode ?? 'business_pitch',
      JSON.stringify(r.guide ?? []),
      r.parentId ?? null,
      r.premise ? JSON.stringify(r.premise) : null,
      JSON.stringify(r.humanNotes ?? []),
      r.customSeats ? 1 : 0,
      r.groundingBrief ? JSON.stringify(r.groundingBrief) : null,
      r.initiatorId?.trim() || 'initiator-local',
      r.businessTemplateId ?? null,
      r.maturityStage ?? null,
      r.holdBaseline ? JSON.stringify(r.holdBaseline) : null,
      r.ledgerState ? JSON.stringify(r.ledgerState) : null,
      r.workspaceId?.trim() || 'default',
    );
  }

  countSessions(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM sessions').get() as { count: number } | undefined;
    return Number(row?.count ?? 0);
  }

  list(workspaceId?: string): SessionSummary[] {
    const rows = (workspaceId
      ? this.db.prepare('SELECT id, idea, state, updated_at, orch, source, mode, parent_id, premise_json FROM sessions WHERE workspace_id = ? ORDER BY updated_at DESC, rowid DESC').all(workspaceId)
      : this.db.prepare('SELECT id, idea, state, updated_at, orch, source, mode, parent_id, premise_json FROM sessions ORDER BY updated_at DESC, rowid DESC').all()) as {
      id: string; idea: string; state: SessionState; updated_at: number; orch: string | null; source: SessionSource;
      mode?: SessionMode; parent_id?: string | null; premise_json?: string | null;
    }[];
    return rows.map(r => {
      const orch = r.orch ? JSON.parse(r.orch) as Orchestration : null;
      let premise: ForkPremise | undefined;
      if (r.premise_json) {
        try { premise = JSON.parse(r.premise_json) as ForkPremise; } catch {}
      }
      return {
        id: r.id,
        idea: r.idea,
        state: r.state,
        updatedAt: r.updated_at,
        verdict: orch?.order?.verdict ?? null,
        source: r.source ?? 'web',
        ...(r.mode && r.mode !== 'business_pitch' ? { mode: r.mode } : {}),
        ...(r.parent_id ? { parentId: r.parent_id } : {}),
        ...(premise ? { premise } : {}),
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
    let guide: GuideTurn[] = [];
    if (r.guide_json) {
      try {
        const parsed = JSON.parse(r.guide_json);
        if (Array.isArray(parsed)) guide = parsed as GuideTurn[];
      } catch {}
    }
    let premise: ForkPremise | null = null;
    if (r.premise_json) {
      try { premise = JSON.parse(r.premise_json) as ForkPremise; } catch {}
    }
    let humanNotes: MidRunNote[] = [];
    if (r.human_notes_json) {
      try {
        const parsed = JSON.parse(r.human_notes_json);
        if (Array.isArray(parsed)) humanNotes = parsed as MidRunNote[];
      } catch {}
    }
    let groundingBrief: GroundingBrief | null = null;
    if (r.grounding_json) {
      try { groundingBrief = JSON.parse(r.grounding_json) as GroundingBrief; } catch {}
    }
    let holdBaseline: HoldBaseline | null = null;
    if (r.hold_baseline_json) {
      try { holdBaseline = JSON.parse(r.hold_baseline_json) as HoldBaseline; } catch {}
    }
    let ledgerState: SessionLedgerState | null = null;
    if (r.ledger_json) {
      try { ledgerState = JSON.parse(r.ledger_json) as SessionLedgerState; } catch {}
    }
    return {
      id: r.id, edition: r.edition, locale: r.locale, idea: r.idea, stopLossCny: r.stop_loss, owner: r.owner,
      answers: JSON.parse(r.answers), orch: r.orch ? JSON.parse(r.orch) : null, seatModels: JSON.parse(r.seat_models),
      source: (r.source as SessionSource) ?? 'web',
      seats,
      audience: r.audience ? (JSON.parse(r.audience) as AudienceDraft) : null,
      humanOpinions,
      mode: r.mode === 'open_inquiry' ? 'open_inquiry' : 'business_pitch',
      guide,
      parentId: typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null,
      premise,
      humanNotes,
      customSeats: Boolean(r.custom_seats),
      groundingBrief,
      initiatorId: typeof r.initiator_id === 'string' && r.initiator_id.trim() ? r.initiator_id.trim() : 'initiator-local',
      businessTemplateId: typeof r.business_template_id === 'string' && r.business_template_id ? (r.business_template_id as BusinessTemplateId) : null,
      maturityStage: r.maturity_stage === 'spark_0_to_01' || r.maturity_stage === 'validate_01_to_1' || r.maturity_stage === 'scale_1_to_10' ? r.maturity_stage : null,
      holdBaseline,
      ledgerState,
      workspaceId: typeof r.workspace_id === 'string' && r.workspace_id.trim() ? r.workspace_id.trim() : 'default',
    };
  }

  listAllSessions(): SessionRow[] {
    const ids = (this.db.prepare('SELECT id FROM sessions ORDER BY updated_at DESC, rowid DESC').all() as { id: string }[]).map((r) => r.id);
    return ids.map((id) => this.get(id)).filter((x): x is SessionRow => Boolean(x));
  }

  listRecentSessions(limit = 50): SessionRow[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const ids = (this.db.prepare('SELECT id FROM sessions ORDER BY updated_at DESC, rowid DESC LIMIT ?').all(safeLimit) as { id: string }[]).map((r) => r.id);
    return ids.map((id) => this.get(id)).filter((x): x is SessionRow => Boolean(x));
  }

  saveGrounding(id: string, brief: GroundingBrief, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET grounding_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(brief), updatedAt, id);
  }

  saveRsiRun(run: RsiIterationReport) {
    this.db.prepare('INSERT OR REPLACE INTO rsi_runs(id, created_at, data) VALUES (?, ?, ?)')
      .run(run.runId, run.createdAt, JSON.stringify(run));
  }

  listRsiRuns(limit = 20): RsiIterationReport[] {
    const rows = this.db.prepare('SELECT data FROM rsi_runs ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as RsiIterationReport);
  }

  upsertPromotedRsiPatch(patch: RsiCandidatePatch, promotedAt = Date.now()) {
    const rec: PromotedRsiPatchRecord = { ...patch, promotedAt };
    this.db.prepare('INSERT OR REPLACE INTO rsi_promoted_patches(id, promoted_at, data) VALUES (?, ?, ?)')
      .run(patch.id, promotedAt, JSON.stringify(rec));
  }

  listPromotedRsiPatches(): PromotedRsiPatchRecord[] {
    const rows = this.db.prepare('SELECT data FROM rsi_promoted_patches ORDER BY promoted_at DESC, rowid DESC')
      .all() as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as PromotedRsiPatchRecord);
  }

  saveGuide(id: string, guide: readonly GuideTurn[], updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET guide_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(guide), updatedAt, id);
  }

  addHumanNote(id: string, note: MidRunNote, updatedAt = Date.now()): MidRunNote[] {
    const cur = this.getHumanNotes(id);
    const next = [...cur, note];
    this.db.prepare('UPDATE sessions SET human_notes_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(next), updatedAt, id);
    return next;
  }

  getHumanNotes(id: string): MidRunNote[] {
    const row = this.db.prepare('SELECT human_notes_json FROM sessions WHERE id = ?').get(id) as { human_notes_json?: string } | undefined;
    if (!row?.human_notes_json) return [];
    try {
      const parsed = JSON.parse(row.human_notes_json);
      return Array.isArray(parsed) ? (parsed as MidRunNote[]) : [];
    } catch {
      return [];
    }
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

  insertChatReply(sessionId: string, reply: ChatRoomReplyRecord<SeatId>): void {
    this.db.prepare('INSERT INTO session_chat_replies(id, session_id, reply_json, created_at) VALUES (?, ?, ?, ?)')
      .run(reply.id, sessionId, JSON.stringify(reply), reply.createdAt);
  }

  listChatReplies(sessionId: string): ChatRoomReplyRecord<SeatId>[] {
    const rows = this.db.prepare('SELECT reply_json FROM session_chat_replies WHERE session_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(sessionId) as { reply_json: string }[];
    return rows.map((r) => JSON.parse(r.reply_json) as ChatRoomReplyRecord<SeatId>);
  }

  saveOrcadLink(sessionId: string, link: OrcadSessionLink): void {
    this.db.prepare('INSERT OR REPLACE INTO session_orcad_links(session_id, link_json, updated_at) VALUES (?, ?, ?)')
      .run(sessionId, JSON.stringify(link), link.updatedAt);
  }

  getOrcadLink(sessionId: string): OrcadSessionLink | null {
    const row = this.db.prepare('SELECT link_json FROM session_orcad_links WHERE session_id = ?').get(sessionId) as { link_json?: string } | undefined;
    if (!row?.link_json) return null;
    try {
      return JSON.parse(row.link_json) as OrcadSessionLink;
    } catch {
      return null;
    }
  }

  private mapPersonaRow(row: Record<string, any>): ServerStoredPersona {
    const rawQuestions = JSON.parse(row.holdout_json) as Array<Record<string, any>>;
    const holdoutQuestions: ServerHoldoutQuestion[] = rawQuestions.map((q) => ({
      id: String(q.id),
      scenario: String(q.scenario),
      options: [String(q.options?.[0] ?? ''), String(q.options?.[1] ?? '')],
      ...(q.humanAnswer === 0 || q.humanAnswer === 1 ? { humanAnswer: q.humanAnswer } : {}),
      ...(q.biasCategory === 'standard' || q.biasCategory === 'anti_caution' ? { biasCategory: q.biasCategory } : {}),
    }));
    let meta: Partial<HoldoutVerificationResult> = {};
    if (row.verification_meta_json) {
      try {
        const parsed = JSON.parse(row.verification_meta_json);
        if (parsed && typeof parsed === 'object') meta = parsed as Partial<HoldoutVerificationResult>;
      } catch {}
    }
    const verified = Boolean(meta.verified);
    const seatTier: PersonaSeatTier = meta.seatTier === 'core_eligible' && verified ? 'core_eligible' : 'guest';
    const coreSeatEligible = Boolean(meta.coreSeatEligible && verified);
    let negotiationProfile: PartnerNegotiationProfile | undefined;
    if (row.negotiation_profile_json) {
      try {
        negotiationProfile = JSON.parse(row.negotiation_profile_json) as PartnerNegotiationProfile;
      } catch {}
    }
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      card: JSON.parse(row.card_json) as PersonaCard,
      holdoutQuestions,
      ...(row.fidelity_pct !== null && row.fidelity_pct !== undefined ? { fidelityPct: Number(row.fidelity_pct) } : {}),
      lowFidelityWarning: Boolean(row.low_fidelity_warning),
      ...(row.disclaimer ? { disclaimer: String(row.disclaimer) } : {}),
      ...(typeof meta.baselineMatches === 'number' ? { baselineMatches: meta.baselineMatches } : {}),
      ...(typeof meta.baselinePct === 'number' ? { baselinePct: meta.baselinePct } : {}),
      ...(typeof meta.matchCount === 'number' ? { matchCount: meta.matchCount } : {}),
      ...(typeof meta.totalQuestions === 'number' ? { totalQuestions: meta.totalQuestions } : {}),
      ...(typeof meta.aboveBaselineCount === 'number' ? { aboveBaselineCount: meta.aboveBaselineCount } : {}),
      verified,
      seatTier,
      coreSeatEligible,
      ...(typeof meta.verificationSummary === 'string' ? { verificationSummary: meta.verificationSummary } : {}),
      consentConfirmed: Boolean(row.consent_confirmed),
      ...(negotiationProfile ? { negotiationProfile } : {}),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    } as ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile };
  }

  savePersona(p: ServerStoredPersona, optionSwapMap: Record<string, boolean> = {}): void {
    const cleanQuestions: ServerHoldoutQuestion[] = p.holdoutQuestions.map((q) => ({
      id: q.id,
      scenario: q.scenario,
      options: [q.options[0], q.options[1]],
      ...(q.humanAnswer !== undefined ? { humanAnswer: q.humanAnswer } : {}),
      ...(q.biasCategory !== undefined ? { biasCategory: q.biasCategory } : {}),
    }));
    const meta = {
      verified: Boolean(p.verified),
      seatTier: p.seatTier ?? 'guest',
      coreSeatEligible: Boolean(p.coreSeatEligible),
      ...(p.baselineMatches !== undefined ? { baselineMatches: p.baselineMatches } : {}),
      ...(p.baselinePct !== undefined ? { baselinePct: p.baselinePct } : {}),
      ...(p.matchCount !== undefined ? { matchCount: p.matchCount } : {}),
      ...(p.totalQuestions !== undefined ? { totalQuestions: p.totalQuestions } : {}),
      ...(p.aboveBaselineCount !== undefined ? { aboveBaselineCount: p.aboveBaselineCount } : {}),
      ...(p.verificationSummary !== undefined ? { verificationSummary: p.verificationSummary } : {}),
    };
    this.db.prepare(
      'INSERT INTO personas(id, name, slug, card_json, holdout_json, option_swap_json, verification_meta_json, fidelity_pct, low_fidelity_warning, disclaimer, consent_confirmed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      p.id, p.name, p.slug, JSON.stringify(p.card), JSON.stringify(cleanQuestions),
      JSON.stringify(optionSwapMap), JSON.stringify(meta),
      p.fidelityPct ?? null, p.lowFidelityWarning ? 1 : 0, p.disclaimer ?? null,
      p.consentConfirmed ? 1 : 0, p.createdAt, p.updatedAt,
    );
  }

  listPersonas(): ServerStoredPersona[] {
    const rows = this.db.prepare('SELECT * FROM personas ORDER BY updated_at DESC, rowid DESC').all() as Record<string, any>[];
    return rows.map((r) => this.mapPersonaRow(r));
  }

  getPersona(id: string): ServerStoredPersona | undefined {
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ?').get(id) as Record<string, any> | undefined;
    return row ? this.mapPersonaRow(row) : undefined;
  }

  getPersonaOptionSwapMap(id: string): Record<string, boolean> | undefined {
    const row = this.db.prepare('SELECT option_swap_json FROM personas WHERE id = ?').get(id) as { option_swap_json?: string } | undefined;
    if (!row) return undefined;
    try {
      const parsed = JSON.parse(row.option_swap_json ?? '{}');
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  }

  updatePersonaVerification(
    id: string,
    holdoutQuestions: ServerHoldoutQuestion[],
    verification: HoldoutVerificationResult,
    updatedAt: number,
  ): ServerStoredPersona | undefined {
    const cleanQuestions: ServerHoldoutQuestion[] = holdoutQuestions.map((q) => ({
      id: q.id,
      scenario: q.scenario,
      options: [q.options[0], q.options[1]],
      ...(q.humanAnswer !== undefined ? { humanAnswer: q.humanAnswer } : {}),
      ...(q.biasCategory !== undefined ? { biasCategory: q.biasCategory } : {}),
    }));
    const meta = {
      matchCount: verification.matchCount,
      totalQuestions: verification.totalQuestions,
      baselineMatches: verification.baselineMatches,
      baselinePct: verification.baselinePct,
      aboveBaselineCount: verification.aboveBaselineCount,
      verified: verification.verified,
      seatTier: verification.seatTier,
      coreSeatEligible: verification.coreSeatEligible,
      verificationSummary: verification.verificationSummary,
    };
    const r = this.db.prepare(
      'UPDATE personas SET holdout_json = ?, verification_meta_json = ?, fidelity_pct = ?, low_fidelity_warning = ?, disclaimer = ?, updated_at = ? WHERE id = ?',
    ).run(
      JSON.stringify(cleanQuestions),
      JSON.stringify(meta),
      verification.fidelityPct,
      verification.lowFidelityWarning ? 1 : 0,
      verification.disclaimer ?? null,
      updatedAt,
      id,
    );
    if (r.changes === 0) return undefined;
    return this.getPersona(id);
  }

  saveAudience(id: string, audience: AudienceDraft | null, updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET audience = ?, updated_at = ? WHERE id = ?')
      .run(audience ? JSON.stringify(audience) : null, updatedAt, id);
  }

  saveSeats(
    id: string,
    seats: SeatSpec[],
    seatModels: Partial<Record<SeatId, SeatModelChoice>>,
    updatedAt = Date.now(),
    customSeats?: boolean,
  ) {
    if (customSeats !== undefined) {
      this.db.prepare('UPDATE sessions SET seats = ?, seat_models = ?, custom_seats = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(seats), JSON.stringify(seatModels), customSeats ? 1 : 0, updatedAt, id);
      return;
    }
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
  append(sessionId: string, ev: ExtendedServerEvent): number {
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

  saveBusinessTemplate(id: string, templateId: BusinessTemplateId, seats: SeatSpec[], updatedAt = Date.now()) {
    this.db.prepare('UPDATE sessions SET business_template_id = ?, seats = ?, custom_seats = 1, updated_at = ? WHERE id = ?')
      .run(templateId, JSON.stringify(seats), updatedAt, id);
  }

  listCoachNotes(sessionId: string): CoachNote[] {
    const rows = this.db.prepare(
      'SELECT data_json, dismissed FROM session_coach_notes WHERE session_id = ? ORDER BY created_at ASC, rowid ASC',
    ).all(sessionId) as { data_json: string; dismissed: number }[];
    return rows.map((r) => {
      const parsed = JSON.parse(r.data_json) as CoachNote;
      return { ...parsed, ...(r.dismissed ? { dismissed: true } : {}) };
    });
  }

  insertCoachNote(note: CoachNote) {
    this.db.prepare(
      'INSERT OR REPLACE INTO session_coach_notes(id, session_id, initiator_id, data_json, dismissed, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(note.id, note.sessionId, note.initiatorId, JSON.stringify(note), note.dismissed ? 1 : 0, note.createdAt);
  }

  getCoachPreference(initiatorId = 'initiator-local'): CoachPreference {
    const row = this.db.prepare('SELECT value_json FROM user_preferences WHERE key = ?')
      .get(`coach:${initiatorId}`) as { value_json: string } | undefined;
    if (!row) return { enabled: true, dismissCount: 0 };
    try {
      const parsed = JSON.parse(row.value_json) as Partial<CoachPreference>;
      return {
        enabled: parsed.enabled !== false,
        dismissCount: typeof parsed.dismissCount === 'number' && Number.isFinite(parsed.dismissCount) ? parsed.dismissCount : 0,
      };
    } catch {
      return { enabled: true, dismissCount: 0 };
    }
  }

  setCoachPreference(enabled: boolean, initiatorId = 'initiator-local', updatedAt = Date.now()): CoachPreference {
    const cur = this.getCoachPreference(initiatorId);
    const next: CoachPreference = { enabled, dismissCount: enabled ? 0 : cur.dismissCount };
    this.db.prepare(
      'INSERT OR REPLACE INTO user_preferences(key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run(`coach:${initiatorId}`, JSON.stringify(next), updatedAt);
    return next;
  }

  dismissCoachNotesForSession(sessionId: string, initiatorId = 'initiator-local', updatedAt = Date.now()): CoachPreference {
    this.db.prepare('UPDATE session_coach_notes SET dismissed = 1 WHERE session_id = ? AND initiator_id = ?')
      .run(sessionId, initiatorId);
    const cur = this.getCoachPreference(initiatorId);
    const dismissCount = cur.dismissCount + 1;
    // Opus §5.3：用户关掉过两次 → 本账号默认关闭，设置里留开关让他自己开回来
    const next: CoachPreference = {
      enabled: dismissCount >= 2 ? false : cur.enabled,
      dismissCount,
    };
    this.db.prepare(
      'INSERT OR REPLACE INTO user_preferences(key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run(`coach:${initiatorId}`, JSON.stringify(next), updatedAt);
    return next;
  }

  countRecentSetbacks(initiatorId: string, sinceMs: number): number {
    const rows = this.db.prepare(
      "SELECT orch FROM sessions WHERE initiator_id = ? AND state = 'issued' AND updated_at >= ?",
    ).all(initiatorId, sinceMs) as { orch: string | null }[];
    let count = 0;
    for (const r of rows) {
      if (!r.orch) continue;
      try {
        const orch = JSON.parse(r.orch) as Orchestration;
        const v = orch.order?.verdict;
        if (v === 'graveyard' || v === 'blocked') count++;
      } catch {}
    }
    return count;
  }

  /* ---------- M3.3 局域网一次性邀请 / 真人房间 / 30 秒盲投 / 本地喂数 / 三源分身与谈判预演 ---------- */

  updatePersonaProfile(
    id: string,
    patch: { card?: PersonaCard; negotiationProfile?: PartnerNegotiationProfile; fidelityPct?: number },
    updatedAt = Date.now(),
  ): (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined {
    const cur = this.getPersona(id);
    if (!cur) return undefined;
    const nextCard = patch.card ?? cur.card;
    const nextProfile = patch.negotiationProfile ?? (cur as ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }).negotiationProfile;
    const nextFidelity = patch.fidelityPct !== undefined ? patch.fidelityPct : cur.fidelityPct ?? null;
    this.db.prepare(
      'UPDATE personas SET card_json = ?, negotiation_profile_json = ?, fidelity_pct = ?, updated_at = ? WHERE id = ?',
    ).run(
      JSON.stringify(nextCard),
      nextProfile ? JSON.stringify(nextProfile) : null,
      nextFidelity,
      updatedAt,
      id,
    );
    return this.getPersona(id) as (ServerStoredPersona & { negotiationProfile?: PartnerNegotiationProfile }) | undefined;
  }

  createRoomInvite(inv: RoomInviteRow): RoomInviteRow {
    this.db.prepare(
      'INSERT INTO room_invites(id, session_id, token, short_code, label, default_permission, created_at, expires_at, used_at, used_by_id, used_by_name, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      inv.id, inv.sessionId, inv.token, inv.shortCode, inv.label ?? null, inv.defaultPermission,
      inv.createdAt, inv.expiresAt, inv.usedAt, inv.usedById, inv.usedByName, inv.revokedAt,
    );
    return inv;
  }

  listRoomInvites(sessionId: string): RoomInviteRow[] {
    const rows = this.db.prepare(
      'SELECT * FROM room_invites WHERE session_id = ? ORDER BY created_at DESC, rowid DESC',
    ).all(sessionId) as Record<string, any>[];
    return rows.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      token: r.token,
      shortCode: r.short_code,
      ...(r.label ? { label: r.label } : {}),
      defaultPermission: r.default_permission === 'speak' ? 'speak' : 'read_only',
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      usedAt: r.used_at !== null && r.used_at !== undefined ? Number(r.used_at) : null,
      usedById: r.used_by_id ?? null,
      usedByName: r.used_by_name ?? null,
      revokedAt: r.revoked_at !== null && r.revoked_at !== undefined ? Number(r.revoked_at) : null,
    }));
  }

  hasAnyActiveLanInviteOrSurvey(now: number): boolean {
    const inv = this.db.prepare(
      'SELECT 1 FROM room_invites WHERE revoked_at IS NULL AND expires_at > ? LIMIT 1',
    ).get(now);
    if (inv) return true;
    const part = this.db.prepare(
      'SELECT 1 FROM room_participants WHERE kicked_at IS NULL LIMIT 1',
    ).get();
    if (part) return true;
    const surv = this.db.prepare(
      'SELECT 1 FROM partner_surveys WHERE expires_at > ? LIMIT 1',
    ).get(now);
    return Boolean(surv);
  }

  getRoomInviteByToken(token: string): RoomInviteRow | undefined {
    const r = this.db.prepare('SELECT * FROM room_invites WHERE token = ? OR short_code = ?').get(token, token) as Record<string, any> | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      sessionId: r.session_id,
      token: r.token,
      shortCode: r.short_code,
      ...(r.label ? { label: r.label } : {}),
      defaultPermission: r.default_permission === 'speak' ? 'speak' : 'read_only',
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      usedAt: r.used_at !== null && r.used_at !== undefined ? Number(r.used_at) : null,
      usedById: r.used_by_id ?? null,
      usedByName: r.used_by_name ?? null,
      revokedAt: r.revoked_at !== null && r.revoked_at !== undefined ? Number(r.revoked_at) : null,
    };
  }

  markRoomInviteUsed(inviteId: string, usedById: string, usedByName: string, usedAt: number): boolean {
    const r = this.db.prepare(
      'UPDATE room_invites SET used_at = ?, used_by_id = ?, used_by_name = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL',
    ).run(usedAt, usedById, usedByName, inviteId);
    return r.changes > 0;
  }

  revokeRoomInvite(sessionId: string, inviteId: string, revokedAt: number): boolean {
    const r = this.db.prepare(
      'UPDATE room_invites SET revoked_at = ? WHERE id = ? AND session_id = ? AND used_at IS NULL AND revoked_at IS NULL',
    ).run(revokedAt, inviteId, sessionId);
    return r.changes > 0;
  }

  createRoomParticipant(p: RoomParticipantRow): RoomParticipantRow {
    this.db.prepare(
      'INSERT INTO room_participants(id, session_id, display_name, role_title, role, permission, access_token, joined_at, last_seen_at, kicked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      p.id, p.sessionId, p.displayName, p.roleTitle ?? null, p.role, p.permission,
      p.accessToken, p.joinedAt, p.lastSeenAt, p.kickedAt,
    );
    return p;
  }

  private mapParticipantRow(r: Record<string, any>): RoomParticipantRow {
    return {
      id: r.id,
      sessionId: r.session_id,
      displayName: r.display_name,
      ...(r.role_title ? { roleTitle: r.role_title } : {}),
      role: r.role === 'host' ? 'host' : 'guest_human',
      permission: r.permission === 'speak' ? 'speak' : 'read_only',
      accessToken: r.access_token,
      joinedAt: Number(r.joined_at),
      lastSeenAt: Number(r.last_seen_at),
      online: r.kicked_at === null || r.kicked_at === undefined,
      kickedAt: r.kicked_at !== null && r.kicked_at !== undefined ? Number(r.kicked_at) : null,
    };
  }

  getParticipantByAccessToken(accessToken: string): RoomParticipantRow | undefined {
    const r = this.db.prepare(
      'SELECT * FROM room_participants WHERE access_token = ? AND kicked_at IS NULL',
    ).get(accessToken) as Record<string, any> | undefined;
    return r ? this.mapParticipantRow(r) : undefined;
  }

  listRoomParticipants(sessionId: string): RoomParticipant[] {
    const rows = this.db.prepare(
      'SELECT * FROM room_participants WHERE session_id = ? AND kicked_at IS NULL ORDER BY joined_at ASC, rowid ASC',
    ).all(sessionId) as Record<string, any>[];
    return rows.map((r) => {
      const p = this.mapParticipantRow(r);
      return {
        id: p.id,
        sessionId: p.sessionId,
        displayName: p.displayName,
        ...(p.roleTitle ? { roleTitle: p.roleTitle } : {}),
        role: p.role,
        permission: p.permission,
        joinedAt: p.joinedAt,
        lastSeenAt: p.lastSeenAt,
        online: p.online,
      };
    });
  }

  updateParticipantPermission(
    sessionId: string,
    participantId: string,
    permission: RoomParticipantPermission,
    nowMs: number,
  ): RoomParticipant | undefined {
    const r = this.db.prepare(
      'UPDATE room_participants SET permission = ?, last_seen_at = ? WHERE id = ? AND session_id = ? AND kicked_at IS NULL',
    ).run(permission, nowMs, participantId, sessionId);
    if (r.changes === 0) return undefined;
    return this.listRoomParticipants(sessionId).find((p) => p.id === participantId);
  }

  kickRoomParticipant(sessionId: string, participantId: string, kickedAt: number): RoomParticipant | undefined {
    const existing = this.listRoomParticipants(sessionId).find((p) => p.id === participantId);
    if (!existing) return undefined;
    this.db.prepare(
      'UPDATE room_participants SET kicked_at = ? WHERE id = ? AND session_id = ? AND kicked_at IS NULL',
    ).run(kickedAt, participantId, sessionId);
    return { ...existing, online: false };
  }

  insertRoomMessage(msg: RoomChatMessage): void {
    this.db.prepare(
      'INSERT INTO room_messages(id, session_id, data_json, created_at) VALUES (?, ?, ?, ?)',
    ).run(msg.id, msg.sessionId, JSON.stringify(msg), msg.createdAt);
  }

  listRoomMessages(sessionId: string): RoomChatMessage[] {
    const rows = this.db.prepare(
      'SELECT data_json FROM room_messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC',
    ).all(sessionId) as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as RoomChatMessage);
  }

  createBlindVoteRound(round: StoredBlindVoteRound): StoredBlindVoteRound {
    this.db.prepare(
      'INSERT INTO blind_vote_rounds(id, session_id, question, duration_sec, anonymous, status, started_at, ends_at, revealed_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      round.id, round.sessionId, round.question, round.durationSec, round.anonymous ? 1 : 0,
      round.status, round.startedAt, round.endsAt, round.revealedAt, round.createdBy,
    );
    return round;
  }

  private mapBlindVoteRound(r: Record<string, any>): StoredBlindVoteRound {
    return {
      id: r.id,
      sessionId: r.session_id,
      question: r.question,
      durationSec: Number(r.duration_sec),
      anonymous: Boolean(r.anonymous),
      status: r.status === 'revealed' ? 'revealed' : 'open',
      startedAt: Number(r.started_at),
      endsAt: Number(r.ends_at),
      revealedAt: r.revealed_at !== null && r.revealed_at !== undefined ? Number(r.revealed_at) : null,
      createdBy: r.created_by,
    };
  }

  getBlindVoteRound(roundId: string): StoredBlindVoteRound | undefined {
    const r = this.db.prepare('SELECT * FROM blind_vote_rounds WHERE id = ?').get(roundId) as Record<string, any> | undefined;
    return r ? this.mapBlindVoteRound(r) : undefined;
  }

  listBlindVoteRounds(sessionId: string): StoredBlindVoteRound[] {
    const rows = this.db.prepare(
      'SELECT * FROM blind_vote_rounds WHERE session_id = ? ORDER BY started_at DESC, rowid DESC',
    ).all(sessionId) as Record<string, any>[];
    return rows.map((r) => this.mapBlindVoteRound(r));
  }

  markBlindVoteRevealed(roundId: string, revealedAt: number): StoredBlindVoteRound | undefined {
    this.db.prepare(
      "UPDATE blind_vote_rounds SET status = 'revealed', revealed_at = COALESCE(revealed_at, ?) WHERE id = ?",
    ).run(revealedAt, roundId);
    return this.getBlindVoteRound(roundId);
  }

  upsertBlindVoteBallot(roundId: string, ballot: BlindVoteBallot): BlindVoteBallot[] {
    this.db.prepare(
      'INSERT INTO blind_vote_ballots(round_id, voter_id, voter_name, role_title, stance, reason, confidence, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(round_id, voter_id) DO UPDATE SET voter_name = excluded.voter_name, role_title = excluded.role_title, stance = excluded.stance, reason = excluded.reason, confidence = excluded.confidence, submitted_at = excluded.submitted_at',
    ).run(
      roundId, ballot.voterId, ballot.voterName, ballot.roleTitle ?? null,
      ballot.stance, ballot.reason, ballot.confidence, ballot.submittedAt,
    );
    return this.listBlindVoteBallots(roundId);
  }

  listBlindVoteBallots(roundId: string): BlindVoteBallot[] {
    const rows = this.db.prepare(
      'SELECT * FROM blind_vote_ballots WHERE round_id = ? ORDER BY submitted_at ASC, rowid ASC',
    ).all(roundId) as Record<string, any>[];
    return rows.map((r) => ({
      voterId: r.voter_id,
      voterName: r.voter_name,
      ...(r.role_title ? { roleTitle: r.role_title } : {}),
      stance: r.stance as BlindVoteBallot['stance'],
      reason: r.reason,
      confidence: Number(r.confidence),
      submittedAt: Number(r.submitted_at),
    }));
  }

  insertDataFeed(feed: DataFeedAttachment): DataFeedAttachment[] {
    this.db.prepare(
      'INSERT INTO session_data_feeds(id, session_id, data_json, uploaded_at) VALUES (?, ?, ?, ?)',
    ).run(feed.id, feed.sessionId, JSON.stringify(feed), feed.uploadedAt);
    return this.listDataFeeds(feed.sessionId);
  }

  listDataFeeds(sessionId: string): DataFeedAttachment[] {
    const rows = this.db.prepare(
      'SELECT data_json FROM session_data_feeds WHERE session_id = ? ORDER BY uploaded_at ASC, rowid ASC',
    ).all(sessionId) as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as DataFeedAttachment);
  }

  deleteDataFeed(sessionId: string, fileId: string): boolean {
    const r = this.db.prepare('DELETE FROM session_data_feeds WHERE id = ? AND session_id = ?').run(fileId, sessionId);
    return r.changes > 0;
  }

  createPartnerSurvey(s: PartnerSurveyRow): PartnerSurveyRow {
    this.db.prepare(
      'INSERT INTO partner_surveys(id, persona_id, persona_name, token, locale, team_choices_json, answers_json, divergence_json, created_at, expires_at, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      s.id, s.personaId, s.personaName, s.token, s.locale ?? 'zh-CN',
      s.teamChoices ? JSON.stringify(s.teamChoices) : null,
      s.answersJson ?? null, s.divergenceJson ?? null,
      s.createdAt, s.expiresAt, s.submittedAt,
    );
    return s;
  }

  getPartnerSurveyByToken(token: string): PartnerSurveyRow | undefined {
    const r = this.db.prepare('SELECT * FROM partner_surveys WHERE token = ?').get(token) as Record<string, any> | undefined;
    if (!r) return undefined;
    let teamChoices: Record<string, 0 | 1> | undefined;
    if (r.team_choices_json) {
      try { teamChoices = JSON.parse(r.team_choices_json) as Record<string, 0 | 1>; } catch {}
    }
    const locale: Locale = r.locale === 'en-US' || r.locale === 'zh-TW' ? r.locale : 'zh-CN';
    return {
      id: r.id,
      personaId: r.persona_id,
      personaName: r.persona_name,
      token: r.token,
      locale,
      ...(teamChoices ? { teamChoices } : {}),
      answersJson: r.answers_json ?? null,
      divergenceJson: r.divergence_json ?? null,
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      submittedAt: r.submitted_at !== null && r.submitted_at !== undefined ? Number(r.submitted_at) : null,
    };
  }

  submitPartnerSurvey(token: string, answersJson: string, divergenceJson: string, submittedAt: number): boolean {
    const r = this.db.prepare(
      'UPDATE partner_surveys SET answers_json = ?, divergence_json = ?, submitted_at = ? WHERE token = ? AND submitted_at IS NULL',
    ).run(answersJson, divergenceJson, submittedAt, token);
    return r.changes > 0;
  }

  saveNegotiationRehearsal(reh: NegotiationRehearsal): NegotiationRehearsal {
    this.db.prepare(
      'INSERT OR REPLACE INTO negotiation_rehearsals(id, session_id, persona_id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(reh.id, reh.sessionId ?? null, reh.personaId, JSON.stringify(reh), reh.createdAt, reh.updatedAt);
    return reh;
  }

  getNegotiationRehearsal(id: string): NegotiationRehearsal | undefined {
    const r = this.db.prepare('SELECT data_json FROM negotiation_rehearsals WHERE id = ?').get(id) as { data_json: string } | undefined;
    return r ? (JSON.parse(r.data_json) as NegotiationRehearsal) : undefined;
  }

  listNegotiationRehearsals(filter: { sessionId?: string; personaId?: string } = {}): NegotiationRehearsal[] {
    if (filter.sessionId) {
      const rows = this.db.prepare(
        'SELECT data_json FROM negotiation_rehearsals WHERE session_id = ? ORDER BY updated_at DESC, rowid DESC',
      ).all(filter.sessionId) as { data_json: string }[];
      return rows.map((r) => JSON.parse(r.data_json) as NegotiationRehearsal);
    }
    if (filter.personaId) {
      const rows = this.db.prepare(
        'SELECT data_json FROM negotiation_rehearsals WHERE persona_id = ? ORDER BY updated_at DESC, rowid DESC',
      ).all(filter.personaId) as { data_json: string }[];
      return rows.map((r) => JSON.parse(r.data_json) as NegotiationRehearsal);
    }
    const rows = this.db.prepare(
      'SELECT data_json FROM negotiation_rehearsals ORDER BY updated_at DESC, rowid DESC LIMIT 50',
    ).all() as { data_json: string }[];
    return rows.map((r) => JSON.parse(r.data_json) as NegotiationRehearsal);
  }

  /* ---------- M3.5 单账本持久化 / holdBaseline / 多工作区隔离 / 只读脱敏简报分享 ---------- */

  saveLedgerState(sessionId: string, ledger: SessionLedgerState, updatedAt = Date.now()): SessionLedgerState {
    const next: SessionLedgerState = { ...ledger, updatedAt };
    this.db.prepare('UPDATE sessions SET ledger_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(next), updatedAt, sessionId);
    return next;
  }

  saveHoldBaselineAndStage(
    sessionId: string,
    patch: { holdBaseline?: HoldBaseline | null; maturityStage?: MaturityStage | null },
    updatedAt = Date.now(),
  ): void {
    const cur = this.get(sessionId);
    if (!cur) return;
    const nextHb = patch.holdBaseline !== undefined ? patch.holdBaseline : cur.holdBaseline;
    const nextStage = patch.maturityStage !== undefined ? patch.maturityStage : cur.maturityStage;
    this.db.prepare('UPDATE sessions SET hold_baseline_json = ?, maturity_stage = ?, updated_at = ? WHERE id = ?')
      .run(nextHb ? JSON.stringify(nextHb) : null, nextStage ?? null, updatedAt, sessionId);
  }

  authenticateWorkspace(
    workspaceCodeRaw: string,
    passcode: string,
    nowMs = Date.now(),
    ttlMs = 7 * 86_400_000,
  ): { ok: true; tokenRow: WorkspaceTokenRow } | { ok: false; reason: string } {
    const code = workspaceCodeRaw.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(code)) {
      return { ok: false, reason: 'workspaceCode must be 2-40 chars of letters, digits, - or _' };
    }
    if (passcode.trim().length < 6) {
      return { ok: false, reason: 'passcode must be at least 6 characters' };
    }
    const existing = this.db.prepare('SELECT id, code, passcode_hash, salt FROM workspaces WHERE code = ?')
      .get(code) as { id: string; code: string; passcode_hash: string; salt: string } | undefined;

    let workspaceId: string;
    if (existing) {
      const derived = scryptSync(passcode, existing.salt, 32);
      const expected = Buffer.from(existing.passcode_hash, 'hex');
      if (derived.length !== expected.length || !timingSafeEqual(derived, expected)) {
        return { ok: false, reason: 'invalid workspace passcode' };
      }
      workspaceId = existing.id;
    } else {
      workspaceId = `ws-${randomUUID().slice(0, 12)}`;
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(passcode, salt, 32).toString('hex');
      this.db.prepare('INSERT INTO workspaces(id, code, passcode_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(workspaceId, code, hash, salt, nowMs);
    }

    const token = `arkhe-ws-${randomUUID()}-${randomBytes(12).toString('hex')}`;
    const tokenRow: WorkspaceTokenRow = {
      token,
      workspaceId,
      workspaceCode: code,
      createdAt: nowMs,
      expiresAt: nowMs + ttlMs,
    };
    this.db.prepare(
      'INSERT INTO workspace_tokens(token, workspace_id, workspace_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).run(tokenRow.token, tokenRow.workspaceId, tokenRow.workspaceCode, tokenRow.createdAt, tokenRow.expiresAt);
    return { ok: true, tokenRow };
  }

  getWorkspaceByToken(token: string, nowMs = Date.now()): WorkspaceTokenRow | undefined {
    const r = this.db.prepare('SELECT * FROM workspace_tokens WHERE token = ? AND expires_at > ?')
      .get(token, nowMs) as Record<string, any> | undefined;
    if (!r) return undefined;
    return {
      token: String(r.token),
      workspaceId: String(r.workspace_id),
      workspaceCode: String(r.workspace_code),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
    };
  }

  createShareBrief(row: ShareBriefRow): ShareBriefRow {
    this.db.prepare(
      'INSERT INTO share_briefs(id, token, session_id, mask_amounts, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(row.id, row.token, row.sessionId, row.maskAmounts ? 1 : 0, row.createdAt, row.expiresAt);
    return row;
  }

  getShareBriefByToken(token: string): ShareBriefRow | undefined {
    const r = this.db.prepare('SELECT * FROM share_briefs WHERE token = ?').get(token) as Record<string, any> | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      token: String(r.token),
      sessionId: String(r.session_id),
      maskAmounts: Boolean(r.mask_amounts),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
    };
  }

  /* ---------- M4.0 Yjs 互动白板 SQLite 持久化与白板快照 ---------- */

  getWhiteboard(sessionId: string): SessionWhiteboardRow | undefined {
    const r = this.db.prepare(
      'SELECT session_id, ydoc_state, scene_json, snapshot_json, updated_at FROM session_whiteboards WHERE session_id = ?',
    ).get(sessionId) as Record<string, any> | undefined;
    if (!r) return undefined;
    let ydocState: Uint8Array | null = null;
    if (r.ydoc_state instanceof Uint8Array) {
      ydocState = new Uint8Array(r.ydoc_state);
    } else if (Buffer.isBuffer(r.ydoc_state)) {
      ydocState = new Uint8Array(r.ydoc_state);
    }
    let snapshot: WhiteboardSnapshot | null = null;
    if (typeof r.snapshot_json === 'string' && r.snapshot_json) {
      try { snapshot = JSON.parse(r.snapshot_json) as WhiteboardSnapshot; } catch {}
    }
    return {
      sessionId: String(r.session_id),
      ydocState,
      sceneJson: typeof r.scene_json === 'string' ? r.scene_json : null,
      snapshot,
      updatedAt: Number(r.updated_at ?? 0),
    };
  }

  saveWhiteboard(
    sessionId: string,
    patch: { ydocState?: Uint8Array | null; sceneJson?: string | null; snapshot?: WhiteboardSnapshot | null },
    updatedAt = Date.now(),
  ): SessionWhiteboardRow {
    const cur = this.getWhiteboard(sessionId);
    const nextYdoc = patch.ydocState !== undefined ? patch.ydocState : (cur?.ydocState ?? null);
    const nextScene = patch.sceneJson !== undefined ? patch.sceneJson : (cur?.sceneJson ?? null);
    const nextSnap = patch.snapshot !== undefined ? patch.snapshot : (cur?.snapshot ?? null);
    this.db.prepare(
      `INSERT INTO session_whiteboards(session_id, ydoc_state, scene_json, updated_at, snapshot_json)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         ydoc_state = excluded.ydoc_state,
         scene_json = excluded.scene_json,
         updated_at = excluded.updated_at,
         snapshot_json = excluded.snapshot_json`,
    ).run(
      sessionId,
      nextYdoc ? Buffer.from(nextYdoc) : null,
      nextScene,
      updatedAt,
      nextSnap ? JSON.stringify(nextSnap) : null,
    );
    return {
      sessionId,
      ydocState: nextYdoc ? new Uint8Array(nextYdoc) : null,
      sceneJson: nextScene,
      snapshot: nextSnap,
      updatedAt,
    };
  }
}
