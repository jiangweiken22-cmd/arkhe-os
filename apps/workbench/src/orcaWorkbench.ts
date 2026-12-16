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
import type { ChatRoomReplyRecord, ExtendedSessionSnapshot, OrcadRuntimeStatus } from './m18Types.js';
import type { ProcessItem, SeatEntry } from './thread.js';
import { distillShortTitle } from './m19Helpers.js';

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

/** 从会话列表与当前快照推导左栏「待你拍板 · Needs you」事项。 */
export function deriveNeedsYouItems(
  sessions: readonly SessionSummaryLike[],
  currentSnapshot?: ExtendedSessionSnapshot | null,
  acknowledgedIds?: ReadonlySet<string>,
): NeedsYouItem[] {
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
        reason: '通道挂起 · 待恢复',
        severity: 'urgent',
        state: s.state,
        verdict: s.verdict,
        updatedAt: s.updatedAt,
      });
    } else if (s.state === 'grilling') {
      out.push({
        sessionId: s.id,
        title,
        reason: s.mode === 'open_inquiry' ? '待答追问 / 待开辩' : '待确认止损与负责人',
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
        reason: s.verdict === 'blocked' ? '红线叫停 · 待复核' : '小步试单 · 待拍板',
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
): MentionCandidate[] {
  const modelBySeat = new Map<string, string>();
  for (const b of bindings ?? []) {
    modelBySeat.set(b.seatId, shortModelName(b.primaryModel));
  }

  const activeSpecs: Array<{ id: SeatId; name: string; focus?: string }> =
    seats && seats.length > 0
      ? seats.map((s) => ({ id: s.id, name: seatDisplayName(s.id, 'zh-CN', 'executive', seats), focus: s.focus }))
      : (['steward', ...CORE_SEATS] as SeatId[]).map((id) => ({
          id,
          name: seatDisplayName(id, 'zh-CN', 'executive'),
        }));

  const out: MentionCandidate[] = [
    {
      id: 'all',
      label: '全体专家',
      aliases: ['全体', '全体专家', '所有人', '大家', 'all', 'everyone'],
      badge: '召集多席回应',
      isAll: true,
    },
  ];

  const seen = new Set<string>();
  for (const spec of activeSpecs) {
    if (seen.has(spec.id)) continue;
    seen.add(spec.id);
    const baseAliases = CORE_ALIASES[spec.id] ?? [];
    const guestTag = isGuestSeat(spec.id) ? '列席顾问' : (modelBySeat.get(spec.id) ?? '在席');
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

export type SlashCommandId = 'start' | 'ground' | 'fork' | 'canvas' | 'ledger' | 'invite' | 'orcad' | 'export';

export interface SlashCommandDef {
  id: SlashCommandId;
  cmd: `/${SlashCommandId}`;
  usage: string;
  description: string;
  requiresArg?: boolean;
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { id: 'start', cmd: '/start', usage: '/start', description: '立即结束追问，召集专家团进群开辩' },
  { id: 'ground', cmd: '/ground', usage: '/ground [关键词]', description: '触发全网公开检索补数与经管案例对齐' },
  { id: 'fork', cmd: '/fork', usage: '/fork <新假设>', description: '派生反事实商业假设分支', requiresArg: true },
  { id: 'canvas', cmd: '/canvas', usage: '/canvas', description: '展开右侧白话商业模式九宫格与跨格排雷' },
  { id: 'ledger', cmd: '/ledger', usage: '/ledger', description: '展开右侧税后 12 个月现金流沙盘' },
  { id: 'invite', cmd: '/invite', usage: '/invite', description: '打开右侧「班子与列席 / 蒸馏真人顾问」面板' },
  { id: 'orcad', cmd: '/orcad', usage: '/orcad', description: '同步当前会话与待拍板门禁至本机 orcad 底座' },
  { id: 'export', cmd: '/export', usage: '/export', description: '导出完整商业决策审计纪要 Markdown' },
];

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

export function filterSlashCommands(query: string): SlashCommandDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SLASH_COMMANDS];
  return SLASH_COMMANDS.filter(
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
    rounds.push({ round: 1, title: '第 1 轮 · 各席独立初判', entries: round1 });
  }
  if (round2.length > 0) {
    rounds.push({ round: 2, title: '第 2 轮 · 跨席交锋与反驳', entries: round2 });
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
): { initials: string; tone: string } {
  switch (seat) {
    case 'steward':
      return { initials: '总', tone: 'steward' };
    case 'ceo':
      return { initials: 'CEO', tone: 'ceo' };
    case 'hrd':
      return { initials: '组织', tone: 'ops' };
    case 'cost_analyst':
      return { initials: '成本', tone: 'growth' };
    case 'cpa':
      return { initials: '财税', tone: 'cpa' };
    case 'legal_ip':
      return { initials: '法务', tone: 'legal' };
    case 'industry_compliance':
      return { initials: '合规', tone: 'product' };
    case 'intl_trade_legal':
      return { initials: '跨境', tone: 'psych' };
    case 'cto':
      return { initials: 'CTO', tone: 'cto' };
    default: {
      const name = seatDisplayName(seat, 'zh-CN', 'executive', seats);
      const chars = [...name.replace(/\s+/g, '')];
      return { initials: chars.slice(0, 2).join('') || '顾', tone: 'guest' };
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
