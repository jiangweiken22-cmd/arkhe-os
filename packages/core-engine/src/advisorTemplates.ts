import {
  CORE_SEATS,
  defaultCoreSeats,
  type BusinessTemplateId,
  type CoreSeat,
  type Edition,
  type GuestId,
  type Locale,
  type PersonaCard,
  type SeatId,
  type SeatSpec,
} from '@arkhe/shared-contracts';

export interface PlainAdvisorProfile {
  id: string;
  name: string;
  tagline: string;
  focus: string;
  persona?: PersonaCard;
}

export interface FrontlineAdvisorSpec {
  id: GuestId;
  name: string;
  nameEn: string;
  nameSparkZh?: string;
  nameSparkEn?: string;
  tagline: string;
  taglineEn: string;
  focus: string;
  focusEn: string;
  persona: PersonaCard;
  personaEn: PersonaCard;
}

export interface BusinessTemplateSpec {
  id: BusinessTemplateId;
  /** 界面展示白话名（对齐 Opus §2.2） */
  label: string;
  labelEn: string;
  /** 一句话说明适合哪类生意 */
  summary: string;
  summaryEn: string;
  /** 本套模板启用的核心顾问 */
  coreSeats: readonly CoreSeat[];
  /** 核心顾问的默认关注重点 */
  coreFocus: Partial<Record<CoreSeat, string>>;
  coreFocusEn: Partial<Record<CoreSeat, string>>;
  /** 前线补充顾问（严格 ≤3，使用 Opus 定稿人话名） */
  frontlineGuests: readonly FrontlineAdvisorSpec[];
  /** 用于静默匹配的关键词正则 */
  matchKeywords: RegExp;
}

/** Opus §2.2 定稿全套人话顾问名与一行自我介绍（悬停 / 首次出场展示） */
export const ADVISOR_TAGLINES: Record<string, string> = {
  steward: '主持讨论、最后写结论的那位',
  ceo: '盯方向和取舍，会问“这事三年后还成立吗”',
  cost_analyst: '算成本、税和现金够不够，最不留情面的一位',
  cpa: '算税、票据和现金底线，专门拦会让你贴钱或违规的坑',
  cto: '管做不做得出来、要多久、谁来维护',
  hrd: '管谁来干、招不招得到、怎么分工不打架',
  legal_ip: '挑合同和股权里的坑，专盯退不回来的条款',
  industry_compliance: '查牌照、资质和行业红线，防止做到一半被叫停',
  intl_trade_legal: '查关税、清关、海外合规和回款红线',
  'guest:cmo': '管怎么让人知道你、愿意来，算一个客户要花多少钱',
  'guest:cpo': '管做什么功能、哪些能砍，盯用户用完还回不回来',
  'guest:sales-tob': '管签单节奏和回款，专门盯大单多久能落地',
  'guest:sales-ops': '管进货、库存、发得出去发得准',
  'guest:picky-buyer': '假装你最难搞的那个客户，专门问“凭什么买你的”',
  'guest:rival': '站在对手位置上想：怎么三个月把你抄走',
};

export const ADVISOR_TAGLINES_EN: Record<string, string> = {
  steward: 'Runs the discussion and writes the plain-spoken final call',
  ceo: 'Checks direction and trade-offs: will this still make sense in three years?',
  cost_analyst: 'Counts costs, taxes, time limits, and whether cash actually holds up',
  cpa: 'Checks tax rules, invoices, and cash red lines before you lose money',
  cto: 'Checks if you can actually build it, how long it takes, and who keeps it running',
  hrd: 'Checks who does the work, whether you can hire them, and how duties split cleanly',
  legal_ip: 'Spots contract and ownership traps you cannot walk back later',
  industry_compliance: 'Checks permits, licenses, and industry rules so you do not get shut down mid-way',
  intl_trade_legal: 'Checks cross-border payments, tax rules, customs, and overseas regulations',
  'guest:cmo': 'Figures out how real buyers find you and what each paying customer costs',
  'guest:cpo': 'Cuts bloat so you only build what people actually use and come back for',
  'guest:sales-tob': 'Tracks deal cycles, who signs off, and when cash actually lands',
  'guest:sales-ops': 'Tracks inventory, fulfillment, returns, and peak-week delivery',
  'guest:picky-buyer': 'Plays your toughest real buyer asking: why would I switch to yours?',
  'guest:rival': 'Thinks like your main competitor: how could I copy you in 90 days?',
};

const FRONTLINE_ADVISORS: Record<string, FrontlineAdvisorSpec> = {
  cmo: {
    id: 'guest:cmo' as GuestId,
    name: '拉客户的人',
    nameEn: 'Customer Finder',
    nameSparkZh: '帮找客人的人',
    nameSparkEn: 'Customer Helper',
    tagline: ADVISOR_TAGLINES['guest:cmo'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:cmo'],
    focus: '算清楚获客成本、从哪找第一批愿意掏钱的客户，拒绝拍脑袋说“口碑自然裂变”',
    focusEn: 'Work out exactly where the first paying buyers come from and what each one costs; reject wishful word-of-mouth claims',
    persona: {
      mentalModel: '任何生意先看获客成本和复购能不能打平，没有稳定来客通道就先别重投入',
      heuristics: '拆解第一个 100 个客户从哪来、每个花多少钱、多久能回本',
      redLines: '拒绝“酒香不怕巷子深”或只靠烧钱补贴换来的假热闹',
      tone: '接地气、直来直去，只认成交和复购',
      blindSpots: '容易偏重短期拉新，需要和做产品的人一起看长期留存',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'Every business starts with whether customer cost pays back through real repeat orders; never spend big without a repeatable way to reach buyers',
      heuristics: 'Trace where the first 50-100 paying customers come from, what each costs, and how fast that cost comes back',
      redLines: 'Reject "if we build it they will come" or paid hype that disappears when discounts stop',
      tone: 'Plain-spoken and direct; only trusts real paid orders and repeat buyers',
      blindSpots: 'Can lean toward short-term customer acquisition and needs product input for long-term retention',
      simulatedDisclaimer: true,
    },
  },
  cpo: {
    id: 'guest:cpo' as GuestId,
    name: '做产品的人',
    nameEn: 'Product Builder',
    nameSparkZh: '做东西的人',
    nameSparkEn: 'Maker Helper',
    tagline: ADVISOR_TAGLINES['guest:cpo'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:cpo'],
    focus: '砍掉没用功能，只留用户真的会天天用、用完还会回来的核心体验',
    focusEn: 'Cut unnecessary features and keep only the one core thing people use repeatedly and come back for',
    persona: {
      mentalModel: '先把最痛的那一件事做到顺手，其余锦上添花的功能统统往后排',
      heuristics: '拿用户真实一天的流程对照，看什么时候会打开、什么时候会放弃',
      redLines: '拒绝做一堆看着全、其实没人点第二次的功能',
      tone: '冷静克制，总问“这个功能砍掉会怎样”',
      blindSpots: '有时过于纠结体验细节，容易拉长上线时间',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'Nail the single sharpest pain first and postpone everything nice-to-have',
      heuristics: 'Walk through a real buyer day step by step to see when they open it and where they drop off',
      redLines: 'Reject bloated feature lists that look impressive on slides but get zero second-week usage',
      tone: 'Calm and practical; keeps asking "what breaks if we cut this?"',
      blindSpots: 'Can over-polish details and delay shipping the first real test',
      simulatedDisclaimer: true,
    },
  },
  salesTob: {
    id: 'guest:sales-tob' as GuestId,
    name: '跑单子的人',
    nameEn: 'Deal Closer',
    nameSparkZh: '谈合作的人',
    nameSparkEn: 'Deal Helper',
    tagline: ADVISOR_TAGLINES['guest:sales-tob'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:sales-tob'],
    focus: '盯企业客户的决策链、试用转付费周期和真实回款账期',
    focusEn: 'Track who holds budget, how long trials take to convert, and when invoices actually get paid',
    persona: {
      mentalModel: '大客户口头叫好不算数，预算批下来、合同签字、钱到账才算数',
      heuristics: '追问谁掏钱、谁拍板、账期几个月、交付要不要定制',
      redLines: '拒绝低估长账期和无休止的定制开发成本',
      tone: '实战派，拿签单周期和回款说话',
      blindSpots: '容易为了拿单答应额外需求，需要和做产品的人互相牵制',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'Polite praise from a company buyer means nothing until budget is approved, the contract is signed, and money clears',
      heuristics: 'Ask who signs the check, how many months payment takes, and how much custom work is hidden inside delivery',
      redLines: 'Reject underestimating long payment terms or endless custom requests',
      tone: 'Street-smart and concrete; talks in deal cycles and cleared cash',
      blindSpots: 'Can promise custom extras to close a deal faster',
      simulatedDisclaimer: true,
    },
  },
  salesOps: {
    id: 'guest:sales-ops' as GuestId,
    name: '管货和交付的人',
    nameEn: 'Delivery & Ops Lead',
    nameSparkZh: '管送货和备货的人',
    nameSparkEn: 'Delivery Helper',
    tagline: ADVISOR_TAGLINES['guest:sales-ops'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:sales-ops'],
    focus: '盯进货成本、库存周转、损耗退货和高峰期能不能发得出去发得准',
    focusEn: 'Track stock costs, turnover, returns, spoilage, and whether you can still deliver cleanly on peak days',
    persona: {
      mentalModel: '卖出去不等于赚到钱，压在仓库里的货和退回来的单子最吃现金',
      heuristics: '按周算备货、退换货率、履约人工和高峰期承压上限',
      redLines: '拒绝拍脑袋囤大货或忽略退货损耗的虚高毛利',
      tone: '务实细致，专盯交付和备货漏洞',
      blindSpots: '偏保守稳健，可能低估爆款放量时的机会窗口',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'A sale is not profit if unsold stock sits in storage or returns eat the margin',
      heuristics: 'Count weekly stock outlay, return rate, hands-on delivery labor, and peak capacity limits',
      redLines: 'Reject bulk inventory bets without proof or margin math that hides returns and breakage',
      tone: 'Grounded and detail-focused on fulfillment leaks',
      blindSpots: 'Can be cautious when demand spikes fast',
      simulatedDisclaimer: true,
    },
  },
  pickyBuyer: {
    id: 'guest:picky-buyer' as GuestId,
    name: '挑剔的买家',
    nameEn: 'Skeptical Buyer',
    nameSparkZh: '爱挑毛病的客人',
    nameSparkEn: 'Picky Customer',
    tagline: ADVISOR_TAGLINES['guest:picky-buyer'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:picky-buyer'],
    focus: '站在最难搞的真实买家立场，专门挑刺“我本来用的好好的，凭什么换你的”',
    focusEn: 'Speak as a hard-to-convince local buyer asking: what I use today works fine—why should I pay for yours?',
    persona: {
      mentalModel: '省钱、省事、放心三样至少占一样且明显超过旧方案，否则绝不掏钱',
      heuristics: '直接拿手头现有替代品比价、比麻烦程度、比售后兜底',
      redLines: '拒绝听故事和情怀，不划算或不省心就直接划走',
      tone: '直白甚至有点挑剔，代表真实买家的沉默拒绝',
      blindSpots: '只看当下划不划算，不太关心商家背后成本',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'Unless it is clearly cheaper, noticeably easier, or safer than what I already use, I am not pulling out my card',
      heuristics: 'Compare directly against current local alternatives on price, hassle to switch, and refund safety',
      redLines: 'Ignore founder stories and hype; walk away fast if trust or value feels weak',
      tone: 'Blunt and picky; voices the silent no most buyers never say out loud',
      blindSpots: 'Cares only about buyer value right now, not the seller cost behind it',
      simulatedDisclaimer: true,
    },
  },
  rival: {
    id: 'guest:rival' as GuestId,
    name: '你的头号对手',
    nameEn: 'Top Competitor',
    nameSparkZh: '你的竞争对手',
    nameSparkEn: 'Smart Rival',
    tagline: ADVISOR_TAGLINES['guest:rival'],
    taglineEn: ADVISOR_TAGLINES_EN['guest:rival'],
    focus: '站在竞争对手角度推演：怎么用更低价格或现成渠道在三个月内把你抄走',
    focusEn: 'Think like a well-funded or local rival: how would I copy your offer or undercut you in 90 days?',
    persona: {
      mentalModel: '专门找你最容易被复制、客户最容易被抢走的薄弱环节反击',
      heuristics: '推演如果大厂或老牌同行跟进降价 30%，你的客户会留下来多少',
      redLines: '不相信“对手看不上这个小市场”的侥幸心理',
      tone: '犀利直接，专挑你没护城河的地方打',
      blindSpots: '偏重竞争视角，有时忽略错位合作空间',
      simulatedDisclaimer: true,
    },
    personaEn: {
      mentalModel: 'Target whatever part of your business is easiest to clone and where buyers switch fastest',
      heuristics: 'Test what happens if an established player cuts price by 30% or bundles your main feature for free',
      redLines: 'Never assume competitors are too slow or too big to notice',
      tone: 'Sharp and direct; pokes straight at weak moats',
      blindSpots: 'Focuses on competition and can miss niche collaboration angles',
      simulatedDisclaimer: true,
    },
  },
};

/** 7 套白话生意顾问团模板（不含任何内部运营术语或商学院黑话） */
export const BUSINESS_TEMPLATES: readonly BusinessTemplateSpec[] = [
  {
    id: 'software_ai',
    label: '做软件 / AI 产品',
    labelEn: 'Software & AI Product',
    summary: '适合工具软件、AI 应用、订阅会员与数字产品',
    summaryEn: 'For software tools, AI apps, subscriptions, and digital products',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cto', 'legal_ip'],
    coreFocus: {
      ceo: '盯清订阅留存、定价梯队与长期壁垒',
      cost_analyst: '算清算力/接口成本、获客回本和 12 个月现金底线',
      cto: '看清技术实现周期、维护成本和稳定性',
    },
    coreFocusEn: {
      ceo: 'Focus on repeat usage, pricing tiers, and what keeps users from churning',
      cost_analyst: 'Count API/compute bills, customer payback time, and 12-month cash runway',
      cto: 'Check build time, ongoing maintenance load, and reliability risks',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.rival],
    matchKeywords: /(软件|SaaS|AI|大模型|小程序|App|工具|插件|订阅|付费包|会员|平台|系统|API|代码|开发|software|subscription|web app)/i,
  },
  {
    id: 'tob_enterprise',
    label: '卖给企业',
    labelEn: 'B2B & Enterprise',
    summary: '适合面向企业客户的软件、外包服务、咨询与大宗合作',
    summaryEn: 'For selling software, services, or contracts to businesses',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cpa', 'legal_ip'],
    coreFocus: {
      cost_analyst: '核算长账期垫资缺口、交付人力和项目真实毛利',
      cpa: '盯紧专票税负、回款周期与应收坏账风险',
      legal_ip: '把关合同违约条款、定制交付验收标准与知识产权归属',
    },
    coreFocusEn: {
      cost_analyst: 'Check cash tied up in slow invoices, delivery hours, and real project margin',
      cpa: 'Watch invoicing rules, tax drag, late payments, and bad-debt exposure',
      legal_ip: 'Tighten scope sign-off, liability caps, and IP ownership clauses',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.salesTob, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(企业|ToB|B端|客户公司|甲方|招投标|定制|代理商|批发|政企|工厂客户|公司采购|年费合同|企业服务|B2B|enterprise|procurement|retainer)/i,
  },
  {
    id: 'ecommerce_consumer',
    label: '网上卖货',
    labelEn: 'Online Store & Consumer Goods',
    summary: '适合电商、直播带货、私域团购与消费品品牌',
    summaryEn: 'For online shops, consumer brands, social commerce, and group buying',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cpa'],
    coreFocus: {
      cost_analyst: '算清投流费用、退货率、快递损耗和备货压款',
      cpa: '核对平台流水、进项票与推广费税负',
    },
    coreFocusEn: {
      cost_analyst: 'Count ad spend, return rates, shipping loss, and cash locked in stock',
      cpa: 'Verify platform payouts, supplier receipts, and sales/VAT tax obligations',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(电商|网店|淘宝|抖音|小红书|直播|带货|消费品|零食|美妆|服装|团购|私域|卖货|SKU|货盘|日用品|ecommerce|shopify|online store|DTC)/i,
  },
  {
    id: 'offline_store',
    label: '开店做餐饮',
    labelEn: 'Local Shop & Cafe',
    summary: '适合实体门店、餐饮咖啡、自习室与本地生活服务',
    summaryEn: 'For physical shops, cafes, restaurants, study spaces, and local services',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'hrd', 'industry_compliance'],
    coreFocus: {
      cost_analyst: '算清房租转让费、装修回本周期和淡季现金流',
      hrd: '盯紧排班人手、店长留存与高峰期人效',
      industry_compliance: '核查食品卫生、消防、营业执照与选址合规',
    },
    coreFocusEn: {
      cost_analyst: 'Count rent deposit, build-out payback time, and slow-month cash buffer',
      hrd: 'Check shift staffing, manager turnover, and peak-hour output',
      industry_compliance: 'Verify health permits, fire safety, zoning, and local licenses',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(开店|门店|餐饮|咖啡|奶茶|火锅|烘焙|自习室|健身房|理发|美容|线下|商铺|房租|堂食|外卖|加盟|社区店|cafe|restaurant|retail shop|brick and mortar)/i,
  },
  {
    id: 'education_training',
    label: '做教育培训',
    labelEn: 'Courses & Coaching',
    summary: '适合课程、训练营、职业培训、知识付费与陪伴辅导',
    summaryEn: 'For courses, bootcamps, skill workshops, and guided learning programs',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'industry_compliance', 'legal_ip'],
    coreFocus: {
      cost_analyst: '算清获客成本、完课续费率与退费准备金',
      industry_compliance: '核查教学资质、预付费监管与宣传承诺红线',
      legal_ip: '把关退费条款、讲师合作协议与课程版权',
    },
    coreFocusEn: {
      cost_analyst: 'Check student acquisition cost, completion/renewal rates, and refund reserves',
      industry_compliance: 'Check local teaching rules, prepaid tuition rules, and ad claim limits',
      legal_ip: 'Lock refund terms, instructor agreements, and course content rights',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(教育|培训|课程|训练营|知识付费|考证|留学|辅导|教培|家长|学员|老师|社群课|研学|course|bootcamp|workshop|tutoring)/i,
  },
  {
    id: 'hardware_overseas',
    label: '做硬件 / 卖到国外',
    labelEn: 'Hardware & Global Export',
    summary: '适合智能硬件、制造工厂、跨境电商与海外出口',
    summaryEn: 'For physical devices, manufacturing, and shipping physical goods abroad',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cto', 'intl_trade_legal'],
    coreFocus: {
      cost_analyst: '算清开模费、首批备货压款、海运周期与汇率波动',
      cto: '核查量产良率、固件售后与供应链单点风险',
      intl_trade_legal: '盯紧关税、认证合规、海外退货与回款渠道',
    },
    coreFocusEn: {
      cost_analyst: 'Count tooling cost, first batch cash lockup, freight time, and FX swings',
      cto: 'Check factory yield, firmware support, and single-supplier failure risks',
      intl_trade_legal: 'Verify import tariffs, safety certifications, overseas returns, and settlement',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.salesTob, FRONTLINE_ADVISORS.rival],
    matchKeywords: /(硬件|设备|工厂|开模|量产|芯片|传感器|出海|跨境|亚马逊|海外|外贸|出口|欧美|东南亚|关税|独立站|hardware|manufacturing|amazon fba|export|tariff)/i,
  },
  {
    id: 'solo_crossborder',
    label: '独立主理人与跨区业务',
    labelEn: 'Solo & Cross-Border Business',
    summary: '适合一人独立业务、自由职业工作室与跨地区/跨国服务，自动兼顾每周工时上限与跨境收款合规',
    summaryEn: 'For solo founders, independent studios, and cross-border services—balancing weekly hour caps, global payouts, and local buyers',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cpa', 'intl_trade_legal'],
    coreFocus: {
      ceo: '确认一个人能否长期做下去，哪些环节能做成标准交付、哪些不能靠硬熬时间',
      cost_analyst: '把交付折算成单人每周工时上限（如每周不超过 35–40 小时），算清真实时薪、获客成本与最坏回撤',
      cpa: '核对跨境收款手续费、汇率损耗、个人/个体户结汇与税负成本',
      intl_trade_legal: '核查跨区收款合规、外汇与当地税务申报、隐私数据条款及跨区合同可执行性',
    },
    coreFocusEn: {
      ceo: 'Test whether one person can sustain this long term and which parts can be standardized instead of trading endless hours',
      cost_analyst: 'Convert delivery into a realistic solo weekly hour cap (e.g. 35–40 hrs/week), effective hourly rate, acquisition cost, and downside cash risk',
      cpa: 'Check cross-border payout fees, FX spread, local/foreign tax reporting, and clean invoicing',
      intl_trade_legal: 'Verify cross-region payment compliance, VAT/GST thresholds, privacy rules, and enforceable client terms',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.pickyBuyer, FRONTLINE_ADVISORS.rival],
    matchKeywords: /(一人|单干|独立主理人|个人工作室|自由职业|独立开发|单人|跨区|跨国服务|海外客户|收美元|美金|英镑|欧元|新币|收汇|结汇|Stripe|PayPal|Wise|solo|one-person|indie|freelance|solopreneur|cross-border|international clients|USD|EUR|GBP|SGD)/i,
  },
];

export function getBusinessTemplate(id: BusinessTemplateId): BusinessTemplateSpec {
  return BUSINESS_TEMPLATES.find((t) => t.id === id) ?? BUSINESS_TEMPLATES[0];
}

export function getLocalizedBusinessTemplate(tpl: BusinessTemplateSpec, locale: Locale = 'zh-CN') {
  const isEn = locale === 'en-US';
  return {
    id: tpl.id,
    label: isEn ? tpl.labelEn : tpl.label,
    summary: isEn ? tpl.summaryEn : tpl.summary,
    coreSeats: tpl.coreSeats,
    frontlineGuests: tpl.frontlineGuests.map((g) => ({
      id: g.id,
      name: isEn ? g.nameEn : g.name,
      tagline: isEn ? g.taglineEn : g.tagline,
      focus: isEn ? g.focusEn : g.focus,
    })),
  };
}

/** 根据用户原话静默匹配最对口的 7 套白话班子之一（绝不弹窗逼用户先选）。 */
export function detectBusinessTemplate(idea: string, answers: readonly string[] = []): BusinessTemplateSpec {
  const text = [idea, ...answers].join(' ').trim();
  let best: BusinessTemplateSpec = BUSINESS_TEMPLATES[0];
  let bestHits = 0;

  for (const tpl of BUSINESS_TEMPLATES) {
    const rx = new RegExp(tpl.matchKeywords.source, 'gi');
    const matches = text.match(rx);
    const hits = matches ? new Set(matches.map((m) => m.toLowerCase())).size : 0;
    if (hits > bestHits) {
      bestHits = hits;
      best = tpl;
    }
  }

  return best;
}

/** 按选定生意模板组装 5–8 位精锐人话顾问团（核心 + 前线补位，支持 zh-CN / en-US 与 executive / spark）。 */
export function buildSeatsForBusinessTemplate(
  templateId: BusinessTemplateId,
  locale: Locale = 'zh-CN',
  edition: Edition = 'executive',
  opts: { includeAllCore?: boolean } = {},
): SeatSpec[] {
  const tpl = getBusinessTemplate(templateId);
  const isEn = locale === 'en-US';
  const defaults = new Map(defaultCoreSeats(locale, edition).map((s) => [s.id as CoreSeat, s]));
  const coreIds: readonly CoreSeat[] = opts.includeAllCore ? CORE_SEATS : tpl.coreSeats;

  const coreSpecs: SeatSpec[] = coreIds.map((id) => {
    const base = defaults.get(id)!;
    const focus = isEn ? tpl.coreFocusEn[id] : tpl.coreFocus[id];
    return {
      ...base,
      ...(focus ? { focus } : {}),
    };
  });

  const guestSpecs: SeatSpec[] = tpl.frontlineGuests.map((g) => {
    const name = isEn
      ? (edition === 'spark' && g.nameSparkEn ? g.nameSparkEn : g.nameEn)
      : (edition === 'spark' && g.nameSparkZh ? g.nameSparkZh : g.name);
    const focus = isEn ? g.focusEn : g.focus;
    const persona = isEn ? { ...g.personaEn } : { ...g.persona };
    return {
      id: g.id,
      name,
      focus,
      persona,
    };
  });

  return [...coreSpecs, ...guestSpecs];
}

/** 获取顾问一行白话自我介绍（悬停 / 首次出场展示，支持 zh-CN / en-US）。 */
export function getAdvisorTagline(seatId: SeatId | string, locale: Locale = 'zh-CN'): string {
  if (locale === 'en-US') {
    return ADVISOR_TAGLINES_EN[seatId] ?? 'Looks at your idea from an independent angle to spot what is easy to miss';
  }
  return ADVISOR_TAGLINES[seatId] ?? '从独立角度帮你挑出容易漏掉的问题';
}
