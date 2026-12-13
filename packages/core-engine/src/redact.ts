/** 本机脱敏：发往任何模型通道前调用。map: 占位符 → 原文。 */
// ponytail: 正则启发式，宁多勿漏（如“深圳某某科技有限公司”前的动词也可能被吞进 ORG）；需要精准 NER 时再换模型。
const SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤';
const RULES: [string, RegExp][] = [
  ['EMAIL', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['ID', /(?<!\d)\d{17}[\dXx](?!\d)/g],
  ['PHONE', /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/g],
  ['AMOUNT', /[¥￥$]\s?\d[\d,]*(?:\.\d+)?\s?(?:万|亿|千)?元?|\d[\d,]*(?:\.\d+)?\s?(?:万元|亿元|万|亿|元)/g],
  ['ORG', /[\p{Script=Han}A-Za-z0-9]{2,12}?(?:有限公司|集团)|\b(?:[A-Z][\w&-]*\s+){0,3}[A-Z][\w&-]*,?\s+(?:Inc|Ltd)\./gu],
  ['PERSON', new RegExp(`[${SURNAMES}](?:总经理|总监|经理|总|先生|女士)`, 'gu')],
];

export function redact(text: string): { text: string; map: Record<string, string> } {
  const map: Record<string, string> = {};
  const seen = new Map<string, string>();
  const n: Record<string, number> = {};
  let out = text;
  for (const [kind, rx] of RULES) {
    out = out.replace(rx, m => {
      let ph = seen.get(m);
      if (!ph) { ph = `[${kind}_${(n[kind] = (n[kind] ?? 0) + 1)}]`; seen.set(m, ph); map[ph] = m; }
      return ph;
    });
  }
  return { text: out, map };
}

export function restore(text: string, map: Record<string, string>): string {
  return text.replace(/\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]/g, ph => map[ph] ?? ph);
}

export interface SearchQueryInput {
  industry?: string;
  cityTier?: string;
  ageGroup?: string;
  year?: number | string;
  reportTypes?: readonly string[];
}

const PLACEHOLDER_RE = /\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]/g;
const ANONPROP_RE = /\bANON-?PROP(?:[-_]?[A-Za-z0-9]+)*\b/gi;
const QUOTED_BRAND_RE = /[“"「『《'][^”"」』》']{1,40}[”"」』》']/g;
const BARE_LARGE_NUM_RE = /(?<!\d)\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|(?<!\d)\d{4,}(?:\.\d+)?(?!\d)/g;

function cleanOutboundSlot(raw: string | undefined): string {
  if (!raw) return '';
  let s = redact(raw).text;
  s = s.replace(ANONPROP_RE, ' ');
  s = s.replace(PLACEHOLDER_RE, ' ');
  s = s.replace(QUOTED_BRAND_RE, ' ');
  s = s.replace(BARE_LARGE_NUM_RE, ' ');
  return s.replace(/[¥￥$]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanYearSlot(raw: number | string | undefined): string {
  if (raw === undefined) return '';
  const m = String(raw).match(/\b(199\d|20[0-9]\d)\b/);
  return m ? m[1] : '';
}

/**
 * 单向公开检索脱敏：只接受结构化槽位（行业词、城市层级、年龄段、年份、报告类型），
 * 叠加 redact() 及 ANONPROP、占位符、引号品牌词、4 位以上裸数字剥离，确保商业敏感信息绝不外发。
 */
export function buildSearchQueries(input: SearchQueryInput): string[] {
  const industry = cleanOutboundSlot(input.industry);
  const cityTier = cleanOutboundSlot(input.cityTier);
  const ageGroup = cleanOutboundSlot(input.ageGroup);
  const year = cleanYearSlot(input.year);
  const types = (input.reportTypes?.length ? input.reportTypes : ['统计年鉴', '行业报告', '消费意愿'])
    .map(cleanOutboundSlot)
    .filter(Boolean);

  if (!industry && !cityTier && !ageGroup) return [];
  const core = [year, cityTier, ageGroup, industry].filter(Boolean).join(' ');
  const out = new Set<string>();
  for (const rt of types) {
    const q = [core, rt].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (q) out.add(q);
  }
  return [...out];
}
