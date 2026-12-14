/**
 * 默认视图的白话转写兜底（仅用于默认可见的卡片/气泡/横幅）。
 * DetailDrawer 完整审计抽屉与导出的完整审计段落必须保留服务端原始数据，不得经过这里。
 */

const TECH_CHANNEL_ERR = /\bENOENT\b|fetch failed|cassette miss|claude-cli|dsh:/i;

const FACTOR_LABELS: Record<string, string> = {
  demand: '需求验证',
  odds: '胜率与赔率',
  cash_safety: '现金安全度',
  moat: '竞争壁垒',
  org_fit: '团队适配度',
  regime: '评分类型',
  kelly: '投入比例依据',
  cash: '现金流测算',
};

/**
 * 裁决卡结论首句：去掉内部委员会口吻，并把「具体分数」与「学术术语」直接从句子里剥离干净。
 * 分数既不换皮成“综合得分”，术语也不留“参考指标”这类看不懂的占位词。
 */
export function plainVerdictHeadline(text: string): string {
  return text
    .replace(/委员会本轮结论[是为]/g, '本轮评估建议')
    .replace(/量化裁决/g, '综合评估')
    .replace(/四字段契约/g, '完整依据')
    .replace(/回音室门禁/g, '观点雷同重审')
    .replace(/Van Westendorp/gi, '划算价格带')
    // 学术术语连同紧邻的并列连接词与后缀名词整段剥离，不留占位词
    .replace(/[与和及、]?\s*\b(?:Brier|Jaccard|Kelly|SSR)\b\s*(?:校准|分析|评分|校验|指数|系数|相似度)?/gi, '')
    // 结论首句里的具体分数整段剥离：括号写法与句中写法都清掉
    .replace(/[，,]?\s*[（(]\s*(?:量化分|综合得分|综合参考分)\s*\d+(?:\.\d+)?(?:\s*\/\s*100|\s*分)?\s*[）)]/g, '')
    .replace(/[，,]?\s*(?:量化分|综合得分|综合参考分)\s*\d+(?:\.\d+)?(?:\s*\/\s*100|\s*分)?/g, '')
    .replace(/^[\s与和及、,，]+/, '')
    .replace(/([，,。；;：:])\s*[与和及、]+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** 裁决卡首屏去分数化摘要：把首屏分心的括号得分片段剥离，让用户先看思考逻辑与分歧。 */
export function plainThinkingHeadline(text: string): string {
  return plainVerdictHeadline(text)
    .replace(/[（(]\s*综合得分\s*\d+(?:\.\d+)?\s*分?\s*[）)]/g, '')
    .replace(/本轮评估建议[“「"]?(?:可以做|先小规模试|先观望|观察|放行|小步试点|不建议做|归档)[”」"]?[：:，,]?\s*/g, '')
    .trim();
}

/** Grill 阻断原因 / 责任人重问提示：将服务端硬门禁术语转成白话。 */
export function plainBlockerReason(reason: string): string {
  const clarity = /当前立项前提清晰度\s*(\d+(?:\.\d+)?)%[（(]未满\s*85%\s*准入红线[，,]禁止启动高管圆桌[）)]/.exec(reason);
  if (clarity) {
    return `关键信息还差一些（完整度 ${clarity[1]}%，补到 85% 才能开始）：谁付钱、成本多少、怎么交付、最多亏多少`;
  }
  if (/禁止填[“「"]老板兼管[”」"]或空缺[：:]必须指定脱产盯盘的一号位责任人/.test(reason)) {
    return '请填一个具体姓名：这件事由他一人全职负责，不能写“老板兼管”，也不能空着';
  }
  if (/必须锁定最大可承受净亏损止损金额[（(]触线无条件停损[）)]/.test(reason)) {
    return '请先定一个数：最多亏到多少钱就必须停手（亏到这个数就不再追加投入）';
  }
  return reason;
}

/** 挂起横幅原因：将底层技术报错转成用户能懂的提示。 */
export function plainSuspendReason(reason: string): string {
  if (TECH_CHANNEL_ERR.test(reason)) {
    return '本机模型通道暂时连不上，已出的发言都保住了，恢复后可以接着跑';
  }
  return reason;
}

/** 过程卡缺项短注：将英文因子名转为中文白话。 */
export function plainMissingFactors(message: string): string {
  const m = /^缺少(?:因子)?[：:]\s*(.+)$/.exec(message.trim());
  if (!m) return message;
  const parts = m[1]
    .split(/[,，、\s]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => FACTOR_LABELS[token] ?? token);
  if (parts.length === 0) return message;
  return `部分评估数据不足，暂不算分（缺少：${parts.join('、')}）`;
}
