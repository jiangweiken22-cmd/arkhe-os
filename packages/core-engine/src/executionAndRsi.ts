import type {
  CuaScreenGuidance,
  EditionMode,
  ExecutionWorkItem,
  LocaleCode,
  ModelChannelBinding,
  QuantVerdictResult,
} from '@arkhe/shared-contracts';

export const DEFAULT_ROLE_QUOTA_BINDINGS: ModelChannelBinding[] = [
  {
    seatId: 'chief_of_staff',
    seatLabel: { 'zh-CN': '大内总管 Bot', 'zh-TW': '大內總管 Bot', 'en-US': 'Chief-of-Staff Bot' },
    primaryModel: 'gemini-carbon-max',
    primarySource: 'gemini_cli',
    fallbackModel: 'claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'ceo_strategist',
    seatLabel: { 'zh-CN': '虚拟 CEO / 升维破局者', 'zh-TW': '虛擬 CEO / 升維破局者', 'en-US': 'CEO & Dimensional Strategist' },
    primaryModel: 'claude-opus-5-5',
    primarySource: 'claude_cli_ppai',
    fallbackModel: 'agy-claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'cfo_cpa_auditor',
    seatLabel: { 'zh-CN': 'CFO & CPA 财税挑刺官', 'zh-TW': 'CFO & 會計稅務挑刺官', 'en-US': 'CFO & CPA Tax Contrarian' },
    primaryModel: 'gpt-6.2-sol',
    primarySource: 'codex_cli',
    fallbackModel: 'claude-opus-5-5',
    effort: 'xhigh',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'cto_lead_eng',
    seatLabel: { 'zh-CN': 'CTO & 毒舌一线主程', 'zh-TW': 'CTO & 毒舌一線主程', 'en-US': 'CTO & Cynical Lead Engineer' },
    primaryModel: 'gemini-4-neon',
    primarySource: 'agy_neon',
    fallbackModel: 'claude-opus-5-5',
    effort: 'xhigh',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'hr_procurement_social_swarm',
    seatLabel: { 'zh-CN': '人事/采购核价与社媒消费群', 'zh-TW': '人事/採購核價與社群消費群', 'en-US': 'HR/Procurement & Social Consumer Swarm' },
    primaryModel: 'deepseek-account/deepseek-flash',
    primarySource: 'dsh_flash',
    fallbackModel: 'ollama-qwen3',
    effort: 'high',
    circuitState: 'CLOSED',
  },
];

/**
 * Compiles a verified Strategic Verdict into a Dual-Track (Human Teammate + Local Orca Agent)
 * Executable WBS Plan with 48-Hour Minimum Viable Falsification & Hard Kill-Gates.
 */
export function compileDualTrackExecutionPlan(
  ideaTitle: string,
  verdict: QuantVerdictResult,
  edition: EditionMode,
  locale: LocaleCode
): ExecutionWorkItem[] {
  const isSpark = edition === 'spark';
  const en = locale === 'en-US';

  if (verdict.verdict === 'HARD_VETO_GRAVEYARD') {
    return [
      {
        id: 'wbs-veto-1',
        phase: '48h_falsification',
        title: isSpark
          ? (en ? `Pause "${ideaTitle}" & fix the Red Flag first` : `暂停「${ideaTitle}」：先解决裁判团指出的红线问题再重测`)
          : (en ? `Freeze headcount & capex for "${ideaTitle}"; restructure around veto redlines` : `冻结「${ideaTitle}」招人与大额采购：按专席否决项重构交易与票据结构`),
        executorType: 'human_teammate',
        assignee: isSpark ? 'Squad Captain' : 'Project Owner & CPA/Legal',
        dodMetric: '消除全部一票否决红线并重算回撤 <= 25%',
        killGateThreshold: '72 小时内无法消除合规/财税死穴则正式归入灵感墓地',
        status: 'todo',
      },
    ];
  }

  return [
    {
      id: 'wbs-1-agent',
      phase: '48h_falsification',
      title: isSpark
        ? (en ? 'Mentor Agent: Render 3 showcase cards & story storyboard for classmate feedback' : 'AI 辅助工单：生成 3 张展示图卡与 60 秒概念动画分镜供同学试看')
        : (en ? 'Orca Agent Work-Order: Build 48h falsification landing page, 3 pricing A/B hooks & competitor price monitor' : 'Orca 本机智能体工单：自动生成 48 小时证伪预约落地页、3 组定价 A/B 测试图文与每日竞品价格巡检脚本'),
      executorType: 'orca_local_agent',
      assignee: 'Orca · MiniMax M4 + Huashu Design Skill',
      dodMetric: isSpark ? '收集至少 15 位同学/目标用户的真实打分' : '48 小时内上线可追踪转化漏斗页与埋点',
      killGateThreshold: isSpark ? '少于 5 人愿意体验则立刻换切口' : '花费 800 元测试流量后若真实询单转化率 < 2.5%，立即平仓止损省下后续预算',
      status: 'in_progress',
    },
    {
      id: 'wbs-2-human',
      phase: '48h_falsification',
      title: isSpark
        ? (en ? 'Squad Field Interview: Ask 5 target users the 5-Whys questions without leading them' : '小队真人行动：找 5 位真实目标用户做「5 个为什么」采访，记录原话不引导')
        : (en ? 'Human Founder Action: Close 3 paid LOI / pre-order deposits from real customers before hiring' : '真人一号位行动：在招任何全职员工前，先向 3 家真实目标客户拿到带定金的预售意向书（验证真需求）'),
      executorType: 'human_teammate',
      assignee: isSpark ? '小队采访官 (Human)' : '脱产一号位负责人 (Human)',
      dodMetric: isSpark ? '带回 5 份真实痛点原话笔记' : '至少签回 2 份预付款证明单价与进销项专票链跑通',
      killGateThreshold: '客户只夸好听但拒绝付哪怕 10% 预付款 → 判定伪需求，退回期权池',
      status: 'todo',
    },
    {
      id: 'wbs-3-hybrid',
      phase: 'week_1_2_mvp',
      title: isSpark
        ? (en ? 'Pitch to Parent/Mentor Virtual Board via Cross-Edition Bridge' : '跨版连线：通过虚拟路演厅向爸妈/导师投委会汇报算账结果与短片')
        : (en ? 'Telephone-Game KPI Audit & Quarter-Kelly Resource Release' : '跑通组织传话筒四级 KPI 防变形测试，按 1/4 凯利仓位释放首期启动预算'),
      executorType: 'human_teammate',
      assignee: isSpark ? '全小队 + 成人版导师席' : 'CEO + CFO + 技术主程',
      dodMetric: `动用资金严格锁定在自由现金 ${verdict.quarterKellyPositionPct}% 以内`,
      killGateThreshold: '首月净现金流偏离基准线超 -20% 自动触发大内总管二次复盘熔断',
      status: 'todo',
    },
  ];
}

/**
 * CUA + Browser-Use Screen Guidance Controller.
 * Adult Executive Edition: proactive cross-app data extraction & delegation.
 * Youth Spark Edition (Ages 9-12): strict Anti-Ghostwriting Socratic Screen Spotlight.
 */
export function buildCuaGuidance(
  edition: EditionMode,
  locale: LocaleCode,
  activeWindowTitle = 'Chrome · Competitor Pricing & Reviews'
): CuaScreenGuidance {
  const en = locale === 'en-US';
  if (edition === 'spark') {
    return {
      edition: 'spark',
      mode: 'spark_socratic_anti_ghostwriting',
      activeWindowTitle,
      spotlightRegion: { x: 280, y: 190, width: 420, height: 140 },
      coachPrompt: en
        ? 'I see the review page on your screen! Look inside the glowing spotlight: three buyers complained the kit broke on day two. Without me writing it for you—what material change could solve that?'
        : '我已经看到你屏幕上的网页啦！请看呼吸光圈圈住的这三条差评：大家都在抱怨“买回家第二天零件就松了”。我不替你写答案——你觉得我们可以换什么结构让它更结实，同时不超出启动装备费？',
      suggestedNextStep: en
        ? 'Jot 2 ideas in your own words on the Squad Whiteboard, then we will test the cost together!'
        : '用你自己的话在小队白板上写下 2 个改进点子，写好后叫我，我陪你一起算算要花多少材料费！',
    };
  }

  return {
    edition: 'executive',
    mode: 'executive_auto_delegate',
    activeWindowTitle,
    coachPrompt: en
      ? `Screen perceived (${activeWindowTitle}): Extracted 14 competitor SKU tiers & SaaS API quotes. Ready to inject verified CAC and BOM directly into your Post-Tax P&L sandbox.`
      : `已实时读取当前屏幕（${activeWindowTitle}）：自动抓取到竞品 3 档定价梯度与上游云算力阶梯报价，是否一键填入右侧税后 P&L 沙盘重算盈亏平衡点？`,
    suggestedNextStep: en
      ? '1-Click Sync Screen Numbers to P&L & Re-run CPA Tax Gate'
      : '一键将屏幕实测报价同步至税后 P&L 并触发 CPA 财税复核',
  };
}

/**
 * Git-Sandboxed RSI (Recursive Self-Improvement) Golden Benchmark Gate.
 */
export function validateRsiCandidatePatch(candidate: {
  antiSycophancyScore: number;
  plainSpokenScore: number;
  baselineAntiSycophancy: number;
  baselinePlainSpoken: number;
  historicalBrierImprovement: number;
}): { approvedForMerge: boolean; reason: string } {
  if (candidate.antiSycophancyScore < candidate.baselineAntiSycophancy) {
    return { approvedForMerge: false, reason: 'RSI 补丁被 Git 沙盒拦截：反讨好盲审得分出现退化，已自动回滚' };
  }
  if (candidate.plainSpokenScore < candidate.baselinePlainSpoken) {
    return { approvedForMerge: false, reason: 'RSI 补丁被 Git 沙盒拦截：人话纯净度下降（检测到黑话回潮），已自动回滚' };
  }
  if (candidate.historicalBrierImprovement <= 0) {
    return { approvedForMerge: false, reason: 'RSI 补丁未提升 5 大历史黄金案例预测准确度，保持原分支' };
  }
  return {
    approvedForMerge: true,
    reason: `RSI 进化通过 5 大黄金基准回归测试（预测误差下降 ${(candidate.historicalBrierImprovement * 100).toFixed(1)}%），已合入本地主分支`,
  };
}
