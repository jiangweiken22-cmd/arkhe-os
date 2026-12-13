import type { AudienceDraft, AudienceSegment, Edition, FermiStep, Locale } from '@arkhe/shared-contracts';

export interface DeriveAudienceDraftInput {
  idea: string;
  answer1: string;
  locale: Locale;
  edition: Edition;
}

function detectCityTier(text: string, locale: Locale): string {
  if (/一线|北上广深|上海|北京|深圳|广州/.test(text)) return locale === 'en-US' ? 'Tier-1 cities' : '一线城市';
  if (/二线|新一线|杭州|成都|武汉|南京|苏州/.test(text)) return locale === 'en-US' ? 'Tier-2 cities' : '新一线/二线城市';
  if (/下沉|县城|三线|四线/.test(text)) return locale === 'en-US' ? 'Tier-3/4 cities' : '三四线及县域';
  return locale === 'en-US' ? 'Tier-1/2 urban areas' : '一二线城市';
}

function detectAgeGroup(text: string, edition: Edition, locale: Locale): string {
  if (edition === 'spark' || /学生|孩子|家长|少儿|小学|中学|校园|考研|自习/.test(text)) {
    return locale === 'en-US' ? '18-28 students / young parents' : '18-35 岁学生与家长';
  }
  if (/白领|上班族|写字楼|职场|企业|B2B|SaaS/.test(text)) {
    return locale === 'en-US' ? '25-40 urban professionals' : '25-40 岁职场人群';
  }
  if (/银发|老人|退休|中老年/.test(text)) {
    return locale === 'en-US' ? '55+ seniors' : '55 岁以上中老年';
  }
  return locale === 'en-US' ? '22-45 urban consumers' : '22-45 岁城市消费人群';
}

function detectIndustry(text: string, locale: Locale): string {
  const patterns: Array<[RegExp, string, string]> = [
    [/咖啡|餐饮|茶饮|烘焙|外卖|轻食/, '现制饮品与餐饮', 'food & beverage'],
    [/自习室|教育|培训|课程|学习|实训|考研/, '教育与学习服务', 'education & learning'],
    [/软件|SaaS|AI|工具|平台|系统|APP/, '效率软件与数字服务', 'software & digital tools'],
    [/电商|零售|硬件|周边|文创|门店/, '新消费与零售', 'consumer retail'],
    [/健身|健康|医疗|心理|睡眠/, '健康与生活方式', 'health & wellness'],
  ];
  for (const [rx, zh, en] of patterns) {
    if (rx.test(text)) return locale === 'en-US' ? en : zh;
  }
  return locale === 'en-US' ? 'consumer services' : '生活与商业服务';
}

/**
 * 从 Grill 第 1 问（“谁会为它付钱”）和点子标题派生初始目标人群画像草稿。
 * 不改动 5 问结构与 evaluateProblemCharter，全部默认标 estimated: true。
 */
export function deriveAudienceDraft(input: DeriveAudienceDraftInput): AudienceDraft {
  const combined = `${input.idea}\n${input.answer1}`;
  const cityTier = detectCityTier(combined, input.locale);
  const ageGroup = detectAgeGroup(combined, input.edition, input.locale);
  const industry = detectIndustry(combined, input.locale);
  const isEn = input.locale === 'en-US';
  const isTw = input.locale === 'zh-TW';

  const segments: AudienceSegment[] = [
    {
      id: 'core-high-need',
      label: isEn ? 'Core high-need buyers' : isTw ? '核心高頻剛需族群' : '核心高频刚需人群',
      share: 0.35,
      inMarket: true,
      ageGroup,
      cityTier,
      incomeBand: isEn ? 'Middle-high income' : isTw ? '中高收入' : '中高收入',
      currentAlternative: isEn ? 'Existing mainstream providers' : isTw ? '現有主流替代方案' : '现有主流替代方案',
      priceSensitivity: 'low',
      estimated: true,
    },
    {
      id: 'price-sensitive-main',
      label: isEn ? 'Price-sensitive mainstream' : isTw ? '價格敏感主流族群' : '价格敏感主流人群',
      share: 0.4,
      inMarket: true,
      ageGroup,
      cityTier,
      incomeBand: isEn ? 'Middle income' : isTw ? '中等收入' : '中等收入',
      currentAlternative: isEn ? 'Low-cost substitutes or DIY' : isTw ? '低價替代品或自行處理' : '低价替代品或自行解决',
      priceSensitivity: 'high',
      estimated: true,
    },
    {
      id: 'non-target-control',
      label: isEn ? 'Out-of-market control group' : isTw ? '非目標對照族群' : '非目标对照人群',
      share: 0.25,
      inMarket: false,
      ageGroup: isEn ? 'General population' : isTw ? '一般大眾' : '一般大众',
      cityTier,
      incomeBand: isEn ? 'Mixed income' : isTw ? '各收入層' : '各收入层',
      currentAlternative: isEn ? 'No active spend' : isTw ? '目前無相關消費' : '目前无相关消费',
      priceSensitivity: 'high',
      estimated: true,
    },
  ];

  const fermi: FermiStep[] = [
    {
      label: isEn ? 'Total addressable city population' : isTw ? '目標區域常住人口' : '目标区域常住人口',
      low: 1_000_000,
      high: 3_000_000,
      unit: isEn ? 'people' : '人',
      estimated: true,
    },
    {
      label: isEn ? 'Target age & income share' : isTw ? '目標年齡與收入佔比' : '目标年龄与收入占比',
      low: 0.15,
      high: 0.3,
      estimated: true,
    },
    {
      label: isEn ? 'Active category behavior share' : isTw ? '活躍需求行為佔比' : '活跃需求行为占比',
      low: 0.05,
      high: 0.12,
      estimated: true,
    },
  ];

  const summary = isEn
    ? `Estimated draft for ${industry} (${cityTier}, ${ageGroup}); 75% in-market / 25% out-of-market control.`
    : isTw
      ? `基於第 1 問派生的「${industry}」估算畫像草稿（${cityTier}、${ageGroup}）：目標族群 75%，非目標對照 25%。`
      : `基于第 1 问派生的「${industry}」估算画像草稿（${cityTier}、${ageGroup}）：目标人群 75%，非目标对照 25%。`;

  return {
    mode: 'draft',
    industry,
    cityTier,
    ageGroup,
    summary,
    segments,
    fermi,
    estimated: true,
  };
}
