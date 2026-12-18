/**
 * 外壳文案（简体中文 + 英文完整双语，全站零黑话）。
 */
import type { Edition, LocaleCode, Regime, SeatId, SeatSpec, SessionState, Stance, Verdict } from '@arkhe/shared-contracts';
import { getActiveEdition, getActiveLocale, plainSeatName, type UiLocale } from './i18n.js';

export type SessionStatus = 'grill' | 'running' | 'suspended' | Verdict;

export interface ShellCopy {
  brand: string;
  newSession: string;
  newSessionHint: string;
  sidebar: {
    today: string;
    lastWeek: string;
    earlier: string;
    empty: string;
    status: Record<SessionStatus, string>;
  };
  topbar: {
    newTitle: string;
    toDark: string;
    toLight: string;
    settings: string;
    menu: string;
    menuClose: string;
  };
  composer: {
    newIdea: string;
    answering: string;
    stopLoss: string;
    owner: string;
    running: string;
    suspended: string;
    blocked: string;
    rerun: string;
    rerunPrefill: string;
    send: string;
    newProgress: string;
  };
  empty: {
    title: string;
    subtitle: string;
    examples: readonly [string, string, string];
  };
  thread: {
    steward: string;
    question: (index: number, total: number) => string;
    clarity: (pct: number) => string;
    confirmLead: string;
    confirmed: string;
    confirmQuote: (snippet: string) => string;
    confirmYes: string;
    confirmEdit: string;
    confirmCancel: string;
    confirmInputLabel: string;
    stopLossAsk: string;
    notANumber: string;
    ownerAsk: string;
    ownerMe: string;
    ready: (members: number) => string;
    restart: string;
  };
  process: {
    phases: Record<SessionState, string>;
    speaking: string;
    rewriting: string;
    waiting: string;
    absent: string;
    stance: Record<Stance, string>;
    veto: string;
    speakingNow: (first: string, count: number) => string;
    progress: (rounds: number, done: number, total: number) => string;
    rewrite: (seat: string, attempt: number) => string;
    degraded: (seat: string) => string;
    resumed: (duration: string) => string;
    round2: string;
    absentNote: (seat: string) => string;
    stewardRow: (members: number) => string;
    summary: (rounds: number, seats: number) => string;
  };
  verdict: {
    names: Record<Verdict, string>;
    blockedWhy: (seat: string, reason: string) => string;
    score: string;
    stopLoss: string;
    allocation: string;
    allocationAmount: (amount: string) => string;
    noScore: string;
    noScoreBlocked: string;
    dissents: string;
    noDissents: string;
    flips: (count: number) => string;
    owner: (name: string) => string;
    review: (t30: string, t90: string) => string;
    fullAudit: string;
    rerun: string;
    export: string;
    exporting: string;
    refFrom: (seats: string) => string;
    more: (count: number) => string;
    less: string;
  };
  suspend: {
    text: string;
    resume: string;
    resuming: string;
  };
  drawer: {
    close: string;
    auditTitle: string;
    round: (round: number, attempt: number) => string;
    evidence: string;
    flip: string;
    vetoReason: string;
    ruleIds: string;
    model: string;
    channel: string;
    latency: string;
    tokens: (count: number) => string;
    note: string;
    gateNote: (attempt: number, reasons: string) => string;
    degraded: string;
    degradedNote: (from: string, to: string) => string;
    rounds: (count: number) => string;
    rewrites: (count: number) => string;
    vetoes: (count: number) => string;
    labelRounds: string;
    labelRewrites: string;
    labelVetoes: string;
    labelPredictions: string;
    regime: string;
    sharpe: string;
    sharpePlain: string;
    kelly: string;
    kellyPlain: string;
    kellyDetail: (pLow: number, pHigh: number, odds: number) => string;
    predictions: (count: number, earliest: string) => string;
    seatTable: string;
    seatTableHead: readonly [string, string, string];
    allFlips: string;
    allConclusion: string;
    allPredictions: string;
    predictionMeta: (seat: string, prob: number, due: string) => string;
    snapshot: (hash: string) => string;
  };
  settings: {
    title: string;
    primary: string;
    fallback: string;
    effort: string;
    reset: string;
    close: string;
  };
  toast: {
    copy: string;
    copied: string;
  };
  notify: (verdictName: string) => string;
}

const zhCN: ShellCopy = {
  brand: '源策',
  newSession: '新建会话',
  newSessionHint: '新建会话 ⌘K',
  sidebar: {
    today: '今天',
    lastWeek: '最近 7 天',
    earlier: '更早',
    empty: '还没有会话',
    status: {
      grill: '还没开聊',
      running: '顾问团讨论中',
      suspended: '已暂停',
      go: '可以做',
      pilot: '先小规模试',
      watch: '先观望',
      graveyard: '不建议做',
      blocked: '有人坚决反对，先别动',
    },
  },
  topbar: {
    newTitle: '新会话',
    toDark: '切换到深色主题',
    toLight: '切换到浅色主题',
    settings: '模型与隐私设置',
    menu: '展开侧栏',
    menuClose: '收起侧栏',
  },
  composer: {
    newIdea: '说一个你在犹豫的决定或点子',
    answering: '回答上面的问题，可以只写几句',
    stopLoss: '直接写金额，比如 20000',
    owner: '写负责人的名字',
    running: '顾问团正在讨论，大约需要 5 分钟。可以先去做别的，出结果时会通知你',
    suspended: '讨论暂停了，点上面的“接着聊”恢复',
    blocked: '关键信息还不全，点“换个说法重来”或者直接让顾问团开聊',
    rerun: '换个设想，再试一次',
    rerunPrefill: '和上次一样，只是……',
    send: '发送',
    newProgress: '↓ 有新进展',
  },
  empty: {
    title: '今天想想什么？',
    subtitle: '说出你在犹豫的决定，几位立场不同的顾问会帮你拆透分歧、算清账本与下一步怎么试',
    examples: [
      '开一家社区 24h 自助自习室，投 18 万',
      '给团队现有的软件加 AI 付费包，定价 99/月',
      '要不要砍掉连亏 4 个月的线下门店',
    ],
  },
  thread: {
    steward: '总管',
    question: (index, total) => `第 ${index}/${total} 问`,
    clarity: (_pct) => '',
    confirmLead: '我理解的止损线是',
    confirmed: '✓ 已确认',
    confirmQuote: (snippet) => `来自你的回答：“${snippet}”`,
    confirmYes: '对',
    confirmEdit: '改一下',
    confirmCancel: '取消',
    confirmInputLabel: '止损线金额',
    stopLossAsk: '这件事最多能亏多少钱？写个数字就行',
    notANumber: '没读到金额，直接写数字就行，比如 20000',
    ownerAsk: '这件事谁来负责？',
    ownerMe: '我自己',
    ready: (members) => `信息齐了，我请 ${members} 位顾问来讨论，大约需要 5 分钟。`,
    restart: '换个说法重来',
  },
  process: {
    phases: {
      draft: '草稿',
      grilling: '接需求',
      anonymizing: '隐去敏感信息',
      decomposing: '拆解问题',
      deliberating: '讨论中',
      veto_review: '检查叫停项',
      scoring: '整理建议',
      summarizing: '总管在写结论',
      issued: '已出结论',
      suspended: '已暂停',
    },
    speaking: '进行中',
    rewriting: '重写中',
    waiting: '等待恢复',
    absent: '这一轮没发言',
    stance: { support: '支持', conditional: '有条件', oppose: '反对' },
    veto: '叫停',
    speakingNow: (first, count) => (count === 1 ? `${first}正在发言` : `${first}等 ${count} 位正在发言`),
    progress: (rounds, done, total) => `第 ${rounds} 轮 · ${done}/${total} 位`,
    rewrite: (seat, attempt) => `${seat}第 ${attempt} 次回复不完整，已让他重写`,
    degraded: (seat) => `${seat}原定模型不可用，已换备用`,
    resumed: (duration) => `暂停了 ${duration}，已继续`,
    round2: '进入第 2 轮',
    absentNote: (seat) => `${seat}这一轮没发言`,
    stewardRow: (members) => `汇总 ${members} 位成员的意见，写出结论`,
    summary: (rounds, seats) => `讨论了 ${rounds} 轮 · ${seats} 位参与`,
  },
  verdict: {
    names: { go: '可以做', pilot: '先别重投，小步试水', watch: '先观望', graveyard: '不建议做', blocked: '有人坚决反对，先别动' },
    blockedWhy: (seat, reason) => `${seat}叫停：${reason}`,
    score: '综合参考分',
    stopLoss: '止损上限',
    allocation: '建议投入上限',
    allocationAmount: (amount) => `约 ${amount}`,
    noScore: '部分关键数字还不全，暂不算参考分。',
    noScoreBlocked: '被叫停的方案暂不算参考分',
    dissents: '不同意见与核心顾虑',
    noDissents: '目前没有顾问强烈反对，仍建议盯紧下方反转条件',
    flips: (count) => `${count} 位顾问给出了会改变结论的条件`,
    owner: (name) => `负责人 ${name}`,
    review: (t30, t90) => `${t30}、${t90}复盘`,
    fullAudit: '查看背后依据',
    rerun: '换个设想再试一次',
    export: '导出思考决策包 (.md)',
    exporting: '导出中…',
    refFrom: (seats) => `来自 ${seats}`,
    more: (count) => `展开其余讨论要点（还有 ${count} 句）`,
    less: '收起其余讨论要点',
  },
  suspend: {
    text: '本机 AI 通道暂时断开了，讨论暂停了，已完成的部分都保留着。',
    resume: '接着聊',
    resuming: '正在恢复…',
  },
  drawer: {
    close: '关闭（Esc）',
    auditTitle: '查看背后依据',
    round: (round, attempt) => `第 ${round} 轮 · 第 ${attempt} 次回复`,
    evidence: '依据',
    flip: '什么情况下我会改主意',
    vetoReason: '叫停理由',
    ruleIds: '依据规则',
    model: '模型',
    channel: '通道',
    latency: '耗时',
    tokens: (count) => `${count.toLocaleString('zh-CN')} 字元`,
    note: '备注',
    gateNote: (attempt, reasons) => `第 ${attempt} 次回复不完整：${reasons}`,
    degraded: '备用切换',
    degradedNote: (from, to) => `原定 ${from}，已切换到 ${to}`,
    rounds: (count) => `${count} 轮`,
    rewrites: (count) => `${count} 次`,
    vetoes: (count) => `${count} 次`,
    labelRounds: '轮次',
    labelRewrites: '重写',
    labelVetoes: '叫停',
    labelPredictions: '锁定预测',
    regime: '评估类型',
    // 以下夏普 / 凯利三项只给导出的 Markdown 审计报告用，屏幕界面视图不展示
    sharpe: '战略夏普',
    sharpePlain: '风险调整后的回报效率',
    kelly: '凯利仓位',
    kellyPlain: '1/4 凯利',
    kellyDetail: (pLow, pHigh, odds) => `胜率 ${Math.round(pLow * 100)}%–${Math.round(pHigh * 100)}%，赔率 ${odds}`,
    predictions: (count, earliest) => `${count} 条，最早 ${earliest} 到期`,
    seatTable: '每位顾问背后是谁在算',
    seatTableHead: ['顾问', '用的 AI', '花了多久'],
    allFlips: '全部改主意条件',
    allConclusion: '每句话是谁说的',
    allPredictions: '锁定的预测',
    predictionMeta: (seat, prob, due) => `${seat} · 把握 ${Math.round(prob * 100)}% · ${due}到期`,
    snapshot: (hash) => `记录编号 ${hash}`,
  },
  settings: {
    title: '模型与隐私设置',
    primary: '主用',
    fallback: '备用',
    effort: '思考深度',
    reset: '恢复默认',
    close: '关闭',
  },
  toast: { copy: '复制', copied: '已复制' },
  notify: (verdictName) => `结论：${verdictName}`,
};

const enUS: ShellCopy = {
  brand: 'ArkheOS',
  newSession: 'New Topic',
  newSessionHint: 'New topic ⌘K',
  sidebar: {
    today: 'Today',
    lastWeek: 'Past 7 days',
    earlier: 'Earlier',
    empty: 'No topics yet',
    status: {
      grill: 'Not started',
      running: 'Discussing',
      suspended: 'Paused',
      go: 'Go ahead',
      pilot: 'Small test first',
      watch: 'Wait and watch',
      graveyard: 'Not advised',
      blocked: 'Stop — major concern',
    },
  },
  topbar: {
    newTitle: 'New Topic',
    toDark: 'Switch to dark theme',
    toLight: 'Switch to light theme',
    settings: 'Models & Privacy',
    menu: 'Open sidebar',
    menuClose: 'Close sidebar',
  },
  composer: {
    newIdea: 'Share a decision or idea you are weighing',
    answering: 'Answer the question above in a few lines',
    stopLoss: 'Type an amount, like 20000',
    owner: 'Type the name of the person in charge',
    running: 'Advisors are talking (~5 min). Feel free to step away — we will notify you.',
    suspended: 'Discussion paused. Click Resume above to continue.',
    blocked: 'Key facts are missing. Start over or let the advisors weigh in now.',
    rerun: 'Try a different assumption',
    rerunPrefill: 'Same plan, except...',
    send: 'Send',
    newProgress: '↓ New updates',
  },
  empty: {
    title: 'What are you thinking through today?',
    subtitle: 'Share a tough call. A diverse team of plain-spoken advisors will surface blind spots, check the numbers, and map your next 48-hour test.',
    examples: [
      'Open a 24h neighborhood study room with a $30k budget',
      'Add a $29/mo paid add-on to our existing software tool',
      'Close a retail shop that has lost money for 4 months straight',
    ],
  },
  thread: {
    steward: 'Host Guide',
    question: (index, total) => `Question ${index}/${total}`,
    clarity: (_pct) => '',
    confirmLead: 'Your stop-loss limit looks like',
    confirmed: '✓ Confirmed',
    confirmQuote: (snippet) => `From your note: "${snippet}"`,
    confirmYes: 'Looks right',
    confirmEdit: 'Edit',
    confirmCancel: 'Cancel',
    confirmInputLabel: 'Stop-loss amount',
    stopLossAsk: 'What is the maximum loss where you would stop? Just enter a number.',
    notANumber: 'Could not read an amount — try a plain number like 20000.',
    ownerAsk: 'Who is personally in charge of running this?',
    ownerMe: 'Myself',
    ready: (members) => `All set — bringing in ${members} advisors to talk this through (~5 min).`,
    restart: 'Rephrase and restart',
  },
  process: {
    phases: {
      draft: 'Draft',
      grilling: 'Scoping',
      anonymizing: 'Hiding private details',
      decomposing: 'Breaking down the issue',
      deliberating: 'Advisors discussing',
      veto_review: 'Checking red flags',
      scoring: 'Weighing options',
      summarizing: 'Writing the takeaway',
      issued: 'Takeaway ready',
      suspended: 'Paused',
    },
    speaking: 'Thinking',
    rewriting: 'Revising',
    waiting: 'Waiting to resume',
    absent: 'Skipped this round',
    stance: { support: 'Support', conditional: 'With conditions', oppose: 'Against' },
    veto: 'Hold',
    speakingNow: (first, count) => (count === 1 ? `${first} is speaking` : `${first} and ${count - 1} more are speaking`),
    progress: (rounds, done, total) => `Round ${rounds} · ${done}/${total}`,
    rewrite: (seat, attempt) => `${seat}'s reply #${attempt} missed key details — asked to revise`,
    degraded: (seat) => `${seat}'s main model was unavailable — switched to backup`,
    resumed: (duration) => `Paused for ${duration}, now back on track`,
    round2: 'Starting round 2',
    absentNote: (seat) => `${seat} sat out this round`,
    stewardRow: (members) => `Combining notes from ${members} advisors into a clear summary`,
    summary: (rounds, seats) => `${rounds} rounds · ${seats} advisors`,
  },
  verdict: {
    names: {
      go: 'Go ahead',
      pilot: 'Start with a small test',
      watch: 'Wait and watch',
      graveyard: 'Not recommended',
      blocked: 'Hold off — major red flag',
    },
    blockedWhy: (seat, reason) => `${seat} flagged a stop: ${reason}`,
    score: 'Reference score',
    stopLoss: 'Stop-loss cap',
    allocation: 'Suggested budget cap',
    allocationAmount: (amount) => `about ${amount}`,
    noScore: 'Some key figures are missing — skipping the reference score.',
    noScoreBlocked: 'Paused plans do not receive a score',
    dissents: 'Pushback & main concerns',
    noDissents: 'No strong objections yet — still watch the flip conditions below',
    flips: (count) => `${count} advisors shared what would change their mind`,
    owner: (name) => `Owner: ${name}`,
    review: (t30, t90) => `Check-ins: ${t30} & ${t90}`,
    fullAudit: 'Behind the reasoning',
    rerun: 'Try a new assumption',
    export: 'Export brief (.md)',
    exporting: 'Exporting...',
    refFrom: (seats) => `From ${seats}`,
    more: (count) => `Show ${count} more points`,
    less: 'Show fewer points',
  },
  suspend: {
    text: 'The local AI connection paused briefly. Everything said so far is saved.',
    resume: 'Resume',
    resuming: 'Resuming...',
  },
  drawer: {
    close: 'Close (Esc)',
    auditTitle: 'Behind the reasoning',
    round: (round, attempt) => `Round ${round} · Reply #${attempt}`,
    evidence: 'Supporting facts',
    flip: 'What would change my mind',
    vetoReason: 'Why this needs a pause',
    ruleIds: 'Rules checked',
    model: 'Model',
    channel: 'Connection',
    latency: 'Time',
    tokens: (count) => `${count.toLocaleString('en-US')} tokens`,
    note: 'Note',
    gateNote: (attempt, reasons) => `Reply #${attempt} needed revision: ${reasons}`,
    degraded: 'Backup used',
    degradedNote: (from, to) => `Planned ${from}, switched to ${to}`,
    rounds: (count) => `${count} rounds`,
    rewrites: (count) => `${count} times`,
    vetoes: (count) => `${count} holds`,
    labelRounds: 'Rounds',
    labelRewrites: 'Revisions',
    labelVetoes: 'Holds',
    labelPredictions: 'Tracked forecasts',
    regime: 'Business style',
    // Export-only technical fields
    sharpe: 'Return efficiency',
    sharpePlain: 'Risk-adjusted return efficiency',
    kelly: 'Position sizing',
    kellyPlain: 'Quarter-size cap',
    kellyDetail: (pLow, pHigh, odds) => `Odds ${Math.round(pLow * 100)}%–${Math.round(pHigh * 100)}%, payoff ${odds}x`,
    predictions: (count, earliest) => `${count} tracked, earliest due ${earliest}`,
    seatTable: 'Which model backed each advisor',
    seatTableHead: ['Advisor', 'Model used', 'Time'],
    allFlips: 'All mind-changing conditions',
    allConclusion: 'Who said what',
    allPredictions: 'Tracked forecasts',
    predictionMeta: (seat, prob, due) => `${seat} · ${Math.round(prob * 100)}% chance · due ${due}`,
    snapshot: (hash) => `Record ${hash}`,
  },
  settings: {
    title: 'Models & Privacy',
    primary: 'Main',
    fallback: 'Backup',
    effort: 'Depth',
    reset: 'Reset defaults',
    close: 'Close',
  },
  toast: { copy: 'Copy', copied: 'Copied' },
  notify: (verdictName) => `Takeaway: ${verdictName}`,
};

const SHELL_COPY: Record<LocaleCode, ShellCopy> = {
  'zh-CN': zhCN,
  'zh-TW': zhCN,
  'en-US': enUS,
};

export function shellCopy(locale: LocaleCode = getActiveLocale()): ShellCopy {
  return SHELL_COPY[locale] ?? zhCN;
}

/** 保持兼容的简体默认导出；动态双语组件优先用 shellCopy(locale) */
export const copy = zhCN;

export function seatName(
  seat: SeatId | string,
  seats?: readonly Pick<SeatSpec, 'id' | 'name'>[],
  locale: LocaleCode = getActiveLocale(),
  edition: Edition = getActiveEdition(),
): string {
  const uiLocale: UiLocale = locale === 'en-US' ? 'en-US' : 'zh-CN';
  return plainSeatName(seat, seats, uiLocale, edition);
}

const REGIME_NAMES: Record<LocaleCode, Record<Regime, string>> = {
  'zh-CN': {
    cash_cow: '稳健现金流生意',
    power_law: '高回报博弈型项目',
    blitz: '抢窗口快跑型项目',
    internal_efficiency: '内部降本提效项目',
  },
  'zh-TW': {
    cash_cow: '穩健現金流生意',
    power_law: '高回報博弈型專案',
    blitz: '搶窗口快跑型專案',
    internal_efficiency: '內部降本提效專案',
  },
  'en-US': {
    cash_cow: 'Steady Cash-Flow Business',
    power_law: 'High-Upside Bet',
    blitz: 'Fast-Window Launch',
    internal_efficiency: 'Cost-Saving Upgrade',
  },
};

export function regimeName(regime: Regime, locale: LocaleCode = getActiveLocale()): string {
  return (REGIME_NAMES[locale] ?? REGIME_NAMES['zh-CN'])[regime];
}

export const getCopy = shellCopy;

export function maskLabel(placeholder: string, locale: LocaleCode = getActiveLocale()): string {
  const kind = /^\[([A-Z]+)_\d+\]$/.exec(placeholder)?.[1];
  if (locale === 'en-US') {
    switch (kind) {
      case 'AMOUNT':
        return '[hidden amount]';
      case 'PERSON':
        return '[person]';
      case 'ORG':
        return '[company]';
      case 'EMAIL':
        return '[email]';
      case 'PHONE':
        return '[phone]';
      default:
        return '[hidden ID]';
    }
  }
  switch (kind) {
    case 'AMOUNT':
      return '某金额';
    case 'PERSON':
      return '某人';
    case 'ORG':
      return '某机构';
    case 'EMAIL':
      return '某邮箱';
    case 'PHONE':
      return '某电话';
    default:
      return '某编号';
  }
}
