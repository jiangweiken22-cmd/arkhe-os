/**
 * M3.3 多真人 + AI 顾问 + 合伙人分身 `@` 混编前端候选项与解析器。
 * 独立模块，完全兼容既有 orcaWorkbench.ts，零冲突扩展真人参与者点名。
 */
import type { UiLocale } from '@arkhe/i18n-locales';
import {
  isGuestSeat,
  type ModelChannelBinding,
  type RoomParticipant,
  type SeatId,
  type SeatSpec,
} from '@arkhe/shared-contracts';
import {
  buildMentionCandidates,
  filterMentionCandidates,
  type MentionCandidate,
} from './orcaWorkbench.js';

export type MixedMentionKind = 'group' | 'human' | 'ai' | 'twin';

export interface MixedMentionCandidate extends MentionCandidate {
  kind: MixedMentionKind;
  participantId?: string;
}

/** 合并同房真人 + AI 顾问 + 合伙人分身 + 群体点名为统一 `@` 候选列表 */
export function buildMixedMentionCandidates(
  seats?: readonly SeatSpec[],
  bindings?: readonly ModelChannelBinding[],
  participants?: readonly RoomParticipant[],
  locale: UiLocale = 'zh-CN',
): MixedMentionCandidate[] {
  const isEn = locale === 'en-US';
  const baseAi = buildMentionCandidates(seats, bindings, locale);
  const out: MixedMentionCandidate[] = [];

  const humanList = (participants ?? []).filter((p) => p.online !== false);
  if (humanList.length > 0) {
    out.push({
      id: 'all',
      label: isEn ? 'Everyone' : '所有人',
      aliases: ['所有人', '全体成员', 'everyone', 'all'],
      badge: isEn ? 'Teammates & advisors' : '真人和顾问一起回应',
      isAll: true,
      kind: 'group',
    });
    for (const p of humanList) {
      const roleNote = p.role === 'host'
        ? (isEn ? 'Human · Host' : '真人 · 房主')
        : p.permission === 'speak'
          ? (isEn ? `Human${p.roleTitle ? ` · ${p.roleTitle}` : ''}` : `真人${p.roleTitle ? ` · ${p.roleTitle}` : ''}`)
          : (isEn ? 'Human · Viewer' : '真人 · 旁听');
      out.push({
        id: `human:${p.id}` as SeatId,
        label: p.displayName,
        aliases: [p.displayName, ...(p.roleTitle ? [p.roleTitle] : [])],
        badge: roleNote,
        kind: 'human',
        participantId: p.id,
      });
    }
  }

  for (const item of baseAi) {
    if (item.isAll) {
      out.push({
        ...item,
        label: isEn ? 'All Advisors' : '全体顾问',
        badge: isEn ? 'Ask multiple advisors' : '召集多位顾问回应',
        kind: 'group',
      });
      continue;
    }
    const isTwin = isGuestSeat(item.id);
    out.push({
      ...item,
      kind: isTwin ? 'twin' : 'ai',
    });
  }

  return out;
}

export function filterMixedMentionCandidates(
  candidates: readonly MixedMentionCandidate[],
  query: string,
): MixedMentionCandidate[] {
  return filterMentionCandidates(candidates, query) as MixedMentionCandidate[];
}

export interface ParsedMixedMention {
  isMention: boolean;
  targetSeats: SeatId[];
  targetHumanIds: string[];
  targetHumanNames: string[];
  isAllMixed: boolean;
  question: string;
}

/** 解析单条消息中的 `@真人`、`@AI顾问`、`@合伙人分身` 或 `@所有人` 混编点名（同时支持中英文称呼） */
export function parseMixedMentionCommand(
  text: string,
  seats?: readonly SeatSpec[],
  participants?: readonly RoomParticipant[],
): ParsedMixedMention {
  const trimmed = text.trim();
  const zhCandidates = buildMixedMentionCandidates(seats, undefined, participants, 'zh-CN');
  const enCandidates = buildMixedMentionCandidates(seats, undefined, participants, 'en-US');
  const candidates: MixedMentionCandidate[] = zhCandidates.map((c) => {
    const enMatch = enCandidates.find((e) => e.id === c.id && e.kind === c.kind);
    if (!enMatch) return c;
    const mergedAliases = [...new Set([...c.aliases, c.label, enMatch.label, ...enMatch.aliases])];
    return { ...c, aliases: mergedAliases };
  });
  const targetSeats: SeatId[] = [];
  const targetHumanIds: string[] = [];
  const targetHumanNames: string[] = [];
  let isAllMixed = false;

  const tokenMatches = [...trimmed.matchAll(/@([^\s，,。！？!?:：@]+)/g)];
  if (tokenMatches.length === 0) {
    return {
      isMention: false,
      targetSeats: [],
      targetHumanIds: [],
      targetHumanNames: [],
      isAllMixed: false,
      question: trimmed,
    };
  }

  for (const m of tokenMatches) {
    const rawTok = m[1].trim().toLowerCase();
    if (!rawTok) continue;
    if (rawTok === '所有人' || rawTok === '全体成员' || rawTok === 'everyone') {
      isAllMixed = true;
      for (const p of participants ?? []) {
        if (!targetHumanIds.includes(p.id)) {
          targetHumanIds.push(p.id);
          targetHumanNames.push(p.displayName);
        }
      }
      const aiPool = candidates
        .filter((c) => (c.kind === 'ai' || c.kind === 'twin') && c.id !== 'steward')
        .map((c) => c.id as SeatId);
      for (const s of aiPool.slice(0, 3)) {
        if (!targetSeats.includes(s)) targetSeats.push(s);
      }
      continue;
    }

    if (rawTok === '全体真人' || rawTok === '所有真人' || rawTok === '全体队友') {
      for (const p of participants ?? []) {
        if (!targetHumanIds.includes(p.id)) {
          targetHumanIds.push(p.id);
          targetHumanNames.push(p.displayName);
        }
      }
      continue;
    }

    if (rawTok === '全体顾问' || rawTok === '全体专家' || rawTok === '全体' || rawTok === 'all') {
      const aiPool = candidates
        .filter((c) => (c.kind === 'ai' || c.kind === 'twin') && c.id !== 'steward')
        .map((c) => c.id as SeatId);
      for (const s of aiPool.slice(0, 3)) {
        if (!targetSeats.includes(s)) targetSeats.push(s);
      }
      continue;
    }

    // 1) 先精确匹配真人/顾问/分身
    const exact = candidates.find(
      (c) =>
        !c.isAll
        && (c.label.toLowerCase() === rawTok
          || c.id.toLowerCase() === rawTok
          || c.aliases.some((a) => a.toLowerCase() === rawTok)),
    );
    const fuzzy = exact ?? candidates.find(
      (c) =>
        !c.isAll
        && (c.label.toLowerCase().includes(rawTok)
          || c.aliases.some((a) => a.toLowerCase().includes(rawTok))),
    );
    if (!fuzzy) continue;
    if (fuzzy.kind === 'human' && fuzzy.participantId) {
      if (!targetHumanIds.includes(fuzzy.participantId)) {
        targetHumanIds.push(fuzzy.participantId);
        targetHumanNames.push(fuzzy.label);
      }
    } else if (!fuzzy.isAll) {
      const sid = fuzzy.id as SeatId;
      if (!targetSeats.includes(sid) && targetSeats.length < 3) {
        targetSeats.push(sid);
      }
    }
  }

  const question = trimmed.replace(/@[^\s，,。！？!?:：@]+[\s，,:：]*/g, '').trim() || trimmed;
  return {
    isMention: targetSeats.length > 0 || targetHumanIds.length > 0,
    targetSeats: targetSeats.slice(0, 3),
    targetHumanIds,
    targetHumanNames,
    isAllMixed,
    question,
  };
}
