import type { EditionMode, LocaleCode } from '@arkhe/shared-contracts';

export type UiLocale = 'zh-CN' | 'en-US';
export type CurrencyCode = 'CNY' | 'USD' | 'EUR' | 'GBP' | 'SGD';

export interface CurrencySpec {
  code: CurrencyCode;
  symbol: string;
  labelZh: string;
  labelEn: string;
}

export const CURRENCIES: readonly CurrencySpec[] = [
  { code: 'CNY', symbol: '¥', labelZh: '人民币 (¥)', labelEn: 'CNY (¥)' },
  { code: 'USD', symbol: '$', labelZh: '美元 ($)', labelEn: 'USD ($)' },
  { code: 'EUR', symbol: '€', labelZh: '欧元 (€)', labelEn: 'EUR (€)' },
  { code: 'GBP', symbol: '£', labelZh: '英镑 (£)', labelEn: 'GBP (£)' },
  { code: 'SGD', symbol: 'S$', labelZh: '新币 (S$)', labelEn: 'SGD (S$)' },
];

export function getCurrencySpec(code: CurrencyCode): CurrencySpec {
  return CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];
}

export type ExtendedBusinessTemplateId =
  | 'software_ai'
  | 'tob_enterprise'
  | 'ecommerce_consumer'
  | 'offline_store'
  | 'education_training'
  | 'hardware_overseas'
  | 'solo_crossborder';

export interface BilingualBusinessTemplate {
  id: ExtendedBusinessTemplateId;
  label: Record<UiLocale, string>;
  summary: Record<UiLocale, string>;
}

/** 7 套大白话生意模板（含新增第 7 套：独立主理人与跨区业务 / Solo & Cross-Border Business） */
export const BILINGUAL_BUSINESS_TEMPLATES: readonly BilingualBusinessTemplate[] = [
  {
    id: 'software_ai',
    label: { 'zh-CN': '做软件 / AI 产品', 'en-US': 'Software & Digital Tools' },
    summary: {
      'zh-CN': '适合工具软件、AI 应用、订阅会员与数字产品',
      'en-US': 'For apps, subscriptions, digital tools, and online products',
    },
  },
  {
    id: 'tob_enterprise',
    label: { 'zh-CN': '卖给企业', 'en-US': 'Selling to Companies' },
    summary: {
      'zh-CN': '适合面向企业客户的软件、外包服务与大单合作',
      'en-US': 'For company contracts, retainers, and longer payment cycles',
    },
  },
  {
    id: 'ecommerce_consumer',
    label: { 'zh-CN': '网上卖货', 'en-US': 'Online Shop & Brands' },
    summary: {
      'zh-CN': '适合电商、直播带货、私域团购与消费品品牌',
      'en-US': 'For online stores, direct-to-buyer brands, and repeat goods',
    },
  },
  {
    id: 'offline_store',
    label: { 'zh-CN': '开店做餐饮', 'en-US': 'Local Shop & Food' },
    summary: {
      'zh-CN': '适合实体门店、餐饮咖啡、自习室与本地生活服务',
      'en-US': 'For cafes, retail stores, studios, and neighborhood spaces',
    },
  },
  {
    id: 'education_training',
    label: { 'zh-CN': '做教育培训', 'en-US': 'Courses & Coaching' },
    summary: {
      'zh-CN': '适合课程、训练营、职业培训、知识付费与陪伴辅导',
      'en-US': 'For classes, workshops, cohorts, and hands-on coaching',
    },
  },
  {
    id: 'hardware_overseas',
    label: { 'zh-CN': '做硬件 / 卖到国外', 'en-US': 'Hardware & Exports' },
    summary: {
      'zh-CN': '适合智能硬件、制造工厂、跨境电商与海外出口',
      'en-US': 'For physical devices, factory runs, shipping, and customs',
    },
  },
  {
    id: 'solo_crossborder',
    label: { 'zh-CN': '独立主理人与跨区业务', 'en-US': 'Solo & Cross-Border Business' },
    summary: {
      'zh-CN': '适合一人公司、小工作室、多币种收款与跨时区服务',
      'en-US': 'For solo builders, lean studios, multi-currency billing, and global clients',
    },
  },
];

/** 纯白话中英文顾问称呼（绝不使用商学院缩写或晦涩官称） */
export const PLAIN_ADVISOR_NAMES: Record<EditionMode, Record<UiLocale, Record<string, string>>> = {
  executive: {
    'zh-CN': {
      steward: '总管',
      ceo: '掌舵人',
      hrd: '管人的人',
      cost_analyst: '管钱的人',
      cpa: '管钱和税的人',
      legal_ip: '看合同的人',
      industry_compliance: '盯规矩的人',
      intl_trade_legal: '盯出海规矩的人',
      cto: '做技术的人',
      'guest:cmo': '拉客户的人',
      'guest:cpo': '做产品的人',
      'guest:sales-tob': '跑单子的人',
      'guest:sales-ops': '管货和交付的人',
      'guest:picky-buyer': '挑剔的买家',
      'guest:rival': '你的头号对手',
    },
    'en-US': {
      steward: 'Host Guide',
      ceo: 'Direction Lead',
      hrd: 'People & Roles',
      cost_analyst: 'Numbers & Cash',
      cpa: 'Money & Tax',
      legal_ip: 'Contracts & Rights',
      industry_compliance: 'Rules & Licenses',
      intl_trade_legal: 'Global Trade Rules',
      cto: 'Tech Builder',
      'guest:cmo': 'Customer Finder',
      'guest:cpo': 'Product Shaper',
      'guest:sales-tob': 'Deal Closer',
      'guest:sales-ops': 'Stock & Delivery',
      'guest:picky-buyer': 'Tough Buyer',
      'guest:rival': 'Top Rival',
    },
  },
  spark: {
    'zh-CN': {
      steward: '小管家',
      ceo: '点子船长',
      hrd: '分工帮手',
      cost_analyst: '算账小能手',
      cpa: '小金库管家',
      legal_ip: '公平裁判',
      industry_compliance: '安全守卫',
      intl_trade_legal: '远行向导',
      cto: '动手制作家',
      'guest:cmo': '宣传小喇叭',
      'guest:cpo': '好玩设计师',
      'guest:sales-tob': '谈合作帮手',
      'guest:sales-ops': '备料小管家',
      'guest:picky-buyer': '挑剔小顾客',
      'guest:rival': '隔壁挑战者',
    },
    'en-US': {
      steward: 'Squad Guide',
      ceo: 'Idea Captain',
      hrd: 'Team Helper',
      cost_analyst: 'Budget Checker',
      cpa: 'Piggy-Bank Keeper',
      legal_ip: 'Fair-Play Ref',
      industry_compliance: 'Safety Guard',
      intl_trade_legal: 'World Guide',
      cto: 'Maker & Builder',
      'guest:cmo': 'Word-Spreader',
      'guest:cpo': 'Fun Designer',
      'guest:sales-tob': 'Pitch Helper',
      'guest:sales-ops': 'Supplies Helper',
      'guest:picky-buyer': 'Picky Tester',
      'guest:rival': 'Friendly Rival',
    },
  },
};

export const PLAIN_ADVISOR_TAGLINES: Record<UiLocale, Record<string, string>> = {
  'zh-CN': {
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
  },
  'en-US': {
    steward: 'Runs the room and pulls the clear takeaway together',
    ceo: 'Watches direction and asks if this still works in 3 years',
    cost_analyst: 'Checks costs, margins, and cash safety without sugarcoating',
    cpa: 'Checks taxes, invoices, and cash red lines before you spend',
    cto: 'Checks if it can be built, how long it takes, and who maintains it',
    hrd: 'Checks who does the work, hiring odds, and clean role splits',
    legal_ip: 'Spots traps in contracts, equity, and hard-to-undo promises',
    industry_compliance: 'Checks permits, local rules, and stop-work risks',
    intl_trade_legal: 'Checks customs, cross-border tax, and payout rules',
    'guest:cmo': 'Checks how people find you and what each buyer costs to win',
    'guest:cpo': 'Cuts fluff features and focuses on what keeps users coming back',
    'guest:sales-tob': 'Tracks deal length, sign-off hoops, and real payment dates',
    'guest:sales-ops': 'Tracks stock, returns, and whether orders ship on time',
    'guest:picky-buyer': 'Plays your toughest customer asking why they should switch',
    'guest:rival': 'Thinks like a competitor trying to copy you in 90 days',
  },
};

export interface BilingualStarter {
  id: string;
  tag: Record<UiLocale, string>;
  title: Record<UiLocale, string>;
  desc: Record<UiLocale, string>;
  prompt: Record<UiLocale, string>;
}

export const BILINGUAL_OPEN_STARTERS: readonly BilingualStarter[] = [
  {
    id: 'chat_sort',
    tag: { 'zh-CN': '先聊开', 'en-US': 'Talk it out' },
    title: { 'zh-CN': '随便聊聊，理理思路', 'en-US': 'Just talk and sort my thoughts' },
    desc: {
      'zh-CN': '想法还很散也没关系，先说几句大白话，一起把真正纠结的点理出来',
      'en-US': 'Even if your idea is messy, say it plainly and we will find what really matters',
    },
    prompt: {
      'zh-CN': '最近脑子里一直转一个念头，说不清到底该不该动手：手头老业务还能稳稳赚钱，但感觉增长慢下来了，想试试新方向又怕把精力扯散，帮我先理理真正卡在哪。',
      'en-US': 'I keep going back and forth on a new direction. My current work still pays the bills, but growth has slowed down and I worry a new project will stretch me too thin. Help me figure out what is really holding me back.',
    },
  },
  {
    id: 'have_assets',
    tag: { 'zh-CN': '盘手头牌', 'en-US': 'Use what I have' },
    title: { 'zh-CN': '我有点东西，看能干啥', 'en-US': 'See what I can build with my assets' },
    desc: {
      'zh-CN': '把你手里现成的人脉、手艺、货源或老客户摊开，看看顺手能长出什么新路子',
      'en-US': 'Lay out your skills, contacts, supply, or past buyers to find low-risk ways to grow',
    },
    prompt: {
      'zh-CN': '我手里有几年积累下来的几百个精准老客户微信，还有一套熟门熟路的供应链关系，平时闲着挺可惜的，想看看拿手上这点家底能试什么风险小的新生意。',
      'en-US': 'I have a few hundred loyal past clients and reliable suppliers I know well. I want to see what low-risk new offer I can test using what I already have.',
    },
  },
  {
    id: 'customer_day',
    tag: { 'zh-CN': '看买家', 'en-US': 'Walk their day' },
    title: { 'zh-CN': '还原客户真实的一天', 'en-US': "Walk through a buyer's real day" },
    desc: {
      'zh-CN': '别光听自己觉得好，跟着真实买家从早到晚走一遍，看他什么时候真愿意掏钱',
      'en-US': 'Follow a real buyer from morning to night to spot when they actually reach for their wallet',
    },
    prompt: {
      'zh-CN': '我想给附近写字楼上班族做一款工作日午餐包月，总觉得大家天天愁吃什么，但我心里没底——帮我还原一个普通打工人中午点餐真实的一天，看他到底会不会换掉现在的外卖。',
      'en-US': 'I want to offer a weekday lunch plan for nearby office staff, but I am not sure they would switch from food delivery. Walk me through a real buyer’s lunchtime to see if they would actually pay.',
    },
  },
  {
    id: 'compare_options',
    tag: { 'zh-CN': '做取舍', 'en-US': 'Compare paths' },
    title: { 'zh-CN': '几个方案比一比', 'en-US': 'Put a few options side by side' },
    desc: {
      'zh-CN': '把手里两三个纠结的选项摆到一张桌上，算清各自赚头、投入和退路',
      'en-US': 'Put two or three choices on one table and compare upside, cost, and exit paths',
    },
    prompt: {
      'zh-CN': '现在面前有两条路二选一：一是把现有工具降价到 99 元/月冲量，二是定 299 元/月配人工上手辅导保毛利，两条路各有诱惑也各有坑，帮我把它们摆一起比一比。',
      'en-US': 'I am torn between two paths: pricing my tool at $29/month for volume, or $99/month with personal onboarding for stronger profit. Put both side by side and show the real trade-offs.',
    },
  },
  {
    id: 'find_flaws',
    tag: { 'zh-CN': '找毛病', 'en-US': 'Poke holes' },
    title: { 'zh-CN': '专挑死穴，泼我冷水', 'en-US': 'Find the weak spots and challenge me' },
    desc: {
      'zh-CN': '先别夸，把最容易亏钱、被抄走或中途卡壳的地方直接指出来',
      'en-US': 'Skip the praise — point straight to where this could lose cash, stall, or get copied',
    },
    prompt: {
      'zh-CN': '我打算投 20 万在社区底商开一家 24 小时自助自习室，自己越算越觉得能成，但我怕当局者迷——先别顺着我说，专门挑这套计划最容易亏钱和做不下去的死穴，狠狠泼点冷水。',
      'en-US': 'I plan to invest $30,000 into a 24-hour neighborhood study studio. On paper it looks great, which makes me nervous I have blind spots. Challenge the plan and show me where it breaks first.',
    },
  },
];

export const BILINGUAL_SPARK_STARTERS: readonly BilingualStarter[] = [
  {
    id: 'spark_club',
    tag: { 'zh-CN': '校园点子', 'en-US': 'School Idea' },
    title: { 'zh-CN': '做一个同学会抢着要的小东西', 'en-US': 'Make something classmates love' },
    desc: {
      'zh-CN': '先算清材料费和零花钱够不够，看看大家真的愿意换还是只嘴上夸好',
      'en-US': 'Check supply costs and see if friends really want it before making 50',
    },
    prompt: {
      'zh-CN': '我想在周末做手工定制书签和小徽章，准备拿 200 元零花钱买材料，帮我一起看看同学到底会不会喜欢、怎么先做 5 个试试。',
      'en-US': 'I want to make custom bookmarks and pins with $30 of pocket money for a weekend school fair. Help me check costs and plan a tiny 5-piece test first.',
    },
  },
  {
    id: 'spark_team',
    tag: { 'zh-CN': '小队分工', 'en-US': 'Team Roles' },
    title: { 'zh-CN': '和小伙伴一起干，怎么分工不吵架', 'en-US': 'Split jobs fairly with friends' },
    desc: {
      'zh-CN': '谁画画、谁记账、谁来招呼大家，提前说好规则玩得更开心',
      'en-US': 'Decide who designs, tracks the piggy bank, and talks to visitors before starting',
    },
    prompt: {
      'zh-CN': '我和两个好朋友想一起办一场社区旧书交换加手作义卖，怕到时候有人太累有人偷懒，帮我们定个公平好玩的分工表。',
      'en-US': 'Two friends and I want to run a neighborhood book swap and craft stand. Help us split jobs fairly so everyone has fun and nobody gets stuck doing all the work.',
    },
  },
  {
    id: 'spark_price',
    tag: { 'zh-CN': '小金库算账', 'en-US': 'Piggy-Bank Math' },
    title: { 'zh-CN': '定多少钱才不会贴本？', 'en-US': 'How much should we charge?' },
    desc: {
      'zh-CN': '算清买材料花了多少、卖几个能回本，留出备用零花钱',
      'en-US': 'Count every supply cost, see how many sales pay it back, and protect your savings',
    },
    prompt: {
      'zh-CN': '我们小队做柠檬气泡水摆摊，材料和杯子花了 120 元，不知道定 5 元还是 8 元一杯更合适，帮我们算算怎么不亏本。',
      'en-US': 'Our team spent $25 on lemons, cups, and ice for a weekend stand. Should we charge $2 or $3 per cup so we do not lose money?',
    },
  },
  {
    id: 'spark_compare',
    tag: { 'zh-CN': '二选一', 'en-US': 'Pick a Path' },
    title: { 'zh-CN': '两个周末点子选哪个更好玩？', 'en-US': 'Which weekend idea is better?' },
    desc: {
      'zh-CN': '比一比哪个准备快、花钱少、还能让更多人开心',
      'en-US': 'Compare which one is faster to build, safer on budget, and more fun',
    },
    prompt: {
      'zh-CN': '这个周末我有两个想法：一是教低年级小朋友拼积木，二是帮邻居遛狗和浇花，帮我比一比哪个更安全、更容易做成。',
      'en-US': 'I have two weekend ideas: a mini Lego-building workshop for younger kids, or helping neighbors water plants and walk dogs. Help me compare which is safer and easier to try.',
    },
  },
  {
    id: 'spark_flaws',
    tag: { 'zh-CN': '先找坑', 'en-US': 'Spot Traps' },
    title: { 'zh-CN': '帮我挑挑这个点子哪里会翻车', 'en-US': 'Where could this idea go wrong?' },
    desc: {
      'zh-CN': '提前想想下雨怎么办、没人来怎么办，准备一个小备选方案',
      'en-US': 'Think ahead about rain, low turnout, or tricky rules before the big day',
    },
    prompt: {
      'zh-CN': '我想做一个面向小学生的编程小游戏分享会，请帮我提前挑挑哪里可能会冷场或者做不完，给我准备几个应急小妙招。',
      'en-US': 'I want to host a mini game-making club for kids in my grade. Help me spot what could go wrong and prepare simple backup plans.',
    },
  },
];

export const BILINGUAL_BASELINE_HOLD = {
  id: 'baseline_hold',
  badge: { 'zh-CN': '默认对照基准', 'en-US': 'Baseline Comparison' },
  title: { 'zh-CN': '如果不做这事（守好老本行）', 'en-US': "What if I don't do this (keep my current lane)" },
  desc: {
    'zh-CN': '先拿「维持现状、把钱和精力留在老本行」当标尺对照，看新动作值不值得折腾',
    'en-US': 'Compare your new idea against keeping your cash and focus right where they are today',
  },
  promptPrefix: {
    'zh-CN': '请同时拿「如果不做这事（守好老本行）」当默认对照基准来比：',
    'en-US': "Please also compare this against 'What if I don't do this (keep my current lane)': ",
  },
  standalonePrompt: {
    'zh-CN': '在决定要不要动手之前，我想先以「如果不做这事（守好老本行）」为对照基准算一笔账：如果我不折腾新事，把这笔钱和精力全留给现有老本行，一年后会是什么样？再帮我对比动手做新事到底值不值。',
    'en-US': "Before jumping in, let's compare against 'What if I don't do this (keep my current lane)': if I keep my cash and energy in my current work for the next year, how does that stack up against starting this new move?",
  },
} as const;

export const BILINGUAL_THINKING_TOOLS: Record<
  string,
  { title: Record<UiLocale, string>; subtitle: Record<UiLocale, string>; methodOrigin: Record<UiLocale, string> }
> = {
  ev_tree: {
    title: { 'zh-CN': '走哪条路更划算', 'en-US': 'Which path pays off better' },
    subtitle: {
      'zh-CN': '拖一拖成和不成的可能性，自动算出平均能赚多少',
      'en-US': 'Slide your odds of success to see the average payoff and downside',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 EV 决策树', 'en-US': 'Method origin: Expected Value Tree' },
  },
  seven_hats: {
    title: { 'zh-CN': '一个角度一个角度看（不吵架）', 'en-US': 'One angle at a time (no arguing)' },
    subtitle: {
      'zh-CN': '摆事实 → 凭直觉 → 找死穴 → 看赚头 → 想新招 → 算底账 → 定下一步',
      'en-US': 'Facts → Gut feel → Risks → Upside → Fresh moves → Cash math → Next step',
    },
    methodOrigin: { 'zh-CN': '这个方法叫七顶思考帽', 'en-US': 'Method origin: Six + One Thinking Angles' },
  },
  ccc_cash: {
    title: { 'zh-CN': '垫钱和回款会不会断流', 'en-US': 'Will cash run dry while waiting to get paid' },
    subtitle: {
      'zh-CN': '拉动账期滑块，看哪个月现金会见底',
      'en-US': 'Adjust payout delays and stock days to see which month cash hits bottom',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 CCC 现金循环', 'en-US': 'Method origin: Cash Conversion Cycle' },
  },
  slicing_pie: {
    title: { 'zh-CN': '合伙人怎么分股不伤和气', 'en-US': 'Fair partner split without drama' },
    subtitle: {
      'zh-CN': '按各自真金白银和出力折算，算出不吵架的比例',
      'en-US': 'Weigh real cash and hours put in to calculate a fair share',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Slicing Pie', 'en-US': 'Method origin: Dynamic Equity Split' },
  },
  pre_mortem: {
    title: { 'zh-CN': '假设一年后做砸了，会死在哪', 'en-US': 'If this fails in a year, why did it fail' },
    subtitle: {
      'zh-CN': '先当它已经失败，倒着找四类死因',
      'en-US': 'Assume it already failed and trace back the four likeliest causes',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Pre-Mortem', 'en-US': 'Method origin: Premortem Risk Scan' },
  },
  kano: {
    title: { 'zh-CN': '先砍掉哪些没用功能', 'en-US': 'What to cut before building' },
    subtitle: {
      'zh-CN': '分出“没有会骂人”和“有了才惊喜”的',
      'en-US': 'Separate must-haves from nice extras you can skip in version one',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Kano', 'en-US': 'Method origin: Feature Priority Sorting' },
  },
  seven_powers: {
    title: { 'zh-CN': '别人三个月能不能抄走', 'en-US': 'Can someone copy this in 90 days' },
    subtitle: {
      'zh-CN': '看你手上有没有真的抄不走的东西',
      'en-US': 'Check if you hold anything competitors cannot easily clone',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 7 Powers', 'en-US': 'Method origin: Durable Advantage Check' },
  },
  ansoff: {
    title: { 'zh-CN': '步子是不是迈太大了', 'en-US': 'Are you changing too much at once' },
    subtitle: {
      'zh-CN': '看你同时换了几样东西（客户 / 产品 / 地方）',
      'en-US': 'Count how many things are new at once (buyers, offer, or region)',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Ansoff', 'en-US': 'Method origin: Expansion Risk Matrix' },
  },
  bmc: {
    title: { 'zh-CN': '生意九宫格体检', 'en-US': '9-box business health check' },
    subtitle: {
      'zh-CN': '九个格子填一遍，空的那格就是漏洞',
      'en-US': 'Walk through 9 simple boxes — any empty box is a real gap',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 BMC', 'en-US': 'Method origin: 9-Block Business Canvas' },
  },
  negotiation: {
    title: { 'zh-CN': '提前跟对方分身练一次谈判', 'en-US': 'Practice the tough talk first' },
    subtitle: {
      'zh-CN': '说错了能退回重来，练到你不心虚为止',
      'en-US': 'Rehearse with a partner twin and rewind any turn until you feel ready',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 BATNA / ShadowBox', 'en-US': 'Method origin: Fallback & Roleplay Practice' },
  },
  base_zero: {
    title: { 'zh-CN': '对比：如果不做这事', 'en-US': 'Compare: what if you stay put' },
    subtitle: {
      'zh-CN': '守好现在的老本行，一年后是什么样',
      'en-US': 'See how keeping your current work stacks up over 12 months',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Base-0 机会成本', 'en-US': 'Method origin: Stay-Put Opportunity Baseline' },
  },
  calibration: {
    title: { 'zh-CN': '你过去估得准不准', 'en-US': 'How close were your past guesses' },
    subtitle: {
      'zh-CN': '已自动按你以往的乐观程度，留出了安全余量',
      'en-US': 'Automatically adds a safety cushion based on past predictions',
    },
    methodOrigin: { 'zh-CN': '这个方法叫 Brier 校准', 'en-US': 'Method origin: Forecast Accuracy Tracking' },
  },
};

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
      brandTitle: '源策 · 成人决策版',
      brandSubtitle: '多人一起想清大事、算清账本、拆透风险的决策工作台',
      editionSwitchLabel: '当前：成人决策',
      cuaHelperName: '看屏小助手',
      cuaActionBadge: '自动整理屏幕数据与辅助核查',
      jurisdictionPackNote: '本地优先：自动隐去真名真账，可随时切纯本机断网模式',
      views: {
        studio: '思考讨论',
        collab: '多人协作室',
        roadshow: '汇报简报',
      },
      sections: {
        grillGate: '先聊透核心前提再开辩',
        chiefTelemetry: '总管汇总与背后依据',
        hardGateSeats: '合同、财税、合规与技术把关',
        sevenHatsAndSwarm: '多角度讨论与买家探风',
        quantAndPnl: '12 个月现金流与回本试算',
        whiteboardAndMeeting: '多人同房讨论与底牌盲投',
        executionAndFilm: '48 小时最小验证行动卡',
        rsiEvolution: '跨项目历史准头自动校准',
      },
      metaphors: {
        capex: '一次性启动投入',
        opex: '每月固定开销',
        runway: '账上现金能撑几个月',
        sharpeAndKelly: '回报把握与建议投入上限',
        legalAndIp: '合同、税务与合规底线',
        verdictCore: '可以做',
        verdictOption: '先别重投，小步试水',
        verdictWatch: '先观望',
        verdictVeto: '有人坚决反对，先别动',
      },
    },
    'zh-TW': {
      brandTitle: '源策 · 成人決策版',
      brandSubtitle: '多人一起想清大事、算清帳本、拆透風險的決策工作台',
      editionSwitchLabel: '目前：成人決策',
      cuaHelperName: '看螢幕小助手',
      cuaActionBadge: '自動整理畫面數據與輔助核查',
      jurisdictionPackNote: '本機優先：自動隱去真名真帳，可隨時切純本機斷網模式',
      views: {
        studio: '思考討論',
        collab: '多人協作室',
        roadshow: '彙報簡報',
      },
      sections: {
        grillGate: '先聊透核心前提再開辯',
        chiefTelemetry: '總管彙總與背後依據',
        hardGateSeats: '合約、財稅、合規與技術把關',
        sevenHatsAndSwarm: '多角度討論與買家探風',
        quantAndPnl: '12 個月現金流與回本試算',
        whiteboardAndMeeting: '多人同房討論與底牌盲投',
        executionAndFilm: '48 小時最小驗證行動卡',
        rsiEvolution: '跨專案歷史準頭自動校準',
      },
      metaphors: {
        capex: '一次性啟動投入',
        opex: '每月固定開銷',
        runway: '帳上現金能撐幾個月',
        sharpeAndKelly: '回報把握與建議投入上限',
        legalAndIp: '合約、稅務與合規底線',
        verdictCore: '可以做',
        verdictOption: '先別重投，小步試水',
        verdictWatch: '先觀望',
        verdictVeto: '有人堅決反對，先別動',
      },
    },
    'en-US': {
      brandTitle: 'ArkheOS · Adult Pro',
      brandSubtitle: 'Think clearly together, stress-test assumptions, and check real cash before committing',
      editionSwitchLabel: 'Mode: Adult Pro',
      cuaHelperName: 'Screen Helper',
      cuaActionBadge: 'Reads screen numbers and helps verify facts',
      jurisdictionPackNote: 'Local-first privacy: auto-hides real names and figures, or switch to offline-only anytime',
      views: {
        studio: 'Thinking Room',
        collab: 'Live Team Room',
        roadshow: 'Shareable Brief',
      },
      sections: {
        grillGate: 'Clarify key assumptions before debating',
        chiefTelemetry: 'Plain summary with full sources',
        hardGateSeats: 'Legal, tax, rules, and build checks',
        sevenHatsAndSwarm: 'Multi-angle debate and buyer pulse',
        quantAndPnl: '12-month cash flow and payback math',
        whiteboardAndMeeting: 'Multiplayer chat and blind voting',
        executionAndFilm: '48-hour small-step test plan',
        rsiEvolution: 'Cross-project prediction accuracy',
      },
      metaphors: {
        capex: 'Upfront setup cost',
        opex: 'Monthly fixed cost',
        runway: 'Months your cash lasts',
        sharpeAndKelly: 'Payoff odds and safe budget cap',
        legalAndIp: 'Contracts, taxes, and must-pass rules',
        verdictCore: 'Go ahead',
        verdictOption: 'Start with a small test',
        verdictWatch: 'Wait and watch',
        verdictVeto: 'Hold off — major red flag',
      },
    },
  },
  spark: {
    'zh-CN': {
      brandTitle: '源策 · 少年思考',
      brandSubtitle: '面向 9–12 岁少年小队的真实点子探索、小金库算账与分工协作工坊',
      editionSwitchLabel: '当前：少年思考',
      cuaHelperName: '启发小导师',
      cuaActionBadge: '一步步启发思考，绝不代写答案',
      jurisdictionPackNote: '少年纯净模式已开启：温和引导、安全过滤、鼓励自己动手验证',
      views: {
        studio: '点子实验室',
        collab: '小队讨论房',
        roadshow: '少年展示台',
      },
      sections: {
        grillGate: '第一步：先把想做的事说清楚',
        chiefTelemetry: '小管家总结卡',
        hardGateSeats: '公平、安全与小金库裁判团',
        sevenHatsAndSwarm: '换七个角度看点子',
        quantAndPnl: '小金库续航算账器',
        whiteboardAndMeeting: '小队讨论与真心话投票',
        executionAndFilm: '周末 48 小时小小实验单',
        rsiEvolution: '小队成长记录本',
      },
      metaphors: {
        capex: '一开始买材料要花多少',
        opex: '每月补给花多少',
        runway: '小金库还能撑几个月',
        sharpeAndKelly: '建议最多拿多少零花钱试水',
        legalAndIp: '安全守规矩与原创保护',
        verdictCore: '满格能量 · 组队开干',
        verdictOption: '周末先小试一下',
        verdictWatch: '存进灵感宝箱再等等',
        verdictVeto: '先停一下 · 换个更安全的点子',
      },
    },
    'zh-TW': {
      brandTitle: '源策 · 少年思考',
      brandSubtitle: '面向 9–12 歲少年小隊的真實點子探索、小金庫算帳與分工協作工坊',
      editionSwitchLabel: '目前：少年思考',
      cuaHelperName: '啟發小導師',
      cuaActionBadge: '一步步啟發思考，絕不代寫答案',
      jurisdictionPackNote: '少年純淨模式已開啟：溫和引導、安全過濾、鼓勵動手驗證',
      views: {
        studio: '點子實驗室',
        collab: '小隊討論房',
        roadshow: '少年展示台',
      },
      sections: {
        grillGate: '第一步：先把想做的事說清楚',
        chiefTelemetry: '小管家總結卡',
        hardGateSeats: '公平、安全與小金庫裁判團',
        sevenHatsAndSwarm: '換七個角度看點子',
        quantAndPnl: '小金庫續航算帳器',
        whiteboardAndMeeting: '小隊討論與真心話投票',
        executionAndFilm: '週末 48 小時小小實驗單',
        rsiEvolution: '小隊成長記錄本',
      },
      metaphors: {
        capex: '一開始買材料要花多少',
        opex: '每月補給花多少',
        runway: '小金庫還能撐幾個月',
        sharpeAndKelly: '建議最多拿多少零用錢試水',
        legalAndIp: '安全守規矩與原創保護',
        verdictCore: '滿格能量 · 組隊開幹',
        verdictOption: '週末先小試一下',
        verdictWatch: '存進靈感寶箱再等等',
        verdictVeto: '先停一下 · 換個更安全的點子',
      },
    },
    'en-US': {
      brandTitle: 'ArkheOS · Youth Spark',
      brandSubtitle: 'Friendly problem lab, piggy-bank math, and team roles for young builders (ages 9–12)',
      editionSwitchLabel: 'Mode: Youth Spark',
      cuaHelperName: 'Idea Coach',
      cuaActionBadge: 'Step-by-step hints — never writes your work for you',
      jurisdictionPackNote: 'Youth Safe Mode active: clear guidance, safe checks, and hands-on weekend tests',
      views: {
        studio: 'Idea Lab',
        collab: 'Squad Room',
        roadshow: 'Show & Tell',
      },
      sections: {
        grillGate: 'Step 1: Spot the real problem first',
        chiefTelemetry: 'Squad Guide summary',
        hardGateSeats: 'Fair-play, safety, and budget helpers',
        sevenHatsAndSwarm: 'Look from 7 fresh angles',
        quantAndPnl: 'Piggy-bank math checker',
        whiteboardAndMeeting: 'Team chat and honest blind vote',
        executionAndFilm: 'Weekend 48-hour mini test',
        rsiEvolution: 'Squad learning journal',
      },
      metaphors: {
        capex: 'Starter supplies cost',
        opex: 'Monthly refill cost',
        runway: 'Months your piggy bank lasts',
        sharpeAndKelly: 'Safe pocket-money test limit',
        legalAndIp: 'Safety rules and original work check',
        verdictCore: 'Full power — start building!',
        verdictOption: 'Try a tiny weekend test first',
        verdictWatch: 'Save in the idea box for later',
        verdictVeto: 'Pause — let us pick a safer plan',
      },
    },
  },
};

export interface BilingualCollabM40Copy {
  whiteboard: {
    buttonLabel: string;
    title: string;
    expand: string;
    collapse: string;
    close: string;
    loading: string;
    readOnlyBanner: string;
    askAdvisors: string;
    askingAdvisors: string;
    analyzedToast: string;
    analyzeFallbackToast: string;
    emptyBoardHint: string;
    templateInsertedToast: string;
    templatesLabel: string;
    onlineLabel: string;
    offlineBadge: string;
    liveBadge: string;
    reconnectingBadge: string;
    templates: {
      business_grid: { title: string; subtitle: string };
      pros_risks_wall: { title: string; subtitle: string };
      customer_journey: { title: string; subtitle: string };
    };
  };
  voice: {
    pillLabel: string;
    joinCall: string;
    leaveCall: string;
    mute: string;
    unmute: string;
    shareScreen: string;
    stopSharing: string;
    screenPreviewTitle: string;
    expandPreview: string;
    shrinkPreview: string;
    micDeniedNotice: string;
    screenDeniedNotice: string;
    inCallLabel: string;
    speakingLabel: string;
    readyHint: string;
    mutedBadge: string;
  };
  ledgerSync: {
    updatedBy: string;
    readOnlyNotice: string;
    liveSyncedBadge: string;
  };
}

/** M4.0 多人实时协同白板、语音开会、共享屏幕与算账滑块联动双语文案（100% 极简大白话，零技术黑话） */
export const BILINGUAL_COLLAB_M40: Record<UiLocale, BilingualCollabM40Copy> = {
  'zh-CN': {
    whiteboard: {
      buttonLabel: '协同白板',
      title: '多人协同白板',
      expand: '宽幅画板',
      collapse: '收窄画板',
      close: '收起白板',
      loading: '正在打开协同白板…',
      readOnlyBanner: '旁听中，房主放行后可一起画',
      askAdvisors: '让顾问团看这张白板',
      askingAdvisors: '正在发给顾问团看…',
      analyzedToast: '已把白板内容交给顾问团点评',
      analyzeFallbackToast: '已把白板里的文字便签整理进聊天室，方便顾问团一起看',
      emptyBoardHint: '先在白板上写几张便签或点一个模板，再让顾问团点评',
      templateInsertedToast: '已放进白板，双击任意卡片就能改字',
      templatesLabel: '一键放模板',
      onlineLabel: '人同看',
      offlineBadge: '本机草稿',
      liveBadge: '实时同步中',
      reconnectingBadge: '重连中…',
      templates: {
        business_grid: {
          title: '九宫格生意画布',
          subtitle: '9 个格子把客户、卖点、收钱和开销摆清楚',
        },
        pros_risks_wall: {
          title: '支持 vs 风险便签墙',
          subtitle: '一边贴看好理由，一边贴顾虑，底下写怎么小步试',
        },
        customer_journey: {
          title: '客户怎么掏钱流程图',
          subtitle: '从看到你到愿意复购，一步步找哪里最容易流失',
        },
      },
    },
    voice: {
      pillLabel: '语音开会',
      joinCall: '加入语音',
      leaveCall: '离开语音',
      mute: '静音',
      unmute: '开麦',
      shareScreen: '共享屏幕',
      stopSharing: '停止共享',
      screenPreviewTitle: '屏幕共享画面',
      expandPreview: '放大画面',
      shrinkPreview: '缩小画面',
      micDeniedNotice: '未开启麦克风，你可以继续打字或画白板',
      screenDeniedNotice: '未开启屏幕共享，你可以继续打字或画白板',
      inCallLabel: '人在麦',
      speakingLabel: '正在说话',
      readyHint: '同房成员点一下就能边聊边画白板，不开麦也能照常打字',
      mutedBadge: '已静音',
    },
    ledgerSync: {
      updatedBy: '{name} 刚刚调整了数字',
      readOnlyNotice: '只读旁听中：实时看同房调整数字，房主放行后可一起拉滑块',
      liveSyncedBadge: '多人联动中',
    },
  },
  'en-US': {
    whiteboard: {
      buttonLabel: 'Whiteboard',
      title: 'Shared Whiteboard',
      expand: 'Wide view',
      collapse: 'Compact view',
      close: 'Close board',
      loading: 'Opening whiteboard...',
      readOnlyBanner: 'View only until host enables editing',
      askAdvisors: 'Ask Advisors About Board',
      askingAdvisors: 'Sending board to advisors...',
      analyzedToast: 'Shared the board with the advisors for feedback',
      analyzeFallbackToast: 'Sent the board notes into the discussion for the advisors',
      emptyBoardHint: 'Add a few sticky notes or pick a starter layout first',
      templateInsertedToast: 'Added to the board — double-click any card to edit',
      templatesLabel: 'Quick layouts',
      onlineLabel: 'viewing',
      offlineBadge: 'Local draft',
      liveBadge: 'Live sync',
      reconnectingBadge: 'Reconnecting...',
      templates: {
        business_grid: {
          title: 'Business Model Grid',
          subtitle: '9 clear boxes for buyers, offer, pricing, and costs',
        },
        pros_risks_wall: {
          title: 'Pros & Risks Wall',
          subtitle: 'Group reasons to go, key worries, and next small test',
        },
        customer_journey: {
          title: 'Customer Journey',
          subtitle: 'Follow how a buyer finds you, tries it, pays, and returns',
        },
      },
    },
    voice: {
      pillLabel: 'Voice Call',
      joinCall: 'Join voice',
      leaveCall: 'Leave call',
      mute: 'Mute',
      unmute: 'Unmute',
      shareScreen: 'Share Screen',
      stopSharing: 'Stop sharing',
      screenPreviewTitle: 'Shared Screen',
      expandPreview: 'Expand',
      shrinkPreview: 'Compact',
      micDeniedNotice: 'Microphone is off — you can still type or use the whiteboard',
      screenDeniedNotice: 'Screen sharing was not started — you can keep chatting or drawing',
      inCallLabel: 'in call',
      speakingLabel: 'Speaking',
      readyHint: 'Talk live with everyone in this room while sketching or running numbers',
      mutedBadge: 'Muted',
    },
    ledgerSync: {
      updatedBy: '{name} updated the numbers',
      readOnlyNotice: 'View only: watching live number changes until host enables editing',
      liveSyncedBadge: 'Live sync',
    },
  },
};
