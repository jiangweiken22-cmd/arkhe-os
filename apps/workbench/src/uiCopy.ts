import type { EditionMode, LocaleCode, OrchestrationPattern, ScoringRegimeId, SeatRole } from '@arkhe/shared-contracts';

export interface WorkbenchUiCopy {
  currencySymbol: string;
  editionExecBtn: string;
  editionSparkBtn: string;
  blindMaskBanner: string;
  cleanRoomBanner: string;
  unlockedBadge: string;
  lockedBadge: string;
  defaults: {
    ideaTitle: string;
    q1Motivation: string;
    q2TaxTech: string;
    dedicatedOwner: string;
    rawJargonSample: string;
    funnelLabels: [string, string, string];
  };
  grill: {
    ideaLabel: string;
    q1Label: string;
    q2Label: string;
    maxLossLabel: string;
    ownerLabel: string;
  };
  fork: {
    title: string;
    heavyName: string;
    heavyTag: string;
    lightName: string;
    lightTag: string;
    hybridName: string;
    hybridTag: string;
  };
  quota: {
    title: string;
    maxBadge: string;
    primaryPrefix: string;
    fallbackPrefix: string;
    effortLabel: string;
    reset: string;
  };
  telemetry: {
    patterns: Record<OrchestrationPattern, string>;
    kpiChainLabel: string;
    kpiChainValues: Record<OrchestrationPattern, string>;
    kpiEchoLabel: string;
    kpiEchoValue: string;
    kpiSocialLabel: string;
    kpiSocialValue: string;
    dissentTitle: string;
    dissentLeadEngName: string;
    dissentLeadEngQuote: string;
    dissentConsumerName: string;
    dissentConsumerQuote: string;
    deSlopLabel: string;
    deSlopBadge: (count: number) => string;
  };
  hatsAndStrike: {
    disciplineSuffix: string;
    btnElevate: string;
    btnCrushPeers: string;
    btnGiantStress: string;
    elevateTitle: string;
    elevateBody: string;
    crushTitle: string;
    crushBody: string;
    giantTitle: string;
    giantBody: string;
  };
  hardGates: {
    vetoActiveBadge: string;
    allGreenBadge: string;
    chkMissingInvoices: string;
    chkTwoWeekFantasy: string;
    chkMinorPrivacy: string;
    chkCrossBorder: string;
    vetoTag: string;
    passTag: string;
    flipPrefix: string;
  };
  quant: {
    regimes: Record<ScoringRegimeId, string>;
    compositeLabel: string;
    sharpeLabel: string;
    kellyLabel: string;
    factorLabels: [string, string, string, string, string];
    benchmarkPrefix: string;
    sliderPmf: string;
    sliderOdds: string;
    sliderSafety: string;
    sliderDrawdown: string;
    pointsSuffix: string;
  };
  cashSvg: {
    redlineLabel: string;
    axisStartLabel: string;
    breachedBadge: string;
    breakevenBadge: (month: number) => string;
    rampingBadge: string;
    taxAndLagSummary: (taxPct: number, lagDays: number) => string;
  };
  collab: {
    cursors: [string, string, string, string];
    whiteboardBanner: string;
    cpaNote: (taxPct: number, lagDays: number) => string;
    nodePrefix: string;
    convLabel: string;
    priceLabel: string;
    livekitTitle: string;
    livekitBadge: string;
    humanSeatTitle: string;
    humanSeatDesc: string;
    aiSeatTitle: string;
    aiSeatDescExec: string;
    aiSeatDescSpark: string;
    notesTitle: string;
    notesBadge: string;
    note1Lead: string;
    note1Body: string;
    note2Lead: string;
    note2Body: string;
  };
  roadshow: {
    finalDirectivePrefix: string;
    kpiAuditTitle: string;
    kpiAuditBody: string;
    thTrack: string;
    thActionAndDod: string;
    thKillGate: string;
    trackOrca: string;
    trackHuman: string;
    dodPrefix: string;
    filmTitle: string;
    filmBadge: string;
    filmCards: Array<{ title: string; desc: string }>;
    sparringTitle: string;
    sparringRewindBtn: (turn: number) => string;
    sparringInvestorLead: string;
    sparringInvestorQuote: string;
    sparringHud: (defensePct: number) => string;
    rsiMergedBadge: string;
    rsiBlockedBadge: string;
    rsiRatePrompt: string;
  };
  cua: {
    closeAria: string;
    focusWindowPrefix: string;
  };
  live: Record<EditionMode, {
    title: string; serverUrl: string; token: string; tokenHint: string; health: string;
    create: string; answer: string; submit: string; clarity: string; run: string; resume: string; resync: string;
    stream: string; speaking: string; allDown: string; verdictTitle: string; score: string;
    stopLoss: string; owner: string; review: string; dissents: string; predictions: string;
    seatNames: Record<SeatRole, string>;
    verdictNames: Record<'go' | 'pilot' | 'watch' | 'graveyard' | 'blocked', string>;
  }>;
}

export const UI_COPY: Record<LocaleCode, WorkbenchUiCopy> = {
  'zh-CN': {
    currencySymbol: '¥',
    editionExecBtn: 'Executive 成人版',
    editionSparkBtn: 'Spark 少年版 (9–12)',
    blindMaskBanner: '盲审反讨好去老板标签 ID',
    cleanRoomBanner: '开源净室协议',
    unlockedBadge: '已放行',
    lockedBadge: '拦截中',
    defaults: {
      ideaTitle: '老板非常看好的 AI 软硬件创客实训营与订阅平台',
      q1Motivation: '现有咨询业务靠人力交付难扩规模，3 家合作校与 40 位家长已明确询问暑期付费名额',
      q2TaxTech: '硬件走成熟开源件直采拿 13% 专票，软件复用本地订阅模型把单客边际算力压在客单价 8% 内',
      dedicatedOwner: '小李（全职脱产一号位）',
      rawJargonSample: '综上所述，建议以社群私域为抓手赋能商业生态闭环，颗粒度对齐是一把双刃剑。',
      funnelLabels: [
        '短视频/社媒实测触达 → 体验营',
        '体验营 → 核心季度项目包',
        '季度包 → 年度进阶赛事订阅',
      ],
    },
    grill: {
      ideaLabel: '待审商业命题（自动剥离老板倾向匿名送审）',
      q1Label: '第 1 层拷问：不做会死在哪？真客户付定金了吗？',
      q2Label: '第 3 层拷问：进项专票/合规牌照/边际算力摸清了吗？',
      maxLossLabel: '最大认输止损额',
      ownerLabel: '脱产一号位（填“老板兼管”即拦截）',
    },
    fork: {
      title: '思考分支树 (Thought Git Fork) & 基因杂交',
      heavyName: 'main · 全自建重资产团队',
      heavyTag: '回撤 28% 熔断',
      lightName: 'fork/mvp · 预售定金轻资产试水',
      lightTag: '夏普 2.1+',
      hybridName: 'crossover · 赛事引流+工具订阅杂交种',
      hybridTag: '赔率 11.5×',
    },
    quota: {
      title: 'Orca 异构 CLI 订阅额度按角绑模',
      maxBadge: 'Max 思考档',
      primaryPrefix: '主',
      fallbackPrefix: '备',
      effortLabel: '档位',
      reset: '恢复默认',
    },
    telemetry: {
      patterns: {
        directed_chain: '科层指挥链',
        dual_arena_swarm: '双场域自由涌现',
        red_blue_premortem: '红蓝事前验尸',
      },
      kpiChainLabel: '推演链路与轮次',
      kpiChainValues: {
        directed_chain: 'CEO→HRD/采购→CPA→定案',
        dual_arena_swarm: '4轮圆桌 + 11条走廊私聊',
        red_blue_premortem: '18个月后暴死倒推验尸',
      },
      kpiEchoLabel: '反讨好回音室拦截',
      kpiEchoValue: '拦截 2 次 (<60% 门禁)',
      kpiSocialLabel: '社媒与核价联网取证',
      kpiSocialValue: '31 条原帖与实测报价',
      dissentTitle: '少数派保留反对意见（禁止总管报喜不报忧）：',
      dissentLeadEngName: '毒舌一线主程 (走廊私聊)',
      dissentLeadEngQuote: '“如果既要做硬件套件又要自己写多人白板，现有 2 个工程师必崩，首期必须直接复用开源组件，只做核心业务卡片。”',
      dissentConsumerName: '挑剔消费者黑粉代表 #047 (社媒抓取克隆)',
      dissentConsumerQuote: '“市面上打着 AI 旗号卖高价的夏令营太多了，除非孩子两天真能做出自己能玩的作品带走，否则我绝不掏钱。”',
      deSlopLabel: '电车站 (tramstop-skill) 强制“说人话”黑话清洗网关实时实测：',
      deSlopBadge: (count) => `已清洗 ${count} 处黑话`,
    },
    hatsAndStrike: {
      disciplineSuffix: '当前纪律：',
      btnElevate: '四棱镜升维破局',
      btnCrushPeers: '我方高维 → 降维清场传统同行',
      btnGiantStress: '假想巨头进场 → 降维暴击我方方案',
      elevateTitle: '交易结构升维提案：',
      elevateBody: '别自己先掏 30 万囤硬件租场地！先拿概念解说短片与合作校签“最低 25 人成班预收款协议”，用客户预付款覆盖 100% 启动 BOM，把重资产风险直接折叠为零。',
      crushTitle: '对外降维清场剧本：',
      crushBody: '传统教培机构靠全职讲师备课，人力成本占 55%；我们用多智能体工作台把课程研发与作品脚手架成本压降 80%，直接把传统机构高价导学课做成 99 元引流标配，击穿对手获客底线。',
      giantTitle: '高维巨擘暴击预警：',
      giantBody: '假设大厂明天免费开放同类少儿 AI 创作网页工具，纯线上工具订阅壁垒会在 60 天内归零！唯一抗暴击护城河必须建立在“线下高密度真实同伴路演场 + 真人导师反代劳作品集认证 + 本地校企赛事生态位”。',
    },
    hardGates: {
      vetoActiveBadge: '已触发专业一票否决！',
      allGreenBadge: '五专席绿灯',
      chkMissingInvoices: '模拟缺少渠道进项专票',
      chkTwoWeekFantasy: '模拟“两周全量上线”排期幻觉',
      chkMinorPrivacy: '模拟未成年人隐私未脱敏',
      chkCrossBorder: '开启跨境贸易/出海合规审查',
      vetoTag: '一票否决 VETO',
      passTag: 'PASS',
      flipPrefix: '翻转条件 (FLIP)',
    },
    quant: {
      regimes: {
        cashcow: '现金牛稳健',
        powerlaw: '高赔率幂律',
        blitz: '闪电战窗口',
        efficiency: '内部提效',
      },
      compositeLabel: '综合量化分',
      sharpeLabel: '商业夏普比率',
      kellyLabel: '1/4 凯利仓位',
      factorLabels: ['社媒真需求', '非对称赔率', '税后安全垫', '降维抗揍度', '组织顺滑度'],
      benchmarkPrefix: '基准',
      sliderPmf: '社媒真需求烈度 (实测抓取)',
      sliderOdds: '非对称盈亏赔率倍数',
      sliderSafety: '税后现金回本安全垫 (<35 熔断)',
      sliderDrawdown: '悲观最大资金回撤 (>25% 一票否决)',
      pointsSuffix: '分',
    },
    cashSvg: {
      redlineLabel: '20% 现金安全熔断红线',
      axisStartLabel: 'M1 (乐观/基准/悲观税后净现金流)',
      breachedBadge: '击穿现金红线！',
      breakevenBadge: (m) => `M${m} 回正`,
      rampingBadge: '12个月内爬坡',
      taxAndLagSummary: (tax, lag) => `综合税率 ${tax}% · 账期 ${lag} 天`,
    },
    collab: {
      cursors: [
        '● Ken (创始人 · 在线编辑)',
        '● Jennifer (联合决策人 · 在线)',
        '◆ CEO · Opus 5.5 光标跟随',
        '◆ CPA 财税官 · 实时审账中',
      ],
      whiteboardBanner: 'Excalidraw + Yjs “画图即算账”活算子交互白板（修改任一白板节点转化率/单价，右侧税后现金流同步重算！）',
      cpaNote: (tax, lag) => `CPA 智能体便签：已自动扣除 ${tax}% 税负与 ${lag} 天回款账期延迟`,
      nodePrefix: '节点',
      convLabel: '环节转化率 (%)',
      priceLabel: '客单价 (¥)',
      livekitTitle: 'LiveKit 人机混合实时音视频会议室 & 真人匿名底牌共振',
      livekitBadge: 'WebRTC 低延迟连线中',
      humanSeatTitle: '人类团队席位 (Ken & 合伙人)',
      humanSeatDesc: '共享屏幕白板中 · 已开启“匿名底牌盲投”（3 位真人合伙人心理止损线共识区间：10–15 万）',
      aiSeatTitle: 'AI 语音参会席 (大内总管 + CPA + 少年导师)',
      aiSeatDescExec: '支持随时语音点名插话算账 · 替真人团队唱黑脸挑破预算泡沫',
      aiSeatDescSpark: '支持随时语音点名提问 · 已开启跨版本爸妈虚拟投委会路演连线桥！',
      notesTitle: '双链纯净思考笔记 (BlockSuite / TipTap 协同同步)',
      notesBadge: '零 AI 腔',
      note1Lead: '[[2026-12 战略纪要]] 核心反转阈值：',
      note1Body: '只要首期体验营到正价包的转化率守住 18% 且走合作校预收款模式，账面最低现金点不会跌破安全垫。',
      note2Lead: '[[7×24 条件挂单哨兵]]：',
      note2Body: '已挂单监控“上游多模态 API 推理单价再降 40%”与“同城竞品夏令营差评率异动”，触发即自动重算选股得分并弹窗唤醒。',
    },
    roadshow: {
      finalDirectivePrefix: '终局指令：',
      kpiAuditTitle: '30 秒“组织传话筒失真”四级 KPI 变形预演已通过：',
      kpiAuditBody: '拦截原方案“按拉新进群人数发奖金”（一线会塞羊毛党假粉）→ 已修正为“按完课且产出真实原创作品的净推荐人数结算激励”。',
      thTrack: '执行轨道',
      thActionAndDod: '具体推进动作与交付标准 (DoD)',
      thKillGate: '硬停损撤退红线 (Kill-Gate)',
      trackOrca: 'Orca Agent 自动代工',
      trackHuman: '真人一号位执行',
      dodPrefix: '验收',
      filmTitle: '花叔 (huashu-art-motion) 9 语法概念解说短片工坊',
      filmBadge: '反 PPT 动态门禁已通过',
      filmCards: [
        { title: '00:00–00:18 · Vox 剪报语法', desc: '高亮红线标出社媒家长对传统代写培训班的真实吐槽证据' },
        { title: '00:18–00:42 · Whiteboard 手绘语法', desc: '笔尖实时画出“苏格拉底防代劳引导 + 真作品验证”飞轮' },
        { title: '00:42–01:05 · Finance Charts 语法', desc: '先出坐标轴再生长三态税后现金流曲线，聚光打亮回本拐点' },
        { title: '01:05–01:20 · Kinetic 大字重锤', desc: '打出 48 小时最小证伪行动令与核心里程碑' },
      ],
      sparringTitle: '1v1 高压谈判实战陪练舱（支持存档回档重谈）',
      sparringRewindBtn: (turn) => `⏪ 回档至 3 句话前换话术重测 (Turn ${turn}/3)`,
      sparringInvestorLead: '挑剔合作方 / 投资人席：',
      sparringInvestorQuote: '“你们这套系统和市面上普通大模型套壳到底有什么本质壁垒？”',
      sparringHud: (pct) => `[潜台词弹幕 HUD · 心理防御值 ${pct}%]：别讲技术名词！直接拿“客户预付定金转化率 + 税后单客净现金流”砸他！`,
      rsiMergedBadge: 'Git 沙盒回归通过',
      rsiBlockedBadge: '拦截退化补丁',
      rsiRatePrompt: '给本次推演精准度打分（直接驱动后台 RSI Meta-Agent 进化题库与权重）：',
    },
    cua: {
      closeAria: '关闭屏幕感知面板',
      focusWindowPrefix: '实时视觉焦点窗口：',
    },
    live: {
      executive: {
        title: '本地推演服务 · 实时连线',
        serverUrl: '服务端地址',
        token: '访问令牌',
        tokenHint: '令牌在 apps/server/.arkhe/token，只存在当前浏览器标签页，关掉即失效。',
        health: '通道健康',
        create: '创建会话',
        answer: '你的回答',
        submit: '提交回答',
        clarity: '清晰度',
        run: '开始推演',
        resume: '恢复推演',
        resync: '同步止损线与责任人',
        stream: '推演事件流',
        speaking: '当前发言',
        allDown: '全部通道不可用',
        verdictTitle: '裁决令',
        score: '量化分',
        stopLoss: '止损线',
        owner: '责任人',
        review: '复盘日期',
        dissents: '异议',
        predictions: '预测',
        seatNames: {
          steward: '大内总管',
          ceo: 'CEO 战略官',
          hrd: '人力与采购',
          cost_analyst: '成本分析师',
          cpa: 'CPA 财税官',
          legal_ip: '法务与知识产权',
          industry_compliance: '行业合规',
          intl_trade_legal: '跨境贸易法务',
          cto: 'CTO 研发负责人',
        },
        verdictNames: { go: '放行', pilot: '小步试点', watch: '观察', graveyard: '归档', blocked: '拦截' },
      },
      spark: {
        title: '和真的 AI 团队一起商量',
        serverUrl: '服务器地址',
        token: '通行密码',
        tokenHint: '密码写在 apps/server/.arkhe/token 里，只在这个网页里有效。',
        health: 'AI 伙伴状态',
        create: '开始提问',
        answer: '你的答案',
        submit: '交答案',
        clarity: '想清楚了多少',
        run: '让大家开始讨论',
        resume: '接着讨论',
        resync: '更新止损和负责人',
        stream: '讨论记录',
        speaking: '正在说话',
        allDown: '所有 AI 伙伴都联系不上了',
        verdictTitle: '大家的决定',
        score: '打分',
        stopLoss: '最多亏多少就停',
        owner: '谁来负责',
        review: '回头检查的日子',
        dissents: '不同意见',
        predictions: '猜一猜',
        seatNames: {
          steward: '小管家',
          ceo: '大老板',
          hrd: '管人和买东西的',
          cost_analyst: '算成本的',
          cpa: '管钱和税的',
          legal_ip: '管法律和版权的',
          industry_compliance: '管规矩的',
          intl_trade_legal: '管出国卖货的',
          cto: '管技术的',
        },
        verdictNames: { go: '可以干', pilot: '先小试一下', watch: '再看看', graveyard: '先放下', blocked: '不能做' },
      },
    },
  },
  'zh-TW': {
    currencySymbol: 'NT$',
    editionExecBtn: 'Executive 成人版',
    editionSparkBtn: 'Spark 少年版 (9–12)',
    blindMaskBanner: '盲審反討好去老闆標籤 ID',
    cleanRoomBanner: '開源淨室授權',
    unlockedBadge: '已放行',
    lockedBadge: '攔截中',
    defaults: {
      ideaTitle: '老闆非常看好的 AI 軟硬體創客實訓營與訂閱平台',
      q1Motivation: '現有顧問業務靠人力交付難以放大規模，3 家合作學校與 40 位家長已明確詢問暑期付費名額',
      q2TaxTech: '硬體走成熟開源件直採取得合規進項憑證，軟體複用本機訂閱模型將單客邊際算力壓在客單價 8% 內',
      dedicatedOwner: '小李（全職專責一號位）',
      rawJargonSample: '綜上所述，建議以社群私域為抓手賦能商業生態閉環，顆粒度對齊是一把雙刃劍。',
      funnelLabels: [
        '短影音/社群實測觸及 → 體驗營',
        '體驗營 → 核心季度專案包',
        '季度包 → 年度進階賽事訂閱',
      ],
    },
    grill: {
      ideaLabel: '待審商業命題（自動剝離老闆傾向匿名送審）',
      q1Label: '第 1 層拷問：不做會死在哪？真客戶付訂金了嗎？',
      q2Label: '第 3 層拷問：稅務進項憑證/法遵牌照/邊際算力摸清了嗎？',
      maxLossLabel: '最大認輸停損額',
      ownerLabel: '專責一號位（填「老闆兼管」即攔截）',
    },
    fork: {
      title: '思考分支樹 (Thought Git Fork) & 基因雜交',
      heavyName: 'main · 全自建重資產團隊',
      heavyTag: '回撤 28% 熔斷',
      lightName: 'fork/mvp · 預售訂金輕資產試水溫',
      lightTag: '夏普 2.1+',
      hybridName: 'crossover · 賽事引流+工具訂閱雜交種',
      hybridTag: '賠率 11.5×',
    },
    quota: {
      title: 'Orca 異構 CLI 訂閱額度按角綁模',
      maxBadge: 'Max 思考檔',
      primaryPrefix: '主',
      fallbackPrefix: '備',
      effortLabel: '檔位',
      reset: '恢復預設',
    },
    telemetry: {
      patterns: {
        directed_chain: '科層指揮鏈',
        dual_arena_swarm: '雙場域自由湧現',
        red_blue_premortem: '紅藍事前驗屍',
      },
      kpiChainLabel: '推演鏈路與輪次',
      kpiChainValues: {
        directed_chain: 'CEO→HRD/採購→會計師→定案',
        dual_arena_swarm: '4輪圓桌 + 11則走廊私聊',
        red_blue_premortem: '18個月後暴死倒推驗屍',
      },
      kpiEchoLabel: '反討好回音室攔截',
      kpiEchoValue: '攔截 2 次 (<60% 門禁)',
      kpiSocialLabel: '社群與核價聯網取證',
      kpiSocialValue: '31 則原帖與實測報價',
      dissentTitle: '少數派保留反對意見（禁止總管報喜不報憂）：',
      dissentLeadEngName: '毒舌一線主程 (走廊私聊)',
      dissentLeadEngQuote: '「如果既要做硬體套件又要自己寫多人白板，現有 2 位工程師必崩，首期必須直接複用開源元件，只做核心業務卡片。」',
      dissentConsumerName: '挑剔消費者代表 #047 (社群擷取分身)',
      dissentConsumerQuote: '「市面上打著 AI 旗號賣高價的營隊太多了，除非孩子兩天真能做出自己能玩的作品帶走，否則我絕不買單。」',
      deSlopLabel: '電車站 (tramstop-skill) 強制「講白話」黑話清洗閘門即時實測：',
      deSlopBadge: (count) => `已清洗 ${count} 處黑話`,
    },
    hatsAndStrike: {
      disciplineSuffix: '目前紀律：',
      btnElevate: '四稜鏡升維破局',
      btnCrushPeers: '我方高維 → 降維清場傳統同業',
      btnGiantStress: '假想巨頭進場 → 降維暴擊我方方案',
      elevateTitle: '交易結構升維提案：',
      elevateBody: '別自己先掏預算囤硬體租場地！先拿概念解說短片與合作校簽「最低 25 人成班預收款協議」，用客戶預付款覆蓋 100% 啟動 BOM，把重資產風險直接折疊為零。',
      crushTitle: '對外降維清場劇本：',
      crushBody: '傳統教培機構靠全職講師備課，人事成本佔 55%；我們用多智能體工作台把課程研發與作品鷹架成本壓降 80%，直接把傳統機構高價導學課做成低門檻引流標配，擊穿對手獲客底線。',
      giantTitle: '高維巨擘暴擊預警：',
      giantBody: '假設科技大廠明天免費開放同類兒少 AI 創作網頁工具，純線上工具訂閱壁壘會在 60 天內歸零！唯一抗暴擊護城河必須建立在「實體高密度同儕路演場 + 真人導師反代寫作品集認證 + 在地校企賽事生態位」。',
    },
    hardGates: {
      vetoActiveBadge: '已觸發專業一票否決！',
      allGreenBadge: '五專席綠燈',
      chkMissingInvoices: '模擬缺少渠道進項稅務憑證',
      chkTwoWeekFantasy: '模擬「兩週全量上線」排程幻覺',
      chkMinorPrivacy: '模擬兒少個資未去識別化',
      chkCrossBorder: '開啟跨境貿易/出海法遵審查',
      vetoTag: '一票否決 VETO',
      passTag: 'PASS',
      flipPrefix: '翻轉條件 (FLIP)',
    },
    quant: {
      regimes: {
        cashcow: '現金牛穩健',
        powerlaw: '高賠率冪律',
        blitz: '閃電戰窗口',
        efficiency: '內部提效',
      },
      compositeLabel: '綜合量化分',
      sharpeLabel: '商業夏普比率',
      kellyLabel: '1/4 凱利部位',
      factorLabels: ['社群真需求', '非對稱賠率', '稅後安全墊', '降維抗揍度', '組織順滑度'],
      benchmarkPrefix: '基準',
      sliderPmf: '社群真需求烈度 (實測擷取)',
      sliderOdds: '非對稱盈虧賠率倍數',
      sliderSafety: '稅後現金回本安全墊 (<35 熔斷)',
      sliderDrawdown: '悲觀最大資金回撤 (>25% 一票否決)',
      pointsSuffix: '分',
    },
    cashSvg: {
      redlineLabel: '20% 現金安全熔斷紅線',
      axisStartLabel: 'M1 (樂觀/基準/悲觀稅後淨現金流)',
      breachedBadge: '擊穿現金紅線！',
      breakevenBadge: (m) => `M${m} 回正`,
      rampingBadge: '12個月內爬坡',
      taxAndLagSummary: (tax, lag) => `綜合稅率 ${tax}% · 帳期 ${lag} 天`,
    },
    collab: {
      cursors: [
        '● Ken (創辦人 · 線上編輯)',
        '● Jennifer (聯合決策人 · 線上)',
        '◆ CEO · Opus 5.5 游標跟隨',
        '◆ 會計稅務官 · 即時審帳中',
      ],
      whiteboardBanner: 'Excalidraw + Yjs「畫圖即算帳」活算子互動白板（修改任一白板節點轉換率/單價，右側稅後現金流同步重算！）',
      cpaNote: (tax, lag) => `會計師智能體便籤：已自動扣除 ${tax}% 稅負與 ${lag} 天收款帳期延遲`,
      nodePrefix: '節點',
      convLabel: '環節轉換率 (%)',
      priceLabel: '客單價 (NT$)',
      livekitTitle: 'LiveKit 人機混合即時音視訊會議室 & 真人匿名底牌共振',
      livekitBadge: 'WebRTC 低延遲連線中',
      humanSeatTitle: '人類團隊席位 (Ken & 合夥人)',
      humanSeatDesc: '共享螢幕白板中 · 已開啟「匿名底牌盲投」（3 位真人合夥人心理停損線共識區間：10–15 萬）',
      aiSeatTitle: 'AI 語音與會席 (大內總管 + 會計師 + 少年導師)',
      aiSeatDescExec: '支援隨時語音點名插話算帳 · 替真人團隊扮黑臉挑破預算泡沫',
      aiSeatDescSpark: '支援隨時語音點名提問 · 已開啟跨版本爸媽虛擬投委會路演連線橋！',
      notesTitle: '雙鏈純淨思考筆記 (BlockSuite / TipTap 協同同步)',
      notesBadge: '零 AI 腔',
      note1Lead: '[[2026-12 戰略紀要]] 核心反轉閾值：',
      note1Body: '只要首期體驗營到正價包的轉換率守住 18% 且走合作校預收款模式，帳面最低現金點不會跌破安全墊。',
      note2Lead: '[[7×24 條件掛單哨兵]]：',
      note2Body: '已掛單監控「上游多模態 API 推理單價再降 40%」與「同城競品營隊差評率異動」，觸發即自動重算選股得分並彈窗喚醒。',
    },
    roadshow: {
      finalDirectivePrefix: '終局指令：',
      kpiAuditTitle: '30 秒「組織傳話筒失真」四級 KPI 變形預演已通過：',
      kpiAuditBody: '攔截原方案「按拉新進群人數發獎金」（一線會塞假粉灌水）→ 已修正為「按完課且產出真實原創作品的淨推薦人數結算激勵」。',
      thTrack: '執行軌道',
      thActionAndDod: '具體推進動作與交付標準 (DoD)',
      thKillGate: '硬停損撤退紅線 (Kill-Gate)',
      trackOrca: 'Orca Agent 自動代工',
      trackHuman: '真人一號位執行',
      dodPrefix: '驗收',
      filmTitle: '花叔 (huashu-art-motion) 9 語法概念解說短片工坊',
      filmBadge: '反 PPT 動態門禁已通過',
      filmCards: [
        { title: '00:00–00:18 · Vox 剪報語法', desc: '高亮紅線標出社群家長對傳統代寫補習班的真實吐槽證據' },
        { title: '00:18–00:42 · Whiteboard 手繪語法', desc: '筆尖即時畫出「蘇格拉底防代寫引導 + 真作品驗證」飛輪' },
        { title: '00:42–01:05 · Finance Charts 語法', desc: '先出座標軸再生長三態稅後現金流曲線，聚光打亮回本拐點' },
        { title: '01:05–01:20 · Kinetic 大字重錘', desc: '打出 48 小時最小證偽行動令與核心里程碑' },
      ],
      sparringTitle: '1v1 高壓談判實戰陪練艙（支援存檔回檔重談）',
      sparringRewindBtn: (turn) => `⏪ 回檔至 3 句話前換話術重測 (Turn ${turn}/3)`,
      sparringInvestorLead: '挑剔合作方 / 投資人席：',
      sparringInvestorQuote: '「你們這套系統跟市面上普通大模型套殼到底有什麼本質壁壘？」',
      sparringHud: (pct) => `[潛台詞彈幕 HUD · 心理防禦值 ${pct}%]：別講技術名詞！直接拿「客戶預付訂金轉換率 + 稅後單客淨現金流」砸他！`,
      rsiMergedBadge: 'Git 沙盒回歸通過',
      rsiBlockedBadge: '攔截退化補丁',
      rsiRatePrompt: '給本次推演精準度評分（直接驅動背景 RSI Meta-Agent 進化題庫與權重）：',
    },
    cua: {
      closeAria: '關閉螢幕感知面板',
      focusWindowPrefix: '即時視覺焦點視窗：',
    },
    live: {
      executive: {
        title: '本機推演服務 · 即時連線',
        serverUrl: '服務端位址',
        token: '存取權杖',
        tokenHint: '權杖在 apps/server/.arkhe/token，只存在目前瀏覽器分頁，關掉即失效。',
        health: '通道健康',
        create: '建立工作階段',
        answer: '你的回答',
        submit: '送出回答',
        clarity: '清晰度',
        run: '開始推演',
        resume: '恢復推演',
        resync: '同步停損線與負責人',
        stream: '推演事件串流',
        speaking: '目前發言',
        allDown: '所有通道都無法使用',
        verdictTitle: '裁決令',
        score: '量化分數',
        stopLoss: '停損線',
        owner: '負責人',
        review: '複盤日期',
        dissents: '異議',
        predictions: '預測',
        seatNames: {
          steward: '大內總管',
          ceo: 'CEO 策略長',
          hrd: '人資與採購',
          cost_analyst: '成本分析師',
          cpa: 'CPA 財稅官',
          legal_ip: '法務與智慧財產',
          industry_compliance: '產業合規',
          intl_trade_legal: '跨境貿易法務',
          cto: 'CTO 研發主管',
        },
        verdictNames: { go: '放行', pilot: '小規模試辦', watch: '觀察', graveyard: '歸檔', blocked: '攔截' },
      },
      spark: {
        title: '和真的 AI 團隊一起商量',
        serverUrl: '伺服器位址',
        token: '通行密碼',
        tokenHint: '密碼寫在 apps/server/.arkhe/token 裡，只在這個網頁有效。',
        health: 'AI 夥伴狀態',
        create: '開始提問',
        answer: '你的答案',
        submit: '交答案',
        clarity: '想清楚了多少',
        run: '讓大家開始討論',
        resume: '接著討論',
        resync: '更新停損和負責人',
        stream: '討論紀錄',
        speaking: '正在說話',
        allDown: '所有 AI 夥伴都聯絡不上了',
        verdictTitle: '大家的決定',
        score: '分數',
        stopLoss: '最多虧多少就停',
        owner: '誰來負責',
        review: '回頭檢查的日子',
        dissents: '不同意見',
        predictions: '猜一猜',
        seatNames: {
          steward: '小管家',
          ceo: '大老闆',
          hrd: '管人和買東西的',
          cost_analyst: '算成本的',
          cpa: '管錢和稅的',
          legal_ip: '管法律和版權的',
          industry_compliance: '管規矩的',
          intl_trade_legal: '管出國賣貨的',
          cto: '管技術的',
        },
        verdictNames: { go: '可以做', pilot: '先小試一下', watch: '再看看', graveyard: '先放下', blocked: '不能做' },
      },
    },
  },
  'en-US': {
    currencySymbol: '$',
    editionExecBtn: 'Executive (Adult)',
    editionSparkBtn: 'Spark Youth (9–12)',
    blindMaskBanner: 'Anti-Sycophancy Blind Proposal ID',
    cleanRoomBanner: 'Clean-Room License',
    unlockedBadge: 'UNLOCKED',
    lockedBadge: 'GATED',
    defaults: {
      ideaTitle: 'The CEO strongly favors an AI Hardware-Software Maker Bootcamp & Subscription Platform',
      q1Motivation: 'Manual consulting cannot scale; 3 partner schools and 40 parents explicitly requested paid summer seats',
      q2TaxTech: 'Direct open-hardware BOM sourcing with compliant VAT input credits; local CLI quota keeps AI cost < 8% of ARPU',
      dedicatedOwner: 'Alex Li (Full-Time Dedicated Lead)',
      rawJargonSample: 'We leverage a holistic paradigm shift to move the needle, though alignment is a double-edged sword.',
      funnelLabels: [
        'Short-Video / Social Reach → Trial Bootcamp',
        'Trial Bootcamp → Core Quarterly Kit',
        'Quarterly Kit → Annual Competition Pass',
      ],
    },
    grill: {
      ideaLabel: 'Candidate Venture Thesis (Auto-stripped of founder bias before audit)',
      q1Label: 'Layer 1 Probe: What breaks if we skip this? Have real buyers paid deposits?',
      q2Label: 'Layer 3 Probe: Are tax input credits, regulatory licenses & marginal AI costs verified?',
      maxLossLabel: 'Hard Max Stop-Loss Cap',
      ownerLabel: 'Dedicated Lead ("founder part-time" is blocked)',
    },
    fork: {
      title: 'Thought Git Fork & Idea Crossover Tree',
      heavyName: 'main · Full In-House Heavy-Asset Build',
      heavyTag: '28% Drawdown Veto',
      lightName: 'fork/mvp · Pre-Sale Deposit Asset-Light MVP',
      lightTag: 'Sharpe 2.1+',
      hybridName: 'crossover · Tournament Funnel + Tool Subscription',
      hybridTag: 'Odds 11.5×',
    },
    quota: {
      title: 'Orca Heterogeneous CLI Quota Role Router',
      maxBadge: 'Max Effort',
      primaryPrefix: 'Primary',
      fallbackPrefix: 'Fallback',
      effortLabel: 'Effort',
      reset: 'Reset to defaults',
    },
    telemetry: {
      patterns: {
        directed_chain: 'Executive Command Chain',
        dual_arena_swarm: 'Dual-Arena Emergence',
        red_blue_premortem: 'Red/Blue Pre-Mortem',
      },
      kpiChainLabel: 'Deliberation Topology & Rounds',
      kpiChainValues: {
        directed_chain: 'CEO → HRD/Procurement → CPA → Verdict',
        dual_arena_swarm: '4 Formal Rounds + 11 Hallway Backchannels',
        red_blue_premortem: '18-Month Failure Reverse Autopsy',
      },
      kpiEchoLabel: 'Echo-Chamber Rejections',
      kpiEchoValue: 'Blocked 2 Rubber-Stamps (<60% Gate)',
      kpiSocialLabel: 'Live Social & Quote Grounding',
      kpiSocialValue: '31 Verbatim Posts & Vendor Quotes',
      dissentTitle: 'Preserved Minority Dissent (Chief-of-Staff forbidden from sugarcoating):',
      dissentLeadEngName: 'Cynical Lead Engineer (Hallway Backchannel)',
      dissentLeadEngQuote: '"Building custom hardware kits AND a custom whiteboard from scratch will break our 2-engineer team—reuse MIT/Apache components and ship only core decision cards first."',
      dissentConsumerName: 'Skeptical Parent Persona #047 (Social Swarm Clone)',
      dissentConsumerQuote: '"Overpriced AI summer camps are everywhere. Unless my kid walks away in 48 hours with an original working project they built themselves, I will not pay."',
      deSlopLabel: 'Tramstop Plain-Spoken De-Slop Linter (Live Jargon Stripper):',
      deSlopBadge: (count) => `Stripped ${count} jargon phrase${count === 1 ? '' : 's'}`,
    },
    hatsAndStrike: {
      disciplineSuffix: 'Active Rule:',
      btnElevate: '4-Prism Dimensional Elevation',
      btnCrushPeers: 'Our High-Dim → Disrupt Legacy Peers',
      btnGiantStress: 'Big-Tech Entry → Stress-Test Our Moat',
      elevateTitle: 'Deal-Structure Dimensional Elevation:',
      elevateBody: 'Do not spend $45K upfront warehousing hardware and renting venues! Use the 80s explainer film to sign a 25-seat minimum pre-paid school cohort agreement so customer deposits cover 100% of initial BOM.',
      crushTitle: 'Asymmetric Peer Disruption Playbook:',
      crushBody: 'Legacy academies spend 55% of revenue on full-time curriculum prep. Our multi-agent workbench cuts R&D and scaffolding cost by 80%, turning their $300 intro course into a $15 high-conversion wedge.',
      giantTitle: 'Hyperscaler Entry Stress Warning:',
      giantBody: 'If a major tech giant open-sources a free youth AI web studio tomorrow, pure online tool wrappers go to zero in 60 days! Our durable moat must anchor on live peer demo arenas, anti-ghostwriting portfolio verification, and local school league partnerships.',
    },
    hardGates: {
      vetoActiveBadge: 'HARD SPECIALIST VETO ACTIVE!',
      allGreenBadge: 'All 5 Hard-Gates Clear',
      chkMissingInvoices: 'Simulate Missing Tax Input Invoices',
      chkTwoWeekFantasy: 'Simulate "2-Week Full Launch" Fantasy',
      chkMinorPrivacy: 'Simulate Unconsented Minor PII Gap',
      chkCrossBorder: 'Enable Cross-Border / Export Audit',
      vetoTag: 'HARD VETO',
      passTag: 'PASS',
      flipPrefix: 'Flip Threshold',
    },
    quant: {
      regimes: {
        cashcow: 'Cash-Cow Yield',
        powerlaw: 'Power-Law Asymmetric',
        blitz: 'Blitz Window',
        efficiency: 'Internal ROI',
      },
      compositeLabel: 'Composite Score',
      sharpeLabel: 'Strategic Sharpe',
      kellyLabel: '1/4-Kelly Sizing',
      factorLabels: ['Verified Pain', 'Asymmetric Odds', 'Post-Tax Safety', 'Moat Resilience', 'Org Bandwidth'],
      benchmarkPrefix: 'Bench',
      sliderPmf: 'Social Pain Intensity (Scraped Grounding)',
      sliderOdds: 'Asymmetric Upside/Downside Odds',
      sliderSafety: 'Post-Tax Payback Safety (<35 Veto)',
      sliderDrawdown: 'Pessimistic Max Cash Drawdown (>25% Veto)',
      pointsSuffix: 'pts',
    },
    cashSvg: {
      redlineLabel: '20% Cash Survival Circuit-Breaker',
      axisStartLabel: 'M1 (Optimistic / Base / Pessimistic Post-Tax Cash)',
      breachedBadge: 'Cash Redline Breached!',
      breakevenBadge: (m) => `M${m} Payback`,
      rampingBadge: '12M Ramp-Up',
      taxAndLagSummary: (tax, lag) => `Effective Tax ${tax}% · Receivable Lag ${lag}d`,
    },
    collab: {
      cursors: [
        '● Ken (Founder · Editing Live)',
        '● Jennifer (Co-Decision Partner · Online)',
        '◆ CEO · Opus 5.5 Cursor Following',
        '◆ CPA Tax Auditor · Live Ledger Check',
      ],
      whiteboardBanner: 'Excalidraw + Yjs "Sketch-to-Ledger" Live Topology Canvas (Edit any funnel node conversion or price below to recompute 12M post-tax cash flow live!)',
      cpaNote: (tax, lag) => `CPA Agent Sticky: Auto-deducted ${tax}% effective tax & ${lag}-day receivable collection lag`,
      nodePrefix: 'Node',
      convLabel: 'Stage Conversion (%)',
      priceLabel: 'Unit Price ($)',
      livekitTitle: 'LiveKit Human-AI Realtime War Room & Blind Threshold Alignment',
      livekitBadge: 'WebRTC Low-Latency Active',
      humanSeatTitle: 'Human Partners (Ken & Co-Founders)',
      humanSeatDesc: 'Screen-sharing whiteboard · Blind Stop-Loss Alignment active (3 partners converged on $15K–$22K max loss cap)',
      aiSeatTitle: 'AI Voice Seats (Chief-of-Staff + CPA + Youth Mentor)',
      aiSeatDescExec: 'On-call voice interruption for live unit-economics math · Plays bad cop against budget bloat',
      aiSeatDescSpark: 'Step-by-step voice coaching · Cross-Edition Parent/Mentor Virtual Board Pitch Bridge active!',
      notesTitle: 'Bi-Directional Clean Strategy Notes (BlockSuite / TipTap CRDT)',
      notesBadge: 'Zero AI Slop',
      note1Lead: '[[2026-12 Strategy Memo]] Core Flip Threshold:',
      note1Body: 'As long as Trial-to-Quarterly conversion holds >= 18% under partner-school upfront deposits, minimum cash never breaches the 20% survival floor.',
      note2Lead: '[[24/7 Limit-Order Sentinel]]:',
      note2Body: 'Armed to watch "upstream multimodal API pricing -40%" and "local competitor camp negative-review spikes"—auto-recomputes quant score and alerts on trigger.',
    },
    roadshow: {
      finalDirectivePrefix: 'Final Directive: ',
      kpiAuditTitle: '30-Second "Org Telephone-Game Distortion" 4-Tier KPI Audit Passed:',
      kpiAuditBody: 'Blocked raw "bonus per group sign-up" (invites fake incentive-hunters) → Replaced with "incentive tied to completed original student portfolio + net parent referrals".',
      thTrack: 'Execution Track',
      thActionAndDod: 'Concrete Action & Definition of Done (DoD)',
      thKillGate: 'Hard Stop-Loss Kill-Gate',
      trackOrca: 'Orca Agent Auto-Build',
      trackHuman: 'Human Lead Execution',
      dodPrefix: 'DoD',
      filmTitle: 'Huashu 9-Grammar Explainer Film Studio',
      filmBadge: 'Anti-Slide Motion Gate Passed',
      filmCards: [
        { title: '00:00–00:18 · Vox Cutout Grammar', desc: 'Red-pen highlights real parent complaints against ghostwritten coding camps' },
        { title: '00:18–00:42 · Whiteboard Sketch Grammar', desc: 'Live ink draws the Socratic Anti-Ghostwriting + Real Portfolio flywheel' },
        { title: '00:42–01:05 · Finance Charts Grammar', desc: 'Axes draw first, then 3-state post-tax cash curves grow to spotlight breakeven' },
        { title: '01:05–01:20 · Kinetic Typography Hammer', desc: 'Stamps the 48-hour falsification work-order and kill-gate thresholds' },
      ],
      sparringTitle: '1v1 High-Pressure Negotiation Sparring Pod (Checkpoint Rewind)',
      sparringRewindBtn: (turn) => `⏪ Rewind 3 Turns & Test New Pitch (Turn ${turn}/3)`,
      sparringInvestorLead: 'Skeptical Partner / Investor Seat:',
      sparringInvestorQuote: '"What real moat separates your system from a generic LLM prompt wrapper?"',
      sparringHud: (pct) => `[Subtext HUD · Skepticism Shield ${pct}%]: Skip buzzwords! Hit back with upfront school deposit conversion % + post-tax net cash per seat!`,
      rsiMergedBadge: 'Git Sandbox Regression Passed',
      rsiBlockedBadge: 'Regressed Patch Blocked',
      rsiRatePrompt: 'Rate decision accuracy (drives Git-sandboxed RSI Meta-Agent prompt & weight evolution):',
    },
    cua: {
      closeAria: 'Close Screen Assistant Drawer',
      focusWindowPrefix: 'Live Visual Focus Window: ',
    },
    live: {
      executive: {
        title: 'Local Deliberation Server · Live Link',
        serverUrl: 'Server URL',
        token: 'Access token',
        tokenHint: 'The token lives in apps/server/.arkhe/token and stays only in this browser tab.',
        health: 'Channel health',
        create: 'Create session',
        answer: 'Your answer',
        submit: 'Submit answer',
        clarity: 'Clarity',
        run: 'Start deliberation',
        resume: 'Resume deliberation',
        resync: 'Sync stop-loss and owner',
        stream: 'Deliberation event stream',
        speaking: 'Speaking now',
        allDown: 'All channels unavailable',
        verdictTitle: 'Verdict order',
        score: 'Quant score',
        stopLoss: 'Stop-loss cap',
        owner: 'Accountable owner',
        review: 'Review dates',
        dissents: 'Dissents',
        predictions: 'Predictions',
        seatNames: {
          steward: 'Chief of Staff',
          ceo: 'CEO Strategist',
          hrd: 'HR & Procurement',
          cost_analyst: 'Cost Analyst',
          cpa: 'CPA Tax Auditor',
          legal_ip: 'Legal & IP',
          industry_compliance: 'Industry Compliance',
          intl_trade_legal: 'Cross-Border Trade Legal',
          cto: 'CTO / Lead Engineer',
        },
        verdictNames: { go: 'Go', pilot: 'Pilot', watch: 'Watch', graveyard: 'Graveyard', blocked: 'Blocked' },
      },
      spark: {
        title: 'Talk it over with the real AI team',
        serverUrl: 'Server address',
        token: 'Passcode',
        tokenHint: 'The passcode is in apps/server/.arkhe/token and only works on this page.',
        health: 'AI buddy status',
        create: 'Start the questions',
        answer: 'Your answer',
        submit: 'Send answer',
        clarity: 'How clear the idea is',
        run: 'Let everyone discuss',
        resume: 'Keep discussing',
        resync: 'Update limit and owner',
        stream: 'Discussion log',
        speaking: 'Talking right now',
        allDown: 'None of the AI buddies can be reached',
        verdictTitle: "Everyone's decision",
        score: 'Score',
        stopLoss: 'Most you can lose before stopping',
        owner: 'Who is in charge',
        review: 'Days to check back',
        dissents: 'Different opinions',
        predictions: 'Guesses',
        seatNames: {
          steward: 'Helper',
          ceo: 'Big Boss',
          hrd: 'People & Shopping',
          cost_analyst: 'Cost Counter',
          cpa: 'Money & Tax',
          legal_ip: 'Rules & Copyright',
          industry_compliance: 'Rule Keeper',
          intl_trade_legal: 'Selling Abroad',
          cto: 'Tech Builder',
        },
        verdictNames: { go: 'Go for it', pilot: 'Try a small one first', watch: 'Wait and see', graveyard: 'Put it aside', blocked: 'Not allowed' },
      },
    },
  },
};
