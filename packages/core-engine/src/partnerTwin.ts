// M3.3 聊天记录 + 3 分钟问卷蒸馏合伙人分身 & 谈判预演纯逻辑引擎（本机 redact 隐私保护，支持真实模型与离线兜底）。
import type {
  Locale,
  NegotiationDifficulty,
  NegotiationRehearsal,
  NegotiationStance,
  NegotiationSummary,
  NegotiationTurn,
  PartnerDistillSources,
  PartnerMobileSurveyAnswer,
  PartnerMobileSurveyQuestion,
  PartnerNegotiationProfile,
  PartnerQuestionnaireAnswer,
  PartnerQuestionnaireItem,
  PersonaCard,
  TeamDivergenceCard,
  TeamDivergenceItem,
} from '@arkhe/shared-contracts';
import { extractJson } from './gates.js';
import { sanitizePersona } from './prompts.js';
import { redact, restore } from './redact.js';

/** 3 分钟合伙人决策风格问卷（6 题，每题 15–30 秒，覆盖风险观、冲突处理、红线、谈判姿态、松口条件、说话风格） */
export const PARTNER_QUESTIONNAIRE_3MIN: readonly PartnerQuestionnaireItem[] = [
  {
    id: 'risk_appetite',
    title: '出手风格',
    prompt: '面对机会与风险并存的新项目，这位合伙人通常会怎么拍板？',
    options: [
      { value: 'pilot_first', label: '先拿小钱跑两周试点，看到真实回款再放大', signal: '小步试错、数据驱动' },
      { value: 'window_first', label: '设好最高亏多少钱，果断抢时间窗口先占坑', signal: '窗口优先、敢下决断' },
      { value: 'cash_safe', label: '必须先算清稳赚不赔和现金安全垫，否则不动', signal: '稳健保守、现金至上' },
    ],
  },
  {
    id: 'conflict_style',
    title: '分歧处理',
    prompt: '和团队意见不一致时，他平时最常怎么做？',
    options: [
      { value: 'direct_numbers', label: '当面直说反对点，拿账本和数字一条条过', signal: '直面冲突、拿数字说话' },
      { value: 'written_criteria', label: '让双方把判断标准写下来，用小实验定输赢', signal: '先定标准、实验裁决' },
      { value: 'owner_decides', label: '充分说透风险后，由一线负责人拍板并背结果', signal: '权责清晰、结果负责' },
    ],
  },
  {
    id: 'bottom_line',
    title: '不可碰红线',
    prompt: '哪种情况会让他直接翻脸或叫停合作？',
    options: [
      { value: 'cash_bleed', label: '账期太长、垫资没底线、现金流可能断链', signal: '死守现金流红线' },
      { value: 'equity_control', label: '股权比例失衡、退出机制不清或话语权被架空', signal: '死守股权与控制权边界' },
      { value: 'compliance_trust', label: '擦边违规、过度承诺透支客户信任或个人口碑', signal: '死守合规与信誉底线' },
      { value: 'execution_drift', label: '只画大饼没人全职落地、权责不清互相推诿', signal: '死守执行到位与负责人机制' },
    ],
  },
  {
    id: 'negotiation_posture',
    title: '谈判姿态',
    prompt: '上谈判桌谈价格、分成或条款时，他更接近哪种习惯？',
    options: [
      { value: 'firm_anchor', label: '先亮硬锚点，反复追问对方依据，不轻易降价', signal: '强硬守锚、以攻代守' },
      { value: 'conditional_swap', label: '不白给让步，每让一步都要换回等价条件（如定金/排他）', signal: '等价交换、条件绑定' },
      { value: 'long_term_win', label: '愿意前期让一点小利，换取长期绑定与更大盘子', signal: '先让小利、换取长期合作' },
    ],
  },
  {
    id: 'concession_trigger',
    title: '松口开关',
    prompt: '什么证据或条件真正能让他松口让步？',
    options: [
      { value: 'cash_deposit', label: '真金白银的预付款、定金或缩短回款账期', signal: '只认预付款与现金保障' },
      { value: 'real_proof', label: '已经跑出来的真实客户复购、合同或实测账单', signal: '只认已验证的真实数据' },
      { value: 'exit_clause', label: '写清楚阶段里程碑、对赌/退出与止损兜底条款', signal: '只认书面里程碑与兜底条款' },
    ],
  },
  {
    id: 'speaking_tone',
    title: '说话语气',
    prompt: '他在聊天群或会议里平时是怎么说话的？',
    options: [
      { value: 'sharp_direct', label: '直截了当、先抛核心风险和尖锐反问，不绕弯', signal: '锋利直白、一针见血' },
      { value: 'calm_data', label: '冷静克制、喜欢拆账目算细账，用反例提醒', signal: '冷静算账、重事实反例' },
      { value: 'pragmatic_warm', label: '先肯定合理部分，再温和指出硬伤并给折中方案', signal: '务实温和、给折中路径' },
    ],
  },
] as const;

export const PARTNER_QUESTIONNAIRE_3MIN_EN: readonly PartnerQuestionnaireItem[] = [
  {
    id: 'risk_appetite',
    title: 'How They Bet',
    prompt: 'When a new opportunity has both upside and risk, how does this partner usually decide?',
    options: [
      { value: 'pilot_first', label: 'Run a tiny 2-week paid pilot first; scale only after real cash lands', signal: 'small paid tests first' },
      { value: 'window_first', label: 'Set a hard max-loss cap and move fast to grab the timing window', signal: 'speed with a loss cap' },
      { value: 'cash_safe', label: 'Insist on airtight payback math and cash buffer before touching it', signal: 'cash safety first' },
    ],
  },
  {
    id: 'conflict_style',
    title: 'Handling Disagreement',
    prompt: 'When the team disagrees, what does this partner usually do?',
    options: [
      { value: 'direct_numbers', label: 'Voice objections openly and walk through the ledger line by line', signal: 'direct, numbers-driven' },
      { value: 'written_criteria', label: 'Write down clear pass/fail criteria and let a small test settle it', signal: 'test-settled criteria' },
      { value: 'owner_decides', label: 'Air all risks clearly, then let the single owner decide and own the outcome', signal: 'clear single-owner accountability' },
    ],
  },
  {
    id: 'bottom_line',
    title: 'Hard Red Line',
    prompt: 'What makes this partner walk away or veto a deal immediately?',
    options: [
      { value: 'cash_bleed', label: 'Long payment terms, open-ended cash outlay, or cashflow crunch', signal: 'protects cashflow strictly' },
      { value: 'equity_control', label: 'Unfair equity split, vague exit terms, or blurred decision rights', signal: 'protects equity & governance' },
      { value: 'compliance_trust', label: 'Grey-area compliance shortcuts or overpromising to customers', signal: 'protects compliance & trust' },
      { value: 'execution_drift', label: 'Big talk with no full-time owner or blurred accountability', signal: 'demands clear execution ownership' },
    ],
  },
  {
    id: 'negotiation_posture',
    title: 'Negotiation Style',
    prompt: 'At the table on price, splits, or terms, which style fits them best?',
    options: [
      { value: 'firm_anchor', label: 'Set a firm anchor early, press for proof, and rarely budge on price', signal: 'firm anchor, press for proof' },
      { value: 'conditional_swap', label: 'Never give free concessions—every give must trade for a concrete get', signal: 'strict give-and-get trades' },
      { value: 'long_term_win', label: 'Willing to yield small points upfront to lock in a larger long-term win', signal: 'long-term partnership focus' },
    ],
  },
  {
    id: 'concession_trigger',
    title: 'What Makes Them Move',
    prompt: 'What concrete proof actually convinces this partner to say yes?',
    options: [
      { value: 'cash_deposit', label: 'Upfront deposit, prepayments, or shorter payment terms', signal: 'cash upfront & faster payback' },
      { value: 'real_proof', label: 'Real repeat orders, signed contracts, or verified customer bills', signal: 'verified customer proof' },
      { value: 'exit_clause', label: 'Written milestones, vesting/exit clauses, and a hard stop-loss floor', signal: 'written milestones & downside cap' },
    ],
  },
  {
    id: 'speaking_tone',
    title: 'How They Talk',
    prompt: 'How do they typically sound in group chats or meetings?',
    options: [
      { value: 'sharp_direct', label: 'Blunt and straight to the riskiest flaw with sharp follow-up questions', signal: 'blunt and razor-sharp' },
      { value: 'calm_data', label: 'Calm and methodical—breaks down unit math and brings counterexamples', signal: 'calm, math-focused' },
      { value: 'pragmatic_warm', label: 'Acknowledges what works first, then calmly flags the gap and offers a middle ground', signal: 'pragmatic and constructive' },
    ],
  },
] as const;

export function getPartnerQuestionnaire3Min(locale: Locale = 'zh-CN'): readonly PartnerQuestionnaireItem[] {
  return locale === 'en-US' ? PARTNER_QUESTIONNAIRE_3MIN_EN : PARTNER_QUESTIONNAIRE_3MIN;
}

export interface ParsedChatMessage {
  speaker: string;
  text: string;
  timestamp?: string;
}

export interface ParsedChatHistory {
  messages: ParsedChatMessage[];
  speakers: Array<{ name: string; count: number }>;
  detectedFormat: 'wechat' | 'colon' | 'json' | 'plain';
}

const WECHAT_HEADER_RE = /^(?:(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)\s+(.+?)|(.+?)\s+(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)|(.+?)\s+(\d{1,2}:\d{2}(?::\d{2})?))[:：]?\s*$/;
const COLON_LINE_RE = /^([^\s:：\[\]()（）]{1,20})\s*[:：]\s*(.+)$/;
const SYSTEM_SPEAKER_RE = /^(?:系统消息|system|时间|日期|撤回|红包|图片|语音|视频)$/i;

/** 解析微信/飞书/钉钉/JSON/普通对话聊天记录，自动识别发言人列表 */
export function parseChatHistory(rawText: string): ParsedChatHistory {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { messages: [], speakers: [], detectedFormat: 'plain' };
  }

  // 1) JSON 数组格式
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.messages)
          ? parsed.messages
          : null;
      if (arr) {
        const messages: ParsedChatMessage[] = [];
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const sp = String(obj.speaker ?? obj.sender ?? obj.author ?? obj.name ?? '').trim();
          const txt = String(obj.text ?? obj.content ?? obj.message ?? '').trim();
          const ts = typeof obj.time === 'string' ? obj.time : typeof obj.timestamp === 'string' ? obj.timestamp : undefined;
          if (sp && txt && !SYSTEM_SPEAKER_RE.test(sp)) {
            messages.push({ speaker: sp.slice(0, 24), text: txt.slice(0, 500), ...(ts ? { timestamp: ts } : {}) });
          }
        }
        if (messages.length > 0) {
          return { messages, speakers: tallySpeakers(messages), detectedFormat: 'json' };
        }
      }
    } catch {
      /* 不是 JSON，按文本解析 */
    }
  }

  const lines = trimmed.split(/\r?\n/);
  const wechatMsgs: ParsedChatMessage[] = [];
  let curSpeaker: string | null = null;
  let curTime: string | undefined;
  let curBuf: string[] = [];

  const flushWechat = () => {
    if (curSpeaker && curBuf.length > 0) {
      const text = curBuf.join(' ').trim();
      if (text && !SYSTEM_SPEAKER_RE.test(curSpeaker)) {
        wechatMsgs.push({ speaker: curSpeaker.slice(0, 24), text: text.slice(0, 500), ...(curTime ? { timestamp: curTime } : {}) });
      }
    }
    curBuf = [];
  };

  let wechatHeaderHits = 0;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const hm = WECHAT_HEADER_RE.exec(line);
    if (hm) {
      flushWechat();
      wechatHeaderHits++;
      curTime = hm[1] || hm[4] || hm[6];
      curSpeaker = (hm[2] || hm[3] || hm[5] || '').trim().replace(/[:：]$/, '');
      continue;
    }
    if (curSpeaker) {
      curBuf.push(line);
    }
  }
  flushWechat();

  if (wechatHeaderHits >= 2 && wechatMsgs.length >= 2) {
    return { messages: wechatMsgs, speakers: tallySpeakers(wechatMsgs), detectedFormat: 'wechat' };
  }

  // 2) `老周：先看现金流` 通用冒号格式
  const colonMsgs: ParsedChatMessage[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const cm = COLON_LINE_RE.exec(line);
    if (cm) {
      const sp = cm[1].trim();
      const txt = cm[2].trim();
      if (sp && txt && !SYSTEM_SPEAKER_RE.test(sp) && !/^https?$/i.test(sp)) {
        colonMsgs.push({ speaker: sp.slice(0, 24), text: txt.slice(0, 500) });
        continue;
      }
    }
    if (colonMsgs.length > 0) {
      colonMsgs[colonMsgs.length - 1].text = `${colonMsgs[colonMsgs.length - 1].text} ${line}`.slice(0, 500);
    }
  }
  if (colonMsgs.length >= 2) {
    return { messages: colonMsgs, speakers: tallySpeakers(colonMsgs), detectedFormat: 'colon' };
  }

  // 3) 纯文本多行发言（归为单人语录）
  const plainMsgs = lines
    .map((l) => l.trim())
    .filter((l) => l.length >= 2)
    .map((text) => ({ speaker: '目标合伙人', text: text.slice(0, 500) }));
  return {
    messages: plainMsgs,
    speakers: tallySpeakers(plainMsgs),
    detectedFormat: 'plain',
  };
}

function tallySpeakers(messages: readonly ParsedChatMessage[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const m of messages) {
    counts.set(m.speaker, (counts.get(m.speaker) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

function findQuestionnaireOption(
  questionId: PartnerQuestionnaireItem['id'],
  answers?: readonly PartnerQuestionnaireAnswer[],
): { label: string; signal: string; note?: string; value: string } | null {
  const ans = answers?.find((a) => a.questionId === questionId);
  if (!ans) return null;
  const item = PARTNER_QUESTIONNAIRE_3MIN.find((q) => q.id === questionId);
  const opt = item?.options.find((o) => o.value === ans.value);
  if (!opt) return null;
  return { value: opt.value, label: opt.label, signal: opt.signal, ...(ans.note?.trim() ? { note: ans.note.trim() } : {}) };
}

/** 从聊天记录 + 3 分钟问卷 + 可选补充材料蒸馏出五层 PersonaCard 与谈判画像（全程先 redact） */
export function distillPartnerTwinProfile(input: {
  name: string;
  roleTitle?: string;
  notes?: string;
  quotes?: readonly string[];
  preferences?: readonly string[];
  chatTranscript?: string;
  targetSpeaker?: string;
  questionnaire?: readonly PartnerQuestionnaireAnswer[];
}): {
  card: PersonaCard;
  negotiationProfile: PartnerNegotiationProfile;
  extractedQuotes: string[];
  speakers: Array<{ name: string; count: number }>;
} {
  const parsedChat = input.chatTranscript ? parseChatHistory(input.chatTranscript) : null;
  let chosenSpeaker = input.targetSpeaker?.trim() || '';
  let speakerMsgs: ParsedChatMessage[] = [];
  if (parsedChat && parsedChat.messages.length > 0) {
    if (chosenSpeaker) {
      speakerMsgs = parsedChat.messages.filter(
        (m) => m.speaker === chosenSpeaker || m.speaker.includes(chosenSpeaker),
      );
    }
    if (speakerMsgs.length === 0) {
      // 优先匹配姓名相近的发言人，否则取发言最多的非“我”发言人
      const byName = parsedChat.speakers.find(
        (s) => s.name === input.name || input.name.includes(s.name) || s.name.includes(input.name),
      );
      const nonMe = parsedChat.speakers.find((s) => !/^(?:我|自己|me|self)$/i.test(s.name));
      chosenSpeaker = byName?.name ?? nonMe?.name ?? parsedChat.speakers[0]?.name ?? '';
      speakerMsgs = parsedChat.messages.filter((m) => m.speaker === chosenSpeaker);
    }
  }

  const rawQuotes = [
    ...(input.quotes ?? []),
    ...speakerMsgs.map((m) => m.text),
  ]
    .map((q) => q.trim())
    .filter((q) => q.length >= 4);

  // 全部先过本机 redact 脱敏保护
  const safeNotes = input.notes ? redact(input.notes).text : '';
  const safeQuotes = rawQuotes.slice(0, 12).map((q) => redact(q).text);
  const safePrefs = (input.preferences ?? []).map((p) => redact(p).text);

  // 抽取代表性口头禅/短句（优先含判断词、数字或反问的句子）
  const catchphrases = [...safeQuotes]
    .sort((a, b) => {
      const score = (s: string) =>
        (/账期|现金|毛利|复购|底线|合同|先算|不行|必须|凭什么|退路|分成|股权/.test(s) ? 3 : 0)
        + (/[？?！!]/.test(s) ? 1 : 0)
        + (s.length >= 8 && s.length <= 45 ? 2 : 0);
      return score(b) - score(a);
    })
    .slice(0, 3)
    .map((q) => q.slice(0, 48));

  const qRisk = findQuestionnaireOption('risk_appetite', input.questionnaire);
  const qConflict = findQuestionnaireOption('conflict_style', input.questionnaire);
  const qBottom = findQuestionnaireOption('bottom_line', input.questionnaire);
  const qPosture = findQuestionnaireOption('negotiation_posture', input.questionnaire);
  const qConcession = findQuestionnaireOption('concession_trigger', input.questionnaire);
  const qTone = findQuestionnaireOption('speaking_tone', input.questionnaire);

  const combined = [
    safeNotes,
    ...safeQuotes,
    ...safePrefs,
    qRisk?.label ?? '',
    qConflict?.label ?? '',
    qBottom?.label ?? '',
    qPosture?.label ?? '',
    qConcession?.label ?? '',
    qTone?.label ?? '',
  ].join(' ');

  const cashFocused = /现金|回款|毛利|止损|盈亏|成本|账期|垫资|保守|稳健|安全垫/.test(combined);
  const growthFocused = /增长|增速|规模|市场|抢占|窗口|扩张|占坑/.test(combined);
  const equityFocused = /股权|分成|成熟期|稀释|控制权|对赌|退出/.test(combined);
  const complianceFocused = /合规|法务|红线|风险|契约|审计|底线|口碑/.test(combined);
  const directTone = /直接|锋利|犀利|不客气|直白|直截了当|一针见血/.test(combined);

  const mentalModelParts: string[] = [];
  if (qRisk) mentalModelParts.push(`出手逻辑：${qRisk.signal}`);
  if (qPosture) mentalModelParts.push(`谈判习惯：${qPosture.signal}`);
  if (safeNotes) mentalModelParts.push(safeNotes.slice(0, 100));
  if (mentalModelParts.length === 0) {
    mentalModelParts.push(
      cashFocused
        ? '现金流优先，先算回本周期与最坏回撤，再评估长期空间'
        : equityFocused
          ? '先界定权责边界、贡献兑现与退出条款，再谈长期绑定'
          : '先界定核心假设与验证方式，再按阶段资源投入推进',
    );
  }

  const heuristicsParts: string[] = [];
  if (qConflict) heuristicsParts.push(qConflict.label);
  if (qConcession) heuristicsParts.push(`松口条件：${qConcession.label}`);
  if (safePrefs.length) heuristicsParts.push(...safePrefs.slice(0, 2));
  if (heuristicsParts.length === 0) {
    heuristicsParts.push(
      (cashFocused ? '优先小步试点验证回款；' : '优先验证真实刚需场景；') + '用可核验数据而非口头承诺做决定',
    );
  }

  const redLineParts: string[] = [];
  if (qBottom) redLineParts.push(qBottom.label);
  if (qBottom?.note) redLineParts.push(redact(qBottom.note).text);
  if (redLineParts.length === 0) {
    redLineParts.push(
      complianceFocused || cashFocused
        ? '不接受无止损上限的投入、无合规保障的业务或缺乏真实回款验证的扩量'
        : '拒绝缺乏真实付费证据就重资产扩张，坚决回避不可控单点风险',
    );
  }

  const toneParts: string[] = [];
  if (qTone) toneParts.push(qTone.signal);
  if (catchphrases.length > 0) toneParts.push(`常用原话风格：「${catchphrases[0]}」`);
  if (toneParts.length === 0) {
    toneParts.push(directTone ? '直接锋利、先讲结论与关键风险数字' : '务实克制、重事实与反问');
  }

  const blindSpots = growthFocused
    ? '面对窗口期可能偏急躁，容易低估前期磨合与现金流承压阻力'
    : qPosture?.value === 'firm_anchor'
      ? '谈判偏强硬守锚点，可能因前期让步太慢错失可成交的合作窗口'
      : '可能对早期尚未形成财务实证的非线性机会偏保守';

  const rawCard: PersonaCard = {
    mentalModel: mentalModelParts.join('；').slice(0, 160),
    heuristics: heuristicsParts.join('；').slice(0, 160),
    redLines: redLineParts.join('；').slice(0, 140),
    tone: toneParts.join('；').slice(0, 140),
    blindSpots: blindSpots.slice(0, 120),
    simulatedDisclaimer: true,
  };
  const card = sanitizePersona(rawCard)!;

  const negotiationProfile: PartnerNegotiationProfile = {
    ...(input.roleTitle?.trim() ? { roleTitle: redact(input.roleTitle.trim()).text.slice(0, 40) } : {}),
    ...(chosenSpeaker ? { targetSpeaker: chosenSpeaker } : {}),
    chatSampleCount: speakerMsgs.length,
    catchphrases,
    riskAppetite: qRisk?.label ?? (growthFocused ? '敢抢窗口但设止损上限' : '先跑小试点看真实回款'),
    conflictStyle: qConflict?.label ?? '拿账本和数字一条条摊开谈',
    bottomLine: qBottom?.label ?? redLineParts[0],
    negotiationPosture: qPosture?.label ?? '不白给让步，每让一步换等价条件',
    concessionTrigger: qConcession?.label ?? '看到真实预付款、复购数据或清晰退出兜底条款',
    speakingTone: qTone?.label ?? toneParts[0],
    openingStyle:
      qPosture?.value === 'firm_anchor'
        ? '开场先定锚点并追问底牌'
        : qPosture?.value === 'long_term_win'
          ? '先确认共同目标再谈分阶段条件'
          : '先核对双方投入与风险分担再报价',
  };

  const materialCoveragePct = estimatePartnerMaterialCoveragePct({
    quoteCount: safeQuotes.length,
    questionnaireCount: input.questionnaire?.length ?? 0,
    mobileSurveyCount: 0,
    rehearsalRounds: 0,
  });

  return {
    card,
    negotiationProfile: {
      ...negotiationProfile,
      sources: {
        chatHistory: {
          imported: Boolean(parsedChat && parsedChat.messages.length > 0),
          ...(parsedChat?.detectedFormat ? { format: parsedChat.detectedFormat } : {}),
          messageCount: speakerMsgs.length,
          ...(chosenSpeaker ? { targetSpeaker: chosenSpeaker } : {}),
        },
        mobileSurvey: {
          completed: false,
          answeredCount: 0,
        },
        negotiationRehearsal: {
          practiced: false,
          rehearsalCount: 0,
          totalRounds: 0,
          rewindCount: 0,
        },
      },
      materialCoveragePct,
      verifiedFidelityPct: null,
      distilledByLlm: false,
      estimatedFidelityPct: materialCoveragePct,
    },
    extractedQuotes: safeQuotes.slice(0, 6),
    speakers: parsedChat?.speakers ?? [],
  };
}

export type PartnerLlmCaller = (args: {
  system: string;
  prompt: string;
}) => Promise<{ text: string; model?: string; channel?: string }>;

/**
 * M3.5 真 LLM 合伙人三源蒸馏：
 * - 强制先过本机 redact() 脱敏（原始手机号/邮箱/金额/身份证绝不外发）；
 * - 在线模型可用时提炼五层真实决策画像与高频口头禅；
 * - 离线/超时/输出非法 JSON 时自动无感降级回正则兜底，绝不报错中断。
 */
export async function distillPartnerTwinWithLlm(
  input: Parameters<typeof distillPartnerTwinProfile>[0] & { locale?: Locale },
  callModel?: PartnerLlmCaller | null,
): Promise<ReturnType<typeof distillPartnerTwinProfile>> {
  const base = distillPartnerTwinProfile(input);
  if (!callModel) return base;
  const hasMaterial = base.extractedQuotes.length > 0 || Boolean(input.notes?.trim()) || Boolean(input.chatTranscript?.trim());
  if (!hasMaterial) return base;

  const isEn = input.locale === 'en-US';
  const redactedNotes = input.notes ? redact(input.notes).text.slice(0, 800) : '';
  const redactedQuotes = base.extractedQuotes.slice(0, 10).map((q) => redact(q).text);
  const redactedPrefs = (input.preferences ?? []).slice(0, 8).map((p) => redact(p).text);

  const system = isEn
    ? [
        'You distill a real partner decision profile from already-redacted chat quotes and notes.',
        'Output ONLY one JSON object, no extra text:',
        '{"mentalModel":"core decision lens (<=120 chars)","heuristics":"habitual decision rules (<=120 chars)","redLines":"non-negotiable red lines (<=120 chars)","tone":"how they speak (<=100 chars)","blindSpots":"likely blind spots (<=100 chars)","catchphrases":["up to 3 short recurring phrases"],"riskAppetite":"short label","conflictStyle":"short label","bottomLine":"short label","negotiationPosture":"short label","concessionTrigger":"short label","openingStyle":"short label"}',
        'Ground every field strictly in the provided redacted excerpts; never invent facts.',
      ].join('\n')
    : [
        '你要从已本地脱敏的微信/飞书聊天记录与备注中，提炼这位合伙人的五层真实决策画像与高频口头禅。',
        '严格只输出一个 JSON 对象，不要附加解释：',
        '{"mentalModel":"核心决策逻辑（≤100字）","heuristics":"习惯性判断与松口规则（≤100字）","redLines":"不可碰红线（≤100字）","tone":"真实说话风格与节奏（≤80字）","blindSpots":"可能存在的盲区（≤80字）","catchphrases":["最多3条真实高频口头禅/短句"],"riskAppetite":"出手风格","conflictStyle":"分歧处理","bottomLine":"红线底牌","negotiationPosture":"谈判姿态","concessionTrigger":"松口开关","openingStyle":"开场习惯"}',
        '要求：所有判断必须严格基于下方脱敏原话，说人话不用黑话，严禁编造原话里没有的经历。',
      ].join('\n');

  const promptLines = [
    isEn ? `Partner: ${redact(input.name).text}${input.roleTitle ? ` (${redact(input.roleTitle).text})` : ''}` : `合伙人：${redact(input.name).text}${input.roleTitle ? `（${redact(input.roleTitle).text}）` : ''}`,
    ...(redactedNotes ? [isEn ? `Notes: ${redactedNotes}` : `补充背景：${redactedNotes}`] : []),
    ...(redactedPrefs.length ? [isEn ? `Preferences: ${redactedPrefs.join('; ')}` : `已知偏好：${redactedPrefs.join('；')}`] : []),
    ...(redactedQuotes.length
      ? [isEn ? 'Redacted chat excerpts:' : '脱敏聊天原话：', ...redactedQuotes.map((q, i) => `${i + 1}. ${q}`)]
      : []),
  ];

  try {
    const res = await callModel({ system, prompt: promptLines.join('\n') });
    const parsed = extractJson(res.text) as Record<string, unknown> | undefined;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return base;

    const str = (k: string, fallback: string, max: number) =>
      typeof parsed[k] === 'string' && (parsed[k] as string).trim().length >= 3
        ? redact((parsed[k] as string).trim()).text.slice(0, max)
        : fallback;

    const llmCard = sanitizePersona({
      mentalModel: str('mentalModel', base.card.mentalModel, 160),
      heuristics: str('heuristics', base.card.heuristics, 160),
      redLines: str('redLines', base.card.redLines, 140),
      tone: str('tone', base.card.tone, 140),
      blindSpots: str('blindSpots', base.card.blindSpots, 120),
      simulatedDisclaimer: true,
    }) ?? base.card;

    const llmCatchphrases = Array.isArray(parsed.catchphrases)
      ? parsed.catchphrases
          .filter((x): x is string => typeof x === 'string' && x.trim().length >= 3)
          .map((x) => redact(x.trim()).text.slice(0, 48))
          .slice(0, 3)
      : [];

    const nextProfile: PartnerNegotiationProfile = {
      ...base.negotiationProfile,
      catchphrases: llmCatchphrases.length > 0 ? llmCatchphrases : base.negotiationProfile.catchphrases,
      riskAppetite: str('riskAppetite', base.negotiationProfile.riskAppetite, 100),
      conflictStyle: str('conflictStyle', base.negotiationProfile.conflictStyle, 100),
      bottomLine: str('bottomLine', base.negotiationProfile.bottomLine, 120),
      negotiationPosture: str('negotiationPosture', base.negotiationProfile.negotiationPosture, 100),
      concessionTrigger: str('concessionTrigger', base.negotiationProfile.concessionTrigger, 120),
      speakingTone: llmCard.tone,
      openingStyle: str('openingStyle', base.negotiationProfile.openingStyle, 100),
      distilledByLlm: true,
    };

    return {
      ...base,
      card: llmCard,
      negotiationProfile: nextProfile,
    };
  } catch {
    return base;
  }
}

/** 3 分钟手机二选一情境问卷题库（6 道真实生意二选一情境，发给合伙人本人手机填写并生成团队分歧对照卡） */
export const PARTNER_MOBILE_SURVEY_QUESTIONS: readonly PartnerMobileSurveyQuestion[] = [
  {
    id: 'ms-1',
    dimension: '启动节奏',
    scenario: '新想法还没拿到前 10 个真实付费单，但听说竞品下个月要上同类产品，你倾向：',
    optionA: '先花 2 周拿最小样板收定金验证，绝不盲目铺预算',
    optionB: '定好最高亏多少钱，立刻抢先上线卡住市场窗口',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-2',
    dimension: '账期与现金',
    scenario: '大客户愿意签一笔高毛利订单，但要求 90 天后结款、前期需要团队先垫资，你倾向：',
    optionA: '没预付款就拒绝或缩小单量，绝不让现金流紧绷',
    optionB: '只要合同规范、客户信誉好，先拿下标杆订单再周转',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-3',
    dimension: '定价与利润',
    scenario: '前两周客户反馈“东西不错但有点贵”，转化率比预期低一半，你第一步会：',
    optionA: '先不动底价，追问真实痛点并把卖点或交付改扎实',
    optionB: '先推限时体验价把首批销量拉起来，再靠复购赚钱',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-4',
    dimension: '合伙分工',
    scenario: '项目推进中两位合伙人对方向意见完全相反、谁也说服不了谁，你认为该：',
    optionA: '各自把判断标准写下来，用两周小实验结果定输赢',
    optionB: '由这个板块的一号负责人直接拍板并独立背结果',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-5',
    dimension: '权益与退出',
    scenario: '团队扩编要给新骨干分干股或利润分成，你更认可哪种给法：',
    optionA: '先给利润分红和阶段考核，做满一年再按实绩兑现股权',
    optionB: '一开始就给足明确股权绑定，换对方全力投入不留后路',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-6',
    dimension: '止损纪律',
    scenario: '投入三个月后，钱烧了一半但复购仍不达预期，团队觉得“再撑一撑就成了”，你会：',
    optionA: '按一开始约定的止损红线立刻收口，保住剩下现金换方向',
    optionB: '复盘改一版核心打法再给 30 天观察期，彻底死心再停',
    teamBaselineChoice: 0,
  },
] as const;

export const PARTNER_MOBILE_SURVEY_QUESTIONS_EN: readonly PartnerMobileSurveyQuestion[] = [
  {
    id: 'ms-1',
    dimension: 'Launch Pace',
    scenario: 'You do not have your first 10 paid orders yet, but a rival may launch next month. You prefer:',
    optionA: 'Spend 2 weeks taking real deposits on a minimal offer before spending real budget',
    optionB: 'Cap the max loss and launch right away to claim the market window first',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-2',
    dimension: 'Cash & Payment Terms',
    scenario: 'A big client offers a high-margin order but insists on net-90 payment, requiring upfront cash. You prefer:',
    optionA: 'Require a prepayment or shrink the order size—never squeeze cashflow',
    optionB: 'Take the flagship deal first if the contract and client reputation are solid',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-3',
    dimension: 'Pricing & Margin',
    scenario: 'Early buyers say "looks good, a bit pricey" and conversion is half your target. Your first move:',
    optionA: 'Hold the price floor, dig into real objections, and sharpen the value/offer first',
    optionB: 'Run a limited intro discount to pull in early volume and win back margin on repeats',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-4',
    dimension: 'Co-Founder Deadlock',
    scenario: 'Two partners strongly disagree on direction and neither can convince the other. You prefer:',
    optionA: 'Write down clear pass/fail metrics and run a 2-week small test to settle it',
    optionB: 'Let the single lead for that area make the call and own the result',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-5',
    dimension: 'Equity & Vesting',
    scenario: 'Bringing on a key teammate with ownership upside. Which setup do you prefer:',
    optionA: 'Start with profit-sharing and milestones; vest real equity after 1 year of delivery',
    optionB: 'Grant clear equity upfront to lock in full commitment from day one',
    teamBaselineChoice: 0,
  },
  {
    id: 'ms-6',
    dimension: 'Stop-Loss Discipline',
    scenario: 'Three months in, half the budget is spent and repeat rates miss target, yet the team wants to keep pushing. You:',
    optionA: 'Honor the pre-agreed stop-loss line immediately and save remaining cash to pivot',
    optionB: 'Change the core playbook once and allow one final 30-day test before shutting down',
    teamBaselineChoice: 0,
  },
] as const;

export function getPartnerMobileSurveyQuestions(locale: Locale = 'zh-CN'): readonly PartnerMobileSurveyQuestion[] {
  return locale === 'en-US' ? PARTNER_MOBILE_SURVEY_QUESTIONS_EN : PARTNER_MOBILE_SURVEY_QUESTIONS;
}

/**
 * 诚实计算「素材覆盖度」materialCoveragePct（0..100）：
 * 绝不把“贴 6 句话”虚标为 92% 一致率！
 * - 聊天/语录素材：最高 45%（每条 +5%，6 条仅 30%）
 * - 发起人 6 题侧写问卷：最高 20%
 * - 合伙人本人 3 分钟手机问卷：最高 25%
 * - 1v1 谈判练手迭代：最高 10%
 */
export function estimatePartnerMaterialCoveragePct(input: {
  quoteCount: number;
  questionnaireCount?: number;
  mobileSurveyCount?: number;
  rehearsalRounds?: number;
}): number {
  const quoteScore = Math.min(45, Math.max(0, input.quoteCount) * 5);
  const qScore = Math.min(20, Math.round((Math.min(6, Math.max(0, input.questionnaireCount ?? 0)) / 6) * 20));
  const surveyScore = Math.min(25, Math.round((Math.min(6, Math.max(0, input.mobileSurveyCount ?? 0)) / 6) * 25));
  const rehearsalScore = Math.min(10, Math.max(0, input.rehearsalRounds ?? 0) * 3);
  return Math.max(0, Math.min(100, quoteScore + qScore + surveyScore + rehearsalScore));
}

/**
 * 兼容旧函数名：返回诚实素材覆盖度（未做 10 题盲测/实测前绝不虚标 92% 一致率）。
 */
export function estimatePartnerFidelityPct(input: {
  quoteCount: number;
  questionnaireCount?: number;
  mobileSurveyCount?: number;
  rehearsalRounds?: number;
}): number {
  return estimatePartnerMaterialCoveragePct(input);
}

/** 对比合伙人手机问卷答案与房主立场基线（hostChoices / teamChoices），生成真实的「你 vs 合伙人」团队分歧对照卡 */
export function buildTeamDivergenceCard(input: {
  partnerName: string;
  answers: readonly PartnerMobileSurveyAnswer[];
  questions?: readonly PartnerMobileSurveyQuestion[];
  hostChoices?: Readonly<Record<string, 0 | 1>>;
  teamChoices?: Readonly<Record<string, 0 | 1>>;
  locale?: Locale;
  now?: number;
}): TeamDivergenceCard {
  const locale = input.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const questions = input.questions ?? getPartnerMobileSurveyQuestions(locale);
  const baselineChoices = input.hostChoices && Object.keys(input.hostChoices).length > 0
    ? input.hostChoices
    : input.teamChoices;
  const hasHostBaseline = Boolean(baselineChoices && Object.keys(baselineChoices).length > 0);
  const ansMap = new Map(input.answers.map((a) => [a.questionId, a.choice]));
  const items: TeamDivergenceItem[] = [];

  for (const q of questions) {
    const partnerChoice = ansMap.get(q.id);
    if (partnerChoice === undefined) continue;
    const teamChoice = baselineChoices?.[q.id] ?? q.teamBaselineChoice;
    const aligned = partnerChoice === teamChoice;
    const partnerChoiceLabel = partnerChoice === 0 ? q.optionA : q.optionB;
    const teamChoiceLabel = teamChoice === 0 ? q.optionA : q.optionB;
    items.push({
      questionId: q.id,
      dimension: q.dimension,
      scenario: q.scenario,
      partnerChoiceLabel,
      teamChoiceLabel,
      aligned,
      coachingNote: isEn
        ? (aligned
          ? `You and ${input.partnerName} agree on "${q.dimension}"—easy to align here.`
          : `Clear gap between you and ${input.partnerName} on "${q.dimension}"—settle this before committing.`)
        : (aligned
          ? `你和${input.partnerName}在「${q.dimension}」上看法一致，可直接按此默契推进`
          : `你和${input.partnerName}在「${q.dimension}」存在明显分歧，建议正式拍板前先就这一项对齐底线`),
    });
  }

  const totalQuestions = items.length;
  const alignedCount = items.filter((i) => i.aligned).length;
  const divergentCount = totalQuestions - alignedCount;
  const alignmentPct = totalQuestions > 0 ? Math.round((alignedCount / totalQuestions) * 100) : 0;
  const headline = isEn
    ? (totalQuestions === 0
      ? 'Waiting for partner responses'
      : divergentCount === 0
        ? `100% aligned between you and ${input.partnerName} (${alignedCount}/${totalQuestions})`
        : `${divergentCount}/${totalQuestions} key disagreements between you and ${input.partnerName} (${alignmentPct}% aligned)—talk these through first`)
    : (totalQuestions === 0
      ? '尚未收到合伙人问卷作答'
      : divergentCount === 0
        ? `你与${input.partnerName}立场 100% 同步（${alignedCount}/${totalQuestions} 题一致）`
        : `你与${input.partnerName}在 ${divergentCount}/${totalQuestions} 个关键维度有分歧（一致率 ${alignmentPct}%），建议先谈分歧项`);

  return {
    partnerName: input.partnerName,
    totalQuestions,
    alignedCount,
    divergentCount,
    alignmentPct,
    hasHostBaseline,
    headline,
    items,
    generatedAt: input.now ?? Date.now(),
  };
}

/** 将手机 3 分钟二选一问卷答案融合回已有合伙人分身（三源汇合：聊天记录 + 手机问卷 + 谈判练手） */
export function mergeMobileSurveyIntoPartner(input: {
  partnerName: string;
  card: PersonaCard;
  profile?: PartnerNegotiationProfile;
  answers: readonly PartnerMobileSurveyAnswer[];
  hostChoices?: Readonly<Record<string, 0 | 1>>;
  teamChoices?: Readonly<Record<string, 0 | 1>>;
  locale?: Locale;
  now?: number;
}): {
  card: PersonaCard;
  negotiationProfile: PartnerNegotiationProfile;
  divergenceCard: TeamDivergenceCard;
  materialCoveragePct: number;
  verifiedFidelityPct: number | null;
  estimatedFidelityPct: number;
} {
  const locale = input.locale ?? 'zh-CN';
  const divergenceCard = buildTeamDivergenceCard({
    partnerName: input.partnerName,
    answers: input.answers,
    hostChoices: input.hostChoices,
    teamChoices: input.teamChoices,
    locale,
    now: input.now,
  });

  const ansMap = new Map(input.answers.map((a) => [a.questionId, a.choice]));
  const prefersSpeed = ansMap.get('ms-1') === 1;
  const prefersCashSafe = ansMap.get('ms-2') === 0;
  const prefersHoldPrice = ansMap.get('ms-3') === 0;
  const prefersOwnerDecide = ansMap.get('ms-4') === 1;
  const prefersMilestoneEquity = ansMap.get('ms-5') === 0;
  const prefersStrictStopLoss = ansMap.get('ms-6') === 0;

  const extraHeuristics: string[] = [];
  if (prefersSpeed) extraHeuristics.push(locale === 'en-US' ? 'Willing to move fast with a hard loss cap' : '窗口期敢设上限抢先上线');
  else if (ansMap.has('ms-1')) extraHeuristics.push(locale === 'en-US' ? 'Insists on real upfront deposits before scaling' : '坚持先收首批真实定金再放大');
  if (prefersHoldPrice) extraHeuristics.push(locale === 'en-US' ? 'Holds price floor and sharpens value first' : '宁可打磨卖点也不轻易降价');
  if (prefersMilestoneEquity) extraHeuristics.push(locale === 'en-US' ? 'Vests equity on delivered milestones' : '股权按阶段实绩兑现');

  const extraRedLines: string[] = [];
  if (prefersCashSafe) extraRedLines.push(locale === 'en-US' ? 'Rejects long net-90 payment terms without deposits' : '不接受无预付款的长账期垫资');
  if (prefersStrictStopLoss) extraRedLines.push(locale === 'en-US' ? 'Cuts losses immediately when stop-loss line hits' : '触及止损红线必须果断收口');

  const sep = locale === 'en-US' ? '; ' : '；';
  const nextCard = sanitizePersona({
    ...input.card,
    heuristics: [input.card.heuristics, ...extraHeuristics].filter(Boolean).join(sep).slice(0, 180),
    redLines: [input.card.redLines, ...extraRedLines].filter(Boolean).join(sep).slice(0, 150),
    simulatedDisclaimer: true,
  })!;

  const prevSources: PartnerDistillSources = input.profile?.sources ?? {
    chatHistory: { imported: (input.profile?.chatSampleCount ?? 0) > 0, messageCount: input.profile?.chatSampleCount ?? 0 },
    mobileSurvey: { completed: false, answeredCount: 0 },
    negotiationRehearsal: { practiced: false, rehearsalCount: 0, totalRounds: 0, rewindCount: 0 },
  };

  const nextSources: PartnerDistillSources = {
    ...prevSources,
    mobileSurvey: {
      completed: input.answers.length > 0,
      answeredCount: input.answers.length,
      alignmentPct: divergenceCard.alignmentPct,
      divergenceCard,
    },
  };

  const materialCoveragePct = estimatePartnerMaterialCoveragePct({
    quoteCount: Math.max(input.profile?.chatSampleCount ?? 0, input.profile?.catchphrases.length ?? 0),
    mobileSurveyCount: input.answers.length,
    rehearsalRounds: nextSources.negotiationRehearsal.totalRounds,
  });
  const verifiedFidelityPct = input.profile?.verifiedFidelityPct ?? null;

  const nextProfile: PartnerNegotiationProfile = {
    ...(input.profile ?? {
      chatSampleCount: 0,
      catchphrases: [],
      riskAppetite: prefersSpeed ? '定好上限抢时间窗口' : '先跑小试点收真实定金',
      conflictStyle: prefersOwnerDecide ? '由板块负责人拍板背结果' : '写下标准用小实验定输赢',
      bottomLine: extraRedLines[0] ?? input.card.redLines,
      negotiationPosture: prefersHoldPrice ? '守住定价锚点不轻易降价' : '灵活换条件促成交',
      concessionTrigger: prefersMilestoneEquity ? '阶段里程碑与书面兑现条款' : '真实预付款与实证数据',
      speakingTone: input.card.tone,
      openingStyle: '先核对底线与核心分歧再谈细节',
    }),
    sources: nextSources,
    materialCoveragePct,
    verifiedFidelityPct,
    estimatedFidelityPct: verifiedFidelityPct ?? materialCoveragePct,
    teamDivergenceCard: divergenceCard,
  };

  return {
    card: nextCard,
    negotiationProfile: nextProfile,
    divergenceCard,
    materialCoveragePct,
    verifiedFidelityPct,
    estimatedFidelityPct: verifiedFidelityPct ?? materialCoveragePct,
  };
}

/** 1v1 谈判练手倒带：回退到指定轮次（保留 <= toRound 的全部轮次，可换话术重来） */
export function rewindNegotiationTurns(
  turns: readonly NegotiationTurn[],
  toRound: number,
): NegotiationTurn[] {
  const safeRound = Math.max(0, Math.floor(toRound));
  return turns.filter((t) => t.round <= safeRound);
}

/* ---------- 谈判预演（Rehearsal）提示词、结构化解析、离线高保真兜底与上桌复盘 ---------- */

export function buildNegotiationTurnPrompt(input: {
  personaName: string;
  card: PersonaCard;
  profile?: PartnerNegotiationProfile;
  rehearsal: Pick<NegotiationRehearsal, 'topic' | 'myGoal' | 'myBottomLine' | 'openingOffer' | 'difficulty' | 'turns'>;
  userMessage: string;
  concession?: string;
  evidence?: string;
  round: number;
  locale?: Locale;
}): { system: string; prompt: string; unredact: (s: string) => string } {
  const isEn = input.locale === 'en-US';
  if (isEn) {
    const diffNoteEn =
      input.rehearsal.difficulty === 'tough'
        ? 'Mode: Tough — hold your red lines tightly, never concede easily, and test the other side for weak spots.'
        : input.rehearsal.difficulty === 'cooperative'
          ? 'Mode: Constructive — protect your core red lines, but proactively suggest fair give-and-get trades.'
          : 'Mode: Realistic — react strictly like this partner; do not soften without real proof or a fair trade.';
    const system = [
      `You are role-playing partner twin "${input.personaName}" in a 1-on-1 pre-table negotiation rehearsal.`,
      diffNoteEn,
      `Mental model: ${input.card.mentalModel}`,
      `Decision habits: ${input.card.heuristics}`,
      `Red lines: ${input.card.redLines}`,
      `Speaking tone: ${input.card.tone}`,
      `Blind spots: ${input.card.blindSpots}`,
      ...(input.profile
        ? [
            `Negotiation posture: ${input.profile.negotiationPosture}`,
            `Concession trigger: ${input.profile.concessionTrigger}`,
            ...(input.profile.catchphrases.length
              ? [`Recurring phrases: ${input.profile.catchphrases.join(' / ')}`]
              : []),
          ]
        : []),
      'Output ONLY a single JSON object in plain everyday English (no MBA buzzwords):',
      '{"reply":"in-character spoken reply (40-120 words)","stance":"firm|probing|conditional|agree|walkaway","pressureTactic":"tactic used (<=12 words)","unspokenConcern":"what worries you beneath the surface (<=25 words)","concessionCondition":"exact condition needed for you to say yes (<=25 words)","dealProbability":0-100 integer}',
    ].join('\n');

    const historyLines = input.rehearsal.turns.slice(-6).map((t) =>
      t.speaker === 'user'
        ? `Round ${t.round} Them: ${t.message}${t.evidence ? ` (Evidence: ${t.evidence})` : ''}`
        : `Round ${t.round} ${input.personaName} twin (${t.stance ?? 'probing'}): ${t.message}`,
    );

    const rawPrompt = [
      `Topic: ${input.rehearsal.topic}`,
      ...(input.rehearsal.openingOffer ? [`Opening offer: ${input.rehearsal.openingOffer}`] : []),
      ...(historyLines.length ? ['Prior exchanges:', ...historyLines] : []),
      `Round ${input.round} — what they just said to you:`,
      input.userMessage,
      ...(input.concession ? [`Concession offered: ${input.concession}`] : []),
      ...(input.evidence ? [`Concrete evidence shown: ${input.evidence}`] : []),
    ].join('\n');

    const red = redact(rawPrompt);
    return {
      system,
      prompt: red.text,
      unredact: (s: string) => restore(s, red.map),
    };
  }

  const diffNote =
    input.rehearsal.difficulty === 'tough'
      ? '本次演练为「高压强硬模式」：严守底线，绝不轻易让步，专门测试对方的谈判软肋。'
      : input.rehearsal.difficulty === 'cooperative'
        ? '本次演练为「建设性合作模式」：守住核心底线，但愿意主动提出换条件方案寻找共赢。'
        : '本次演练为「真实还原模式」：严格按人设与聊天记录习惯反应，没看到打动自己的实证或筹码绝不松口。';

  const system = [
    `你正在扮演合伙人分身「${input.personaName}」进行一场上桌前的模拟谈判预演。`,
    diffNote,
    `【心智模型】${input.card.mentalModel}`,
    `【决策习惯】${input.card.heuristics}`,
    `【不可碰红线】${input.card.redLines}`,
    `【说话风格】${input.card.tone}`,
    `【潜在盲区】${input.card.blindSpots}`,
    ...(input.profile
      ? [
          `【谈判姿态】${input.profile.negotiationPosture}`,
          `【松口开关】${input.profile.concessionTrigger}`,
          ...(input.profile.catchphrases.length
            ? [`【常用原话节奏】${input.profile.catchphrases.join(' / ')}`]
            : []),
        ]
      : []),
    '严格只输出一个 JSON 对象，不要附加解释：',
    '{"reply":"符合该合伙人口吻的直接对话回复（60-180字）","stance":"firm|probing|conditional|agree|walkaway","pressureTactic":"本轮使用的谈判动作（≤20字）","unspokenConcern":"他嘴上没直说但真正担心的点（≤50字）","concessionCondition":"对方拿出什么具体条件你才肯松口（≤50字）","dealProbability":0到100整数}',
  ].join('\n');

  const historyLines = input.rehearsal.turns.slice(-6).map((t) =>
    t.speaker === 'user'
      ? `第${t.round}轮 我方：${t.message}${t.evidence ? `（证据：${t.evidence}）` : ''}`
      : `第${t.round}轮 ${input.personaName}分身（${t.stance ?? 'probing'}）：${t.message}`,
  );

  const rawPrompt = [
    `【谈判议题】${input.rehearsal.topic}`,
    ...(input.rehearsal.openingOffer ? [`【我方初始方案】${input.rehearsal.openingOffer}`] : []),
    ...(historyLines.length ? ['【此前交锋记录】', ...historyLines] : []),
    `【第 ${input.round} 轮 · 我方刚刚对你说】`,
    input.userMessage,
    ...(input.concession ? [`【我方本轮主动让步/交换条件】${input.concession}`] : []),
    ...(input.evidence ? [`【我方出示的事实证据】${input.evidence}`] : []),
  ].join('\n');

  const red = redact(rawPrompt);
  return {
    system,
    prompt: red.text,
    unredact: (s: string) => restore(s, red.map),
  };
}

export interface EvaluatedNegotiationReply {
  reply: string;
  stance: NegotiationStance;
  pressureTactic: string;
  unspokenConcern: string;
  concessionCondition: string;
  dealProbability: number;
  coachTip: string;
}

const VALID_NEG_STANCES: readonly NegotiationStance[] = ['firm', 'probing', 'conditional', 'agree', 'walkaway'];

export function buildNegotiationCoachTip(input: {
  stance: NegotiationStance;
  unspokenConcern: string;
  concessionCondition: string;
  userMessage: string;
  concession?: string;
  evidence?: string;
  myBottomLine: string;
  locale?: Locale;
}): string {
  if (input.locale === 'en-US') {
    if (input.stance === 'walkaway') {
      return `You crossed their red line. Stop pushing and bring it back to "${input.concessionCondition}" while holding your own floor (${input.myBottomLine.slice(0, 48)}).`;
    }
    if (input.stance === 'agree') {
      return 'They are ready to agree. Lock down the written timeline, sign-off dates, and milestone checks next.';
    }
    if (input.concession && !input.evidence) {
      return `Careful: you gave ground without trading for anything back. Next turn say "if we give this, we need ${input.concessionCondition}".`;
    }
    if (!input.evidence) {
      return `Their real worry is "${input.unspokenConcern}". Next turn show real numbers, a draft contract, or staged milestones instead of arguing.`;
    }
    return `Good momentum. Use their condition ("${input.concessionCondition}") to propose a 30-day pilot that unlocks the rest once targets hit.`;
  }
  if (input.stance === 'walkaway') {
    return `踩到对方红线了。先别继续加码，立刻把焦点拉回「${input.concessionCondition}」，同时守住你的底线（${input.myBottomLine.slice(0, 32)}）。`;
  }
  if (input.stance === 'agree') {
    return '对方已基本认可条件，下一句直接确认书面时间表、签字节点与阶段验收标准，避免口头变卦。';
  }
  if (input.concession && !input.evidence) {
    return `注意：你本轮主动让步了，但没换回等价条件。下一轮坚持“如果我方让这一步，你方需满足「${input.concessionCondition}」”。`;
  }
  if (!input.evidence) {
    return `对方真正担心的是「${input.unspokenConcern}」。下一轮别只讲道理，直接拿出具体数字、合同样张或分期里程碑来回应。`;
  }
  return `有进展。顺着对方给的松口条件「${input.concessionCondition}」，把你的方案拆成“先试跑 30 天 + 达标解锁后续条件”来促成成交。`;
}

export function buildFallbackNegotiationReply(input: {
  personaName: string;
  card: PersonaCard;
  profile?: PartnerNegotiationProfile;
  rehearsal: Pick<NegotiationRehearsal, 'topic' | 'myGoal' | 'myBottomLine' | 'difficulty' | 'turns'>;
  userMessage: string;
  concession?: string;
  evidence?: string;
  round: number;
  locale?: Locale;
}): EvaluatedNegotiationReply {
  const isEn = input.locale === 'en-US';
  const msg = `${input.userMessage} ${input.concession ?? ''} ${input.evidence ?? ''}`;
  const hasConcreteProof = /\d/.test(msg) && /(?:合同|定金|预付|复购|账单|试点|成熟期|分期|里程碑|数据|毛利|现金|止损|条款|contract|deposit|prepay|repeat|invoice|pilot|vesting|milestone|margin|cash|stop[- ]loss|clause)/i.test(msg);
  const hasSwap = Boolean(input.concession?.trim()) || /(?:换|条件|如果|前提|分期|对赌|里程碑|成熟期|if|trade|condition|milestone|vesting|pilot)/i.test(msg);
  const hitsRedLine = /(?:全垫资|无上限|先口头|不用签|120天|半年账期|全听我的|不设退出|no cap|verbal only|no contract|net[- ]?120|120[- ]?days?|180 days|full credit|no exit)/i.test(msg);

  const prevProb = input.rehearsal.turns
    .slice()
    .reverse()
    .find((t) => t.speaker === 'partner_twin' && typeof t.dealProbability === 'number')
    ?.dealProbability ?? (input.rehearsal.difficulty === 'tough' ? 28 : input.rehearsal.difficulty === 'cooperative' ? 52 : 38);

  const quoteHint = input.profile?.catchphrases[0]
    ? (isEn ? `Like I always say: "${input.profile.catchphrases[0]}". ` : `我平时就说过“${input.profile.catchphrases[0]}”。`)
    : '';
  const concessionCond = input.profile?.concessionTrigger ?? (isEn ? 'upfront deposit, verified repeat sales, or written exit milestones' : '看到真实预付款、复购实测或写明阶段退出与兜底条款');
  const redLine = input.profile?.bottomLine ?? input.card.redLines;

  let stance: NegotiationStance;
  let dealProbability: number;
  let pressureTactic: string;
  let unspokenConcern: string;
  let reply: string;

  if (hitsRedLine) {
    stance = 'walkaway';
    dealProbability = Math.max(10, prevProb - 22);
    pressureTactic = isEn ? 'Signals walk-away on red line' : '亮明底线准备离场';
    unspokenConcern = isEn ? `Crossing "${redLine.slice(0, 48)}" creates unrecoverable risk` : `担心突破「${redLine.slice(0, 36)}」导致后续不可收拾`;
    reply = isEn
      ? `${quoteHint}I cannot sign off on this—it crosses my hard line (${redLine.slice(0, 56)}). Without a written exit cap and clear downside protection, I would rather walk away.`
      : `${quoteHint}这条我真接不了，已经碰到我的底线（${redLine.slice(0, 42)}）。如果不能把退出线和兜底机制写清楚，今天这个方案我宁可先不签。`;
  } else if (hasConcreteProof && hasSwap && (input.round >= 2 || input.rehearsal.difficulty === 'cooperative')) {
    stance = input.round >= 3 || input.rehearsal.difficulty === 'cooperative' ? 'agree' : 'conditional';
    dealProbability = Math.min(88, prevProb + 24);
    pressureTactic = isEn ? 'Locks in written milestones' : '顺势锁定书面里程碑';
    unspokenConcern = isEn ? 'Wants measurable checkpoints so execution does not drift' : '担心执行走样后缺少可落地的考核抓手';
    reply = stance === 'agree'
      ? (isEn
        ? `${quoteHint}Putting real numbers and a fair trade on the table works for me. Put those milestones in writing and we can move forward.`
        : `${quoteHint}你把数字和交换条件摊到桌面上，这个思路我可以接。按你说的里程碑写进协议，达到第一阶段目标就按约定兑现。`)
      : (isEn
        ? `${quoteHint}With concrete numbers and a trade, we can talk. Put "${concessionCond.slice(0, 48)}" in writing as a precondition.`
        : `${quoteHint}有具体数据和条件就好聊多了。这个方向我原则上可以谈，但必须把「${concessionCond.slice(0, 36)}」作为前置条款写死。`);
  } else if (hasConcreteProof || hasSwap) {
    stance = 'conditional';
    dealProbability = Math.min(72, prevProb + 14);
    pressureTactic = isEn ? 'Tests for a fair trade' : '用等价交换条件试探底牌';
    unspokenConcern = isEn ? `Not yet sure "${concessionCond.slice(0, 48)}" will actually hold` : `还没确认「${concessionCond.slice(0, 36)}」能否真正兑现`;
    reply = isEn
      ? `${quoteHint}I hear that part, but it is not enough for a yes yet. On "${input.rehearsal.topic.slice(0, 36)}", show me "${concessionCond.slice(0, 48)}" first and then we can talk splits.`
      : `${quoteHint}你提的这部分我听进去了，但光这一步还不够让我马上拍板。围绕「${input.rehearsal.topic.slice(0, 26)}」，我需要看到「${concessionCond.slice(0, 38)}」，我们再往下谈比例和节奏。`;
  } else {
    stance = input.rehearsal.difficulty === 'tough' ? 'firm' : 'probing';
    dealProbability = Math.max(18, Math.min(55, prevProb + (input.round === 1 ? 0 : -4)));
    pressureTactic = isEn ? 'Presses for proof & risk sharing' : '追问实证与风险分担';
    unspokenConcern = isEn ? `Worries verbal promises will leave the downside on "${redLine.slice(0, 44)}"` : `怕口头承诺落不了地，最后风险全压在「${redLine.slice(0, 30)}」上`;
    reply = isEn
      ? `${quoteHint}Hold on before asking for a yes. On "${input.rehearsal.topic.slice(0, 36)}", this still sounds like a hope rather than hard numbers, and there is no clear exit plan if it slips.`
      : `${quoteHint}先别急着让我点头。关于「${input.rehearsal.topic.slice(0, 26)}」，你现在给的更像预期，没看到硬数据也没说清楚如果跑偏怎么收场。给我一个能核验的数字或分阶段方案，我们再往下聊。`;
  }

  const coachTip = buildNegotiationCoachTip({
    stance,
    unspokenConcern,
    concessionCondition: concessionCond,
    userMessage: input.userMessage,
    concession: input.concession,
    evidence: input.evidence,
    myBottomLine: input.rehearsal.myBottomLine,
    locale: input.locale,
  });

  return {
    reply,
    stance,
    pressureTactic,
    unspokenConcern,
    concessionCondition: concessionCond,
    dealProbability,
    coachTip,
  };
}

export function evaluateNegotiationReply(input: {
  rawText: string;
  unredact: (s: string) => string;
  fallback: EvaluatedNegotiationReply;
  userMessage: string;
  concession?: string;
  evidence?: string;
  myBottomLine: string;
  locale?: Locale;
}): EvaluatedNegotiationReply {
  const parsed = extractJson(input.rawText) as Record<string, unknown> | undefined;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.reply !== 'string' || !parsed.reply.trim()) {
    return input.fallback;
  }
  const stance: NegotiationStance =
    typeof parsed.stance === 'string' && (VALID_NEG_STANCES as readonly string[]).includes(parsed.stance)
      ? (parsed.stance as NegotiationStance)
      : input.fallback.stance;
  const reply = input.unredact(parsed.reply.trim()).slice(0, 400);
  const pressureTactic = typeof parsed.pressureTactic === 'string' && parsed.pressureTactic.trim()
    ? input.unredact(parsed.pressureTactic.trim()).slice(0, 60)
    : input.fallback.pressureTactic;
  const unspokenConcern = typeof parsed.unspokenConcern === 'string' && parsed.unspokenConcern.trim()
    ? input.unredact(parsed.unspokenConcern.trim()).slice(0, 120)
    : input.fallback.unspokenConcern;
  const concessionCondition = typeof parsed.concessionCondition === 'string' && parsed.concessionCondition.trim()
    ? input.unredact(parsed.concessionCondition.trim()).slice(0, 120)
    : input.fallback.concessionCondition;
  const rawProb = Number(parsed.dealProbability);
  const dealProbability = Number.isFinite(rawProb)
    ? Math.max(0, Math.min(100, Math.round(rawProb)))
    : input.fallback.dealProbability;
  const coachTip = buildNegotiationCoachTip({
    stance,
    unspokenConcern,
    concessionCondition,
    userMessage: input.userMessage,
    concession: input.concession,
    evidence: input.evidence,
    myBottomLine: input.myBottomLine,
    locale: input.locale,
  });
  return { reply, stance, pressureTactic, unspokenConcern, concessionCondition, dealProbability, coachTip };
}

/** 谈判预演结束时生成确定性「上桌前备忘卡」 */
export function buildNegotiationSummary(
  rehearsal: Pick<NegotiationRehearsal, 'personaName' | 'topic' | 'myGoal' | 'myBottomLine' | 'turns'>,
  profile?: PartnerNegotiationProfile,
  now = Date.now(),
  locale: Locale = 'zh-CN',
): NegotiationSummary {
  const isEn = locale === 'en-US';
  const twinTurns = rehearsal.turns.filter((t) => t.speaker === 'partner_twin');
  const lastTwin = twinTurns.at(-1);
  const dealProbability = lastTwin?.dealProbability ?? 40;
  const outcome: NegotiationSummary['outcome'] =
    lastTwin?.stance === 'agree' || dealProbability >= 70
      ? 'agreement_likely'
      : lastTwin?.stance === 'walkaway' || dealProbability <= 25
        ? 'deadlock'
        : 'needs_prep';

  const likelyObjections = [...new Set(
    twinTurns.map((t) => t.unspokenConcern).filter((x): x is string => Boolean(x)),
  )].slice(0, 3);
  if (likelyObjections.length === 0) {
    likelyObjections.push(
      isEn
        ? `Core concern: ${profile?.bottomLine ?? 'Lack of verified proof and clear downside exit'}`
        : `核心顾虑：${profile?.bottomLine ?? '缺少可核验实证与退出兜底机制'}`,
    );
  }

  const effectiveLevers = [...new Set(
    twinTurns.map((t) => t.concessionCondition).filter((x): x is string => Boolean(x)),
  )].slice(0, 3);
  if (effectiveLevers.length === 0) {
    effectiveLevers.push(
      profile?.concessionTrigger
        ?? (isEn ? 'Staged milestones and real pilot customer data' : '用阶段里程碑和真实试单数据换取松口'),
    );
  }

  const redLinesTriggered = twinTurns
    .filter((t) => t.stance === 'walkaway' || t.stance === 'firm')
    .map((t) =>
      isEn
        ? `Round ${t.round}: ${t.pressureTactic ?? 'Held firm'} (${t.unspokenConcern ?? 'red line triggered'})`
        : `第 ${t.round} 轮：${t.pressureTactic ?? '对方拒绝让步'}（${t.unspokenConcern ?? '触及红线'}）`,
    )
    .slice(0, 3);

  const recommendedScript = isEn
    ? `Open with your shared goal on "${rehearsal.topic.slice(0, 36)}" (${rehearsal.myGoal.slice(0, 44)}), offer "${effectiveLevers[0].slice(0, 48)}" upfront to address their concern, hold your floor ("${rehearsal.myBottomLine.slice(0, 44)}"), and propose a 30-day pilot to settle the rest with real data.`
    : `开场直奔「${rehearsal.topic.slice(0, 30)}」的共同目标（${rehearsal.myGoal.slice(0, 36)}），`
      + `主动亮出对方最在意的安心条件「${effectiveLevers[0].slice(0, 40)}」，`
      + `同时守住我方底线「${rehearsal.myBottomLine.slice(0, 36)}」并用 30 天小试点把分歧转成共同验证。`;

  return {
    outcome,
    dealProbability,
    likelyObjections,
    effectiveLevers,
    redLinesTriggered,
    recommendedScript,
    disclaimer: isEn
      ? `Simulated rehearsal based on ${rehearsal.personaName}'s excerpts and survey—for prep only, not a real commitment.`
      : `分身模拟预演（基于「${rehearsal.personaName}」历史语录与问卷特征），仅供正式上桌前练手参考，不代表本人真实承诺`,
    generatedAt: now,
  };
}
