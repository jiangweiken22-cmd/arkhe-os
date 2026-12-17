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

export interface BusinessTemplateSpec {
  id: BusinessTemplateId;
  /** 界面展示白话名（对齐 Opus §2.2） */
  label: string;
  /** 一句话说明适合哪类生意 */
  summary: string;
  /** 本套模板启用的核心顾问 */
  coreSeats: readonly CoreSeat[];
  /** 核心顾问的默认关注重点 */
  coreFocus: Partial<Record<CoreSeat, string>>;
  /** 前线补充顾问（严格 ≤3，使用 Opus 定稿人话名） */
  frontlineGuests: readonly {
    id: GuestId;
    name: string;
    tagline: string;
    focus: string;
    persona: PersonaCard;
  }[];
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

const FRONTLINE_ADVISORS = {
  cmo: {
    id: 'guest:cmo' as GuestId,
    name: '拉客户的人',
    tagline: ADVISOR_TAGLINES['guest:cmo'],
    focus: '算清楚获客成本、从哪找第一批愿意掏钱的客户，拒绝拍脑袋说“口碑自然裂变”',
    persona: {
      mentalModel: '任何生意先看获客成本和复购能不能打平，没有稳定来客通道就先别重投入',
      heuristics: '拆解第一个 100 个客户从哪来、每个花多少钱、多久能回本',
      redLines: '拒绝“酒香不怕巷子深”或只靠烧钱补贴换来的假热闹',
      tone: '接地气、直来直去，只认成交和复购',
      blindSpots: '容易偏重短期拉新，需要和做产品的人一起看长期留存',
      simulatedDisclaimer: true,
    },
  },
  cpo: {
    id: 'guest:cpo' as GuestId,
    name: '做产品的人',
    tagline: ADVISOR_TAGLINES['guest:cpo'],
    focus: '砍掉没用功能，只留用户真的会天天用、用完还会回来的核心体验',
    persona: {
      mentalModel: '先把最痛的那一件事做到顺手，其余锦上添花的功能统统往后排',
      heuristics: '拿用户真实一天的流程对照，看什么时候会打开、什么时候会放弃',
      redLines: '拒绝做一堆看着全、其实没人点第二次的功能',
      tone: '冷静克制，总问“这个功能砍掉会怎样”',
      blindSpots: '有时过于纠结体验细节，容易拉长上线时间',
      simulatedDisclaimer: true,
    },
  },
  salesTob: {
    id: 'guest:sales-tob' as GuestId,
    name: '跑单子的人',
    tagline: ADVISOR_TAGLINES['guest:sales-tob'],
    focus: '盯企业客户的决策链、试用转付费周期和真实回款账期',
    persona: {
      mentalModel: '大客户口头叫好不算数，预算批下来、合同签字、钱到账才算数',
      heuristics: '追问谁掏钱、谁拍板、账期几个月、交付要不要定制',
      redLines: '拒绝低估长账期和无休止的定制开发成本',
      tone: '实战派，拿签单周期和回款说话',
      blindSpots: '容易为了拿单答应额外需求，需要和做产品的人互相牵制',
      simulatedDisclaimer: true,
    },
  },
  salesOps: {
    id: 'guest:sales-ops' as GuestId,
    name: '管货和交付的人',
    tagline: ADVISOR_TAGLINES['guest:sales-ops'],
    focus: '盯进货成本、库存周转、损耗退货和高峰期能不能发得出去发得准',
    persona: {
      mentalModel: '卖出去不等于赚到钱，压在仓库里的货和退回来的单子最吃现金',
      heuristics: '按周算备货、退换货率、履约人工和高峰期承压上限',
      redLines: '拒绝拍脑袋囤大货或忽略退货损耗的虚高毛利',
      tone: '务实细致，专盯交付和备货漏洞',
      blindSpots: '偏保守稳健，可能低估爆款放量时的机会窗口',
      simulatedDisclaimer: true,
    },
  },
  pickyBuyer: {
    id: 'guest:picky-buyer' as GuestId,
    name: '挑剔的买家',
    tagline: ADVISOR_TAGLINES['guest:picky-buyer'],
    focus: '站在最难搞的真实买家立场，专门挑刺“我本来用的好好的，凭什么换你的”',
    persona: {
      mentalModel: '省钱、省事、放心三样至少占一样且明显超过旧方案，否则绝不掏钱',
      heuristics: '直接拿手头现有替代品比价、比麻烦程度、比售后兜底',
      redLines: '拒绝听故事和情怀，不划算或不省心就直接划走',
      tone: '直白甚至有点挑剔，代表真实买家的沉默拒绝',
      blindSpots: '只看当下划不划算，不太关心商家背后成本',
      simulatedDisclaimer: true,
    },
  },
  rival: {
    id: 'guest:rival' as GuestId,
    name: '你的头号对手',
    tagline: ADVISOR_TAGLINES['guest:rival'],
    focus: '站在竞争对手角度推演：怎么用更低价格或现成渠道在三个月内把你抄走',
    persona: {
      mentalModel: '专门找你最容易被复制、客户最容易被抢走的薄弱环节反击',
      heuristics: '推演如果大厂或老牌同行跟进降价 30%，你的客户会留下来多少',
      redLines: '不相信“对手看不上这个小市场”的侥幸心理',
      tone: '犀利直接，专挑你没护城河的地方打',
      blindSpots: '偏重竞争视角，有时忽略错位合作空间',
      simulatedDisclaimer: true,
    },
  },
} as const;

/** Opus §2.2 定稿 6 套白话生意顾问团模板（不含任何学名或缩写） */
export const BUSINESS_TEMPLATES: readonly BusinessTemplateSpec[] = [
  {
    id: 'software_ai',
    label: '做软件 / AI 产品',
    summary: '适合工具软件、AI 应用、订阅会员与数字产品',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cto', 'legal_ip'],
    coreFocus: {
      ceo: '盯清订阅留存、定价梯队与长期壁垒',
      cost_analyst: '算清算力/接口成本、获客回本和 12 个月现金底线',
      cto: '看清技术实现周期、维护成本和稳定性',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.rival],
    matchKeywords: /(软件|SaaS|AI|大模型|小程序|App|工具|插件|订阅|付费包|会员|平台|系统|API|代码|开发)/i,
  },
  {
    id: 'tob_enterprise',
    label: '卖给企业',
    summary: '适合面向企业客户的软件、外包服务、咨询与大宗合作',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cpa', 'legal_ip'],
    coreFocus: {
      cost_analyst: '核算长账期垫资缺口、交付人力和项目真实毛利',
      cpa: '盯紧专票税负、回款周期与应收坏账风险',
      legal_ip: '把关合同违约条款、定制交付验收标准与知识产权归属',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.salesTob, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(企业|ToB|B端|客户公司|甲方|招投标|定制|代理商|批发|政企|工厂客户|公司采购|年费合同|企业服务)/i,
  },
  {
    id: 'ecommerce_consumer',
    label: '网上卖货',
    summary: '适合电商、直播带货、私域团购与消费品品牌',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cpa'],
    coreFocus: {
      cost_analyst: '算清投流费用、退货率、快递损耗和备货压款',
      cpa: '核对平台流水、进项票与推广费税负',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(电商|网店|淘宝|抖音|小红书|直播|带货|消费品|零食|美妆|服装|团购|私域|卖货|SKU|货盘|日用品)/i,
  },
  {
    id: 'offline_store',
    label: '开店做餐饮',
    summary: '适合实体门店、餐饮咖啡、自习室与本地生活服务',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'hrd', 'industry_compliance'],
    coreFocus: {
      cost_analyst: '算清房租转让费、装修回本周期和淡季现金流',
      hrd: '盯紧排班人手、店长留存与高峰期人效',
      industry_compliance: '核查食品卫生、消防、营业执照与选址合规',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(开店|门店|餐饮|咖啡|奶茶|火锅|烘焙|自习室|健身房|理发|美容|线下|商铺|房租|堂食|外卖|加盟|社区店)/i,
  },
  {
    id: 'education_training',
    label: '做教育培训',
    summary: '适合课程、训练营、职业培训、知识付费与陪伴辅导',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'industry_compliance', 'legal_ip'],
    coreFocus: {
      cost_analyst: '算清获客成本、完课续费率与退费准备金',
      industry_compliance: '核查教学资质、预付费监管与宣传承诺红线',
      legal_ip: '把关退费条款、讲师合作协议与课程版权',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.cmo, FRONTLINE_ADVISORS.cpo, FRONTLINE_ADVISORS.pickyBuyer],
    matchKeywords: /(教育|培训|课程|训练营|知识付费|考证|留学|辅导|教培|家长|学员|老师|社群课|研学)/i,
  },
  {
    id: 'hardware_overseas',
    label: '做硬件 / 卖到国外',
    summary: '适合智能硬件、制造工厂、跨境电商与海外出口',
    coreSeats: ['steward', 'ceo', 'cost_analyst', 'cto', 'intl_trade_legal'],
    coreFocus: {
      cost_analyst: '算清开模费、首批备货压款、海运周期与汇率波动',
      cto: '核查量产良率、固件售后与供应链单点风险',
      intl_trade_legal: '盯紧关税、认证合规、海外退货与回款渠道',
    },
    frontlineGuests: [FRONTLINE_ADVISORS.salesOps, FRONTLINE_ADVISORS.salesTob, FRONTLINE_ADVISORS.rival],
    matchKeywords: /(硬件|设备|工厂|开模|量产|芯片|传感器|出海|跨境|亚马逊|海外|外贸|出口|欧美|东南亚|关税|独立站)/i,
  },
];

export function getBusinessTemplate(id: BusinessTemplateId): BusinessTemplateSpec {
  return BUSINESS_TEMPLATES.find((t) => t.id === id) ?? BUSINESS_TEMPLATES[0];
}

/** 根据用户原话静默匹配最对口的 6 套白话班子之一（绝不弹窗逼用户先选）。 */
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

/** 按选定生意模板组装 5–7 位精锐人话顾问团（核心 + 前线补位，全部使用 Opus 定稿人话名）。 */
export function buildSeatsForBusinessTemplate(
  templateId: BusinessTemplateId,
  locale: Locale = 'zh-CN',
  edition: Edition = 'executive',
  opts: { includeAllCore?: boolean } = {},
): SeatSpec[] {
  const tpl = getBusinessTemplate(templateId);
  const defaults = new Map(defaultCoreSeats(locale, edition).map((s) => [s.id as CoreSeat, s]));
  const coreIds: readonly CoreSeat[] = opts.includeAllCore ? CORE_SEATS : tpl.coreSeats;

  const coreSpecs: SeatSpec[] = coreIds.map((id) => {
    const base = defaults.get(id)!;
    const focus = tpl.coreFocus[id];
    return {
      ...base,
      ...(focus ? { focus } : {}),
    };
  });

  const guestSpecs: SeatSpec[] = tpl.frontlineGuests.map((g) => ({
    id: g.id,
    name: g.name,
    focus: g.focus,
    persona: { ...g.persona },
  }));

  return [...coreSpecs, ...guestSpecs];
}

/** 获取顾问一行白话自我介绍（悬停 / 首次出场展示）。 */
export function getAdvisorTagline(seatId: SeatId | string): string {
  return ADVISOR_TAGLINES[seatId] ?? '从独立角度帮你挑出容易漏掉的问题';
}
