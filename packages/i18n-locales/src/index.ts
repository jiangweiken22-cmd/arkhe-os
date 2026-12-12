import type { EditionMode, LocaleCode } from '@arkhe/shared-contracts';

export interface ArkheDictionary {
  brandTitle: string;
  brandSubtitle: string;
  editionSwitchLabel: string;
  cuaHelperName: string;
  cuaActionBadge: string;
  jurisdictionPackNote: string;
  views: {
    studio: string;
    collab: string;
    roadshow: string;
  };
  sections: {
    grillGate: string;
    chiefTelemetry: string;
    hardGateSeats: string;
    sevenHatsAndSwarm: string;
    quantAndPnl: string;
    whiteboardAndMeeting: string;
    executionAndFilm: string;
    rsiEvolution: string;
  };
  metaphors: {
    capex: string;
    opex: string;
    runway: string;
    sharpeAndKelly: string;
    legalAndIp: string;
    verdictCore: string;
    verdictOption: string;
    verdictWatch: string;
    verdictVeto: string;
  };
}

export const ARKHE_LOCALES: Record<EditionMode, Record<LocaleCode, ArkheDictionary>> = {
  executive: {
    'zh-CN': {
      brandTitle: '源策 · ArkheOS 企业家版',
      brandSubtitle: '多人人机协同战略推演、法财税风控与选股式裁决系统',
      editionSwitchLabel: '当前：成人企业家旗舰版',
      cuaHelperName: '看屏 AI 助理 (CUA + Browser)',
      cuaActionBadge: '自动抓屏取数与跨应用代劳',
      jurisdictionPackNote: '法域与生态包：中国大陆（小红书/抖音舆情 · 增值税与五险一金 · PIPL/算法备案）',
      views: {
        studio: '思考推演态 (Studio)',
        collab: '多人白板与音视频会议室',
        roadshow: '全屏路演汇报态 (Roadshow)',
      },
      sections: {
        grillGate: 'Stage 0 重度前置拷问闸门（满 85% 清晰度放行）',
        chiefTelemetry: '大内总管 Bot · 白盒溯源述职审计单（纯说人话）',
        hardGateSeats: '法务 / CPA 财税 / 合规 / 跨境贸易 / CTO 技术五专席',
        sevenHatsAndSwarm: '6+1 七顶思考帽 · 社媒百人消费者深访 · 升降维暴击',
        quantAndPnl: '选股式四流派量化打分池 & 税后三态现金流沙盘',
        whiteboardAndMeeting: '人机同屏活算子白板 · 匿名底牌共振 · LiveKit 作战会议室',
        executionAndFilm: '人机双轨 WBS 执行工单 · 48h 证伪包 · 花叔概念短片工坊',
        rsiEvolution: '受控 RSI 递归自进化沙盒 & 本地异构 CLI 额度路由',
      },
      metaphors: {
        capex: '一次性启动资金 (CAPEX)',
        opex: '月度固定燃烧 (OPEX)',
        runway: '税后现金流安全垫 (Runway)',
        sharpeAndKelly: '商业夏普值 & 1/4 凯利建议仓位',
        legalAndIp: '股权/进项专票/跨境合规/IP 一票否决线',
        verdictCore: '重仓主攻立项',
        verdictOption: '期权小仓试水',
        verdictWatch: '条件挂单潜伏',
        verdictVeto: '一票否决熔断',
      },
    },
    'zh-TW': {
      brandTitle: '源策 · ArkheOS 企業家版',
      brandSubtitle: '多人人機協同戰略推演、法財稅風控與選股式裁決系統',
      editionSwitchLabel: '目前：成人企業家旗艦版',
      cuaHelperName: '看屏 AI 助理 (CUA + Browser)',
      cuaActionBadge: '自動擷取畫面數據與跨軟體代勞',
      jurisdictionPackNote: '法域與生態包：繁中商業區（Threads/Dcard/YouTube 輿情 · 營業稅/營所稅/勞健保強積金 · 個資跨境合規）',
      views: {
        studio: '思考推演態 (Studio)',
        collab: '多人白板與音視訊會議室',
        roadshow: '全螢幕簡報路演態 (Roadshow)',
      },
      sections: {
        grillGate: 'Stage 0 重度前置靈魂拷問閘門（滿 85% 清晰度放行）',
        chiefTelemetry: '大內總管 Bot · 白盒溯源述職審計單（純講白話）',
        hardGateSeats: '法務 / 會計稅務 / 法遵 / 跨境貿易 / CTO 技術五專席',
        sevenHatsAndSwarm: '6+1 七頂思考帽 · 社群百人消費者深訪 · 升降維打擊',
        quantAndPnl: '選股式四流派量化評級池 & 稅後三態損益現金流沙盤',
        whiteboardAndMeeting: '人機同屏活算子白板 · 匿名底牌共振 · LiveKit 戰情會議室',
        executionAndFilm: '人機雙軌 WBS 執行派單 · 48h 證偽包 · 概念解說短片工坊',
        rsiEvolution: '受控 RSI 遞歸自進化沙盒 & 本機異構 CLI 額度路由',
      },
      metaphors: {
        capex: '一次性啟動資本支出 (CAPEX)',
        opex: '每月固定營運開支 (OPEX)',
        runway: '稅後現金流存活月數 (Runway)',
        sharpeAndKelly: '商業夏普比率 & 1/4 凱利建議部位',
        legalAndIp: '股權/稅務憑證/跨境法遵/IP 一票否決線',
        verdictCore: '重倉主攻立項',
        verdictOption: '選擇權小倉試水',
        verdictWatch: '條件掛單潛伏',
        verdictVeto: '一票否決熔斷',
      },
    },
    'en-US': {
      brandTitle: 'ArkheOS · Executive Edition',
      brandSubtitle: 'Multiplayer Human-AI Strategy, Legal/Tax/Tech Hard-Gates & Quant Decision OS',
      editionSwitchLabel: 'Active: Adult Executive Edition',
      cuaHelperName: 'Screen-Aware AI Assistant (CUA + Browser)',
      cuaActionBadge: 'Live Screen Capture & Cross-App Delegation',
      jurisdictionPackNote: 'Locale Pack: Global / US-EU (Reddit/X/ProductHunt · Delaware C-Corp/VAT/Stripe · GDPR/EAR/OFAC)',
      views: {
        studio: 'Thinking Studio',
        collab: 'Multiplayer Canvas & LiveKit Room',
        roadshow: 'Executive Roadshow Deck',
      },
      sections: {
        grillGate: 'Stage 0 Heavyweight Grill-Me Gate (>= 85% Premise Clarity)',
        chiefTelemetry: 'Chief-of-Staff Bot · Glass-Box Audit Telemetry (Zero Jargon)',
        hardGateSeats: 'Legal / CPA-Tax / Compliance / Global Trade / CTO-Tech Hard Gates',
        sevenHatsAndSwarm: '6+1 Thinking Hats · Social Consumer Swarm · Dimensional Strike',
        quantAndPnl: 'Stock-Style Multi-Regime Quant Screener & Post-Tax P&L Sandbox',
        whiteboardAndMeeting: 'Co-Presence Live-Topology Whiteboard · Blind Alignment · LiveKit War Room',
        executionAndFilm: 'Human+Agent WBS Dispatch · 48h Falsification Kit · Explainer Film Studio',
        rsiEvolution: 'Git-Sandboxed RSI Self-Evolution & Heterogeneous CLI Quota Router',
      },
      metaphors: {
        capex: 'Upfront Setup CAPEX',
        opex: 'Monthly Burn OPEX',
        runway: 'Post-Tax Cash Runway',
        sharpeAndKelly: 'Strategic Sharpe & 1/4-Kelly Allocation',
        legalAndIp: 'Legal / Tax / Trade / IP Hard Veto Gates',
        verdictCore: 'Core Conviction',
        verdictOption: 'Call-Option MVP',
        verdictWatch: 'Limit-Order Watchlist',
        verdictVeto: 'Hard-Veto Circuit Break',
      },
    },
  },
  spark: {
    'zh-CN': {
      brandTitle: '源策少年 · ArkheOS Spark',
      brandSubtitle: '面向 9–12 岁少年创客小队的真实问题探索、算账协作与路演工坊',
      editionSwitchLabel: '当前：9–12 岁少年企业家版',
      cuaHelperName: 'AI 创业导师（看屏幕启发引导）',
      cuaActionBadge: '苏格拉底呼吸光圈指路 · 绝不代写作业',
      jurisdictionPackNote: '少年安全沙箱已开启：纯净语料过滤 · 未成年人隐私保护 (PIPL / COPPA)',
      views: {
        studio: '点子闯关实验室',
        collab: '小队白板与线上讨论房',
        roadshow: '少年路演舞台（可连线爸妈投委会）',
      },
      sections: {
        grillGate: '第一步：痛点大侦探闯关（想清楚真问题再出发！）',
        chiefTelemetry: '小队总管汇报卡 · 看看大家怎么一步步算出答案的',
        hardGateSeats: '守规矩裁判团（公平契约 · 零花钱税费记账 · 原创护盾 · 技术可行吗）',
        sevenHatsAndSwarm: '七色思考帽节拍器 · 真实用户真心话采访 · 换个高维脑洞破局',
        quantAndPnl: '点子能量雷达榜 & 小金库续航计算器',
        whiteboardAndMeeting: '小队共享涂鸦算账白板 · 真心话盲盒 · 小队语音房',
        executionAndFilm: '周末 48 小时小小验证行动表 & 制作你的概念动画短片',
        rsiEvolution: '小队成长进化勋章（每次复盘都让你的智能体伙伴更懂你）',
      },
      metaphors: {
        capex: '启动装备费（买材料和工具要花多少）',
        opex: '每月补给消耗（维持运转每月花多少）',
        runway: '小金库还能撑几个月',
        sharpeAndKelly: '以小博大能量比 & 建议最多拿出几成零花钱试水',
        legalAndIp: '安全守规矩红线 & 保护原创署名护盾',
        verdictCore: '满格能量 · 组队开干',
        verdictOption: '周末小试水 · 先花小钱测真假',
        verdictWatch: '存进灵感宝箱 · 等条件成熟',
        verdictVeto: '踩中红线 · 换个更棒的方向',
      },
    },
    'zh-TW': {
      brandTitle: '源策少年 · ArkheOS Spark',
      brandSubtitle: '專為 9–12 歲少年創客小隊打造的真實痛點探索、算帳協作與路演工坊',
      editionSwitchLabel: '目前：9–12 歲少年企業家版',
      cuaHelperName: 'AI 創業導師（看螢幕一步步引導）',
      cuaActionBadge: '蘇格拉底聚光燈提示 · 絕不代寫方案',
      jurisdictionPackNote: '少年安全沙箱已開啟：純淨語料過濾 · 兒少隱私安全守護',
      views: {
        studio: '點子闖關實驗室',
        collab: '小隊白板與線上討論房',
        roadshow: '少年路演舞台（可連線爸媽投委會）',
      },
      sections: {
        grillGate: '第一步：痛點大偵探闖關（先把真問題想透徹！）',
        chiefTelemetry: '小隊總管回報卡 · 看看結論是怎麼一步步推出來的',
        hardGateSeats: '守規矩裁判團（公平契約 · 記帳算成本 · 原創護盾 · 技術做不做得到）',
        sevenHatsAndSwarm: '七色思考帽節拍器 · 真實使用者真心話訪談 · 換個高維腦洞破局',
        quantAndPnl: '點子能量雷達榜 & 小金庫續航計算機',
        whiteboardAndMeeting: '小隊共享畫圖算帳白板 · 真心話盲盒 · 小隊語音房',
        executionAndFilm: '週末 48 小時小小驗證行動表 & 製作你的概念動畫短片',
        rsiEvolution: '小隊成長進化勳章（每次復盤都讓你的 AI 夥伴更進步）',
      },
      metaphors: {
        capex: '啟動裝備費（一開始買工具材料花多少）',
        opex: '每月補給消耗（每個月固定要花多少）',
        runway: '小金庫還能撐幾個月',
        sharpeAndKelly: '以小博大能量值 & 建議最多拿幾成零用錢試水溫',
        legalAndIp: '安全守規矩紅線 & 原創署名護盾',
        verdictCore: '滿格能量 · 組隊出發',
        verdictOption: '週末小試水 · 先做小實驗測真假',
        verdictWatch: '存進靈感寶箱 · 等時機成熟',
        verdictVeto: '踩到紅線 · 換個更安全的好點子',
      },
    },
    'en-US': {
      brandTitle: 'ArkheOS Spark · Youth Founders (Ages 9–12)',
      brandSubtitle: 'Step-by-Step Problem Discovery, Team Canvas & Honest Business Lab for Young Builders',
      editionSwitchLabel: 'Active: Ages 9–12 Youth Founder Edition',
      cuaHelperName: 'AI Startup Mentor (Screen-Aware Step-by-Step Coach)',
      cuaActionBadge: 'Socratic Screen Spotlight · Never Ghostwrites Your Work',
      jurisdictionPackNote: 'Youth Safety Sandbox Active: COPPA / PIPL Minor Privacy & Filtered Safe Web',
      views: {
        studio: 'Idea Detective Lab',
        collab: 'Squad Whiteboard & Voice Room',
        roadshow: 'Showcase Stage (Pitch to Parent/Mentor Board)',
      },
      sections: {
        grillGate: 'Step 1: Problem Detective Challenge (Spot the Real Problem First!)',
        chiefTelemetry: 'Squad Captain Summary · How Every Clue Led to Our Answer',
        hardGateSeats: 'Fair-Play Referees (Fair Rules · Treasure Math · Originality Shield · Can We Build It?)',
        sevenHatsAndSwarm: '7 Thinking Hats · Real User Interviews · Level-Up Brainstorm',
        quantAndPnl: 'Idea Energy Radar & Piggy-Bank Runway Calculator',
        whiteboardAndMeeting: 'Squad Sketch-to-Math Whiteboard · Honest Vote Box · Squad Voice Room',
        executionAndFilm: 'Weekend 48-Hour Mini-Experiment Plan & Animated Story Film Maker',
        rsiEvolution: 'Squad Level-Up Journal (Your AI Team Learns From Every Real Test)',
      },
      metaphors: {
        capex: 'Starter Gear Cost (Tools & Supplies)',
        opex: 'Monthly Supply Cost',
        runway: 'Months Your Piggy-Bank Can Last',
        sharpeAndKelly: 'Reward-to-Risk Power & Safe Pocket-Money Bet %',
        legalAndIp: 'Safety Rules & Original Creator Shield',
        verdictCore: 'Full Power · Start Building!',
        verdictOption: 'Mini Weekend Test · Try Small First',
        verdictWatch: 'Treasure Chest · Save for Later',
        verdictVeto: 'Red Flag · Rethink & Pivot',
      },
    },
  },
};
