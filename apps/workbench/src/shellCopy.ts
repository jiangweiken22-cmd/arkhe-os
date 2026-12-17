/**
 * 外壳文案。简体是源；繁体和英文留给批量任务补，缺 key 时回退到简体。
 * 没有动 uiCopy.ts 和 @arkhe/i18n-locales：它们的类型要求三种语言同时有 key。
 * 术语按 docs/m2-shell/design.md §6 右列；条目种类和拼法按 docs/m2-shell/thread-spec.md §2 §3。
 * 席位名沿用 uiCopy.ts 现有的 seatNames。
 */
import { seatDisplayName, type Edition, type LocaleCode, type Regime, type SeatId, type SeatSpec, type SessionState, type Stance, type Verdict } from '@arkhe/shared-contracts';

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
    /** 出结论后的占位符（design.md §4.2） */
    rerun: string;
    /** 点“换个前提再推一次”后预填进输入框的半句（design.md §4.6） */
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
    /** 页脚中间那个次按钮（design.md §4.6） */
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
    settings: '模型设置',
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
    rerun: '换个前提，再推一次',
    rerunPrefill: '和上次一样，只是……',
    send: '发送',
    newProgress: '↓ 有新进展',
  },
  empty: {
    title: '今天想想什么？',
    subtitle: '说出你在犹豫的决定，几位立场不同的顾问会帮你拆透分歧、算清账本与下一步怎么试',
    examples: [
      '开一家社区 24h 自助自习室，投 18 万',
      '给团队现有的 SaaS 加 AI 付费包，定价 99/月',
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
    confirmInputLabel: '止损线金额（元）',
    stopLossAsk: '这件事最多能亏多少钱？写个数字就行',
    notANumber: '没读到金额，直接写数字就行，比如 20000',
    ownerAsk: '这件事谁来负责？',
    ownerMe: '我自己',
    ready: (members) => `信息齐了，我请 ${members} 位成员来讨论，大约需要 5 分钟。`,
    restart: '换个说法重来',
  },
  process: {
    phases: {
      draft: '草稿',
      grilling: '接需求',
      anonymizing: '隐去敏感信息',
      decomposing: '拆解问题',
      deliberating: '讨论中',
      veto_review: '检查否决',
      scoring: '打分中',
      summarizing: '总管在写结论',
      issued: '已出结论',
      suspended: '已暂停',
    },
    speaking: '进行中',
    rewriting: '重写中',
    waiting: '等待恢复',
    absent: '这一轮没发言',
    stance: { support: '支持', conditional: '有条件', oppose: '反对' },
    veto: '否决',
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
    rerun: '换个前提再推一次',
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
    vetoReason: '否决理由',
    ruleIds: '依据规则',
    model: '模型',
    channel: '通道',
    latency: '耗时',
    tokens: (count) => `${count.toLocaleString('zh-CN')} tokens`,
    note: '备注',
    gateNote: (attempt, reasons) => `第 ${attempt} 次回复不完整：${reasons}`,
    degraded: '降级',
    degradedNote: (from, to) => `原定 ${from}，已切换到 ${to}`,
    rounds: (count) => `${count} 轮`,
    rewrites: (count) => `${count} 次`,
    vetoes: (count) => `${count} 次`,
    labelRounds: '轮次',
    labelRewrites: '重写',
    labelVetoes: '否决',
    labelPredictions: '锁定预测',
    regime: '评分体系',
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
    predictionMeta: (seat, prob, due) => `${seat} · 概率 ${Math.round(prob * 100)}% · ${due}到期`,
    snapshot: (hash) => `快照 ${hash}`,
  },
  settings: {
    title: '模型设置',
    primary: '主',
    fallback: '备',
    effort: '档位',
    reset: '恢复默认',
    close: '关闭',
  },
  toast: { copy: '复制', copied: '已复制' },
  notify: (verdictName) => `结论：${verdictName}`,
};

/** 繁体和英文由批量任务补进来；现在是空的，调用方回退到简体。 */
const SHELL_COPY: Record<LocaleCode, Partial<ShellCopy>> = {
  'zh-CN': zhCN,
  'zh-TW': {},
  'en-US': {},
};

export function shellCopy(locale: LocaleCode = 'zh-CN'): ShellCopy {
  return { ...zhCN, ...SHELL_COPY[locale] };
}

/** 外壳固定用简体（design.md 没有语言切换）。 */
export const copy = shellCopy('zh-CN');

export function seatName(
  seat: SeatId | string,
  seats?: readonly Pick<SeatSpec, 'id' | 'name'>[],
  locale: LocaleCode = 'zh-CN',
  edition: Edition = 'executive',
): string {
  return seatDisplayName(seat, locale, edition, seats);
}

/** 评分体系只给白话中文名（已从旧 uiCopy.ts 迁入并删掉 900 行死代码）。 */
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
    power_law: 'High-Upside Venture Bet',
    blitz: 'Time-Window Growth Sprint',
    internal_efficiency: 'Internal Efficiency Upgrade',
  },
};

export function regimeName(regime: Regime, locale: LocaleCode = 'zh-CN'): string {
  return (REGIME_NAMES[locale] ?? REGIME_NAMES['zh-CN'])[regime];
}

/** 脱敏占位符的小块文字（design.md §6 只定义了“某金额”，其余种类按同类写法补）。 */
export function maskLabel(placeholder: string): string {
  const kind = /^\[([A-Z]+)_\d+\]$/.exec(placeholder)?.[1];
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
