import type { Edition, Locale, SeatRole, SeatUtterance } from '@arkhe/shared-contracts';

const ROLE: Record<SeatRole, string> = {
  steward: '大内总管：汇总各席位发言写结论，每句话都要标注出自哪条发言',
  ceo: 'CEO：判断需求强度和护城河，选择打分体制（regime），round 1 负责把提案拆成子问题',
  hrd: 'HRD：判断团队与组织能否执行（org_fit）',
  cost_analyst: '成本分析师：判断现金安全（cash_safety）与赔率（odds），给出凯利输入和三态 12 个月税后净现金',
  cpa: 'CPA 财税专席：查税务与账务红线，触碰红线可以一票否决',
  legal_ip: '法务知识产权专席：查侵权与合同风险，触碰红线可以一票否决',
  industry_compliance: '行业合规专席：查牌照与监管红线，触碰红线可以一票否决',
  intl_trade_legal: '国际贸易法务专席：查出口管制、制裁与关税红线，触碰红线可以一票否决',
  cto: 'CTO：判断技术可行性与交付风险，触碰红线可以一票否决',
};
const FIELDS: Partial<Record<SeatRole, string>> = {
  ceo: '必须填 factors.demand、factors.moat（0–100）、regime（cash_cow|power_law|blitz|internal_efficiency）；round 1 填 subQuestions。',
  hrd: '必须填 factors.org_fit（0–100）。',
  cost_analyst: '必须填 factors.cash_safety、factors.odds（0–100）、kelly {pLow,pHigh,b}、cash {optimistic,base,pessimistic}（各 12 个月税后净现金，单位元）。',
};
const LANG: Record<Locale, string> = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', 'en-US': 'English' };
const VETO = new Set<SeatRole>(['legal_ip', 'cpa', 'industry_compliance', 'intl_trade_legal', 'cto']);

export function systemPrompt(seat: SeatRole, locale: Locale, edition: Edition): string {
  if (seat === 'steward') return [
    `你是本次评估的${ROLE.steward}。所有字符串值用${LANG[locale]}书写。`,
    '只输出一个 JSON 对象，不要任何解释：{"conclusion":[{"sentence":"...","utteranceIds":["ceo@1"]}]}。',
    'utteranceIds 只能引用给出的发言 id；不要编造 id；说人话，不用黑话。',
    '结论里不要出现“委员会、圆桌、门禁、评分机制”这类内部说法。',
  ].join('\n');
  return [
    `你是本次评估的${ROLE[seat]}。${edition === 'spark' ? '读者是青少年，用词浅白。' : '读者是企业决策者。'}所有字符串值用${LANG[locale]}书写。`,
    '只输出一个 JSON 对象（可放在 ```json 代码块里），不要任何其它文字。字段：',
    'stance: "support"|"oppose"|"conditional"; claim: 一句话结论; evidence: 至少 1 条证据; flipCondition: 什么数据出现会改判; confidence: 0–1;',
    'predictions（可选）: [{statement, prob: 0–1, dueDays: 30|90}]。',
    VETO.has(seat) ? '若触碰红线，填 veto: {ruleIds: [...], reason}；没有红线就不要填 veto。' : '你没有否决权，禁止填 veto。',
    FIELDS[seat] ?? '',
    '独立判断，不要复述其他席位的结论；禁止“赋能、抓手、闭环、颗粒度、组合拳、综上所述”等黑话，写具体动作和数字。',
    '结论里不要出现“委员会、圆桌、门禁、评分机制”这类内部说法。',
  ].filter(Boolean).join('\n');
}

export function seatPrompt(p: {
  anonId: string; proposal: string; subQuestions: readonly string[];
  prior: readonly Pick<SeatUtterance, 'id' | 'seat' | 'stance' | 'claim' | 'flipCondition'>[];
  round: 1 | 2; reasons?: readonly string[]; extra?: string;
}): string {
  const lines = [`提案编号：${p.anonId}`, `匿名提案：${p.proposal}`, `本轮：round ${p.round}`];
  if (p.subQuestions.length) lines.push('拆题：', ...p.subQuestions.map((q, i) => `${i + 1}. ${q}`));
  if (p.prior.length) lines.push('前序发言：', ...p.prior.map(u => `- [${u.id}] ${u.seat}（${u.stance}）：${u.claim}｜改判条件：${u.flipCondition}`));
  if (p.extra) lines.push(p.extra);
  if (p.reasons?.length) lines.push('上一版回复不合格，请按以下原因重写：', ...p.reasons.map(r => `- ${r}`));
  return lines.join('\n');
}
