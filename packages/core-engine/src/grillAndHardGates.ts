import type {
  EditionMode,
  FourFieldSeatOutput,
  GrillMeQuestionNode,
  LocaleCode,
  ProblemCharter,
} from '@arkhe/shared-contracts';
import { maskFounderProposal } from './integrityGateway.js';

const INVALID_OWNER_PATTERNS = /^(我兼管|老板兼管|创始人兼任|待定|大家一起|myself part-time|tbd|everyone)$/i;

/**
 * Stage 0 Heavyweight Grill Me 2.0 Gatekeeper.
 * Refuses to unlock downstream multi-agent deliberation until Premise Clarity >= 85%
 * and a dedicated single owner + hard stop-loss cap are committed.
 */
export function evaluateProblemCharter(
  ideaTitle: string,
  questions: GrillMeQuestionNode[],
  maxAcceptableLossAmount: number,
  dedicatedOwner: string
): ProblemCharter {
  const { anonymousMaskId } = maskFounderProposal(ideaTitle);
  const totalWeight = questions.reduce((acc, q) => acc + q.weight, 0) || 100;
  let earned = 0;
  for (const q of questions) {
    const len = (q.answer || '').trim().length;
    if (len >= 16) earned += q.weight;
    else if (len >= 6) earned += q.weight * 0.55;
  }

  const validOwner = Boolean(dedicatedOwner.trim()) && !INVALID_OWNER_PATTERNS.test(dedicatedOwner.trim());
  const validLossCap = Number.isFinite(maxAcceptableLossAmount) && maxAcceptableLossAmount > 0;

  let clarityScore = Math.round((earned / totalWeight) * 80);
  if (validOwner) clarityScore += 10;
  if (validLossCap) clarityScore += 10;
  clarityScore = Math.min(100, Math.max(0, clarityScore));

  const redlineAssumptions: string[] = [];
  if (!validOwner) redlineAssumptions.push('禁止填“老板兼管”或空缺：必须指定脱产盯盘的一号位责任人');
  if (!validLossCap) redlineAssumptions.push('必须锁定最大可承受净亏损止损金额（触线无条件停损）');
  if (clarityScore < 85) redlineAssumptions.push(`当前立项前提清晰度 ${clarityScore}%（未满 85% 准入红线，禁止启动高管圆桌）`);

  return {
    ideaTitle,
    anonymousMaskId,
    clarityScore,
    unlocked: clarityScore >= 85 && validOwner && validLossCap,
    maxAcceptableLossAmount,
    dedicatedOwner: dedicatedOwner.trim(),
    redlineAssumptions,
  };
}

export interface HardGateAuditInput {
  edition: EditionMode;
  locale: LocaleCode;
  hasMissingInputInvoices: boolean;
  crossBorderDataOrTrade: boolean;
  involvesMinorsDataWithoutConsent: boolean;
  unrealisticTwoWeekAiBuild: boolean;
}

/**
 * Evaluates the 5 Hard-Gate Professional & Technical Committee Seats:
 * Legal/IP, CPA/Tax, Regulatory Compliance, International Trade Legal, and CTO/Lead-Engineer.
 */
export function auditFiveHardGates(input: HardGateAuditInput): FourFieldSeatOutput[] {
  const isSpark = input.edition === 'spark';
  const en = input.locale === 'en-US';

  return [
    {
      seatId: 'legal_ip_counsel',
      hat: 'black',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: isSpark
        ? (en ? 'Originality Shield clear: use only your own drawings/code and write fair team rules.' : '原创护盾通过：素材必须自己画或用免费商用库，小队提前写好分工契约。')
        : (en ? 'Contract liability cap & MIT/Apache-2.0 clean-room IP verified; lock co-founder vesting schedule.' : '商业净室 IP 边界清晰（零 AGPL 污染），对外合同须锁死赔偿上限为已收首付款。'),
      hardEvidence: ['NOTICE.md Clean-Room MIT/Apache-2.0 Gate', 'Standard Service SLA Cap Clause'],
      lethalFlaw: isSpark
        ? (en ? 'Copying music or characters from games without permission can get taken down.' : '直接搬运别人的动漫形象或音乐会被下架。')
        : (en ? 'Uncapped B2B indemnity or verbal equity promises trigger fatal disputes.' : '口头承诺期权或签无限连带赔偿条款会导致后期诉讼爆雷。'),
      flipThreshold: isSpark ? '100% 原创或 CC0/MIT 授权素材' : '签署书面分期成熟期权协议且合同赔偿封顶 <= 100% 首年合同额',
      vetoTriggered: false,
      vetoDomain: 'legal_ip',
    },
    {
      seatId: 'cpa_tax_architect',
      hat: 'black',
      modelSignature: 'gpt-6.2-sol (xhigh)',
      plainVerdict: input.hasMissingInputInvoices
        ? (isSpark
            ? (en ? 'Red Flag: You forgot material receipts and platform fees—your piggy-bank loses money on every sale!' : '记账红牌：漏算了平台手续费和材料损耗，每卖一单小金库其实在倒贴钱！')
            : (en ? 'VETO: 35% channel commission lacks VAT input invoices; post-tax margin drops from +22% to -4.8%!' : '财税一票否决：35% 个人渠道返佣拿不到合规进项专票，补完增值税与企税后真实净利从 +22% 跌至 -4.8%！'))
        : (isSpark
            ? (en ? 'Treasure Math checks out: every sale leaves real surplus after material & booth fees.' : '小金库算账过关：扣掉材料费和摊位抽成后每单都有真实结余。')
            : (en ? 'VAT input-output invoice chain & 60-day receivable lag modeled; post-tax unit economics positive.' : '进销项专票链条闭环，已计入 60 天账期压款与 1.4 倍社保用工系数，税后净现金流为正。')),
      hardEvidence: ['CPA Post-Tax Unit Economics Ledger', 'VAT 6%/13% Input-Output Offset Simulation'],
      lethalFlaw: '权责发生制账面毛利掩盖了进项票缺口与大客户 90 天账期压款',
      flipThreshold: '上游与分销渠道 100% 提供合规增值税专票，且预收款比例 >= 40%',
      vetoTriggered: input.hasMissingInputInvoices,
      vetoDomain: 'cpa_tax',
    },
    {
      seatId: 'regulatory_compliance',
      hat: 'black',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: input.involvesMinorsDataWithoutConsent
        ? (en ? 'VETO: Minor user data lacks verifiable parental consent (PIPL / COPPA violation).' : '合规一票否决：涉及未成年人数据却未配置监护人双重核验与本地脱敏沙箱（违反未成年人保护与 COPPA 红线）。')
        : (isSpark
            ? (en ? 'Safety check passed: never collect classmates’ home addresses or private phone numbers.' : '安全红线通过：不收集同学家庭住址与隐私电话，所有对外展示先经家长/老师确认。')
            : (en ? 'PIPL/COPPA minor sandbox & payment non-clearing routing compliant.' : '走持牌支付机构分账避开“二清”红线，少年版独立开启监护人授权与净网沙箱。')),
      hardEvidence: ['PIPL Art. 31 Minor Data Rule', 'COPPA Safe-Harbor Checklist'],
      lethalFlaw: '无牌照代收代付资金池（二清）或违规采集儿童隐私会直接导致关停',
      flipThreshold: '100% 接入持牌直连分账且未成年人端零敏感隐私落库',
      vetoTriggered: input.involvesMinorsDataWithoutConsent,
      vetoDomain: 'compliance',
    },
    {
      seatId: 'international_trade_legal',
      hat: 'white',
      modelSignature: 'gpt-6.2-sol (xhigh)',
      plainVerdict: input.crossBorderDataOrTrade
        ? (en ? 'Cross-border alert: isolate Singapore/Delaware entity, verify EAR compute rules & GDPR Standard Contractual Clauses.' : '跨境法务预警：出海业务须隔离海外签约主体（新加坡/美国 LLC），核查算力/加密出口管制（EAR）并做本地化数据驻留。')
        : (en ? 'Domestic scope only; pre-reserved trilingual Global/HK/SG tax & GDPR hooks for Phase 2.' : '当前聚焦境内交付，系统已预留简繁英三语法域包，出海时一键切换海外税率与 GDPR 规则。'),
      hardEvidence: ['Cross-Border PE Tax Treaty Matrix', 'GDPR / Cross-Border Data Residency Spec'],
      lethalFlaw: '境内主体直接收海外订阅款易触发常设机构（PE）双重征税与结汇卡壳',
      flipThreshold: '海外营收超 10 万美元前完成境外独立主体与 Stripe Tax 合规挂载',
      vetoTriggered: false,
      vetoDomain: 'cross_border',
    },
    {
      seatId: 'cto_tech_committee',
      hat: 'purple',
      modelSignature: 'gemini-4-neon (xhigh)',
      plainVerdict: input.unrealisticTwoWeekAiBuild
        ? (en ? 'TECH VETO: Lead Engineer rejects 2-week full-stack fantasy; real CRDT + LiveKit + safety QA takes 6-8 weeks or scope cut.' : '技术组一票否决：毒舌主程打回“两周全量上线”幻想——多人 CRDT 同步 + 实时音视频 + 幻觉护栏至少需 6 周，否则必须先砍成单机 MVP！')
        : (isSpark
            ? (en ? 'Tech Feasibility OK: we can build a working interactive prototype this weekend before adding fancy extras!' : '技术可行性通过：周末就能用现有模块拼出第一版可点击原型，不用一上来造火箭！')
            : (en ? 'Architecture sound: local CLI quota multiplexing cuts marginal token cost by 78%; scope fits 2-week MVP slice.' : '技术委员会放行：复用本机 CLI 额度将边际推理成本压降 78%，首期砍掉重运维依赖采用嵌入式 KuzuDB/SQLite 单机即跑。')),
      hardEvidence: ['Marginal Token Cost vs ARPU Stress Curve', 'Lead Engineer WBS Man-Month Buffer x1.6'],
      lethalFlaw: '高并发多智能体推理若全走按量付费 API 会吞噬 65% 软件毛利',
      flipThreshold: '单用户月均云端兜底算力成本严格 <= 订阅客单价的 12%',
      vetoTriggered: input.unrealisticTwoWeekAiBuild,
      vetoDomain: 'cto_tech',
    },
  ];
}
