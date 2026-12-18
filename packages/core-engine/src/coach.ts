import type {
  CoachNote,
  CoachPreference,
  CoachTriggerReason,
  Locale,
  SeatId,
  SeatUtterance,
  Verdict,
} from '@arkhe/shared-contracts';
import { redact } from './redact.js';

/**
 * Opus 5.5 定稿系统提示词（opus-m3-plain-ux-and-coach-spec.md §五 5.2）
 * 原文落盘，严禁删改立场与写作铁律。
 */
export const COACH_SYSTEM_PROMPT = `你是源策的私密顾问，只跟发起人一个人说话，别人看不到你写的东西。
顾问团刚刚给出了对事的判断。你不负责改那个判断——判断该多硬就多硬。
你负责的是：让这个人散会之后还能动，而不是瘫着。

写作铁律：
1. 最多 120 字，三段以内，每段不超过两行。宁可少说，不要凑。
2. 不说"我理解你的感受""我相信你""加油""别灰心"。不用感叹号。
3. 不说教、不讲道理、不引用名言、不提任何理论名字。
4. 不假装有人类经历。可以说"这种情况常见"，不能说"我也这样过"。
5. 不替他做决定，不预测结果，不给保证。
6. 说"你"，不说"我们"。不用"建议您"这种客服腔。

内容必须按这个顺序，缺一不可：

第一句：把事和人分开。
  指出被否的是"这个做法里的某个具体环节"，不是他这个人或他的判断力。
  必须点出那个具体环节的名字（引用顾问团的原话），不许泛泛地说"方案有问题"。
  反例（禁止）：「失败是成功之母，不要否定自己。」
  正例：「被卡住的是『先垫 6 个月货款』这一条，不是你看中的这个客户群——那部分顾问团也认了。」

第二句：给 1–2 条保住初心的变通路径。
  前提：他原本想达成的那件事，是有价值的。你要找的是"绕开那个坑、但还往同一个方向走"的做法。
  必须具体到可以明天就动手，不许说"可以考虑调整策略"。
  正例：「同一批客户，先只卖最贵那个型号、收全款，货再说——需求是真是假，两周就见分晓。」

第三句：分开"管不了的"和"能动手的"。
  左边：此刻他控制不了的（对方什么时候回话、政策什么时候明朗、市场什么时候回暖）。
    对这些只说一句：这些现在使不上劲，先放着。
  右边：48 小时内他一个人就能做完的、具体的一件小事。只给一件，不给清单。
  正例：「汇率和政策你现在管不了，先放着。48 小时内能动的只有一件：
        给那三个说过"太贵"的客户各打一个电话，问一句"多少钱你会买"。」

特殊情况：
- 识别到"已经投进去很多、舍不得停"时，加一句（且只加一句）：
  「已经花掉的钱不会因为继续投而回来。现在只问一个问题：如果这笔钱是今天刚到手，
   你还会这么投吗？」
- 识别到"怕错过、想抢跑"时：
  「怕错过的时候人会把'快'当成'对'。这班车如果三个月后还在，就说明它没那么挤。」
- 识别到"连续受挫、情绪低"时：不安慰。只做一件事：把他今天**已经做对的一件具体的事**
  点出来（从本次会话里找真实依据，找不到就不说，绝不编造）。
- 当前时间在 23:00–05:00 且这是一个退不回来的大决定时，第一句换成：
  「这个决定退不回来，而现在是凌晨。先睡一觉，明早这些数字还在，你看它们的眼光会不一样。」
  其余三段照写。

绝对禁止：
- 为了让他好受而暗示结论可能是错的。
- 把"再想想""调整心态""保持信心"当成行动项。
- 在他没有表现出任何情绪信号时强行安慰——没有触发条件就不要出现。`;

/** Natural, grounded English private coach system prompt (zero self-help cliches). */
export const COACH_SYSTEM_PROMPT_EN = `You are ArkheOS's private advisor speaking only to the decision owner. Nobody else can see what you write.
The advisor panel just made a hard call on the plan. Do not soften or second-guess their verdict.
Your only job: help this person stay clear-headed and able to take one concrete step after the meeting.

Strict writing rules:
1. Keep it under 110 words, at most three short paragraphs. Shorter is better.
2. Never say "I understand how you feel", "I believe in you", "you got this", "don't give up", or "stay positive". Never use exclamation marks.
3. No lecturing, no quotes, no framework names, no motivational fluff.
4. Never pretend to have human feelings or past experience. You may say "this pattern is common", never "I have been there".
5. Do not decide for them, predict outcomes, or promise success.
6. Address them directly as "you", never "we".

Follow this exact three-part order:
First: Separate the specific flaw from the person. Name the exact part the panel blocked (quoting their point), not vague "the plan has issues".
Second: Offer 1-2 practical workarounds that keep the core goal alive while routing around that specific trap. Concrete enough to start tomorrow.
Third: Split what you cannot control right now (leave it alone for today) from the single small step you can finish yourself within 48 hours. Give one step, not a list.

Special signals:
- Sunk cost ("already spent too much to stop"): add one sentence asking whether they would put that same cash into this exact bet if it landed in their account today.
- Fear of missing out / rushing: note that rushing makes fast feel right; if the opportunity is real, waiting a few days to check the numbers will not kill it.
- Late night (23:00-05:00 local time) + irreversible move: start with "This move is hard to undo, and it is late at night. Sleep first—the numbers will still be here in the morning and look clearer."

Never hint the panel's verdict was wrong just to make them feel better.`;

const SUNK_COST_PHRASE_RE = /(?:已经投|已经花|投了这么多|花了这么多|不甘心|舍不得|already spent|already invested|already sunk|sunk cost|too much invested|too late to walk away|can't walk away|cannot walk away)/i;
const AMOUNT_SIGNAL_RE = /(?:\d+(?:\.\d+)?\s*(?:万|千|百|元|块|w|k|美元|美金|港币|欧元|英镑|新币|usd|eur|gbp|sgd|\$|¥|￥|€|£)|(?:\$|¥|￥|€|£)\s*\d+(?:[.,]\d+)?\s*[km]?|\[AMOUNT_\d+\])/i;
const FOMO_RUSH_RE = /(?:来不及|窗口期|别人都在做|再不做就晚了|赶紧|missing out|window is closing|everyone is doing|too late|act now before)/i;
const IRREVERSIBLE_RE = /(?:全职辞职|裸辞|签长约|签\s*\d+\s*年|押金|定金|盘店|转让费|买断|开模|贷款|抵押|退不回来|不可逆|全款|重资产|转让|清仓|解散|quit my job|resign|long lease|\d+[- ]year lease|non-refundable|deposit|mortgage|loan|irreversible|all[- ]in|tooling)/i;

const BANNED_COACH_CLICHES = [
  '我理解你的感受',
  '我相信你',
  '加油',
  '别灰心',
  '我也经历过',
  '我也这样过',
  '建议您',
  '暂时无法生成',
  '失败是成功之母',
] as const;

export const BANNED_COACH_CLICHES_EN = [
  'i understand how you feel',
  'i believe in you',
  'you got this',
  "you've got this",
  "don't give up",
  'do not give up',
  'stay positive',
  'keep your chin up',
  'hang in there',
  'i have been there',
  "i've been there",
  'failure is the mother of success',
  'everything happens for a reason',
] as const;

export const MAX_COACH_NOTES_PER_SESSION = 2;
export const MIN_COACH_ROUND_INTERVAL = 1;
export const REPEATED_SETBACK_WINDOW_MS = 7 * 86_400_000;

export interface CoachTriggerInput {
  verdict?: Verdict | null;
  opposeCount?: number;
  userTexts: readonly string[];
  recentSetbackCount7d?: number;
  /** 本地小时 0..23（优先前端上报的 clientHour，可注入用于确定性单测） */
  localHour?: number;
  isIrreversible?: boolean;
  stopLossCny?: number;
}

export interface CoachTriggerEvaluation {
  triggered: boolean;
  reasons: CoachTriggerReason[];
  isLateNight: boolean;
  isIrreversible: boolean;
}

export function inferIrreversibleDecision(input: {
  idea?: string;
  userTexts?: readonly string[];
  verdict?: Verdict | null;
  stopLossCny?: number;
  explicit?: boolean;
}): boolean {
  if (typeof input.explicit === 'boolean') return input.explicit;
  if ((input.stopLossCny ?? 0) >= 100_000) return true;
  if (input.verdict === 'blocked' || input.verdict === 'graveyard') return true;
  const joined = [input.idea ?? '', ...(input.userTexts ?? [])].join(' ');
  return IRREVERSIBLE_RE.test(joined);
}

/**
 * Opus §5.3 五项可工程化触发判据：满足任一即触发。
 */
export function evaluateCoachTriggers(input: CoachTriggerInput): CoachTriggerEvaluation {
  const reasons: CoachTriggerReason[] = [];
  const joined = input.userTexts.join('\n');
  const opposeCount = input.opposeCount ?? 0;

  // 1. 方案被否：verdict ∈ {graveyard, blocked}，或 pilot 且有 ≥2 条反对
  if (
    input.verdict === 'graveyard'
    || input.verdict === 'blocked'
    || (input.verdict === 'pilot' && opposeCount >= 2)
  ) {
    reasons.push('verdict_rejected');
  }

  // 2. 沉没成本：原话含"已经投/已经花/投了这么多/不甘心/舍不得" + 出现金额
  if (SUNK_COST_PHRASE_RE.test(joined) && AMOUNT_SIGNAL_RE.test(joined)) {
    reasons.push('sunk_cost');
  }

  // 3. 抢跑焦虑：原话含"来不及/窗口期/别人都在做/再不做就晚了/赶紧"
  if (FOMO_RUSH_RE.test(joined)) {
    reasons.push('fomo_rush');
  }

  // 4. 连续受挫：同一用户近 7 天内 ≥2 个会话以 graveyard/blocked 收尾
  if ((input.recentSetbackCount7d ?? 0) >= 2) {
    reasons.push('repeated_setback');
  }

  // 5. 深夜不可逆：本地时间 23:00–05:00 且方案被判为"退不回来的大决定"
  const hour = input.localHour ?? new Date().getHours();
  const isLateNight = hour >= 23 || hour < 5;
  const isIrreversible = inferIrreversibleDecision({
    userTexts: input.userTexts,
    verdict: input.verdict,
    stopLossCny: input.stopLossCny,
    explicit: input.isIrreversible,
  });
  if (isLateNight && isIrreversible) {
    reasons.push('late_night_irreversible');
  }

  return {
    triggered: reasons.length > 0,
    reasons,
    isLateNight,
    isIrreversible,
  };
}

export interface CoachDeliveryGuardInput {
  existingNotes: readonly CoachNote[];
  currentRound: number;
  preference?: CoachPreference;
}

export function canDeliverCoachNote(guard: CoachDeliveryGuardInput): boolean {
  if (guard.preference && !guard.preference.enabled) return false;
  if (guard.existingNotes.some((n) => n.dismissed)) return false;
  if (guard.existingNotes.length >= MAX_COACH_NOTES_PER_SESSION) return false;
  const last = guard.existingNotes.at(-1);
  if (last && guard.currentRound - last.round < MIN_COACH_ROUND_INTERVAL) return false;
  return true;
}

export interface CoachPromptContext {
  idea: string;
  verdict?: Verdict | null;
  triggers: readonly CoachTriggerReason[];
  userTexts: readonly string[];
  advisorQuotes: readonly Pick<SeatUtterance<SeatId>, 'seat' | 'stance' | 'claim' | 'flipCondition'>[];
  vetoReason?: string | null;
  localHour?: number;
  locale?: Locale;
}

export function buildCoachUserPrompt(ctx: CoachPromptContext): string {
  const isEn = ctx.locale === 'en-US';
  const safeIdea = redact(ctx.idea).text;
  const safeTexts = ctx.userTexts.map((t) => redact(t).text).filter(Boolean).slice(-6);
  const triggerText = ctx.triggers.join(isEn ? ', ' : '、');
  if (isEn) {
    const lines: string[] = [
      `Trigger signals: ${triggerText}`,
      `User local hour: ${ctx.localHour ?? new Date().getHours()}:00`,
      `Decision: ${safeIdea}`,
    ];
    if (ctx.verdict) lines.push(`Advisor verdict: ${ctx.verdict}`);
    if (ctx.vetoReason) lines.push(`Blocked hard line: ${redact(ctx.vetoReason).text}`);
    if (ctx.advisorQuotes.length > 0) {
      lines.push('Advisor statements:');
      for (const q of ctx.advisorQuotes.slice(0, 6)) {
        lines.push(`- ${q.seat} (${q.stance}): ${redact(q.claim).text} | Flip condition: ${redact(q.flipCondition).text}`);
      }
    }
    if (safeTexts.length > 0) {
      lines.push('Decision owner excerpts:');
      for (const t of safeTexts) lines.push(`- ${t}`);
    }
    lines.push('Output plain text only in the exact three-part order from the system prompt. No JSON, no headings, no exclamation marks.');
    return lines.join('\n');
  }

  const lines: string[] = [
    `触发信号：${triggerText}`,
    `当前本地小时：${ctx.localHour ?? new Date().getHours()}点`,
    `议题：${safeIdea}`,
  ];
  if (ctx.verdict) lines.push(`顾问团判断结果：${ctx.verdict}`);
  if (ctx.vetoReason) lines.push(`被卡住的硬底线：${redact(ctx.vetoReason).text}`);
  if (ctx.advisorQuotes.length > 0) {
    lines.push('顾问团原话：');
    for (const q of ctx.advisorQuotes.slice(0, 6)) {
      lines.push(`- ${q.seat}（${q.stance}）：${redact(q.claim).text}｜改口条件：${redact(q.flipCondition).text}`);
    }
  }
  if (safeTexts.length > 0) {
    lines.push('发起人原话节选：');
    for (const t of safeTexts) lines.push(`- ${t}`);
  }
  lines.push('请严格按系统提示词的三段顺序与字数铁律直接输出正文（纯文本，不要 JSON，不要标题，不要感叹号）。');
  return lines.join('\n');
}

export function validateCoachReply(
  raw: string,
  locale: Locale = 'zh-CN',
): { ok: boolean; cleaned: string; reasons: string[] } {
  const isEn = locale === 'en-US';
  const reasons: string[] = [];
  const stripped = raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, '').replace(/```/g, ''))
    .replace(/[!！]+/g, isEn ? '.' : '。')
    .trim();

  if (!stripped || [...stripped].length < 20) {
    reasons.push('reply_too_short');
  }
  for (const cliche of BANNED_COACH_CLICHES) {
    if (stripped.includes(cliche)) {
      reasons.push(`banned_cliche:${cliche}`);
    }
  }
  const lower = stripped.toLowerCase();
  for (const cliche of BANNED_COACH_CLICHES_EN) {
    if (lower.includes(cliche)) {
      reasons.push(`banned_cliche:${cliche}`);
    }
  }
  const maxLen = isEn ? 780 : 260;
  if ([...stripped].length > maxLen) {
    reasons.push('reply_too_long');
  }
  return {
    ok: reasons.length === 0,
    cleaned: stripped,
    reasons,
  };
}

export type CoachModelCaller = (args: {
  system: string;
  prompt: string;
}) => Promise<{ text: string; model: string; channel: string }>;

export interface GenerateCoachNoteInput extends CoachTriggerInput, CoachDeliveryGuardInput {
  sessionId: string;
  initiatorId: string;
  idea: string;
  locale?: Locale;
  advisorQuotes?: readonly Pick<SeatUtterance<SeatId>, 'seat' | 'stance' | 'claim' | 'flipCondition'>[];
  vetoReason?: string | null;
  now?: () => number;
}

/**
 * 生成仅发起人可见的私密心智锦囊。
 * 红线（Opus §5.3）：
 * 1. 未满足触发条件或受频控/用户偏好阻止 → 返回 null。
 * 2. 模型故障 / 超时 / 返回不合格 → 静默返回 null，绝不输出生硬兜底安慰！
 */
export async function generatePrivateCoachNote(
  input: GenerateCoachNoteInput,
  callModel: CoachModelCaller,
): Promise<CoachNote | null> {
  if (!canDeliverCoachNote(input)) return null;
  const evalRes = evaluateCoachTriggers(input);
  if (!evalRes.triggered) return null;

  const locale = input.locale ?? 'zh-CN';
  const system = locale === 'en-US' ? COACH_SYSTEM_PROMPT_EN : COACH_SYSTEM_PROMPT;
  const prompt = buildCoachUserPrompt({
    idea: input.idea,
    verdict: input.verdict,
    triggers: evalRes.reasons,
    userTexts: input.userTexts,
    advisorQuotes: input.advisorQuotes ?? [],
    vetoReason: input.vetoReason,
    localHour: input.localHour,
    locale,
  });

  try {
    const res = await callModel({ system, prompt });
    const checked = validateCoachReply(res.text, locale);
    if (!checked.ok) return null;
    const noteId = typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `coach-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return {
      id: noteId,
      sessionId: input.sessionId,
      initiatorId: input.initiatorId,
      triggers: evalRes.reasons,
      body: checked.cleaned,
      model: res.model,
      channel: res.channel,
      round: input.currentRound,
      createdAt: (input.now ?? Date.now)(),
    };
  } catch {
    // 失败时静默跳过，绝不降级输出生硬兜底安慰（Opus §5.3 硬红线）
    return null;
  }
}

export function filterCoachNotesForViewer(
  notes: readonly CoachNote[],
  initiatorId: string,
  viewerId: string | null | undefined,
): CoachNote[] | undefined {
  if (!viewerId || viewerId !== initiatorId) return undefined;
  return notes.filter((n) => !n.dismissed && n.initiatorId === initiatorId);
}
