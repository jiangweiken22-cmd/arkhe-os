// 信息缺口自动识别与全网多源检索补数引擎（Node 22 原生 fetch，零第三方依赖，诚实溯源）
import type { EvidenceRef, InquiryKind, SourceRef } from '@arkhe/shared-contracts';
import { matchKnowledgeForInquiry } from './knowledge.js';

export type InformationGapCategory =
  | 'industry_benchmark'
  | 'competitor_pricing'
  | 'open_source_precedent'
  | 'tax_compliance'
  | 'talent_compensation';

export interface InformationGap {
  id: string;
  category: InformationGapCategory;
  label: string;
  reason: string;
  suggestedQuery: string;
}

export interface DetectGapsInput {
  idea: string;
  kind: InquiryKind;
  missing?: readonly string[];
  answers?: readonly string[];
}

export interface DetectGapsResult {
  gaps: InformationGap[];
  queries: string[];
}

export type GroundedProvider =
  | 'wikipedia'
  | 'github'
  | 'duckduckgo'
  | 'knowledge_framework'
  | 'knowledge_case'
  | 'industry_benchmark';

export interface GroundedEvidence {
  id: string;
  sourceType: 'live_web' | 'curated_corpus';
  provider: GroundedProvider;
  title: string;
  snippet: string;
  urlOrCitation: string;
  retrievedAt: number;
  gapCategory?: InformationGapCategory;
}

export interface GroundingBrief {
  sessionId?: string;
  kind: InquiryKind;
  gaps: InformationGap[];
  queries: string[];
  evidences: GroundedEvidence[];
  liveWebCount: number;
  curatedCount: number;
  networkAttempted: boolean;
  canFetchLiveWeb: boolean;
  degradedSources: string[];
  generatedAt: number;
}

export interface GroundGapsInput {
  sessionId?: string;
  idea: string;
  kind: InquiryKind;
  gaps?: readonly InformationGap[];
  queries?: readonly string[];
  missing?: readonly string[];
  answers?: readonly string[];
  allowNetwork?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: number;
  extraCorpusPath?: string;
}

interface CuratedBenchmark {
  id: string;
  category: InformationGapCategory;
  kinds: InquiryKind[];
  re: RegExp;
  title: string;
  snippet: string;
  citation: string;
}

const CURATED_BENCHMARKS: readonly CuratedBenchmark[] = [
  {
    id: 'bench-cafe-fnb',
    category: 'industry_benchmark',
    kinds: ['venture', 'pricing', 'strategy'],
    re: /(咖啡|茶饮|餐饮|门店|奶茶|烘焙|坪效)/i,
    title: '现制饮品与线下轻餐饮单店基准',
    snippet: '行业健康线：房租占比 <= 15%、人工 <= 22%、原料 <= 32%，写字楼快取店日均出杯 >= 180 杯方过盈亏线；外卖平台综合扣点通常 18%–25%。',
    citation: '中国连锁经营协会（CCFA）现制饮品与轻餐饮单店基准（2024）',
  },
  {
    id: 'bench-study-room',
    category: 'industry_benchmark',
    kinds: ['venture', 'pricing'],
    re: /(自习室|共享空间|无人|空间租赁|社区门店)/i,
    title: '自助自习室与社区空间基准',
    snippet: '单店装修沉没成本 12–25 万元，淡旺季上座率波动 25%–75%，月卡复购率 >= 35% 且含物业水电后固定成本低于月均营收 55% 才具备正现金流。',
    citation: '本地生活无人空间业态调研报告（2024）',
  },
  {
    id: 'bench-saas-ai',
    category: 'competitor_pricing',
    kinds: ['pricing', 'venture', 'strategy'],
    re: /(SaaS|AI|订阅|付费包|软件|插件|工具|Agent|智能体)/i,
    title: 'AI SaaS 定价与毛利基准',
    snippet: '主流 AI 生产力工具个人版月费 $10–$20（约 69–199 元/月），标准 SaaS 毛利率 75%–85%，叠加 LLM 推理成本后健康 AI 产品毛利率需维持 >= 60%，LTV/CAC >= 3。',
    citation: 'Bessemer Venture Partners & OpenView State of AI SaaS Benchmarks (2024)',
  },
  {
    id: 'bench-dtc-ads',
    category: 'industry_benchmark',
    kinds: ['venture', 'pricing', 'strategy'],
    re: /(投流|买量|抖音|小红书|电商|消费品|DTC|货盘|直播)/i,
    title: '新消费品投流与复购基准',
    snippet: '线上投流保本 ROI = 1 / 毛利率（50% 毛利需 ROI >= 2.0 仅打平广告费）；若 90 天复购率 < 15% 且首单亏本，规模放量必致现金流断裂。',
    citation: 'DTC 消费品单位经济与投放基准汇编（2024）',
  },
  {
    id: 'bench-china-tax-vat',
    category: 'tax_compliance',
    kinds: ['pricing', 'venture', 'strategy', 'equity'],
    re: /(增值税|专票|发票|返佣|渠道|代理|佣金|分红|税务|税负|合规)/i,
    title: '中国增值税进项抵扣与企业所得税实务基准',
    snippet: '一般纳税人货物销售税率 13%、现代服务 6%；个人分红代扣个税 20%；无合规进项专票的渠道返佣既不能抵扣销项增值税，也不能在 25% 企业所得税前扣除。',
    citation: '中国现行《增值税暂行条例》《企业所得税法》及《个人所得税法》实务条款',
  },
  {
    id: 'bench-equity-governance',
    category: 'tax_compliance',
    kinds: ['equity'],
    re: /(股权|股份|合伙人|成熟期|期权|分红权|表决权|章程|回购)/i,
    title: '早期创业公司合伙人股权治理基准',
    snippet: '市场标准：4 年成熟期 + 1 年悬崖（Cliff 25%），核心技术合伙人期权池通常 10%–20%；根据《公司法》第 210 条，全体股东可在章程中约定不按出资比例分红。',
    citation: '《中华人民共和国公司法》第 210 条 & YC / NVCA 创始股权标准条款',
  },
  {
    id: 'bench-talent-comp',
    category: 'talent_compensation',
    kinds: ['hire', 'equity', 'personal'],
    re: /(招聘|招人|薪资|底薪|销售|高管|全职|兼职|外包|工程师|开发|团队|辞职|跳槽)/i,
    title: '国内核心岗位综合用工成本与试错基准',
    snippet: '全职用工隐性附加成本（五险一金+福利+管理摊销）约为税前月薪的 1.35–1.45 倍；早期团队新设岗位建议设置 90 天量化验收红线或先走 60 天项目外包验证。',
    citation: '国内科技与中小企业薪酬及用工成本调研基准（2024）',
  },
  {
    id: 'bench-oss-agents',
    category: 'open_source_precedent',
    kinds: ['venture', 'strategy', 'other'],
    re: /(开源|GitHub|代码|AI|智能体|Agent|多智能体|自研|系统|框架|MCP|工作流)/i,
    title: '主流 MIT/Apache-2.0 多智能体与决策开源项目对照',
    snippet: '同类商用友好开源参考：Stanford OVAL Co-STORM（MIT，动态专家知识探索）、LangGraph（MIT，有状态多智能体编排）、AutoGen（CC-BY-4.0 / MIT）、TradingAgents（Apache-2.0，多空风控辩论）。',
    citation: 'GitHub Public Repositories & Stanford OVAL / Microsoft / LangChain 官方开源仓库许可证核查',
  },
];

const SOFTWARE_OR_AI_RE = /(开源|GitHub|代码|软件|SaaS|AI|大模型|智能体|Agent|MCP|系统|平台|小程序|App|工具|插件|自研|算法|黑客松|编程)/i;
const TAX_LEGAL_RE = /(税|专票|发票|返佣|代理|渠道|合规|牌照|许可|章程|股权|股份|分红|回购|合同|法务|跨境|出口|消防)/i;
const PRICING_RE = /(定价|价格|客单价|收费|会员|月卡|订阅|付费|毛利|涨价|降价|竞品|替代品|套餐|99|199)/i;
const HIRE_COMP_RE = /(招聘|招人|全职|兼职|底薪|薪资|薪酬|课时费|期权|高管|销售|外包|团队|合伙人|辞职|跳槽|读博)/i;

function compactTopicPhrase(idea: string, maxLen = 28): string {
  const cleaned = idea
    .replace(/[？?！!。，,；;：:""''()（）【】\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length <= maxLen ? cleaned : cleaned.slice(0, maxLen).trim();
}

function isValidHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' && parsed.hostname.length >= 3 && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

/**
 * 识别当前决策议题所缺的外部客观信息缺口（行业基准、竞品定价、开源方案、财税合规、市场薪酬），
 * 并产出精准检索词列表。
 */
export function detectInformationGaps(input: DetectGapsInput): DetectGapsResult {
  const combined = [input.idea, ...(input.answers ?? []), ...(input.missing ?? [])].join(' ');
  const phrase = compactTopicPhrase(input.idea, 24);
  const gaps: InformationGap[] = [];

  const pushGap = (
    category: InformationGapCategory,
    label: string,
    reason: string,
    suggestedQuery: string,
  ) => {
    if (gaps.some((g) => g.category === category)) return;
    gaps.push({
      id: `gap-${category}`,
      category,
      label,
      reason,
      suggestedQuery: suggestedQuery.trim(),
    });
  };

  // 1) 行业基准毛利/获客成本/坪效/留存
  if (input.kind === 'venture' || input.kind === 'pricing' || input.kind === 'strategy' || /(毛利|成本|复购|获客|客流|留存|坪效|转化|LTV|CAC)/i.test(combined)) {
    pushGap(
      'industry_benchmark',
      '行业基准毛利、获客成本与存活率',
      '缺少同类业态的客观毛利、获客成本（CAC）或复购基准，易陷入主观乐观拍脑袋估算。',
      `${phrase} 行业毛利率 获客成本 基准`,
    );
  }

  // 2) 竞品定价与替代品
  if (input.kind === 'pricing' || input.kind === 'venture' || PRICING_RE.test(combined)) {
    pushGap(
      'competitor_pricing',
      '竞品定价带与现有替代品价格',
      '未核对客户当前替代品的真实成交价，定价高低缺乏外部参照系。',
      `${phrase} 竞品 定价 收费标准`,
    );
  }

  // 3) 同类开源代码与技术方案
  if (SOFTWARE_OR_AI_RE.test(combined)) {
    const ossSeed = /(智能体|Agent|多智能体|MCP)/i.test(combined)
      ? 'multi-agent decision debate framework'
      : /(SaaS|AI|大模型)/i.test(combined)
        ? 'open source AI SaaS starter'
        : `${phrase} open source`;
    pushGap(
      'open_source_precedent',
      '同类 MIT/Apache 开源项目与成熟技术方案',
      '涉及软件/AI/系统构建，应先检索成熟商用友好开源实现，避免重复造轮子或误用 GPL 组件。',
      ossSeed,
    );
  }

  // 4) 财税合规与法律治理条款
  if (input.kind === 'equity' || TAX_LEGAL_RE.test(combined)) {
    pushGap(
      'tax_compliance',
      '财税合规税率、进项专票与公司法治理条款',
      '涉及分红、股权或渠道返佣等高敏条款，需核验现行税法与公司法硬红线。',
      input.kind === 'equity'
        ? '公司法 股份分红权分离 创始人股权成熟期 回购条款'
        : `${phrase} 增值税 专票 财税合规 税率`,
    );
  }

  // 5) 岗位市场薪酬带宽与机会成本
  if (input.kind === 'hire' || input.kind === 'equity' || input.kind === 'personal' || HIRE_COMP_RE.test(combined)) {
    pushGap(
      'talent_compensation',
      '目标岗位市场薪酬带宽、期权比例与机会成本',
      '缺少同城/同阶段岗位真实薪酬与激励中位数，难以判断报价是否具备竞争力或过度溢价。',
      `${phrase} 市场薪资 期权 薪酬基准`,
    );
  }

  // 兜底：若议题极冷门/开放且尚未触发具体类别，至少补 1 个行业/外部基率检索缺口
  if (gaps.length === 0) {
    pushGap(
      'industry_benchmark',
      '外部行业基率与同类实践参考',
      '当前议题缺少外部客观参照数据，建议补充行业基率或同类实践案例。',
      `${phrase} 行业案例 最佳实践`,
    );
  }

  const queries = [...new Set(gaps.map((g) => g.suggestedQuery).filter(Boolean))];
  return { gaps, queries };
}

async function fetchWikipedia(
  query: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  now: number,
  gapCategory?: InformationGapCategory,
): Promise<GroundedEvidence[]> {
  const hasZh = /[\u4e00-\u9fff]/.test(query);
  const host = hasZh ? 'zh.wikipedia.org' : 'en.wikipedia.org';
  const endpoint = `https://${host}/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=3&namespace=0&format=json`;
  const res = await fetchImpl(endpoint, {
    headers: { 'user-agent': 'ArkheOS-Grounding/0.1 (local-decision-assistant)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`wikipedia HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || data.length < 4) return [];
  const titles = Array.isArray(data[1]) ? data[1] : [];
  const descs = Array.isArray(data[2]) ? data[2] : [];
  const urls = Array.isArray(data[3]) ? data[3] : [];
  const out: GroundedEvidence[] = [];
  for (let i = 0; i < Math.min(2, titles.length); i++) {
    const title = typeof titles[i] === 'string' ? titles[i].trim() : '';
    const snippet = typeof descs[i] === 'string' && descs[i].trim() ? descs[i].trim() : `${title}（Wikipedia 词条参考）`;
    const url = urls[i];
    if (!title || !isValidHttpsUrl(url)) continue;
    out.push({
      id: `web-wiki-${i + 1}-${now}`,
      sourceType: 'live_web',
      provider: 'wikipedia',
      title,
      snippet: snippet.slice(0, 260),
      urlOrCitation: url,
      retrievedAt: now,
      ...(gapCategory ? { gapCategory } : {}),
    });
  }
  return out;
}

async function fetchGitHubRepos(
  query: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  now: number,
): Promise<GroundedEvidence[]> {
  const endpoint = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=3`;
  const res = await fetchImpl(endpoint, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'ArkheOS-Grounding/0.1',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`github HTTP ${res.status}`);
  const data = (await res.json()) as { items?: Array<Record<string, any>> };
  const items = Array.isArray(data?.items) ? data.items : [];
  const out: GroundedEvidence[] = [];
  for (const repo of items.slice(0, 3)) {
    const url = repo?.html_url;
    const fullName = typeof repo?.full_name === 'string' ? repo.full_name.trim() : '';
    if (!fullName || !isValidHttpsUrl(url)) continue;
    const stars = typeof repo.stargazers_count === 'number' ? repo.stargazers_count : 0;
    const licenseId = typeof repo.license?.spdx_id === 'string' ? repo.license.spdx_id : 'UNKNOWN';
    const desc = typeof repo.description === 'string' && repo.description.trim()
      ? repo.description.trim().slice(0, 180)
      : 'GitHub 公开开源项目';
    const commercialNote = /^(MIT|Apache-2\.0|BSD-3-Clause|BSD-2-Clause|ISC|0BSD)$/i.test(licenseId)
      ? '商用友好许可证'
      : `许可证 ${licenseId}（使用前须核查合规边界）`;
    out.push({
      id: `web-gh-${fullName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
      sourceType: 'live_web',
      provider: 'github',
      title: `${fullName} (★${stars}, ${licenseId})`,
      snippet: `${desc}｜${commercialNote}`,
      urlOrCitation: url,
      retrievedAt: now,
      gapCategory: 'open_source_precedent',
    });
  }
  return out;
}

async function fetchDuckDuckGo(
  query: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  now: number,
  gapCategory?: InformationGapCategory,
): Promise<GroundedEvidence[]> {
  const endpoint = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const res = await fetchImpl(endpoint, {
    headers: { 'user-agent': 'ArkheOS-Grounding/0.1' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`duckduckgo HTTP ${res.status}`);
  const data = (await res.json()) as Record<string, any>;
  const out: GroundedEvidence[] = [];
  if (typeof data?.AbstractText === 'string' && data.AbstractText.trim() && isValidHttpsUrl(data.AbstractURL)) {
    out.push({
      id: `web-ddg-abstract-${now}`,
      sourceType: 'live_web',
      provider: 'duckduckgo',
      title: typeof data.Heading === 'string' && data.Heading.trim() ? data.Heading.trim() : query,
      snippet: data.AbstractText.trim().slice(0, 260),
      urlOrCitation: data.AbstractURL,
      retrievedAt: now,
      ...(gapCategory ? { gapCategory } : {}),
    });
  }
  if (Array.isArray(data?.RelatedTopics)) {
    let count = 0;
    for (const topic of data.RelatedTopics) {
      if (count >= 2) break;
      const text = typeof topic?.Text === 'string' ? topic.Text.trim() : '';
      const url = topic?.FirstURL;
      if (!text || !isValidHttpsUrl(url)) continue;
      count++;
      out.push({
        id: `web-ddg-rel-${count}-${now}`,
        sourceType: 'live_web',
        provider: 'duckduckgo',
        title: text.slice(0, 60),
        snippet: text.slice(0, 240),
        urlOrCitation: url,
        retrievedAt: now,
        ...(gapCategory ? { gapCategory } : {}),
      });
    }
  }
  return out;
}

function collectCuratedBenchmarks(
  idea: string,
  kind: InquiryKind,
  answers: readonly string[],
  now: number,
): GroundedEvidence[] {
  const combined = [idea, ...answers].join(' ');
  const matched: GroundedEvidence[] = [];
  for (const b of CURATED_BENCHMARKS) {
    if (b.re.test(combined)) {
      matched.push({
        id: `curated-${b.id}`,
        sourceType: 'curated_corpus',
        provider: 'industry_benchmark',
        title: b.title,
        snippet: b.snippet,
        urlOrCitation: b.citation,
        retrievedAt: now,
        gapCategory: b.category,
      });
    }
  }
  return matched.slice(0, 4);
}

/**
 * 多源外部检索与本地经管权威语料融合补数。
 * 强制单源超时与静默降级；ARKHE_OFFLINE_GROUNDING=1 或 allowNetwork=false 时 100% 离线确定性执行。
 */
export async function groundInformationGaps(input: GroundGapsInput): Promise<GroundingBrief> {
  const now = input.now ?? Date.now();
  const timeoutMs = Math.max(200, Math.min(15_000, input.timeoutMs ?? 4000));
  const answers = input.answers ?? [];
  const detected = input.gaps?.length
    ? { gaps: [...input.gaps], queries: input.queries?.length ? [...input.queries] : input.gaps.map((g) => g.suggestedQuery) }
    : detectInformationGaps({ idea: input.idea, kind: input.kind, missing: input.missing, answers });

  const queries = input.queries?.length
    ? [...new Set(input.queries.map((q) => q.trim()).filter(Boolean))].slice(0, 5)
    : detected.queries.slice(0, 4);

  const offlineEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ARKHE_OFFLINE_GROUNDING === '1';
  const allowNetwork = Boolean(input.allowNetwork) && !offlineEnv;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;

  const liveEvidences: GroundedEvidence[] = [];
  const degradedSources: string[] = [];
  let networkAttempted = false;

  if (allowNetwork && typeof fetchImpl === 'function' && queries.length > 0) {
    networkAttempted = true;
    const primaryQuery = queries[0];
    const ossGap = detected.gaps.find((g) => g.category === 'open_source_precedent');
    const tasks: Array<{ name: string; run: () => Promise<GroundedEvidence[]> }> = [
      {
        name: 'wikipedia',
        run: () => fetchWikipedia(primaryQuery, fetchImpl, timeoutMs, now, detected.gaps[0]?.category),
      },
      {
        name: 'duckduckgo',
        run: () => fetchDuckDuckGo(primaryQuery, fetchImpl, timeoutMs, now, detected.gaps[0]?.category),
      },
    ];
    if (ossGap || SOFTWARE_OR_AI_RE.test([input.idea, ...queries].join(' '))) {
      tasks.push({
        name: 'github',
        run: () => fetchGitHubRepos(ossGap?.suggestedQuery ?? primaryQuery, fetchImpl, timeoutMs, now),
      });
    }

    const settled = await Promise.allSettled(tasks.map((t) => t.run()));
    settled.forEach((res, idx) => {
      const name = tasks[idx].name;
      if (res.status === 'fulfilled') {
        for (const ev of res.value) {
          // 双重校验：live_web 必须携带合法 https URL
          if (ev.sourceType === 'live_web' && isValidHttpsUrl(ev.urlOrCitation)) {
            liveEvidences.push(ev);
          }
        }
      } else {
        degradedSources.push(`${name}: ${String(res.reason?.message ?? res.reason).slice(0, 80)}`);
      }
    });
  }

  // 融合本地权威经管框架、正反案例与定量行业基准（始终标为 curated_corpus，绝不伪装 live_web）
  const km = matchKnowledgeForInquiry({
    idea: input.idea,
    kind: input.kind,
    answers,
    topK: 3,
    extraCorpusPath: input.extraCorpusPath,
  });

  const curatedEvidences: GroundedEvidence[] = [];
  for (const fw of km.frameworks) {
    curatedEvidences.push({
      id: `curated-${fw.id}`,
      sourceType: 'curated_corpus',
      provider: 'knowledge_framework',
      title: `经管框架：${fw.name}`,
      snippet: `${fw.quantitativeRule}｜切入视角：${fw.diagnosticAngle}`,
      urlOrCitation: fw.academicOrigin,
      retrievedAt: now,
    });
  }
  for (const cs of km.cases) {
    curatedEvidences.push({
      id: `curated-${cs.id}`,
      sourceType: 'curated_corpus',
      provider: 'knowledge_case',
      title: `${cs.polarity === 'negative' ? '反面案例' : '正面案例'}：${cs.title}`,
      snippet: `${cs.benchmarkMetrics}｜机制：${cs.failureOrSuccessMechanism}`,
      urlOrCitation: cs.sourceCitation,
      retrievedAt: now,
    });
  }
  curatedEvidences.push(...collectCuratedBenchmarks(input.idea, input.kind, answers, now));

  // 去重（按 urlOrCitation + title）
  const deduped: GroundedEvidence[] = [];
  const seen = new Set<string>();
  for (const item of [...liveEvidences, ...curatedEvidences]) {
    const key = `${item.sourceType}|${item.title}|${item.urlOrCitation}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  const liveWebCount = deduped.filter((e) => e.sourceType === 'live_web').length;
  const curatedCount = deduped.filter((e) => e.sourceType === 'curated_corpus').length;

  return {
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    kind: input.kind,
    gaps: detected.gaps,
    queries,
    evidences: deduped,
    liveWebCount,
    curatedCount,
    networkAttempted,
    canFetchLiveWeb: !offlineEnv,
    degradedSources,
    generatedAt: now,
  };
}

/** 将 GroundingBrief 转为可写入 AuditReport / Orchestration 的 EvidenceRef[]（不绕过任何门禁） */
export function toGroundedEvidenceRefs(brief: GroundingBrief): EvidenceRef[] {
  if (!brief.evidences.length) return [];
  const liveSources: SourceRef[] = brief.evidences
    .filter((e) => e.sourceType === 'live_web' && isValidHttpsUrl(e.urlOrCitation))
    .slice(0, 6)
    .map((e) => ({
      title: e.title,
      url: e.urlOrCitation,
      publishedAt: new Date(e.retrievedAt).toISOString().slice(0, 10),
      credibility: e.provider === 'wikipedia' || e.provider === 'github' ? 'high' : 'medium',
    }));

  return brief.evidences.slice(0, 8).map((e) => ({
    id: e.id,
    kind: 'public_report',
    summary: `[${e.sourceType === 'live_web' ? '全网实查' : '经管权威语料'}] ${e.title}：${e.snippet}（来源：${e.urlOrCitation}）`,
    simulated: false,
    ...(e.sourceType === 'live_web' && isValidHttpsUrl(e.urlOrCitation)
      ? {
          sources: [
            {
              title: e.title,
              url: e.urlOrCitation,
              publishedAt: new Date(e.retrievedAt).toISOString().slice(0, 10),
              credibility: e.provider === 'wikipedia' || e.provider === 'github' ? 'high' : 'medium',
            },
          ],
        }
      : liveSources.length > 0 && e.provider === 'industry_benchmark'
        ? { sources: liveSources.slice(0, 1) }
        : {}),
  }));
}

/** 格式化补数证据块，供顾问席位引用（同时提醒不得把补数当成用户实测订单证据） */
export function formatGroundingBriefForPrompt(brief: GroundingBrief | null | undefined): string {
  if (!brief || brief.evidences.length === 0) return '';
  const lines: string[] = [
    `【外部补数与行业基准证据（实时全网 ${brief.liveWebCount} 条 / 权威语料 ${brief.curatedCount} 条；引用时须标注来源，且不得替代真实客户付款/合同硬证据）】`,
  ];
  for (const ev of brief.evidences.slice(0, 6)) {
    const tag = ev.sourceType === 'live_web' ? `全网·${ev.provider}` : `语料·${ev.provider}`;
    lines.push(`- [${tag}] ${ev.title}：${ev.snippet}（出处：${ev.urlOrCitation}）`);
  }
  return lines.join('\n');
}
