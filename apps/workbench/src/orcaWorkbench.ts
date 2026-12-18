import {
  CORE_SEATS,
  isGuestSeat,
  seatDisplayName,
  type ModelChannelBinding,
  type RuntimeInfo,
  type SeatId,
  type SeatSpec,
  type SessionMode,
  type SessionState,
  type Verdict,
} from '@arkhe/shared-contracts';
import type { UiLocale } from '@arkhe/i18n-locales';
import type { ChatRoomReplyRecord, ExtendedSessionSnapshot, OrcadRuntimeStatus } from './m18Types.js';
import type { ProcessItem, SeatEntry } from './thread.js';
import { distillShortTitle } from './m19Helpers.js';
import { plainSeatName } from './i18n.js';

export interface SessionSummaryLike {
  id: string;
  idea: string;
  state: SessionState;
  updatedAt: number;
  verdict: Verdict | null;
  mode?: SessionMode;
  parentId?: string;
}

export interface NeedsYouItem {
  sessionId: string;
  title: string;
  reason: string;
  severity: 'urgent' | 'action' | 'review';
  state: SessionState;
  verdict: Verdict | null;
  updatedAt: number;
}

const SEVERITY_RANK: Record<NeedsYouItem['severity'], number> = {
  urgent: 0,
  action: 1,
  review: 2,
};

/** 从会话列表与当前快照推导左栏「待你拍板」事项。 */
export function deriveNeedsYouItems(
  sessions: readonly SessionSummaryLike[],
  currentSnapshot?: ExtendedSessionSnapshot | null,
  acknowledgedIds?: ReadonlySet<string>,
  locale: UiLocale = 'zh-CN',
): NeedsYouItem[] {
  const isEn = locale === 'en-US';
  const byId = new Map<string, SessionSummaryLike>();
  for (const s of sessions) {
    byId.set(s.id, s);
  }
  if (currentSnapshot && !byId.has(currentSnapshot.id)) {
    byId.set(currentSnapshot.id, {
      id: currentSnapshot.id,
      idea: currentSnapshot.idea,
      state: currentSnapshot.state,
      updatedAt: Date.now(),
      verdict: null,
      mode: currentSnapshot.mode,
      parentId: currentSnapshot.parentId,
    });
  }

  const out: NeedsYouItem[] = [];
  for (const s of byId.values()) {
    const title = distillShortTitle(s.idea, 18);
    if (s.state === 'suspended') {
      out.push({
        sessionId: s.id,
        title,
        reason: isEn ? 'Paused · Ready to resume' : '通道挂起 · 待恢复',
        severity: 'urgent',
        state: s.state,
        verdict: s.verdict,
        updatedAt: s.updatedAt,
      });
    } else if (s.state === 'grilling') {
      out.push({
        sessionId: s.id,
        title,
        reason: isEn
          ? (s.mode === 'open_inquiry' ? 'Waiting on your reply' : 'Set stop-loss & owner')
          : (s.mode === 'open_inquiry' ? '待答追问 / 待开辩' : '待确认止损与负责人'),
        severity: 'action',
        state: s.state,
        verdict: s.verdict,
        updatedAt: s.updatedAt,
      });
    } else if (
      s.state === 'issued' &&
      (s.verdict === 'pilot' || s.verdict === 'blocked') &&
      !acknowledgedIds?.has(s.id)
    ) {
      out.push({
        sessionId: s.id,
        title,
        reason: isEn
          ? (s.verdict === 'blocked' ? 'Red flag · Needs review' : 'Small test · Your call')
          : (s.verdict === 'blocked' ? '红线叫停 · 待复核' : '小步试单 · 待拍板'),
        severity: s.verdict === 'blocked' ? 'urgent' : 'review',
        state: s.state,
        verdict: s.verdict,
        updatedAt: s.updatedAt,
      });
    }
  }

  out.sort((a, b) => {
    const diff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (diff !== 0) return diff;
    return b.updatedAt - a.updatedAt;
  });
  return out;
}

export interface MentionCandidate {
  id: SeatId | 'all';
  label: string;
  aliases: string[];
  badge: string;
  isAll?: boolean;
}

const CORE_ALIASES: Record<string, string[]> = {
  steward: ['总管', '大内总管', '主持人', 'steward'],
  ceo: ['CEO', '战略官', 'CEO战略官', '老板', '战略', 'ceo'],
  hrd: ['人力组织官', 'HRD', '人力', '组织', '股权激励', 'hrd'],
  cost_analyst: ['成本分析师', '成本', '核算', '毛利', 'cost_analyst'],
  cpa: ['财税合规官', '财税', '财务', '会计', '税务', 'cpa'],
  legal_ip: ['法务与知识产权', '法务', '律师', '知识产权', 'legal_ip', 'legal'],
  industry_compliance: ['行业合规官', '行业合规', '合规', '资质', 'industry_compliance'],
  intl_trade_legal: ['跨境法务官', '跨境', '出海', '贸易', 'intl_trade_legal'],
  cto: ['CTO', '技术官', '技术', '架构师', 'cto'],
};

/** 将模型全名缩写为侧栏专家行紧凑徽章。 */
export function shortModelName(model: string): string {
  const m = model.toLowerCase();
  if (m.includes('opus')) return 'Opus';
  if (m.includes('sonnet')) return 'Sonnet';
  if (m.includes('neon')) return 'Neon';
  if (m.includes('carbon')) return 'Carbon';
  if (m.includes('flash')) return 'Flash';
  if (m.includes('deepseek')) return 'DeepSeek';
  if (m.includes('qwen')) return 'Qwen';
  const clean = model.trim();
  return clean.length > 10 ? clean.slice(0, 10) : clean || 'AI';
}

export function buildMentionCandidates(
  seats?: readonly SeatSpec[],
  bindings?: readonly ModelChannelBinding[],
  locale: UiLocale = 'zh-CN',
): MentionCandidate[] {
  const isEn = locale === 'en-US';
  const modelBySeat = new Map<string, string>();
  for (const b of bindings ?? []) {
    modelBySeat.set(b.seatId, shortModelName(b.primaryModel));
  }

  const activeSpecs: Array<{ id: SeatId; name: string; focus?: string }> =
    seats && seats.length > 0
      ? seats.map((s) => ({
          id: s.id,
          name: isEn ? plainSeatName(s.id, seats, 'en-US') : seatDisplayName(s.id, 'zh-CN', 'executive', seats),
          focus: s.focus,
        }))
      : (['steward', ...CORE_SEATS] as SeatId[]).map((id) => ({
          id,
          name: isEn ? plainSeatName(id, undefined, 'en-US') : seatDisplayName(id, 'zh-CN', 'executive'),
        }));

  const out: MentionCandidate[] = [
    {
      id: 'all',
      label: isEn ? 'All Advisors' : '全体顾问',
      aliases: ['全体', '全体专家', '全体顾问', '所有人', '大家', 'all', 'everyone', 'advisors'],
      badge: isEn ? 'Ask multiple advisors' : '召集多位顾问回应',
      isAll: true,
    },
  ];

  const seen = new Set<string>();
  for (const spec of activeSpecs) {
    if (seen.has(spec.id)) continue;
    seen.add(spec.id);
    const baseAliases = CORE_ALIASES[spec.id] ?? [];
    const guestTag = isGuestSeat(spec.id)
      ? (isEn ? 'Guest advisor' : '特邀顾问')
      : (isEn ? 'Advisor' : '顾问');
    out.push({
      id: spec.id,
      label: spec.name,
      aliases: [...new Set([spec.name, spec.id, ...baseAliases])],
      badge: spec.focus ? `${guestTag} · ${distillShortTitle(spec.focus, 8)}` : guestTag,
    });
  }
  return out;
}

export interface ActiveTokenMatch {
  start: number;
  end: number;
  query: string;
}

/** 检测光标处是否正在输入 `@专家` 点名词（`@` 后尚未遇到空白符）。 */
export function detectActiveMention(value: string, cursorPos: number): ActiveTokenMatch | null {
  const pos = Math.max(0, Math.min(cursorPos, value.length));
  const before = value.slice(0, pos);
  const atIdx = before.lastIndexOf('@');
  if (atIdx < 0) return null;
  if (atIdx > 0 && !/[\s,，。；;：:()（）]/.test(before[atIdx - 1])) return null;
  const fragment = before.slice(atIdx + 1);
  if (/\s/.test(fragment)) return null;
  return { start: atIdx, end: pos, query: fragment };
}

export function filterMentionCandidates(
  candidates: readonly MentionCandidate[],
  query: string,
): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...candidates];
  return candidates.filter(
    (c) =>
      c.label.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q) ||
      c.aliases.some((a) => a.toLowerCase().includes(q)),
  );
}

export function applyMentionCompletion(
  value: string,
  cursorPos: number,
  label: string,
): { value: string; cursor: number } {
  const match = detectActiveMention(value, cursorPos);
  if (!match) {
    const prefix = value.length > 0 && !/\s$/.test(value) ? `${value} ` : value;
    const next = `${prefix}@${label} `;
    return { value: next, cursor: next.length };
  }
  const inserted = `@${label} `;
  const next = value.slice(0, match.start) + inserted + value.slice(match.end);
  return { value: next, cursor: match.start + inserted.length };
}

export interface ParsedMentionCommand {
  isMention: boolean;
  isAll: boolean;
  targetSeats: SeatId[];
  rawTargets: string[];
  question: string;
}

function matchSingleMentionToken(token: string, candidates: readonly MentionCandidate[]): MentionCandidate | null {
  const q = token.trim().toLowerCase();
  if (!q) return null;
  // 1) 精确匹配 label / id / alias
  const exact = candidates.find(
    (c) =>
      c.label.toLowerCase() === q ||
      c.id.toLowerCase() === q ||
      c.aliases.some((a) => a.toLowerCase() === q),
  );
  if (exact) return exact;
  // 2) 前缀或包含匹配
  return (
    candidates.find(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.toLowerCase().includes(q) || q.includes(a.toLowerCase())),
    ) ?? null
  );
}

/** 解析用户输入中的 `@专家` 点名指令（支持单个、多个连续 `@` 或 `@全体专家`）。 */
export function parseMentionCommand(
  text: string,
  seats?: readonly SeatSpec[],
): ParsedMentionCommand {
  const trimmed = text.trim();
  if (!trimmed.startsWith('@')) {
    return { isMention: false, isAll: false, targetSeats: [], rawTargets: [], question: trimmed };
  }
  const candidates = buildMentionCandidates(seats);
  const rawTargets: string[] = [];
  const targetSeats: SeatId[] = [];
  let isAll = false;
  let rest = trimmed;

  while (rest.startsWith('@')) {
    const m = /^@([^\s，,。！？!?:：]+)/.exec(rest);
    if (!m) break;
    const token = m[1];
    rawTargets.push(token);
    const matched = matchSingleMentionToken(token, candidates);
    if (matched) {
      if (matched.isAll) {
        isAll = true;
      } else if (!targetSeats.includes(matched.id as SeatId)) {
        targetSeats.push(matched.id as SeatId);
      }
    }
    rest = rest.slice(m[0].length).replace(/^[\s，,:：]+/, '');
  }

  if (isAll) {
    const pool = candidates
      .filter((c) => !c.isAll && c.id !== 'steward')
      .map((c) => c.id as SeatId);
    const chosen = pool.slice(0, 3);
    return {
      isMention: true,
      isAll: true,
      targetSeats: chosen.length > 0 ? chosen : ['ceo', 'cpa', 'legal_ip'],
      rawTargets,
      question: rest || trimmed,
    };
  }

  if (targetSeats.length === 0) {
    targetSeats.push('steward');
  }
  return {
    isMention: true,
    isAll: false,
    targetSeats: targetSeats.slice(0, 3),
    rawTargets,
    question: rest || trimmed,
  };
}

export type SlashCommandId = 'start' | 'ground' | 'fork' | 'canvas' | 'ledger' | 'invite' | 'todo' | 'export';

export interface SlashCommandDef {
  id: SlashCommandId;
  cmd: `/${SlashCommandId}`;
  usage: string;
  description: string;
  requiresArg?: boolean;
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { id: 'start', cmd: '/start', usage: '/start', description: '立即结束追问，让顾问团开聊' },
  { id: 'ground', cmd: '/ground', usage: '/ground [关键词]', description: '全网找资料和真实商业案例' },
  { id: 'fork', cmd: '/fork', usage: '/fork <新设想>', description: '换个设想试试', requiresArg: true },
  { id: 'canvas', cmd: '/canvas', usage: '/canvas', description: '展开右侧白话生意九宫格体检' },
  { id: 'ledger', cmd: '/ledger', usage: '/ledger', description: '展开右侧 12 个月现金流细账' },
  { id: 'invite', cmd: '/invite', usage: '/invite', description: '打开右侧「在场班子 / 邀请顾问」面板' },
  { id: 'todo', cmd: '/todo', usage: '/todo', description: '挂进待办清单' },
  { id: 'export', cmd: '/export', usage: '/export', description: '导出这次讨论' },
];

export const SLASH_COMMANDS_EN: readonly SlashCommandDef[] = [
  { id: 'start', cmd: '/start', usage: '/start', description: 'Skip more questions and start the debate now' },
  { id: 'ground', cmd: '/ground', usage: '/ground [topic]', description: 'Search public data and real business cases' },
  { id: 'fork', cmd: '/fork', usage: '/fork <new assumption>', description: 'Try a different assumption side by side', requiresArg: true },
  { id: 'canvas', cmd: '/canvas', usage: '/canvas', description: 'Open the 9-box business health check' },
  { id: 'ledger', cmd: '/ledger', usage: '/ledger', description: 'Open the 12-month cash-flow sandbox' },
  { id: 'invite', cmd: '/invite', usage: '/invite', description: 'Open the advisors & partner twin panel' },
  { id: 'todo', cmd: '/todo', usage: '/todo', description: 'Pin this decision to your to-do list' },
  { id: 'export', cmd: '/export', usage: '/export', description: 'Export this brief as Markdown' },
];

export function getSlashCommands(locale: UiLocale = 'zh-CN'): readonly SlashCommandDef[] {
  return locale === 'en-US' ? SLASH_COMMANDS_EN : SLASH_COMMANDS;
}

/** 检测输入框是否正在键入 `/` 斜杠指令（第一个词内尚未含空格）。 */
export function detectActiveSlash(value: string, cursorPos: number): ActiveTokenMatch | null {
  const pos = Math.max(0, Math.min(cursorPos, value.length));
  const leadSpaces = value.length - value.trimStart().length;
  if (value[leadSpaces] !== '/') return null;
  if (pos <= leadSpaces) return null;
  const fragment = value.slice(leadSpaces + 1, pos);
  if (/\s/.test(fragment)) return null;
  return { start: leadSpaces, end: pos, query: fragment };
}

export function filterSlashCommands(query: string, locale: UiLocale = 'zh-CN'): SlashCommandDef[] {
  const list = getSlashCommands(locale);
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter(
    (c) =>
      c.id.includes(q) ||
      c.cmd.includes(q) ||
      c.description.toLowerCase().includes(q),
  );
}

export interface ParsedSlashCommand {
  id: SlashCommandId;
  cmd: `/${SlashCommandId}`;
  arg: string;
}

/** 解析完整的 `/` 斜杠指令与参数。 */
export function parseSlashCommand(text: string): ParsedSlashCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const m = /^\/([a-zA-Z]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!m) return null;
  const key = m[1].toLowerCase();
  const def = SLASH_COMMANDS.find((c) => c.id === key);
  if (!def) return null;
  return {
    id: def.id,
    cmd: def.cmd,
    arg: (m[2] ?? '').trim(),
  };
}

export interface OrcaGroupRoundSection {
  round: 1 | 2;
  title: string;
  entries: SeatEntry[];
}

export interface OrcaChatTurnGroup {
  id: string;
  userMessage: string;
  author: string;
  createdAt: number;
  replies: ChatRoomReplyRecord[];
}

export interface OrcaGroupStreamModel {
  rounds: OrcaGroupRoundSection[];
  chatTurns: OrcaChatTurnGroup[];
  participantSeats: SeatId[];
  totalMessages: number;
}

/** 将 ProcessItem 与实时 @点名回复组装为群聊交锋室结构。 */
export function assembleOrcaGroupStream(
  process: ProcessItem | null | undefined,
  chatReplies: readonly ChatRoomReplyRecord[] = [],
): OrcaGroupStreamModel {
  const round1: SeatEntry[] = [];
  const round2: SeatEntry[] = [];
  const participantSet = new Set<SeatId>();

  if (process) {
    for (const entry of process.entries) {
      if (entry.type !== 'seat') continue;
      // 已完结但无发言体（常见于 steward 汇总节点）不占空白气泡
      if (!entry.utterance && entry.status !== 'running' && entry.status !== 'rewriting' && entry.status !== 'waiting') {
        continue;
      }
      participantSet.add(entry.seat);
      if (entry.round === 2) round2.push(entry);
      else round1.push(entry);
    }
  }

  const rounds: OrcaGroupRoundSection[] = [];
  if (round1.length > 0) {
    rounds.push({ round: 1, title: '第 1 轮 · 各位顾问独立给看法', entries: round1 });
  }
  if (round2.length > 0) {
    rounds.push({ round: 2, title: '第 2 轮 · 互相挑刺与反驳', entries: round2 });
  }

  const chatTurns: OrcaChatTurnGroup[] = [];
  for (const reply of chatReplies) {
    participantSet.add(reply.seatId);
    const prev = chatTurns.at(-1);
    if (
      prev &&
      prev.userMessage === reply.userMessage &&
      prev.author === reply.author &&
      Math.abs(reply.createdAt - prev.createdAt) < 120_000
    ) {
      prev.replies.push(reply);
    } else {
      chatTurns.push({
        id: `chat:${reply.id}`,
        userMessage: reply.userMessage,
        author: reply.author || '你',
        createdAt: reply.createdAt,
        replies: [reply],
      });
    }
  }

  return {
    rounds,
    chatTurns,
    participantSeats: [...participantSet],
    totalMessages: round1.length + round2.length + chatReplies.length,
  };
}

export function seatAvatarMeta(
  seat: SeatId,
  seats?: readonly SeatSpec[],
  locale: UiLocale = 'zh-CN',
): { initials: string; tone: string } {
  const isEn = locale === 'en-US';
  switch (seat) {
    case 'steward':
      return { initials: isEn ? 'G' : '总', tone: 'steward' };
    case 'ceo':
      return { initials: isEn ? 'D' : '舵', tone: 'ceo' };
    case 'hrd':
      return { initials: isEn ? 'P' : '人', tone: 'ops' };
    case 'cost_analyst':
      return { initials: isEn ? 'C' : '钱', tone: 'growth' };
    case 'cpa':
      return { initials: isEn ? 'T' : '税', tone: 'cpa' };
    case 'legal_ip':
      return { initials: isEn ? 'L' : '法', tone: 'legal' };
    case 'industry_compliance':
      return { initials: isEn ? 'R' : '规', tone: 'product' };
    case 'intl_trade_legal':
      return { initials: isEn ? 'W' : '海', tone: 'psych' };
    case 'cto':
      return { initials: isEn ? 'B' : '技', tone: 'cto' };
    default: {
      const name = plainSeatName(seat, seats, locale);
      const chars = [...name.replace(/\s+/g, '')];
      return { initials: chars.slice(0, 1).join('').toUpperCase() || (isEn ? 'A' : '顾'), tone: 'guest' };
    }
  }
}

export function deriveFallbackOrcadStatus(
  runtimeInfo?: RuntimeInfo | null,
  activeWorkersCount = 0,
): OrcadRuntimeStatus {
  const isReplay = Boolean(runtimeInfo?.isOfflineReplay);
  const liveChannels = runtimeInfo?.liveChannels ?? [];
  return {
    reachable: false,
    state: isReplay ? 'replay' : 'offline',
    runtimeId: null,
    appVersion: null,
    agents: [
      { id: 'default', name: runtimeInfo?.defaultModel || 'claude-opus-5-5', default: true },
    ],
    bots: [],
    mcpServers: [],
    arkheMcpRegistered: false,
    activeWorkersCount,
    channels: liveChannels.map((ch) => ({
      id: ch.id,
      model: ch.model,
      state: ch.state,
      isReplay: ch.isReplay,
    })),
    checkedAt: Date.now(),
  };
}

const REDACTED_TOKEN_RE = /\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]/g;

function normalizeNoteText(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 判断一条 human_note 是否已作为 @点名 的 userMessage 渲染在 OrcaGroupStream 群聊流中，
 * 同时兼容服务端对 userNote.text 做隐私脱敏（如 [AMOUNT_1] / [PHONE_1]）后的文本比对。
 */
export function isDuplicateChatMentionNote(
  noteText: string,
  chatReplies: readonly ChatRoomReplyRecord[],
): boolean {
  if (chatReplies.length === 0) return false;
  const normNote = normalizeNoteText(noteText);
  if (!normNote) return false;

  const normalizedMessages = chatReplies.map((r) => normalizeNoteText(r.userMessage)).filter(Boolean);
  if (normalizedMessages.includes(normNote)) return true;

  if (REDACTED_TOKEN_RE.test(normNote)) {
    REDACTED_TOKEN_RE.lastIndex = 0;
    const parts = normNote.split(REDACTED_TOKEN_RE).map(escapeRegExp);
    const pattern = new RegExp(`^${parts.join('.+')}$`);
    if (normalizedMessages.some((msg) => pattern.test(msg))) return true;
  }

  return false;
}
