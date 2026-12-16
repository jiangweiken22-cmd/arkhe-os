// 经管学科经典理论、中外真实正反商业案例与智能体反阿谀博弈策略知识库
import type { InquiryKind, SeatId } from '@arkhe/shared-contracts';
import { extractTerms } from './gates.js';

interface NodeFsLike {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
}

interface NodePathLike {
  resolve(...paths: string[]): string;
}

function getNodeRuntime(): {
  fs: NodeFsLike;
  path: NodePathLike;
  env: Record<string, string | undefined>;
  cwd: () => string;
} | null {
  const proc = (globalThis as {
    process?: {
      getBuiltinModule?: (id: string) => unknown;
      env?: Record<string, string | undefined>;
      cwd?: () => string;
    };
  }).process;
  if (!proc || typeof proc.getBuiltinModule !== 'function') return null;
  const fs = proc.getBuiltinModule('node:fs') as NodeFsLike | undefined;
  const path = proc.getBuiltinModule('node:path') as NodePathLike | undefined;
  if (!fs || !path || typeof proc.cwd !== 'function') return null;
  return { fs, path, env: proc.env ?? {}, cwd: () => proc.cwd!() };
}

export interface BusinessFramework {
  id: string;
  name: string;
  academicOrigin: string;
  kinds: InquiryKind[];
  keywords: string[];
  quantitativeRule: string;
  diagnosticAngle: string;
}

export interface BusinessCase {
  id: string;
  kind: InquiryKind;
  title: string;
  polarity: 'positive' | 'negative';
  industry: string;
  keywords: string[];
  benchmarkMetrics: string;
  failureOrSuccessMechanism: string;
  sourceCitation: string;
}

export interface AgentDebateOperator {
  id: string;
  name: string;
  origin: string;
  kinds: InquiryKind[];
  keywords: string[];
  protocolRule: string;
}

export interface MatchedFrameworkSummary {
  id: string;
  name: string;
  academicOrigin: string;
  quantitativeRule: string;
  diagnosticAngle: string;
  relevanceScore: number;
}

export interface ReferenceCaseSummary {
  id: string;
  kind: InquiryKind;
  title: string;
  polarity: 'positive' | 'negative';
  industry: string;
  benchmarkMetrics: string;
  failureOrSuccessMechanism: string;
  sourceCitation: string;
  relevanceScore: number;
}

export interface ExtraCorpusPayload {
  frameworks?: BusinessFramework[];
  cases?: BusinessCase[];
  debateOperators?: AgentDebateOperator[];
}

export interface KnowledgeMatchInput {
  idea: string;
  kind?: InquiryKind;
  answers?: readonly string[];
  topK?: number;
  extraCorpusPath?: string;
}

export interface KnowledgeMatchResult {
  frameworks: MatchedFrameworkSummary[];
  cases: ReferenceCaseSummary[];
  debateOperators: AgentDebateOperator[];
  corpusStats: {
    totalFrameworks: number;
    totalCases: number;
    extraLoaded: boolean;
  };
}

/** 内置 20 个高密度经管学科经典理论与定量红线框架 */
export const BUSINESS_FRAMEWORKS: readonly BusinessFramework[] = [
  {
    id: 'fw-bmc-9',
    name: '商业模式九宫格（Business Model Canvas）',
    academicOrigin: 'Alexander Osterwalder & Yves Pigneur《Business Model Generation》(2010)',
    kinds: ['venture', 'strategy', 'pricing'],
    keywords: ['商业模式', '九宫格', '价值主张', '客户细分', '渠道', '收入来源', '成本结构', '关键合作', '门店', '开店', '创业', '立项', '自习室', '咖啡', '餐饮'],
    quantitativeRule: '右侧收入来源毛利贡献必须 >= 左侧固定成本结构 × 1.25；9 个模块中核心假设未验证盲区 <= 2 格方可重投入。',
    diagnosticAngle: '检查价值主张、获客渠道与成本结构三格之间是否存在隐性张力（如高获客成本搭配低复购客单价）。',
  },
  {
    id: 'fw-lean-canvas',
    name: '精益画布与最小可行证伪（Lean Canvas & MVP）',
    academicOrigin: 'Ash Maurya《Running Lean》(2012) / Eric Ries《The Lean Startup》(2011)',
    kinds: ['venture', 'personal', 'other'],
    keywords: ['精益', 'MVP', '试点', '最小可行', '证伪', '预售', '验证', '冷启动', '副业', '试水', '开一家', '立项', '新品'],
    quantitativeRule: '在投入超过 15% 启动资金前，必须用 <= 2 周时间与 <= 5% 预算拿到真实付费意向/定金（付费转化率 >= 3%）。',
    diagnosticAngle: '先拆出最致命的「风险最高假设」（通常是真痛点与付费意愿），拒绝未经真金白银验证就重资产投入。',
  },
  {
    id: 'fw-porter-5-forces',
    name: '波特五力竞争模型（Porter Five Forces）',
    academicOrigin: 'Michael E. Porter, Harvard Business Review (1979 / 2008)',
    kinds: ['venture', 'strategy', 'pricing'],
    keywords: ['竞争', '对手', '替代品', '供应商', '议价', '壁垒', '进入门槛', '红海', '价格战', '行业', '赛道', '加盟'],
    quantitativeRule: '若进入门槛低 + 替代品切换成本为 0 + 上游房东/平台抽成 > 25%，行业长期净利率中位数通常 <= 5%。',
    diagnosticAngle: '重点核查买方与上游（平台流量/房东/核心供应商）的议价权是否会把大部分利润抽干。',
  },
  {
    id: 'fw-porter-value-chain',
    name: '波特价值链分析（Value Chain Analysis）',
    academicOrigin: 'Michael E. Porter《Competitive Advantage》(1985)',
    kinds: ['venture', 'strategy', 'hire'],
    keywords: ['价值链', '交付', '履约', '供应链', '外包', '自研', '采购', '生产', '配送', '分装', '产能', '毛利'],
    quantitativeRule: '非核心差异化环节应优先外包以将固定成本转为可变成本，核心瓶颈环节利润占比应 >= 60%。',
    diagnosticAngle: '区分哪些环节创造客户愿付溢价的核心价值，哪些环节只是纯消耗人力的搬砖成本。',
  },
  {
    id: 'fw-jtbd',
    name: '待办任务理论（Jobs To Be Done）',
    academicOrigin: 'Clayton M. Christensen《Competing Against Luck》(2016)',
    kinds: ['venture', 'pricing', 'strategy'],
    keywords: ['痛点', '需求', '客户', '用户', '替代品', '场景', '复购', '为什么买', '家长', '写字楼', '自习', '咖啡', 'AI'],
    quantitativeRule: '新方案相比客户当前「雇佣」的替代品，在时间/成本/效果主维度上需具备 >= 2 倍感知优势，否则难以跨过切换惯性。',
    diagnosticAngle: '别问用户“喜不喜欢”，问“你今天为了完成这个任务花了多少钱、受了什么气，换掉旧方案要付出什么麻烦”。',
  },
  {
    id: 'fw-disruptive-innovation',
    name: '颠覆式创新与低端切入（Disruptive Innovation）',
    academicOrigin: 'Clayton M. Christensen《The Innovator’s Dilemma》(1997)',
    kinds: ['strategy', 'venture'],
    keywords: ['颠覆', '低端', '细分', '切入', '大厂', '巨头', '差异化', '边缘市场', '非消费', '转型', '升级'],
    quantitativeRule: '小团队切入巨头忽视的非消费/低端边缘场景时，单客服务成本需低于在位者 40% 以上才能存活并向上演进。',
    diagnosticAngle: '核查切入点是否真的是大厂不愿做（因侵蚀其高毛利主业）的细分，而非正面硬刚大厂主航道。',
  },
  {
    id: 'fw-7-powers',
    name: '《7 Powers》七大护城河框架',
    academicOrigin: 'Hamilton Helmer《7 Powers: The Foundations of Business Strategy》(2016)',
    kinds: ['strategy', 'venture', 'pricing'],
    keywords: ['护城河', '壁垒', '规模经济', '网络效应', '反定位', '转换成本', '品牌', '独有资源', '流程能力', '差异化', '垄断', '复购'],
    quantitativeRule: '必须明确至少 1 项「收益（Benefit）+ 障碍（Barrier）」兼备的结构性壁垒；缺乏壁垒时稳态毛利将被竞争压至资本成本线。',
    diagnosticAngle: '逐项核验是否存在真实转换成本、反定位（Counter-Positioning）或网络效应，防止把“短期先发/功能领先”误当成护城河。',
  },
  {
    id: 'fw-unit-economics',
    name: '单位经济模型（Unit Economics: LTV / CAC）',
    academicOrigin: 'David Skok / SaaS & Consumer Growth Accounting Standard',
    kinds: ['venture', 'pricing', 'strategy'],
    keywords: ['单位经济', 'LTV', 'CAC', '获客成本', '复购', '客单价', '毛利', '投流', '买量', '广告', '转化率', '留存', '回本', '月卡', '会员'],
    quantitativeRule: '健康红线：LTV / CAC >= 3.0，CAC 毛利回本周期 <= 12 个月（消费品 <= 3 个月），单均边际贡献率（CM1）必须 > 0。',
    diagnosticAngle: '严防「单均亏损靠规模摊薄」幻觉：先算清扣掉获客、履约、退货和税费后每一单到底赚不赚钱。',
  },
  {
    id: 'fw-rule-of-40-burn',
    name: 'SaaS Rule of 40 与烧钱倍数（Burn Multiple）',
    academicOrigin: 'Brad Feld (2015) / David Sacks Craft Ventures (2020)',
    kinds: ['strategy', 'venture', 'pricing'],
    keywords: ['SaaS', 'ARR', '订阅', '烧钱', '增长', '续费', 'NDR', '留存', 'B2B', 'AI', '软件', '现金流', '亏损'],
    quantitativeRule: 'Rule of 40：年营收增速% + 自由现金流利润率% >= 40%；Burn Multiple = 净现金消耗 / 净新增 ARR，优秀 <= 1.0x，警戒线 > 2.0x。',
    diagnosticAngle: '检查增长是不是靠高额烧钱和定制外包硬撑出来的；Burn Multiple > 2x 说明产品尚未形成自然拉动。',
  },
  {
    id: 'fw-slicing-pie',
    name: '《Slicing Pie》动态股权模型',
    academicOrigin: 'Mike Moyer《Slicing Pie: Funding Your Company Without Funds》(2012)',
    kinds: ['equity', 'hire'],
    keywords: ['股权', '股份', '合伙人', '合伙', '出资', '激励', '动态股权', '干股', '实股', '分红', '底薪', '折价', '贡献', '技术合伙人'],
    quantitativeRule: '未付现金风险权重 4×、未付薪酬/时间风险权重 2×，按实际承担风险的「切片占比」动态核算股权，杜绝拍脑袋平分（50/50）。',
    diagnosticAngle: '拆清各方到底出了多少真金白银（4×）和降薪时间（2×），避免「出大钱的人和没降薪的兼职平分股份」埋下散伙雷。',
  },
  {
    id: 'fw-vesting-cliff',
    name: '创始合伙人 4 年成熟期（1 年 Cliff）与离职回购机制',
    academicOrigin: 'Y Combinator / NVCA Standard Founder Stock Purchase Agreement',
    kinds: ['equity', 'hire'],
    keywords: ['成熟期', 'vesting', 'cliff', '悬崖', '回购', '退出', '离职', '股权', '股份', '期权', '分红权', '表决权', '章程', '合伙人', '激励'],
    quantitativeRule: '标配 4 年成熟期 + 1 年 Cliff（满 1 年兑现 25%，此后按月 1/48 兑现）；未成熟股份一律按原出资额或净资产低价强制回购。',
    diagnosticAngle: '任何股份/分红权安排若不写进公司章程与回购协议、不设 1 年悬崖与过错退出条款，合伙人干满 3 个月离开就能白拿股权。',
  },
  {
    id: 'fw-van-westendorp-pricing',
    name: 'Van Westendorp 价格敏感度区间与分层价值定价',
    academicOrigin: 'Peter van Westendorp (1976) / Thomas Nagle《The Strategy and Tactics of Pricing》',
    kinds: ['pricing', 'venture'],
    keywords: ['定价', '价格', '客单价', '涨价', '降价', '套餐', '会员', '订阅', '付费包', '收费', '测价', '分级', '打折'],
    quantitativeRule: '通过四问锁定可接受价格带 [PMC, PME] 与最优价 OPP；采用 Good-Better-Best 三档锚定，核心档毛利率 >= 65%（软件）或 >= 50%（服务/消费）。',
    diagnosticAngle: '避免按成本加成拍脑袋定死单一价格，先用三档价值锚定与小样本真实预售测出客户的支付意愿天花板。',
  },
  {
    id: 'fw-china-vat-rebate',
    name: '中国增值税进项专票抵扣链与渠道返佣税负倒挂核算',
    academicOrigin: '中国现行《增值税暂行条例》与《企业所得税法》财税实务框架',
    kinds: ['pricing', 'venture', 'strategy'],
    keywords: ['增值税', '专票', '发票', '进项', '销项', '返佣', '渠道', '代理', '佣金', '税务', '税负', '税后', '毛利', '个体户', '公转私', '分账'],
    quantitativeRule: '一般纳税人 13%/6% 销项若缺合规进项专票抵扣，且无票返佣无法在 25% 企业所得税前扣除，渠道返佣超过 20% 极易导致税后净利转负。',
    diagnosticAngle: '必须逐笔核对「资金流、合同流、发票流」三流一致，绝不能把名义毛利当成税后真利润，警惕高返佣渠道吃光利润并触发稽查红线。',
  },
  {
    id: 'fw-cash-runway-ccc',
    name: '营运资金账期错配与 6 个月现金流安全垫定律',
    academicOrigin: 'Corporate Finance Working Capital Management (Richards & Laughlin CCC, 1980)',
    kinds: ['venture', 'strategy', 'equity', 'hire'],
    keywords: ['现金流', '账期', '回款', '垫资', '安全垫', '底薪', '固定成本', '租金', '预算', '止损', '资金链', '亏', '周转'],
    quantitativeRule: '现金周转期 CCC = DIO + DSO - DPO；账面自由现金储备必须 >= 6 个月零收入刚性开销（房租+底薪+社保），止损线 <= 自由现金 25%。',
    diagnosticAngle: '很多“账面盈利”的项目死于账期错配（先垫房租/底薪/货款、60-90 天后才回款），先算最坏情况下的现金流断档月。',
  },
  {
    id: 'fw-hiring-roi-90d',
    name: '关键岗位招聘 ROI 与 90 天止损准则',
    academicOrigin: 'Brad Smart《Topgrading》/ Michael Watkins《The First 90 Days》(2003)',
    kinds: ['hire', 'equity', 'strategy'],
    keywords: ['招聘', '招人', '全职', '兼职', '外包', '薪资', '底薪', '高管', '空降', '销售', '组织', '汇报线', '团队', '录用', 'offer', '裁员'],
    quantitativeRule: '全职员工综合用工成本 = 税前薪资 × 1.35~1.45；90 天内若未达成明确量化交付里程碑，必须果断止损（错雇隐性代价为年薪 1.5–2×）。',
    diagnosticAngle: '在需求与打法未定型前，优先用项目制外包/兼职顾问验证瓶颈，避免过早背上刚性底薪与错误高管期权。',
  },
  {
    id: 'fw-ansoff-matrix',
    name: '安索夫增长矩阵（Ansoff Growth Matrix）',
    academicOrigin: 'H. Igor Ansoff, Harvard Business Review (1957)',
    kinds: ['strategy', 'venture'],
    keywords: ['增长', '扩张', '转型', '新品', '新市场', '出海', '多元化', '聚焦', '收缩', '砍掉', '二选一', '方向'],
    quantitativeRule: '风险阶梯：市场渗透(1×) < 产品开发/市场开发(2×) < 多元化(4×)；资源受限时严禁同时押注新产品 + 新客群的右上角盲区。',
    diagnosticAngle: '识别提案是否在不经意间滑入了“新产品 × 新市场”的双重不确定象限，迫使团队选一个已知锚点。',
  },
  {
    id: 'fw-blue-ocean-errc',
    name: '蓝海 ERRC 四步动作框架（剔除-减少-增加-创造）',
    academicOrigin: 'W. Chan Kim & Renée Mauborgne《Blue Ocean Strategy》(2005)',
    kinds: ['strategy', 'venture', 'pricing'],
    keywords: ['蓝海', '差异化', '砍掉', '精简', '重构', '定位', '体验', '成本', '红海', '创新', '模式'],
    quantitativeRule: '每「增加/创造」1 项高成本体验，必须同步「剔除/减少」至少 1 项行业惯性冗余成本，确保总成本曲线下移 >= 20%。',
    diagnosticAngle: '防止“既要高端体验、又要极低价格”的愿望清单，逼出明确愿意放弃的行业标配项。',
  },
  {
    id: 'fw-two-way-door',
    name: '贝叶斯单向门 / 双向门可逆决策原则',
    academicOrigin: 'Jeff Bezos Amazon Shareholder Letter (2015) & Bayesian Decision Theory',
    kinds: ['strategy', 'personal', 'other', 'hire', 'equity'],
    keywords: ['可逆', '不可逆', '单向门', '双向门', '辞职', '裸辞', '买房', '读博', '加盟', '转行', '试错', '止损', '退路', '机会成本', '决策', '取舍'],
    quantitativeRule: '双向门（损失 <= 10% 净资产或 <= 3 个月时间）应 70% 信息即快试；单向门（实股工商变更/长租约/裸辞重投）必须走小成本可逆实验拆解。',
    diagnosticAngle: '先定性这是单向门还是双向门：能改成 4 周低成本双向门试水的，绝不要直接一脚踏进不可逆承诺。',
  },
  {
    id: 'fw-premortem-base-rate',
    name: '事前验尸与外部视角基率纠偏（Pre-Mortem & Outside View）',
    academicOrigin: 'Gary Klein (HBR, 2007) / Daniel Kahneman《Thinking, Fast and Slow》(2011)',
    kinds: ['venture', 'strategy', 'personal', 'other'],
    keywords: ['风险', '失败', '盲点', '概率', '基率', '复盘', '翻车', '假设', '乐观', '计划', '目标', '安排'],
    quantitativeRule: '内部计划普遍存在 30%–50% 成本低估与工期低估（计划谬误）；必须先锚定同类项目行业失败基率，再倒推最可能致死的 2 个因子。',
    diagnosticAngle: '假设 12 个月后该项目彻底失败，反推最可能击穿它的那条隐含前提是什么，而非顺着乐观蓝图做线性外推。',
  },
  {
    id: 'fw-cold-start-cohort',
    name: '双边网络冷启动与留存同期群分析（Cohort & Cold Start）',
    academicOrigin: 'Andrew Chen《The Cold Start Problem》(2021)',
    kinds: ['venture', 'strategy', 'pricing'],
    keywords: ['社区', '平台', '俱乐部', '黑客松', '双边', '撮合', '冷启动', '留存', '复购', '活跃', '小程序', '社群', '增长'],
    quantitativeRule: '原子网络（Atomic Network）最小密度必须能在局部自循环；次月留存率 < 25% 时禁止规模化投放拉新。',
    diagnosticAngle: '先锁定最小可自循环的“原子社群”（例如 30–50 个高粘性种子用户），而不是一上来铺大盘子导致漏斗空转。',
  },
];

/** 内置 26 个覆盖全部 7 类 InquiryKind 的中外真实正反商业案例库 */
export const BUSINESS_CASES: readonly BusinessCase[] = [
  // ---- equity (4 cases: 2 negative, 2 positive) ----
  {
    id: 'case-equity-neg-5050-unvested',
    kind: 'equity',
    title: '出资 80% 创始人与技术合伙人平分股份且无成熟期致僵局散伙（西少爷 / 泡面吧式经典教训）',
    polarity: 'negative',
    industry: '早期消费与互联网创业',
    keywords: ['股权', '股份', '平分', '出资', '成熟期', '合伙人', '散伙', '技术合伙人', '退出', '激励', '干股', '表决权'],
    benchmarkMetrics: '无 Cliff / 4 年成熟期的平分股权项目，24 个月内因贡献失衡触发治理僵局概率 > 40%。',
    failureOrSuccessMechanism: '早期凭交情直接工商登记大比例实股，未约定 4 年成熟期、全职投入义务与离职低价回购条款；当一方减少投入或中途退出时，带走巨额“死股”导致后续融资与利润分配全面停摆。',
    sourceCitation: '中国早期创业股权治理公开案例汇编 / Y Combinator Co-Founder Equity Mistakes (2014-2023)',
  },
  {
    id: 'case-equity-neg-parttime-profit-drain',
    kind: 'equity',
    title: '兼职技术团队拿高额利润分成 + 课时费 + 实股导致现金流被抽干',
    polarity: 'negative',
    industry: '少儿编程与科技教育',
    keywords: ['利润分成', '课时费', '底薪', '兼职', '技术合伙人', '激励', '黑客松', '俱乐部', '分红权', '股份', '绑定'],
    benchmarkMetrics: '教育/俱乐部业态稳态税前净利率仅 15%–25%；前端叠加课时费 + 20% 利润分成易使实际人力成本率突破 55% 红线。',
    failureOrSuccessMechanism: '在未验证营收规模与净利口径前，同时允诺高现金抽成、底薪与高比例实股，且未区分「税后可分配利润」与「毛利」，导致公司账面微利甚至亏损时仍被迫持续失血分钱，且兼职方随时可抽身。',
    sourceCitation: '教培与科技营地行业运营基准报告 / 早期合伙激励实务反例',
  },
  {
    id: 'case-equity-pos-dual-track-vesting',
    kind: 'equity',
    title: '中高底薪 + 里程碑绩效 + 股分分离（分红权/实股解耦 + 4 年成熟期）稳定核心技术团',
    polarity: 'positive',
    industry: 'AI 教育与科技初创企业',
    keywords: ['底薪', '绩效', '分红权', '股份', '分离', '成熟期', '章程', '技术合伙人', '绑定', '激励', '全职', '回购'],
    benchmarkMetrics: '核心技术合伙人池 10%–20%（4 年成熟 + 1 年 Cliff），搭配 5%–10% 税后超额利润虚拟分红池，兼顾短期安全感与长期控股权洁净。',
    failureOrSuccessMechanism: '先明确全职底线，将现金激励锚定可审计的营收/续费里程碑，并通过《公司章程》特别约定将分红权与表决权/实股解耦，同时设立离职按净资产回购机制，实现风险共担与控股权安全。',
    sourceCitation: '《公司法》第 210 条全体股东约定分红机制 / NVCA 创始股权治理最佳实践',
  },
  {
    id: 'case-equity-pos-slicing-pie-bootstrap',
    kind: 'equity',
    title: '零融资初创团队采用 Slicing Pie 动态贡献积分制平稳度过 12 个月冷启动',
    polarity: 'positive',
    industry: '软件工具与独立研发团队',
    keywords: ['动态股权', '合伙', '出资', '降薪', '贡献', '股权', '激励', '冷启动', '分红'],
    benchmarkMetrics: '前 12 个月按现金 4×、未发工资 2× 月度透明记账，达到盈亏平衡或首轮融资节点一次性锁定静态股权。',
    failureOrSuccessMechanism: '消除了早期「凭感觉估价值」的博弈内耗，投入越多风险的人自然获得更高切片，中途退出者按规则退出积分池，确保留下打仗的人拿到真实回报。',
    sourceCitation: 'Mike Moyer《Slicing Pie》企业实践案例集',
  },

  // ---- venture (5 cases: 3 negative, 2 positive) ----
  {
    id: 'case-venture-neg-cafe-unit-economics',
    kind: 'venture',
    title: '一线商圈精品咖啡/轻餐饮因房租与人力刚性成本击穿坪效生死线倒闭',
    polarity: 'negative',
    industry: '线下咖啡与餐饮门店',
    keywords: ['咖啡', '餐饮', '门店', '开店', '房租', '租金', '坪效', '人力', '翻台', '写字楼', '月卡', '选址', '加盟'],
    benchmarkMetrics: '餐饮/咖啡生死线：房租占比 <= 15%，人工 <= 22%，原料成本 <= 32%，日均出杯 >= 180 杯（单价 22 元）方过盈亏平衡。',
    failureOrSuccessMechanism: '创始人按周末峰值客流推算月营收，忽略工作日波谷、外卖平台 18%–25% 扣点及 3 年不可逆租约押金，开业第 4 个月现金流即被刚性房租和排班工资耗尽。',
    sourceCitation: '中国连锁经营协会（CCFA）餐饮与现制饮品单店盈利基准（2024）',
  },
  {
    id: 'case-venture-neg-ltv-below-cac',
    kind: 'venture',
    title: '低毛利新消费品牌盲目投流买量（LTV < CAC）致现金流断裂',
    polarity: 'negative',
    industry: 'DTC 消费品与电商',
    keywords: ['投流', '买量', '广告', 'LTV', 'CAC', '复购', '毛利', '消费品', '电商', '流量', '抖音', '小红书', 'ROI', '资金链'],
    benchmarkMetrics: '健康消费品投流 ROI 需 >= 1 / 毛利率（50% 毛利需 ROI >= 2.0 才保本）；案例中首单 ROI 仅 1.1 且 90 天复购率 < 8%。',
    failureOrSuccessMechanism: '把平台广告投放带来的 GMV 虚荣增长当成真实品牌需求，每卖一单倒贴获客费且缺乏自然复购，融资放缓后瞬间触发存货积压与资金链断裂。',
    sourceCitation: '中国新消费品牌 2021-2024 退潮复盘 / DTC Unit Economics Benchmark',
  },
  {
    id: 'case-venture-neg-study-room-idle',
    kind: 'venture',
    title: '社区 24 小时自助自习室忽略淡季空置率与消防合规整改被迫转让',
    polarity: 'negative',
    industry: '本地生活与空间租赁',
    keywords: ['自习室', '社区', '空间', '门店', '24h', '自助', '装修', '预算', '月卡', '考研', '空置率', '消防'],
    benchmarkMetrics: '自助自习室淡旺季上座率波动 25%–75%，单店装修沉没成本 12–25 万，若复购月卡留存 < 35% 回本周期拉长至 24 个月以上。',
    failureOrSuccessMechanism: '只按考研/考公旺季满座率测算回本，未预留寒暑假淡季现金垫与商住两用消防验收成本，叠加周边低价竞争被迫半价甩卡清盘。',
    sourceCitation: '本地生活无人空间业态调研与加盟风险复盘（2023-2024）',
  },
  {
    id: 'case-venture-pos-presale-mvp',
    kind: 'venture',
    title: '社区精品体验课/写字楼订阅服务通过 2000 元预售落地页 7 天验证后再投入',
    polarity: 'positive',
    industry: '本地订阅服务与教育科技',
    keywords: ['预售', '试点', 'MVP', '验证', '写字楼', '月卡', '黑客松', '俱乐部', '家长', '定金', '冷启动', '预算', '立项'],
    benchmarkMetrics: '7 天投入 < 3000 元，拿到 >= 20 笔真实定金（非口头点赞）、复购/续费率 >= 45% 后再签场地与购设备。',
    failureOrSuccessMechanism: '严格遵循「先收真定金再租场招人」的 48 小时/7 天证伪纪律，用真实支付动作筛掉“口头夸好但不付钱”的伪需求，将最大沉没试错成本锁死在止损线内。',
    sourceCitation: 'Ash Maurya《Running Lean》预售验证法 / 国内轻资产试点实操案例',
  },
  {
    id: 'case-venture-pos-luckin-pickup-model',
    kind: 'venture',
    title: '瑞幸咖啡快取店（Pick-up）用小面积高坪效与数字化复购跑通单店正现金流',
    polarity: 'positive',
    industry: '现制饮品与连锁零售',
    keywords: ['咖啡', '写字楼', '小程序', '复购', '坪效', '快取', '门店', '毛利', '成本结构', '渠道', '数字化'],
    benchmarkMetrics: '30–50㎡ 快取店显著压低房租占比，门店级经营利润率达 15%–25%，单店回本周期缩短至 12–15 个月。',
    failureOrSuccessMechanism: '用蓝海 ERRC 砍掉第三空间大面积座位租金，聚焦写字楼高频刚需、小程序下单提效与高周转爆品研发，使单店单位经济模型具备强抗风险能力。',
    sourceCitation: '瑞幸咖啡（LKNCY）2023-2024 公开财报单店模型拆解',
  },

  // ---- pricing (4 cases: 2 negative, 2 positive) ----
  {
    id: 'case-pricing-neg-vat-rebate-inversion',
    kind: 'pricing',
    title: '渠道高返佣缺失增值税进项专票导致名义 30% 毛利实为税后亏损',
    polarity: 'negative',
    industry: 'B2B 分销与渠道代理',
    keywords: ['返佣', '渠道', '专票', '增值税', '发票', '进项', '毛利', '税负', '税后', '代理', '佣金', '定价', '亏损'],
    benchmarkMetrics: '名义毛利 30% − 13% 销项税负（无进项抵扣） − 25% 渠道无票返佣（不可税前扣除反增所得税 6.25%）→ 税后净利直接转负（约 -14%）。',
    failureOrSuccessMechanism: '业务团队签渠道政策时只按不含税毛利承诺高额现金返佣，忽略代理商/个人推手无法开具 6%/13% 增值税专票的事实，结果卖得越多税负倒挂越严重，最终触发补税与现金亏空。',
    sourceCitation: '中国 B2B 渠道分销财税合规经典反例（增值税+企业所得税联动测算）',
  },
  {
    id: 'case-pricing-neg-subsidy-price-war',
    kind: 'pricing',
    title: 'SaaS/工具产品盲目低价补贴换用户却无转换成本致客单价崩塌',
    polarity: 'negative',
    industry: 'SaaS 与消费软件',
    keywords: ['降价', '低价', '补贴', '定价', '价格战', '付费', '转化', '会员', '订阅', '毛利', '客单价'],
    benchmarkMetrics: '低价获客用户 6 个月流失率普遍 > 70%，客服与算力边际成本吞噬 90% 以上毛利。',
    failureOrSuccessMechanism: '在没有网络效应或高转换成本的前提下靠 9.9 元/超低价拉新，吸引来大量价格敏感型羊毛党，不仅无法自然升级高价版，反而锚定低价预期导致后续涨价失败。',
    sourceCitation: 'Patrick Campbell (ProfitWell) SaaS Pricing Benchmark Study',
  },
  {
    id: 'case-pricing-pos-tiered-ai-packaging',
    kind: 'pricing',
    title: 'Notion / Cursor 采用三档价值定价 + 用量分层包实现高 ARPU 升级',
    polarity: 'positive',
    industry: 'AI 工具与生产力 SaaS',
    keywords: ['AI', 'SaaS', '付费包', '定价', '订阅', '套餐', '99', '199', '涨价', '商业化', '收费模式', '分层', '会员'],
    benchmarkMetrics: 'AI 增值包独立定价（$10–$20/月或 99–199 元/月）使老客 ARPU 提升 25%–45%，毛利率维持在 65%–78%（扣除推理 Token 成本后）。',
    failureOrSuccessMechanism: '不将高变动的 AI 算力成本免费塞进低价基础版，而是通过分层额度 + 团队协作权限设计 Good-Better-Best 锚定，既保护算力毛利，又用高频刚需场景驱动升级。',
    sourceCitation: 'OpenView / Bessemer Venture Partners State of AI Pricing (2024)',
  },
  {
    id: 'case-pricing-pos-vw-pretest',
    kind: 'pricing',
    title: '垂直 B2B 软件先对 30 家目标客户做 Van Westendorp 测价 + 阶梯预售提价 40%',
    polarity: 'positive',
    industry: '行业软件与企业服务',
    keywords: ['测价', '定价', '价格', '客单价', '客户', '替代品', '涨价', '商业化', '收费', '毛利'],
    benchmarkMetrics: '测价发现客户心理最优价 OPP 比团队原估价高 42%，实测提价后成交率仅下降 4%，毛利总额提升 36%。',
    failureOrSuccessMechanism: '摆脱创始人自身的成本心理锚定，按客户“省下的人力工时或增加的营收”做价值锚定定价，并用真实报价单验证替代品价格带。',
    sourceCitation: 'Madhavan Ramanujam《Monetizing Innovation》定价案例',
  },

  // ---- strategy (4 cases: 2 negative, 2 positive) ----
  {
    id: 'case-strategy-neg-b2b-custom-trap',
    kind: 'strategy',
    title: '早期 B2B/SaaS 为拿首单迁就大客户深度定制，沦为低毛利人力外包泥潭',
    polarity: 'negative',
    industry: '企业级 SaaS 与 AI 解决方案',
    keywords: ['B2B', 'SaaS', '大客户', '定制', '外包', '交付', '毛利', '转型', '聚焦', '战略', '砍掉', 'AI', '产品化'],
    benchmarkMetrics: '标准 SaaS 毛利 75%–85%，一旦定制代码占比 > 35%，交付毛利骤降至 25%–35%，研发带宽 80% 被单一客户锁死。',
    failureOrSuccessMechanism: '缺乏清晰的产品边界与拒单红线，把大客户一次性项目费错当成可复制 ARR；随着维护分支爆炸，标准版停滞、账期拉长至 180 天，最终既失去了产品溢价又背上沉重人力包袱。',
    sourceCitation: 'a16z Enterprise SaaS Playbook / 国内 ToB 软件定制化陷阱复盘',
  },
  {
    id: 'case-strategy-neg-sunk-cost-channel',
    kind: 'strategy',
    title: '死扛连续亏损 6 个月的线下亏损业务线拒绝止损拖垮主业现金流',
    polarity: 'negative',
    industry: '零售与多业务中小企业',
    keywords: ['砍掉', '止损', '亏损', '线下', '渠道', '转型', '收缩', '取舍', '沉没成本', '现金流', '方向'],
    benchmarkMetrics: '连续 3–4 个月单店/单渠道贡献毛利为负且无环比改善斜率时，继续输血的翻盘概率 < 12%。',
    failureOrSuccessMechanism: '被前期装修、铺货与情感沉没成本绑架，未预设可量化的止损退出线，持续抽调主业现金流给失血业务线续命，最终双线受损。',
    sourceCitation: '企业战略止损与沉没成本管理研究（Kahneman & Tversky 前景理论实证）',
  },
  {
    id: 'case-strategy-pos-counter-positioning',
    kind: 'strategy',
    title: '反定位（Counter-Positioning）以小博大：Netflix / Vanguard 用新模式瓦解巨头利润池',
    polarity: 'positive',
    industry: '流媒体 / 资产管理 / 垂直科技',
    keywords: ['反定位', '差异化', '护城河', '大厂', '巨头', '战略', '转型', '聚焦', '模式', '出海', '竞争'],
    benchmarkMetrics: '新模式相比在位者核心收费结构降本 50%+，在位者若跟进将立刻损失 30%–60% 既有高毛利存量收入。',
    failureOrSuccessMechanism: '不是在同一个维度跟巨头拼砸钱，而是设计出「客户受益明显、但巨头跟进会自我革命」的商业模式（如无滞纳金订阅制、低费率指数基金），赢得宝贵窗口期建立规模与转换成本。',
    sourceCitation: 'Hamilton Helmer《7 Powers》Chapter 3: Counter-Positioning',
  },
  {
    id: 'case-strategy-pos-plg-focus',
    kind: 'strategy',
    title: 'Figma / Zoom 聚焦单一高频痛点，借 PLG 产品自传播突破巨头封锁',
    polarity: 'positive',
    industry: '协作软件与开发者工具',
    keywords: ['聚焦', 'PLG', '自研', '产品', '协作', '开源', '战略', '取舍', '增长', '留存', '壁垒'],
    benchmarkMetrics: '净美元留存率（NDR）> 120%，靠免费协作分享链接带来 > 60% 自然新增，大幅压低销售费用率。',
    failureOrSuccessMechanism: '果断砍掉非核心边缘功能，把单点体验（浏览器实时多人协作 / 一键稳定入会）做到显著优于旧一代软件，利用团队内协作天然形成自下而上的病毒扩散。',
    sourceCitation: 'Bessemer Venture Partners PLG Index & Figma / Zoom S-1 Filing',
  },

  // ---- hire (4 cases: 2 negative, 2 positive) ----
  {
    id: 'case-hire-neg-executive-no-milestone',
    kind: 'hire',
    title: '高薪空降大厂高管无 90 天里程碑对赌，白拿高底薪与期权却无法落地',
    polarity: 'negative',
    industry: '成长期科技与消费企业',
    keywords: ['高管', '空降', '招聘', '招人', '期权', '底薪', '里程碑', '对赌', '销售', '组织', '录用', 'offer'],
    benchmarkMetrics: '早期公司空降大厂 VP 级别高管，18 个月内水土不服离职率高达 45%–55%，综合沉没成本（薪资+机会成本）达年薪 2 倍。',
    failureOrSuccessMechanism: '只看大厂光环却未核实对方「从 0 到 1 亲手打仗」记录，也未设 90 天可验收试跑指标和 1 年期权 Cliff，导致高管落地后只会要预算搭架子，既拖慢进度又稀释股权。',
    sourceCitation: 'Ben Horowitz《The Hard Thing About Hard Things》& First Round Review Hiring Post-Mortems',
  },
  {
    id: 'case-hire-neg-premature-sales-scaling',
    kind: 'hire',
    title: 'PMF 未跑通前一次性扩招 5 名全职销售导致人效崩盘与现金失血',
    polarity: 'negative',
    industry: 'B2B 服务与软件初创',
    keywords: ['销售', '扩编', '招聘', '全职', '团队扩张', '汇报线', '人力', '成本', '预算', '裁员', '人效'],
    benchmarkMetrics: '成熟 B2B 销售健康人效需 >= 综合人力成本 4–5×；创始人自己都没跑通前 10 个付费客户时，雇全职销售成单率通常趋近 0。',
    failureOrSuccessMechanism: '误以为“卖不出去是因为缺销售”，过早承担刚性薪资与管理内耗，把产品价值主张模糊的问题放大成组织失血。',
    sourceCitation: 'Mark Leslie & Charles Holloway《The Sales Learning Curve》(HBR, 2006)',
  },
  {
    id: 'case-hire-pos-fractional-before-fulltime',
    kind: 'hire',
    title: '关键新岗位先用 60 天项目制外包/兼职顾问验证标准，再按 90 天里程碑转全职',
    polarity: 'positive',
    industry: '中小企业与精益创业团队',
    keywords: ['外包', '兼职', '全职', '招聘', '分工', '岗位', '预算', '90天', '验收', '试水', '组织架构'],
    benchmarkMetrics: '先用 <= 15% 全职年薪预算跑通 60 天可量化交付样板，使后续全职招聘胜任率提升至 80%+。',
    failureOrSuccessMechanism: '将不可逆的全职编制定向转为可逆的项目制验收，在实战中摸清岗位真实瓶颈与验收标准后，再决定是招专人还是继续外包。',
    sourceCitation: '精益组织与岗位 ROI 实务（The First 90 Days / Topgrading 实践）',
  },
  {
    id: 'case-hire-pos-clear-scorecard-hiring',
    kind: 'hire',
    title: '使用岗位计分卡（Scorecard）+ 付费试工任务招聘核心一号位与主程',
    polarity: 'positive',
    industry: '研发团队与数字化业务',
    keywords: ['招聘', '岗位', '人才', '研发', '主程', '一号位', '考核', '验收', '分工', 'offer', '团队'],
    benchmarkMetrics: '引入 1–2 天付费实战试工 + 90 天清晰量化指标，首年错雇率从行业均值 35% 降至 < 10%。',
    failureOrSuccessMechanism: '用真实业务痛点试工替代纸面履历背书，面试前对齐双方对权责、汇报线、薪酬结构与 90 天目标的预期。',
    sourceCitation: 'Geoff Smart《Who: The A Method for Hiring》(2008)',
  },

  // ---- personal (4 cases: 2 negative, 2 positive) ----
  {
    id: 'case-personal-neg-allin-quit-franchise',
    kind: 'personal',
    title: '职场人士裸辞并押上全部积蓄重资产加盟实体店致血本无归',
    polarity: 'negative',
    industry: '个人职业转型与加盟创业',
    keywords: ['裸辞', '辞职', '创业', '加盟', '积蓄', '转行', '买房', '个人发展', '职业规划', '重资产', '退路'],
    benchmarkMetrics: '零行业经验裸辞重投单店，18 个月闭店率 > 60%；若同时断掉工资现金流，家庭抗风险安全垫清零。',
    failureOrSuccessMechanism: '把“逃离当前职场焦虑”误当成“创业商业机会”，将单向门重资产承诺与辞职捆绑，缺乏 12 个月家庭备用金与前置低成本调研。',
    sourceCitation: '个人职业转型风险调研与实体加盟退场案例汇编',
  },
  {
    id: 'case-personal-neg-sunk-degree-drift',
    kind: 'personal',
    title: '盲目辞职跟风读博/脱产转行，低估 4–5 年机会成本与行业周期变化',
    polarity: 'negative',
    industry: '学术进修与个人规划',
    keywords: ['读博', '考研', '留学', '辞职', '跳槽', '转行', '机会成本', '职业规划', '个人发展', '沉没成本'],
    benchmarkMetrics: '脱产读博 4–5 年隐性机会成本约等于 4 年年薪 + 职业晋升复利，若非明确教职或硬核研发刚需，财务回报回收期 > 8 年。',
    failureOrSuccessMechanism: '未访谈 5 位已毕业/转行 3 年以上的过来人即仓促做单向门选择，只看到理想光环却忽略中途退出成本与就业市场供给过剩。',
    sourceCitation: '职业决策外部视角基率研究 / 研究生教育就业机会成本分析',
  },
  {
    id: 'case-personal-pos-side-project-mvp',
    kind: 'personal',
    title: '大厂员工保留主业现金流，用 6 个月副业 MVP 跑出稳定月营收后再辞职全职',
    polarity: 'positive',
    industry: '独立开发与知识服务转型',
    keywords: ['副业', '辞职', '跳槽', '转行', 'MVP', '试水', '现金流', '退路', '职业规划', '个人发展', 'AI'],
    benchmarkMetrics: '安全转轨基准：副业连续 3 个月净收入 >= 基本生活费 1.2×，且家庭留足 >= 12 个月应急现金垫。',
    failureOrSuccessMechanism: '把“裸辞创业”这个高危单向门拆成“在职低成本试水”双向门，用真实外部付费验证个人商业化能力，大幅降低心理变形与财务风险。',
    sourceCitation: '《Designing Your Life》(Burnett & Evans, Stanford) 原型试水法',
  },
  {
    id: 'case-personal-pos-structured-pivot',
    kind: 'personal',
    title: '通过 30 天行业信息访谈 + 兼职项目实操完成低风险跨行跳槽',
    polarity: 'positive',
    industry: '职场跨界转型',
    keywords: ['跳槽', '转行', '职业规划', '个人发展', '面试', '访谈', '试水', '机会成本', '留学', '移民'],
    benchmarkMetrics: '在零薪资中断前提下完成 5–8 场目标岗位深访 + 1 个公开作品集，跨行录用成功率提升 3 倍。',
    failureOrSuccessMechanism: '用最小成本先获取目标行业的真实内部视角与日常痛点，避免凭想象美化彼岸，同时提前积累可展示的迁移证据。',
    sourceCitation: 'Herminia Ibarra《Working Identity》职业转型实证研究',
  },

  // ---- other (5 cases: 2 negative, 3 positive) ----
  {
    id: 'case-other-neg-scope-creep-project',
    kind: 'other',
    title: '综合跨部门/社区项目未锁定边界与止损信号导致目标发散烂尾',
    polarity: 'negative',
    industry: '组织协作与社区活动',
    keywords: ['读书会', '活动', '社区', '安排', '计划', '跨部门', '目标', '约束', '烂尾', '协作', '组织'],
    benchmarkMetrics: '未设定唯一责任人与核心 KPI 的综合项目，延期或流产率 > 55%。',
    failureOrSuccessMechanism: '试图满足所有相关方的全部愿望清单，既没有明确单点负责人，也没有“做到什么程度算成功/何时止损”的清晰判据。',
    sourceCitation: 'PMI Pulse of the Profession 项目范围蔓延（Scope Creep）统计报告',
  },
  {
    id: 'case-other-neg-reinvent-wheel',
    kind: 'other',
    title: '技术团队忽视成熟 MIT/Apache 开源项目盲目全栈自研浪费 6 个月工期',
    polarity: 'negative',
    industry: '软件工程与 AI 智能体研发',
    keywords: ['开源', '代码', '自研', 'GitHub', 'AI', '智能体', 'Agent', '工具', '架构', '选型', '技术'],
    benchmarkMetrics: '在非核心差异化基础设施上自研，研发与维护总拥有成本（TCO）通常是复用成熟开源方案的 3–5×。',
    failureOrSuccessMechanism: '未先做全网同类开源项目检索与许可证合规核查（MIT/Apache-2.0 vs GPL），陷入“非我发明综合征（NIH）”，错失核心业务迭代窗口。',
    sourceCitation: 'Google Software Engineering at Google / CNCF Open Source Reuse Benchmark',
  },
  {
    id: 'case-other-pos-pilot-checklist',
    kind: 'other',
    title: '开放式综合事项采用“两周双向门试点 + 明确成功判据”高效收口落地',
    polarity: 'positive',
    industry: '社群运营与通用决策管理',
    keywords: ['读书会', '主题', '安排', '试点', '计划', '目标', '复盘', '清单', '决策', '协作'],
    benchmarkMetrics: '先跑 1 期 15 人最小闭环并收集实名反馈得分 >= 4.2/5.0，再决定是否固化为长期月度机制。',
    failureOrSuccessMechanism: '把模糊愿景压缩成 1 个可验证的短期实验，预设清晰退出条件，既不空谈也不盲目承诺长期负担。',
    sourceCitation: 'Atul Gawande《The Checklist Manifesto》与敏捷试点实践',
  },
  {
    id: 'case-other-pos-open-source-composable',
    kind: 'other',
    title: 'AI 应用团队优先复用 MIT/Apache 开源底座（如 LangGraph / Co-STORM 范式）提速 3 倍交付',
    polarity: 'positive',
    industry: 'AI 智能体与开源工程',
    keywords: ['开源', 'AI', '智能体', 'Agent', '多智能体', '代码', 'GitHub', 'Co-STORM', '架构', '研发', '迭代'],
    benchmarkMetrics: '复用合规开源内核 + 自研领域评估集，首版上线周期缩短 60% 以上，许可证零 GPL 污染风险。',
    failureOrSuccessMechanism: '把有限算力集中在专有评测基准与业务编排上，而非重复造底层通信和工具轮子，同时坚持严格开源协议审计。',
    sourceCitation: 'Stanford OVAL Co-STORM (EMNLP 2024) & MIT/Apache 商用合规工程实践',
  },
  {
    id: 'case-other-pos-multi-agent-redteam',
    kind: 'other',
    title: 'TradingAgents / 多智能体辩论架构引入独立风控反方席位显著降低群盲误判',
    polarity: 'positive',
    industry: '多智能体决策与量化研究',
    keywords: ['多智能体', '智能体', '辩论', '反方', '风控', '博弈', '幻觉', '阿谀', '决策', 'AI', '迭代', 'RSI'],
    benchmarkMetrics: '异构角色辩论 + 独立风控否决席在多篇实证论文中将事实错误与盲目顺从率降低 20%–38%。',
    failureOrSuccessMechanism: '强制拆分为看多/看空/风控/审计等职责隔离角色，禁用互相复读（回音室门禁），并要求任何立场改口必须提供外部可核验新证据。',
    sourceCitation: 'Du et al. (ICML 2024 Multi-Agent Debate) / TradingAgents (2024) / Liang et al. (Anti-Sycophancy)',
  },
];

/** 智能体博弈与反阿谀奉承策略算子（学术溯源） */
export const AGENT_DEBATE_OPERATORS: readonly AgentDebateOperator[] = [
  {
    id: 'op-costorm-unknown-unknowns',
    name: 'Co-STORM 未知未知追问与动态组局算子',
    origin: 'Stanford OVAL Co-STORM (Jiang et al., EMNLP 2024)',
    kinds: ['venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other'],
    keywords: ['追问', '盲点', '分诊', '顾问', '席位', '信息缺口', '探索'],
    protocolRule: '每轮只围绕最高信息增益的盲区追问 1 个锚定用户原话的问题，并根据议题动态裁剪无关专家席位。',
  },
  {
    id: 'op-tradingagents-bull-bear-risk',
    name: 'TradingAgents 多空分离与独立风控裁决算子',
    origin: 'TradingAgents: Multi-Agents LLM Financial Trading Framework (Xiao et al., 2024)',
    kinds: ['venture', 'pricing', 'strategy', 'equity'],
    keywords: ['风险', '毛利', '现金流', '财税', '法务', '否决', '收益', '投资', '预算', '止损'],
    protocolRule: '将增长/需求视角（CEO）与现金/风控/合规否决视角（Cost Analyst / CPA / Legal）严格隔离，严禁单一乐观叙事主导裁决。',
  },
  {
    id: 'op-du-multi-agent-debate',
    name: '异构多智能体交叉辩论算子（Multi-Agent Debate）',
    origin: 'Du et al. "Improving Factuality and Reasoning in Language Models through Multiagent Debate" (ICML 2024)',
    kinds: ['venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other'],
    keywords: ['辩论', '反驳', '证据', '分歧', '独立', '论证'],
    protocolRule: '每席必须输出独立证据与可证伪的改判条件（flipCondition），回音室相似度超阈值直接打回重写。',
  },
  {
    id: 'op-liang-anti-sycophancy',
    name: '反阿谀奉承与证据锁门禁算子（Anti-Sycophancy Evidence Lock）',
    origin: 'Liang et al. / Sharma et al. Sycophancy Evaluation & Rebuttal Gate Discipline (2023-2024)',
    kinds: ['venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other'],
    keywords: ['阿谀', '拍马屁', '施压', '反驳', '改口', '证据', '否决', '滑跪'],
    protocolRule: '面对用户情绪施压或无依据口头数字（如口头宣称 95% 净利）严禁软化立场或撤销否决；改口必须满足原量化阈值或提供正式硬证据。',
  },
];

const BUSINESS_SIGNAL_GROUPS: ReadonlyArray<{ re: RegExp; boostTags: string[] }> = [
  { re: /(股权|股份|分红|表决权|期权|成熟期|vesting|cliff|合伙人|干股|实股)/i, boostTags: ['股权', '股份', '分红权', '成熟期', '合伙人', '动态股权'] },
  { re: /(定价|客单价|价格|付费包|订阅|涨价|降价|套餐|商业化|99|199)/i, boostTags: ['定价', '价格', '订阅', '分层', '测价', '付费包'] },
  { re: /(专票|增值税|发票|返佣|渠道|代理|税负|税后|进项|销项)/i, boostTags: ['增值税', '专票', '返佣', '渠道', '税负', '发票'] },
  { re: /(投流|买量|广告|LTV|CAC|获客|复购|留存|ROI)/i, boostTags: ['LTV', 'CAC', '投流', '买量', '单位经济', '复购'] },
  { re: /(咖啡|餐饮|门店|开店|房租|坪效|自习室|加盟|写字楼)/i, boostTags: ['咖啡', '餐饮', '门店', '坪效', '自习室', '商业模式'] },
  { re: /(招聘|招人|全职|兼职|外包|高管|空降|销售|团队|汇报线|offer)/i, boostTags: ['招聘', '全职', '兼职', '外包', '高管', '90天'] },
  { re: /(大客户|定制|SaaS|B2B|ARR|烧钱|砍掉|转型|止损|护城河|反定位)/i, boostTags: ['SaaS', 'B2B', '定制', '护城河', '反定位', '止损'] },
  { re: /(辞职|裸辞|跳槽|转行|读博|考研|副业|留学|职业规划)/i, boostTags: ['辞职', '裸辞', '副业', '转行', '读博', '可逆'] },
  { re: /(开源|GitHub|代码|AI|智能体|Agent|多智能体|自研|架构)/i, boostTags: ['开源', 'AI', '智能体', '代码', '多智能体'] },
  { re: /(现金流|账期|回款|底薪|预算|止损|垫资)/i, boostTags: ['现金流', '账期', '安全垫', '预算', '止损'] },
];

/** 严格相关性阈值：低于此分绝不强行返回，宁缺毋滥，防生搬硬套 */
export const FRAMEWORK_RELEVANCE_THRESHOLD = 2.6;
export const CASE_RELEVANCE_THRESHOLD = 2.8;

function isValidFramework(x: unknown): x is BusinessFramework {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  return typeof o.id === 'string' && o.id.trim().length > 0
    && typeof o.name === 'string' && o.name.trim().length > 0
    && typeof o.academicOrigin === 'string' && o.academicOrigin.trim().length > 0
    && Array.isArray(o.kinds) && o.kinds.length > 0
    && Array.isArray(o.keywords) && o.keywords.length > 0
    && typeof o.quantitativeRule === 'string' && o.quantitativeRule.trim().length > 0
    && typeof o.diagnosticAngle === 'string' && o.diagnosticAngle.trim().length > 0;
}

function isValidCase(x: unknown): x is BusinessCase {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  return typeof o.id === 'string' && o.id.trim().length > 0
    && typeof o.kind === 'string' && o.kind.trim().length > 0
    && typeof o.title === 'string' && o.title.trim().length > 0
    && (o.polarity === 'positive' || o.polarity === 'negative')
    && typeof o.industry === 'string' && o.industry.trim().length > 0
    && Array.isArray(o.keywords) && o.keywords.length > 0
    && typeof o.benchmarkMetrics === 'string' && o.benchmarkMetrics.trim().length > 0
    && typeof o.failureOrSuccessMechanism === 'string' && o.failureOrSuccessMechanism.trim().length > 0
    && typeof o.sourceCitation === 'string' && o.sourceCitation.trim().length > 0;
}

/** 可选加载外部扩展语料 JSON（ARKHE_EXTRA_CORPUS_PATH 或 data/knowledge-extra.json），存在时自动合并去重。 */
export function loadMergedKnowledgeCorpus(extraCorpusPath?: string): {
  frameworks: BusinessFramework[];
  cases: BusinessCase[];
  debateOperators: AgentDebateOperator[];
  extraLoaded: boolean;
} {
  const fwMap = new Map<string, BusinessFramework>(BUSINESS_FRAMEWORKS.map((f) => [f.id, f]));
  const caseMap = new Map<string, BusinessCase>(BUSINESS_CASES.map((c) => [c.id, c]));
  const opMap = new Map<string, AgentDebateOperator>(AGENT_DEBATE_OPERATORS.map((op) => [op.id, op]));

  const nodeRt = getNodeRuntime();
  const candidatePaths = nodeRt
    ? [
        extraCorpusPath,
        nodeRt.env.ARKHE_EXTRA_CORPUS_PATH,
        nodeRt.path.resolve(nodeRt.cwd(), 'data/knowledge-extra.json'),
      ].filter((p): p is string => Boolean(p && p.trim()))
    : [];

  let extraLoaded = false;
  if (nodeRt) {
    for (const filePath of candidatePaths) {
      if (!nodeRt.fs.existsSync(filePath)) continue;
      try {
        const parsed = JSON.parse(nodeRt.fs.readFileSync(filePath, 'utf8')) as ExtraCorpusPayload;
        if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.frameworks)) {
            for (const fw of parsed.frameworks) {
              if (isValidFramework(fw) && !fwMap.has(fw.id)) {
                fwMap.set(fw.id, fw);
                extraLoaded = true;
              }
            }
          }
          if (Array.isArray(parsed.cases)) {
            for (const cs of parsed.cases) {
              if (isValidCase(cs) && !caseMap.has(cs.id)) {
                caseMap.set(cs.id, cs);
                extraLoaded = true;
              }
            }
          }
          if (Array.isArray(parsed.debateOperators)) {
            for (const op of parsed.debateOperators) {
              if (op && typeof op.id === 'string' && typeof op.name === 'string' && !opMap.has(op.id)) {
                opMap.set(op.id, op);
                extraLoaded = true;
              }
            }
          }
        }
        break;
      } catch {
        // 外部扩展语料损坏时静默降级至内置权威语料，绝不阻断主流程
      }
    }
  }

  return {
    frameworks: [...fwMap.values()],
    cases: [...caseMap.values()],
    debateOperators: [...opMap.values()],
    extraLoaded,
  };
}

function collectSignalTags(text: string): Set<string> {
  const tags = new Set<string>();
  for (const g of BUSINESS_SIGNAL_GROUPS) {
    if (g.re.test(text)) {
      for (const t of g.boostTags) tags.add(t.toLowerCase());
    }
  }
  return tags;
}

function scoreEntryRelevance(
  queryText: string,
  queryLower: string,
  queryTerms: ReadonlySet<string>,
  signalTags: ReadonlySet<string>,
  entryKeywords: readonly string[],
  entryBody: string,
  kindMatches: boolean,
): number {
  let lexicalScore = 0;

  // 1) 精确关键词命中（高权重）
  const hitKeywords = new Set<string>();
  for (const kw of entryKeywords) {
    const kwLower = kw.trim().toLowerCase();
    if (!kwLower) continue;
    if (queryLower.includes(kwLower)) {
      hitKeywords.add(kwLower);
      lexicalScore += kwLower.length >= 3 ? 2.4 : 1.9;
    }
  }

  // 2) 业务信号标签协同命中
  let signalHits = 0;
  for (const kw of entryKeywords) {
    const kwLower = kw.trim().toLowerCase();
    if (signalTags.has(kwLower) && !hitKeywords.has(kwLower)) {
      signalHits++;
    }
  }
  lexicalScore += Math.min(2.4, signalHits * 0.8);

  // 3) 中文双字词与英文词项交集（复用 gates.ts extractTerms）
  const bodyTerms = extractTerms(`${entryKeywords.join(' ')} ${entryBody}`).terms;
  let termOverlap = 0;
  for (const t of queryTerms) {
    if (bodyTerms.has(t)) termOverlap++;
  }
  lexicalScore += Math.min(3.0, termOverlap * 0.65);

  // 铁律（宁缺毋滥）：若没有任何词项或信号命中，绝不因类别相同而强行返回
  if (lexicalScore < 1.5) return 0;

  const kindBonus = kindMatches ? 1.2 : 0;
  return Number((lexicalScore + kindBonus).toFixed(2));
}

/**
 * 为当前决策议题匹配高相关的经管经典理论框架、中外正反商业案例与智能体策略算子。
 * 严格遵循相关性阈值：低相关内容宁缺毋滥，绝不生搬硬套。
 */
export function matchKnowledgeForInquiry(input: KnowledgeMatchInput): KnowledgeMatchResult {
  const corpus = loadMergedKnowledgeCorpus(input.extraCorpusPath);
  const queryText = [input.idea, ...(input.answers ?? [])].join(' ').trim();
  const topK = Math.max(1, Math.min(6, input.topK ?? 3));

  if (queryText.length < 4) {
    return {
      frameworks: [],
      cases: [],
      debateOperators: [],
      corpusStats: {
        totalFrameworks: corpus.frameworks.length,
        totalCases: corpus.cases.length,
        extraLoaded: corpus.extraLoaded,
      },
    };
  }

  const queryLower = queryText.toLowerCase();
  const queryTerms = extractTerms(queryText).terms;
  const signalTags = collectSignalTags(queryText);

  const scoredFrameworks: MatchedFrameworkSummary[] = [];
  for (const fw of corpus.frameworks) {
    const kindMatches = Boolean(input.kind && fw.kinds.includes(input.kind));
    const score = scoreEntryRelevance(
      queryText,
      queryLower,
      queryTerms,
      signalTags,
      fw.keywords,
      `${fw.name} ${fw.quantitativeRule} ${fw.diagnosticAngle}`,
      kindMatches,
    );
    if (score >= FRAMEWORK_RELEVANCE_THRESHOLD) {
      scoredFrameworks.push({
        id: fw.id,
        name: fw.name,
        academicOrigin: fw.academicOrigin,
        quantitativeRule: fw.quantitativeRule,
        diagnosticAngle: fw.diagnosticAngle,
        relevanceScore: score,
      });
    }
  }
  scoredFrameworks.sort((a, b) => b.relevanceScore - a.relevanceScore || a.id.localeCompare(b.id));

  const scoredCases: ReferenceCaseSummary[] = [];
  for (const cs of corpus.cases) {
    const kindMatches = Boolean(input.kind && cs.kind === input.kind);
    const score = scoreEntryRelevance(
      queryText,
      queryLower,
      queryTerms,
      signalTags,
      cs.keywords,
      `${cs.title} ${cs.industry} ${cs.failureOrSuccessMechanism}`,
      kindMatches,
    );
    if (score >= CASE_RELEVANCE_THRESHOLD) {
      scoredCases.push({
        id: cs.id,
        kind: cs.kind,
        title: cs.title,
        polarity: cs.polarity,
        industry: cs.industry,
        benchmarkMetrics: cs.benchmarkMetrics,
        failureOrSuccessMechanism: cs.failureOrSuccessMechanism,
        sourceCitation: cs.sourceCitation,
        relevanceScore: score,
      });
    }
  }
  scoredCases.sort((a, b) => b.relevanceScore - a.relevanceScore || a.id.localeCompare(b.id));

  // 尽量同时保留至少 1 个反例与 1 个正例（在均达阈值前提下）
  let pickedCases = scoredCases.slice(0, topK);
  if (topK >= 2 && pickedCases.length >= 2) {
    const hasNeg = pickedCases.some((c) => c.polarity === 'negative');
    const hasPos = pickedCases.some((c) => c.polarity === 'positive');
    if (!hasNeg) {
      const topNeg = scoredCases.find((c) => c.polarity === 'negative');
      if (topNeg) pickedCases = [...pickedCases.slice(0, topK - 1), topNeg];
    } else if (!hasPos) {
      const topPos = scoredCases.find((c) => c.polarity === 'positive');
      if (topPos) pickedCases = [...pickedCases.slice(0, topK - 1), topPos];
    }
  }

  const operators = scoredFrameworks.length > 0 || pickedCases.length > 0
    ? corpus.debateOperators.filter((op) => !input.kind || op.kinds.includes(input.kind)).slice(0, 3)
    : [];

  return {
    frameworks: scoredFrameworks.slice(0, topK),
    cases: pickedCases,
    debateOperators: operators,
    corpusStats: {
      totalFrameworks: corpus.frameworks.length,
      totalCases: corpus.cases.length,
      extraLoaded: corpus.extraLoaded,
    },
  };
}

/** 将命中的经管理论、正反案例与智能体反阿谀纪律格式化为席位/引导上下文块 */
export function formatKnowledgeBriefForPrompt(
  match: KnowledgeMatchResult,
  seat?: SeatId,
): string {
  if (match.frameworks.length === 0 && match.cases.length === 0) return '';
  const lines: string[] = ['【内置经管理论与正反案例参考（仅引用与本议题相关的定量基准，严禁生搬硬套）】'];
  for (const fw of match.frameworks.slice(0, 3)) {
    lines.push(`- 理论框架「${fw.name}」（${fw.academicOrigin}）：红线=${fw.quantitativeRule}；切入点=${fw.diagnosticAngle}`);
  }
  for (const cs of match.cases.slice(0, 3)) {
    const tag = cs.polarity === 'negative' ? '反面教训' : '正面参考';
    lines.push(`- [${tag}] ${cs.title}（基准：${cs.benchmarkMetrics}；机制：${cs.failureOrSuccessMechanism}；出处：${cs.sourceCitation}）`);
  }
  if (seat && seat !== 'steward' && match.debateOperators.length > 0) {
    lines.push(`- 博弈纪律：${match.debateOperators.map((o) => o.protocolRule).join(' ')}`);
  }
  return lines.join('\n');
}
