/**
 * 只读脱敏简报链接生成与解码（M3.5）：
 * - 强制剥离私密心智锦囊（coachNotes），任何情况下绝不进入分享数据；
 * - 可选隐藏具体金额（把止损线、投入额以及正文中的数字金额替换为「已隐藏金额 / Amount hidden」）。
 */
import type { SeatSpec, Verdict } from '@arkhe/shared-contracts';
import type { CurrencyCode, UiLocale } from '@arkhe/i18n-locales';
import { derive48hAction } from './decisionMap.js';
import { formatMoney, formatMonthDay } from './format.js';
import { seatName, shellCopy } from './shellCopy.js';
import { plainThinkingHeadline } from './plainCopy.js';
import type { HumanOpinion } from './m18Types.js';
import type { Thread, VerdictItem } from './thread.js';

export interface RedactedBriefPayload {
  v: 1;
  locale: UiLocale;
  currency: CurrencyCode;
  hideAmounts: boolean;
  idea: string;
  verdict: Verdict;
  verdictLabel: string;
  headline: string;
  owner: string;
  stopLossText: string;
  reviewDatesText: string;
  reasons: string[];
  dissents: Array<{ seat: string; claim: string }>;
  flips: Array<{ seat: string; condition: string }>;
  action48h: {
    hypothesis: string;
    minimalTest: string;
    passSignal: string;
  };
  humanOpinions: Array<{ author: string; stance: string; note: string }>;
  createdAt: number;
}

const MONEY_TEXT_RE = /(?:[¥$€£]|S\$|CNY|USD|EUR|GBP|SGD)\s*\d[\d,.]*(?:\s*(?:万|千|亿|k|K|M))?|\d[\d,.]*\s*(?:万元|万|千元|元|块钱|块|美元|欧元|英镑|新币)/g;

export function maskAmountsInText(text: string, locale: UiLocale = 'zh-CN'): string {
  const placeholder = locale === 'en-US' ? '[Amount hidden]' : '[已隐藏金额]';
  return text.replace(MONEY_TEXT_RE, placeholder);
}

export function buildRedactedBriefPayload(params: {
  verdict: VerdictItem;
  idea: string;
  seats?: readonly SeatSpec[];
  thread?: Thread | null;
  humanOpinions?: readonly HumanOpinion[];
  hideAmounts: boolean;
  locale: UiLocale;
  currency: CurrencyCode;
}): RedactedBriefPayload {
  const { verdict, idea, seats, thread, humanOpinions = [], hideAmounts, locale, currency } = params;
  const c = shellCopy(locale);
  const sanitize = (s: string) => (hideAmounts ? maskAmountsInText(s, locale) : s);
  const action48h = derive48hAction(verdict, thread?.audience ?? verdict.order.audience ?? null, seats);

  const rawHeadline =
    verdict.verdict === 'blocked' && verdict.veto
      ? c.verdict.blockedWhy(seatName(verdict.veto.seat, seats, locale), verdict.veto.reason)
      : plainThinkingHeadline(verdict.headline);

  return {
    v: 1,
    locale,
    currency,
    hideAmounts,
    idea: sanitize(idea).slice(0, 260),
    verdict: verdict.verdict,
    verdictLabel: c.verdict.names[verdict.verdict],
    headline: sanitize(rawHeadline).slice(0, 320),
    owner: verdict.owner || (locale === 'en-US' ? 'TBD' : '待定'),
    stopLossText: hideAmounts
      ? (locale === 'en-US' ? '[Amount hidden]' : '[已隐藏金额]')
      : formatMoney(verdict.stopLossCny, currency, locale),
    reviewDatesText: `${formatMonthDay(verdict.reviewDates.t30, locale)} / ${formatMonthDay(verdict.reviewDates.t90, locale)}`,
    reasons: verdict.reasons.slice(0, 4).map((r) => sanitize(r.sentence).slice(0, 240)),
    dissents: verdict.dissents.slice(0, 4).map((d) => ({
      seat: seatName(d.seat, seats, locale),
      claim: sanitize(d.claim).slice(0, 240),
    })),
    flips: verdict.flips.slice(0, 4).map((f) => ({
      seat: seatName(f.seat, seats, locale),
      condition: sanitize(f.condition).slice(0, 200),
    })),
    action48h: {
      hypothesis: sanitize(action48h.hypothesis).slice(0, 220),
      minimalTest: sanitize(action48h.minimalTest).slice(0, 240),
      passSignal: sanitize(action48h.passSignal).slice(0, 220),
    },
    humanOpinions: humanOpinions.slice(0, 8).map((op) => ({
      author: op.author,
      stance: op.stance,
      note: sanitize(op.note).slice(0, 180),
    })),
    createdAt: Date.now(),
  };
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function encodeRedactedBrief(payload: RedactedBriefPayload): string {
  return toBase64Url(JSON.stringify(payload));
}

export function decodeRedactedBrief(encoded: string): RedactedBriefPayload | null {
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<RedactedBriefPayload>;
    if (!parsed || parsed.v !== 1 || typeof parsed.idea !== 'string' || typeof parsed.verdictLabel !== 'string') {
      return null;
    }
    return parsed as RedactedBriefPayload;
  } catch {
    return null;
  }
}

export function buildRedactedBriefUrl(payload: RedactedBriefPayload, originAndPath?: string): string {
  const loc = (globalThis as { location?: { origin: string; pathname: string } }).location;
  const base = originAndPath ?? (loc ? `${loc.origin}${loc.pathname}` : '');
  return `${base}#brief=${encodeRedactedBrief(payload)}`;
}
