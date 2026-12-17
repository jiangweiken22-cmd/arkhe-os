import type {
  CuaScreenGuidance,
  EditionMode,
  ExecutionWorkItem,
  LocaleCode,
  ModelChannelBinding,
  QuantVerdictResult,
} from '@arkhe/shared-contracts';
import { EFFORT_LEVELS, SEAT_MODEL_WHITELIST } from '@arkhe/shared-contracts';

function tr(locale: LocaleCode, zhCN: string, zhTW: string, enUS: string): string {
  if (locale === 'en-US') return enUS;
  if (locale === 'zh-TW') return zhTW;
  return zhCN;
}

export const DEFAULT_ROLE_QUOTA_BINDINGS: ModelChannelBinding[] = [
  {
    seatId: 'chief_of_staff',
    seatLabel: { 'zh-CN': '总管', 'zh-TW': '總管', 'en-US': 'Coordinator' },
    primaryModel: 'gemini-carbon-max',
    primarySource: 'gemini_web',
    fallbackModel: 'claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'ceo_strategist',
    seatLabel: { 'zh-CN': '掌舵人', 'zh-TW': '掌舵人', 'en-US': 'Strategy Lead' },
    primaryModel: 'claude-opus-5-5',
    primarySource: 'claude_cli_ppai',
    fallbackModel: 'claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'cfo_cpa_auditor',
    seatLabel: { 'zh-CN': '管钱的人', 'zh-TW': '管錢的人', 'en-US': 'Finance & Tax Lead' },
    primaryModel: 'claude-opus-5-5',
    primarySource: 'claude_cli_ppai',
    fallbackModel: 'deepseek-account/deepseek-flash',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'cto_lead_eng',
    seatLabel: { 'zh-CN': '做技术的人', 'zh-TW': '做技術的人', 'en-US': 'Tech Lead' },
    primaryModel: 'gemini-4-neon',
    primarySource: 'agy_neon',
    fallbackModel: 'claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
  {
    seatId: 'hr_procurement_social_swarm',
    seatLabel: { 'zh-CN': '管人的人与买家团', 'zh-TW': '管人的人與買家團', 'en-US': 'People & Buyer Panel' },
    primaryModel: 'deepseek-account/deepseek-flash',
    primarySource: 'dsh_flash',
    fallbackModel: 'claude-opus-5-5',
    effort: 'max',
    circuitState: 'CLOSED',
  },
];

const SAFE_MODEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,127}$/;

/** M3.2 校验模型绑定：已解除 5 模型硬编码白名单，允许任意合法本机模型/帮手标识，同时阻断空值、非法字符与非法档位。 */
export function validateSeatModelBinding(b: { primaryModel: string; fallbackModel: string; effort: string }): string[] {
  const efforts: readonly string[] = EFFORT_LEVELS;
  const errors: string[] = [];
  const isValidModel = (m: unknown): boolean => typeof m === 'string' && SAFE_MODEL_ID_RE.test(m.trim());
  if (!isValidModel(b.primaryModel)) errors.push(`primaryModel 格式不合法：${String(b.primaryModel ?? '')}`);
  if (!isValidModel(b.fallbackModel)) errors.push(`fallbackModel 格式不合法：${String(b.fallbackModel ?? '')}`);
  if (!efforts.includes(b.effort)) errors.push(`effort 不合法：${b.effort}`);
  return errors;
}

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

  if (verdict.verdict === 'HARD_VETO_GRAVEYARD') {
    return [
      {
        id: 'wbs-veto-1',
        phase: '48h_falsification',
        title: isSpark
          ? tr(
              locale,
              `暂停「${ideaTitle}」：先解决裁判团指出的红线问题再重测`,
              `暫停「${ideaTitle}」：先解決裁判團指出的紅線問題再重測`,
              `Pause "${ideaTitle}" & fix the Red Flag first`
            )
          : tr(
              locale,
              `冻结「${ideaTitle}」招人与大额采购：按专席否决项重构交易与票据结构`,
              `凍結「${ideaTitle}」招募與大額採購：按專席否決項重構交易與憑證結構`,
              `Freeze headcount & capex for "${ideaTitle}"; restructure around veto redlines`
            ),
        executorType: 'human_teammate',
        assignee: isSpark
          ? tr(locale, '小队队长', '小隊隊長', 'Squad Captain')
          : tr(locale, '脱产一号位与财税法务席', '專責一號位與財稅法務席', 'Project Owner & CPA/Legal'),
        dodMetric: tr(
          locale,
          '消除全部一票否决红线并重算回撤 <= 25%',
          '消除全部一票否決紅線並重算回撤 <= 25%',
          'Eliminate all hard-veto blockers and recompute max cash drawdown <= 25%'
        ),
        killGateThreshold: tr(
          locale,
          '72 小时内无法消除合规/财税死穴则正式归入灵感墓地',
          '72 小時內無法消除法遵/財稅死穴則正式歸入靈感墓地',
          'Archive into Idea Graveyard if legal/tax redlines remain unresolved after 72 hours'
        ),
        status: 'todo',
      },
    ];
  }

  return [
    {
      id: 'wbs-1-agent',
      phase: '48h_falsification',
      title: isSpark
        ? tr(
            locale,
            'AI 辅助工单：生成 3 张展示图卡与 60 秒概念动画分镜供同学试看',
            'AI 輔助派單：生成 3 張展示圖卡與 60 秒概念動畫分鏡供同學試看',
            'Mentor Agent: Render 3 showcase cards & 60s story storyboard for classmate feedback'
          )
        : tr(
            locale,
            'Orca 本机智能体工单：自动生成 48 小时证伪预约落地页、3 组定价 A/B 测试图文与每日竞品价格巡检脚本',
            'Orca 本機智能體派單：自動生成 48 小時證偽預約落地頁、3 組定價 A/B 測試圖文與每日競品價格巡檢腳本',
            'Orca Agent Work-Order: Build 48h falsification landing page, 3 pricing A/B hooks & competitor price monitor'
          ),
      executorType: 'orca_local_agent',
      assignee: 'Orca · MiniMax M4 + Huashu Design Skill',
      dodMetric: isSpark
        ? tr(
            locale,
            '收集至少 15 位同学/目标用户的真实打分',
            '收集至少 15 位同學/目標使用者的真實評分',
            'Collect honest ratings from at least 15 classmates or target users'
          )
        : tr(
            locale,
            '48 小时内上线可追踪转化漏斗页与埋点',
            '48 小時內上線可追蹤轉換漏斗頁與埋點',
            'Launch instrumented conversion funnel page with event tracking within 48 hours'
          ),
      killGateThreshold: isSpark
        ? tr(
            locale,
            '少于 5 人愿意体验则立刻换切口',
            '少於 5 人願意體驗則立刻換切入點',
            'Pivot immediately if fewer than 5 people want to try it'
          )
        : tr(
            locale,
            '花费 800 元测试流量后若真实询单转化率 < 2.5%，立即平仓止损省下后续预算',
            '投入等值 800 元測試流量後若真實詢單轉換率 < 2.5%，立即平倉停損省下後續預算',
            'Kill immediately and preserve capital if paid qualified-lead conversion < 2.5% after $120 ad test'
          ),
      status: 'in_progress',
    },
    {
      id: 'wbs-2-human',
      phase: '48h_falsification',
      title: isSpark
        ? tr(
            locale,
            '小队真人行动：找 5 位真实目标用户做「5 个为什么」采访，记录原话不引导',
            '小隊真人行動：找 5 位真實目標使用者做「5 個為什麼」訪談，記錄原話不引導',
            'Squad Field Interview: Ask 5 target users the 5-Whys questions without leading them'
          )
        : tr(
            locale,
            '真人一号位行动：在招任何全职员工前，先向 3 家真实目标客户拿到带定金的预售意向书（验证真需求）',
            '真人一號位行動：在招募任何全職員工前，先向 3 家真實目標客戶拿到附訂金的預售意向書（驗證真需求）',
            'Human Founder Action: Close 3 paid LOI / pre-order deposits from real customers before hiring'
          ),
      executorType: 'human_teammate',
      assignee: isSpark
        ? tr(locale, '小队采访官 (真人)', '小隊訪談官 (真人)', 'Squad Interviewer (Human)')
        : tr(locale, '脱产一号位负责人 (真人)', '專責一號位負責人 (真人)', 'Dedicated Project Lead (Human)'),
      dodMetric: isSpark
        ? tr(
            locale,
            '带回 5 份真实痛点原话笔记',
            '帶回 5 份真實痛點原話筆記',
            'Bring back 5 verbatim user pain-point interview notes'
          )
        : tr(
            locale,
            '至少签回 2 份预付款证明单价与进销项专票链跑通',
            '至少簽回 2 份預付款證明單價與進銷項稅務憑證鏈跑通',
            'Close at least 2 paid deposits proving unit pricing and compliant tax invoice flow'
          ),
      killGateThreshold: tr(
        locale,
        '客户只夸好听但拒绝付哪怕 10% 预付款 → 判定伪需求，退回期权池',
        '客戶只誇好聽但拒絕付哪怕 10% 預付款 → 判定偽需求，退回選擇權池',
        'Customers praise the idea verbally yet refuse even a 10% deposit -> classify as false demand and shelve'
      ),
      status: 'todo',
    },
    {
      id: 'wbs-3-hybrid',
      phase: 'week_1_2_mvp',
      title: isSpark
        ? tr(
            locale,
            '跨版连线：通过虚拟路演厅向爸妈/导师投委会汇报算账结果与短片',
            '跨版連線：透過虛擬路演廳向爸媽/導師投委會簡報算帳結果與短片',
            'Pitch to Parent/Mentor Virtual Board via Cross-Edition Bridge'
          )
        : tr(
            locale,
            '跑通组织传话筒四级 KPI 防变形测试，按 1/4 凯利仓位释放首期启动预算',
            '跑通組織傳話筒四級 KPI 防變形測試，按 1/4 凱利部位釋放首期啟動預算',
            'Telephone-Game KPI Audit & Quarter-Kelly Resource Release'
          ),
      executorType: 'human_teammate',
      assignee: isSpark
        ? tr(locale, '全小队 + 成人版导师席', '全小隊 + 成人版導師席', 'Full Squad + Parent/Mentor Board')
        : tr(locale, 'CEO + CFO + 技术主程', 'CEO + CFO + 技術主程', 'CEO + CFO + Lead Engineer'),
      dodMetric: tr(
        locale,
        `动用资金严格锁定在自由现金 ${verdict.quarterKellyPositionPct}% 以内`,
        `動用資金嚴格鎖定在自由現金 ${verdict.quarterKellyPositionPct}% 以內`,
        `Capital deployed strictly capped within ${verdict.quarterKellyPositionPct}% of free cash reserve`
      ),
      killGateThreshold: tr(
        locale,
        '首月净现金流偏离基准线超 -20% 自动触发大内总管二次复盘熔断',
        '首月淨現金流偏離基準線超 -20% 自動觸發大內總管二次復盤熔斷',
        'Month-1 net cash deviation worse than -20% vs. baseline auto-triggers Chief-of-Staff review freeze'
      ),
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
  activeWindowTitle?: string
): CuaScreenGuidance {
  const winTitle =
    activeWindowTitle ||
    tr(
      locale,
      'Chrome · 竞品定价与真实差评页',
      'Chrome · 競品定價與真實差評頁',
      'Chrome · Competitor Pricing & Verified Reviews'
    );

  if (edition === 'spark') {
    return {
      edition: 'spark',
      mode: 'spark_socratic_anti_ghostwriting',
      activeWindowTitle: winTitle,
      spotlightRegion: { x: 280, y: 190, width: 420, height: 140 },
      coachPrompt: tr(
        locale,
        '我已经看到你屏幕上的网页啦！请看呼吸光圈圈住的这三条差评：大家都在抱怨“买回家第二天零件就松了”。我不替你写答案——你觉得我们可以换什么结构让它更结实，同时不超出启动装备费？',
        '我已經看到你螢幕上的網頁囉！請看呼吸光圈圈住的這三則差評：大家都在抱怨「買回家第二天零件就鬆了」。我不替你寫答案——你覺得我們可以換什麼結構讓它更結實，同時不超出啟動裝備費？',
        'I see the review page on your screen! Look inside the glowing spotlight: three buyers complained the kit broke on day two. Without me writing it for you—what material change could solve that?'
      ),
      suggestedNextStep: tr(
        locale,
        '用你自己的话在小队白板上写下 2 个改进点子，写好后叫我，我陪你一起算算要花多少材料费！',
        '用你自己的話在小隊白板上寫下 2 個改進點子，寫好後叫我，我陪你一起算算要花多少材料費！',
        'Jot 2 ideas in your own words on the Squad Whiteboard, then we will test the cost together!'
      ),
    };
  }

  return {
    edition: 'executive',
    mode: 'executive_auto_delegate',
    activeWindowTitle: winTitle,
    coachPrompt: tr(
      locale,
      `已实时读取当前屏幕（${winTitle}）：自动抓取到竞品 3 档定价梯度与上游云算力阶梯报价，是否一键填入右侧税后 P&L 沙盘重算盈亏平衡点？`,
      `已即時讀取目前螢幕（${winTitle}）：自動擷取到競品 3 檔定價梯度與上游雲端算力階梯報價，是否一鍵填入右側稅後 P&L 沙盤重算損益兩平點？`,
      `Screen perceived (${winTitle}): Extracted 3 competitor SKU tiers & cloud compute rate cards. Ready to sync verified CAC and BOM directly into your Post-Tax P&L sandbox.`
    ),
    suggestedNextStep: tr(
      locale,
      '一键将屏幕实测报价同步至税后 P&L 并触发 CPA 财税复核',
      '一鍵將螢幕實測報價同步至稅後 P&L 並觸發會計稅務複核',
      '1-Click Sync Screen Numbers to P&L & Re-run CPA Tax Gate'
    ),
  };
}

/**
 * Git-Sandboxed RSI (Recursive Self-Improvement) Golden Benchmark Gate.
 */
export function validateRsiCandidatePatch(
  candidate: {
    antiSycophancyScore: number;
    plainSpokenScore: number;
    baselineAntiSycophancy: number;
    baselinePlainSpoken: number;
    historicalBrierImprovement: number;
  },
  locale: LocaleCode = 'zh-CN'
): { approvedForMerge: boolean; reason: string } {
  if (candidate.antiSycophancyScore < candidate.baselineAntiSycophancy) {
    return {
      approvedForMerge: false,
      reason: tr(
        locale,
        'RSI 补丁被 Git 沙盒拦截：反讨好盲审得分出现退化，已自动回滚',
        'RSI 補丁被 Git 沙盒攔截：反討好盲審得分出現退化，已自動回滾',
        'RSI patch blocked by Git sandbox: anti-sycophancy blind-audit score regressed; auto-reverted'
      ),
    };
  }
  if (candidate.plainSpokenScore < candidate.baselinePlainSpoken) {
    return {
      approvedForMerge: false,
      reason: tr(
        locale,
        'RSI 补丁被 Git 沙盒拦截：人话纯净度下降（检测到黑话回潮），已自动回滚',
        'RSI 補丁被 Git 沙盒攔截：白話純淨度下降（偵測到黑話回潮），已自動回滾',
        'RSI patch blocked by Git sandbox: plain-spoken clarity dropped (jargon detected); auto-reverted'
      ),
    };
  }
  if (candidate.historicalBrierImprovement <= 0) {
    return {
      approvedForMerge: false,
      reason: tr(
        locale,
        'RSI 补丁未提升 5 大历史黄金案例预测准确度，保持原分支',
        'RSI 補丁未提升 5 大歷史黃金案例預測準確度，保持原分支',
        'RSI patch did not improve Brier accuracy across the 5 golden historical benchmarks; branch discarded'
      ),
    };
  }
  const pct = (candidate.historicalBrierImprovement * 100).toFixed(1);
  return {
    approvedForMerge: true,
    reason: tr(
      locale,
      `RSI 进化通过 5 大黄金基准回归测试（预测误差下降 ${pct}%），已合入本地主分支`,
      `RSI 進化通過 5 大黃金基準回歸測試（預測誤差下降 ${pct}%），已合入本機主分支`,
      `RSI evolution passed all 5 golden regression benchmarks (Brier error reduced by ${pct}%); merged to local main`
    ),
  };
}
