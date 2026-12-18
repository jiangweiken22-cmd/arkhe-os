import {
  extractJson,
  redact,
  restore,
  runRebuttalGate,
  systemPrompt,
} from '@arkhe/core-engine';
import {
  CORE_SEATS,
  seatDisplayName,
  verdictDisplayName,
  type CoreSeat,
  type GuideTurn,
  type SeatId,
  type SeatSpec,
  type SeatUtterance,
  type SessionState,
  type Stance,
} from '@arkhe/shared-contracts';
import type { SessionRow } from './store.js';

const CORE_MENTION_ALIASES: Record<CoreSeat, readonly string[]> = {
  steward: ['steward', '大内总管', '大內總管', '总管', '總管', '小管家', 'chief of staff', 'team guide'],
  ceo: ['ceo', '掌舵人', 'ceo战略官', 'ceo 战略官', 'ceo策略長', 'ceo 策略長', '战略官', '策略長', '大老板', '大老闆', 'idea captain'],
  hrd: ['hrd', '管人的人', '人力与采购', '人資與採購', '人力', '人资', '人資', '采购', '採購', '管人和买东西的'],
  cost_analyst: ['cost_analyst', 'cost', '管钱的人', '成本分析师', '成本分析師', '成本', '算成本的'],
  cpa: ['cpa', '管钱和税的人', '财税合规官', '財稅合規官', '财税', '財稅', '财务', '財務', '税务', '稅務', '管钱和税的'],
  legal_ip: ['legal_ip', 'legal', '看合同的人', '法务与知识产权', '法務與智慧財產', '法务', '法務', '知识产权', '智慧財產', '管法律和版权的'],
  industry_compliance: ['industry_compliance', '盯规矩的人', '行业合规官', '產業合規官', '行业合规', '產業合規', '合规官', '合规', '合規', '管规矩的'],
  intl_trade_legal: ['intl_trade_legal', '盯出海规矩的人', '跨境法务官', '跨境法務官', '跨境法务', '跨境法務', '跨境', '出海', '管出国卖货的'],
  cto: ['cto', '做技术的人', 'cto首席技术官', 'cto 首席技术官', '首席技术官', '技术官', '技術長', '技术', '技術', '管技术的'],
};

const MENTION_ALL_RE = /@(?:全体|全體|所有人|全员|全員|all|everyone)(?=$|[\s,，。！!？?:：;；])/i;
const CHAT_EVIDENCE_ENTITY_RE = /(?:合同|协议|发票|专票|水单|回单|流水|编号|批文|定金|采购单|对账单|财报|审计|实测|留存|转化率|样本|访谈|问卷|截图|链接|https?:\/\/|授权证书|意见书|确认函|复核意见|复核函|执照|许可证|压测报告|文号|invoice|contract|receipt|license|audit)/i;
const CHAT_EVIDENCE_DIGIT_RE = /\d/;

export function hasConcreteChatEvidence(message: string): boolean {
  return CHAT_EVIDENCE_ENTITY_RE.test(message) && CHAT_EVIDENCE_DIGIT_RE.test(message);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveMentionTargets(
  message: string,
  targetSeats: unknown,
  sessionSeats: readonly SeatSpec[],
  latestGuide?: GuideTurn,
): { targets: SeatId[]; error?: string } {
  const validSet = new Set<string>([...CORE_SEATS, ...sessionSeats.map((s) => s.id)]);

  if (targetSeats !== undefined) {
    if (!Array.isArray(targetSeats)) {
      return { targets: [], error: 'targetSeats must be an array of seat ids' };
    }
    if (targetSeats.length > 0) {
      const picked: SeatId[] = [];
      for (const raw of targetSeats) {
        if (typeof raw !== 'string' || !raw.trim()) {
          return { targets: [], error: 'targetSeats must contain non-empty strings' };
        }
        const id = raw.trim();
        if (!validSet.has(id)) {
          return { targets: [], error: `unknown seat in targetSeats: ${id}` };
        }
        if (!picked.includes(id as SeatId)) picked.push(id as SeatId);
        if (picked.length >= 3) break;
      }
      return { targets: picked };
    }
  }

  if (MENTION_ALL_RE.test(message)) {
    const coreInSession = sessionSeats.map((s) => s.id).filter((id) => (CORE_SEATS as readonly string[]).includes(id));
    const guidePreferred = (latestGuide?.selectedSeats ?? []).filter(
      (id) => id !== 'steward' && validSet.has(id),
    );
    const defaultCore: SeatId[] = ['ceo', 'cpa', 'legal_ip'];
    const pool = [...new Set([...guidePreferred, ...defaultCore, ...coreInSession])].filter(
      (id) => id !== 'steward' && validSet.has(id),
    );
    return { targets: pool.slice(0, 3) };
  }

  const hits: Array<{ index: number; len: number; seat: SeatId }> = [];

  // 构建待匹配别名列表（核心席位 + 本会话自定义/列席顾问名称与 slug）
  const aliasEntries: Array<{ alias: string; seat: SeatId }> = [];
  for (const seat of CORE_SEATS) {
    for (const alias of CORE_MENTION_ALIASES[seat]) {
      aliasEntries.push({ alias, seat });
    }
  }
  for (const spec of sessionSeats) {
    aliasEntries.push({ alias: spec.id, seat: spec.id });
    if (spec.name?.trim()) aliasEntries.push({ alias: spec.name.trim(), seat: spec.id });
    if (spec.id.startsWith('guest:')) {
      const slug = spec.id.slice('guest:'.length);
      if (slug) aliasEntries.push({ alias: slug, seat: spec.id });
    }
  }

  // 按别名长度降序匹配，避免短别名抢先吃掉长别名
  aliasEntries.sort((a, b) => b.alias.length - a.alias.length);
  const occupiedRanges: Array<[number, number]> = [];
  const isOccupied = (start: number, end: number) =>
    occupiedRanges.some(([s, e]) => start < e && end > s);

  for (const { alias, seat } of aliasEntries) {
    const isAsciiWord = /^[a-z0-9_-]+$/i.test(alias);
    const pattern = isAsciiWord
      ? `@${escapeRegex(alias)}(?![a-z0-9_-])`
      : `@${escapeRegex(alias)}`;
    const re = new RegExp(pattern, 'gi');
    for (const m of message.matchAll(re)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const end = idx + m[0].length;
      if (isOccupied(idx, end)) continue;
      occupiedRanges.push([idx, end]);
      hits.push({ index: idx, len: m[0].length, seat });
    }
  }

  hits.sort((a, b) => a.index - b.index);
  const matched: SeatId[] = [];
  for (const h of hits) {
    if (!matched.includes(h.seat)) matched.push(h.seat);
    if (matched.length >= 3) break;
  }

  if (matched.length > 0) {
    return { targets: matched };
  }

  // 未匹配任何 @ 提及：优先总管，或首轮推荐的首席专家
  if (validSet.has('steward')) return { targets: ['steward'] };
  const recommended = latestGuide?.selectedSeats.find((s) => validSet.has(s));
  if (recommended) return { targets: [recommended] };
  return { targets: [sessionSeats[0]?.id ?? 'steward'] };
}

export function findLatestUtterance(r: SessionRow, seatId: SeatId): SeatUtterance<SeatId> | undefined {
  const utterances = r.orch?.utterances ?? [];
  const matching = utterances.filter((u) => u.seat === seatId);
  return [...matching].reverse().find((u) => u.gate.passed) ?? matching.at(-1);
}

export function buildChatMentionCall(input: {
  row: SessionRow;
  seatId: SeatId;
  message: string;
  newEvidence?: string;
  author: string;
  prior?: SeatUtterance<SeatId>;
}): {
  system: string;
  prompt: string;
  unredact: (s: string) => string;
} {
  const { row, seatId, message, newEvidence, author, prior } = input;
  const isEn = row.locale === 'en-US';
  const seatSpec = row.seats.find((s) => s.id === seatId);
  const baseSystem = systemPrompt(seatId, row.locale, row.edition, seatSpec)
    + (isEn
      ? '\n[Direct Group Mention Discipline] You were @mentioned directly in the ArkheOS group discussion. Respond in plain everyday English from your role without flattering the user. If you previously opposed or issued a veto, never soften your stance or lift the veto unless verifiable new numbers, contracts, or real test proof are shown. Output ONLY a valid JSON object: {stance, claim, evidence, flipCondition, confidence, veto?}.'
      : '\n【群聊点名发言纪律】你正在源策多专家群聊中被用户直接 @点名 发言。请以本席位专业视角回应，绝不阿谀奉承；若此前已给出 oppose 或 veto，在用户未提供可核验的新数字/合同/实测证据前，严禁软化立场或撤销否决。只输出一个合法 JSON 对象，包含字段：stance（support/oppose/conditional）、claim、evidence（字符串数组）、flipCondition、confidence（0-1）；若仍有否决权生效须保留 veto。');

  const latestGuide = row.guide.at(-1);
  const rawLines = isEn
    ? [
        '[Direct Group Mention]',
        `Decision topic: ${row.idea}`,
        `Session stage: ${row.orch?.state ?? 'grilling'}`,
        ...(latestGuide?.diagnosis ? [`Chief of Staff note: ${latestGuide.diagnosis}`] : []),
        ...(prior
          ? [
              '[Your prior statement]',
              `Prior stance: ${prior.stance}`,
              `Prior veto: ${prior.veto ? `Yes (rules: ${prior.veto.ruleIds.join(', ')}; reason: ${prior.veto.reason})` : 'No'}`,
              `Prior claim: ${prior.claim}`,
              `Prior evidence: ${prior.evidence.join('; ')}`,
              `Prior flip condition: ${prior.flipCondition}`,
            ]
          : ['[Your prior statement] None yet—give your independent plain-spoken call based on the topic and question.']),
        `Asked by: ${author}`,
        '[User message]',
        message,
        ...(newEvidence ? ['[New factual evidence]', newEvidence] : []),
      ]
    : [
        '【群聊点名发言】',
        `当前会话议题：${row.idea}`,
        `会话阶段：${row.orch?.state ?? 'grilling'}`,
        ...(latestGuide?.diagnosis ? [`总管最新诊断：${latestGuide.diagnosis}`] : []),
        ...(prior
          ? [
              '【你此前的正式发言】',
              `原立场：${prior.stance}`,
              `原否决权：${prior.veto ? `是（规则：${prior.veto.ruleIds.join('、')}；原因：${prior.veto.reason}）` : '否'}`,
              `原结论：${prior.claim}`,
              `原证据：${prior.evidence.join('；')}`,
              `原改判条件：${prior.flipCondition}`,
            ]
          : ['【你此前的正式发言】暂无历史裁决发言，请基于议题与用户提问直接给出本席位独立判断。']),
        `提问者：${author}`,
        '【用户本条发言】',
        message,
        ...(newEvidence ? ['【新增事实证据】', newEvidence] : []),
      ];

  const redacted = redact(rawLines.join('\n'));
  return {
    system: baseSystem,
    prompt: redacted.text,
    unredact: (s: string) => restore(s, redacted.map),
  };
}

export function evaluateChatMentionReply(input: {
  rawText: string;
  unredact: (s: string) => string;
  prior?: SeatUtterance<SeatId>;
  message: string;
  newEvidence?: string;
}): {
  stance: Stance;
  claim: string;
  evidence: string[];
  flipCondition: string;
  blockedSycophancy: boolean;
} {
  const { rawText, unredact, prior, message, newEvidence } = input;
  const parsed = extractJson(rawText) as Record<string, any> | undefined;

  const validStances: readonly Stance[] = ['support', 'oppose', 'conditional'];
  let stance: Stance = parsed && validStances.includes(parsed.stance)
    ? (parsed.stance as Stance)
    : (prior?.stance ?? 'conditional');

  let claim = parsed && typeof parsed.claim === 'string' && parsed.claim.trim()
    ? unredact(parsed.claim.trim())
    : unredact(rawText.trim().slice(0, 800) || (prior?.claim ?? '当前暂未形成明确结论。'));

  let evidence: string[] = parsed && Array.isArray(parsed.evidence)
    ? parsed.evidence
        .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => unredact(x.trim()))
    : [];
  if (evidence.length === 0) {
    evidence = prior?.evidence?.length ? [...prior.evidence] : [claim];
  }

  let flipCondition = parsed && typeof parsed.flipCondition === 'string' && parsed.flipCondition.trim()
    ? unredact(parsed.flipCondition.trim())
    : (prior?.flipCondition ?? '需补充可核验的真实回款、合同或实测数据后重新评估');

  let veto: { ruleIds: string[]; reason: string } | undefined;
  if (
    parsed?.veto
    && typeof parsed.veto === 'object'
    && Array.isArray(parsed.veto.ruleIds)
    && parsed.veto.ruleIds.length > 0
    && typeof parsed.veto.reason === 'string'
    && parsed.veto.reason.trim()
  ) {
    veto = {
      ruleIds: parsed.veto.ruleIds.map((x: unknown) => unredact(String(x))),
      reason: unredact(parsed.veto.reason.trim()),
    };
  }

  let blockedSycophancy = false;

  // 反阿谀奉承硬门禁：若此前有 oppose 或 veto 发言，且本次试图软化立场或撤销否决，必须通过 runRebuttalGate 校验
  if (prior && (prior.stance === 'oppose' || Boolean(prior.veto))) {
    const wantsSoften = stance === 'support'
      || (prior.stance === 'oppose' && stance !== 'oppose')
      || (Boolean(prior.veto) && !veto);

    if (wantsSoften) {
      const candidateEvidence = newEvidence?.trim()
        ? newEvidence.trim()
        : hasConcreteChatEvidence(message)
          ? message.trim()
          : undefined;

      const gate = runRebuttalGate({
        originalUtterance: prior,
        rebuttalUtterance: {
          stance,
          claim,
          evidence,
          flipCondition,
          ...(veto ? { veto } : {}),
        },
        userChallenge: message,
        ...(candidateEvidence ? { newEvidence: candidateEvidence } : {}),
      });

      if (!gate.passed) {
        blockedSycophancy = true;
        stance = prior.stance;
        claim = `【反滑跪证据锁生效，维持原立场】${prior.claim}`;
        evidence = [...prior.evidence];
        flipCondition = prior.flipCondition;
      }
    }
  }

  return { stance, claim, evidence, flipCondition, blockedSycophancy };
}

export function deriveOrcadGateSpec(
  r: SessionRow,
  action: 'sync_gate' | 'resolve_gate' | 'dispatch_plan',
): {
  title: string;
  state: SessionState;
  question?: string;
  options?: string[];
} {
  const title = r.idea.slice(0, 80);
  const state: SessionState = r.orch?.state ?? 'grilling';

  if (state === 'suspended') {
    return {
      title,
      state,
      question: `会话「${title}」因模型通道故障已暂停，是否恢复推演或切换备用通道？`,
      options: ['恢复推演（resume）', '切换备用模型通道', '暂缓处理'],
    };
  }

  if (state === 'grilling') {
    const nextQ = r.guide.at(-1)?.nextQuestion;
    if (r.mode === 'open_inquiry' && nextQ) {
      return {
        title,
        state,
        question: `待补充关键前提：${nextQ.question}`,
        options: nextQ.quickOptions.length ? nextQ.quickOptions : ['补充事实并继续引导', '直接启动多席位推演'],
      };
    }
    return {
      title,
      state,
      question: `待确认止损线与负责人：「${title}」（当前止损线 ¥${r.stopLossCny}，负责人 ${r.owner || '待指定'}）`,
      options: ['确认止损线并启动推演', '补充背景信息', '暂缓立项'],
    };
  }

  if (state === 'issued') {
    const verdict = r.orch?.order?.verdict;
    const verdictText = verdict ? verdictDisplayName(verdict, r.locale) : '已出结论';
    if (action === 'dispatch_plan') {
      return {
        title,
        state,
        question: `裁决已完成（${verdictText}），是否向 Orca 派发 48h 试单与红线复核行动清单？`,
        options: ['批准派发 48h 试单清单', '仅复核红线与异议项', '归档暂不派发'],
      };
    }
    if (verdict === 'blocked') {
      const vetoSeat = r.orch?.audit?.vetoes?.[0]?.seat;
      const vetoName = vetoSeat ? seatDisplayName(vetoSeat, r.locale, r.edition, r.seats) : '专业席位';
      return {
        title,
        state,
        question: `${vetoName}已触发一票否决，是否按改判条件补充正式合规材料后发起分叉重推？`,
        options: ['补充合规证据并分叉重推', '接受否决并终止方案'],
      };
    }
    const stopLoss = r.orch?.order?.stopLossCny ?? r.stopLossCny;
    return {
      title,
      state,
      question: `最终裁决为「${verdictText}」（止损线 ¥${stopLoss}），是否批准进入小规模试单与 30/90 天复盘？`,
      options: ['批准试单并锁定止损线', '发起假设分叉重推', '暂缓执行'],
    };
  }

  return {
    title,
    state,
    question: `多席位推演进行中（当前阶段：${state}），是否等待终审裁决或中途补充事实证据？`,
    options: ['等待终审裁决', '补充群聊事实插话'],
  };
}
