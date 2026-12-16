import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InquiryKind } from '@arkhe/shared-contracts';
import {
  AGENT_DEBATE_OPERATORS,
  BUSINESS_CASES,
  BUSINESS_FRAMEWORKS,
  CASE_RELEVANCE_THRESHOLD,
  FRAMEWORK_RELEVANCE_THRESHOLD,
  formatKnowledgeBriefForPrompt,
  loadMergedKnowledgeCorpus,
  matchKnowledgeForInquiry,
} from './knowledge.js';

test('经管知识库内置数量与结构完整性：>=24 框架、>=30 案例覆盖全部 7 类且兼具正反例与证据层级标注', () => {
  assert.ok(BUSINESS_FRAMEWORKS.length >= 24, `期望 >=24 个框架，实际 ${BUSINESS_FRAMEWORKS.length}`);
  assert.ok(BUSINESS_CASES.length >= 30, `期望 >=30 个案例，实际 ${BUSINESS_CASES.length}`);
  assert.ok(AGENT_DEBATE_OPERATORS.length >= 4, '应包含 Co-STORM/TradingAgents/MAD/Anti-Sycophancy 算子');

  const fwIds = new Set(BUSINESS_FRAMEWORKS.map((f) => f.id));
  assert.equal(fwIds.size, BUSINESS_FRAMEWORKS.length, '框架 id 不得重复');
  for (const fw of BUSINESS_FRAMEWORKS) {
    assert.ok(fw.academicOrigin.length >= 6);
    assert.ok(fw.quantitativeRule.length >= 10);
    assert.ok(fw.diagnosticAngle.length >= 10);
    assert.ok(fw.kinds.length >= 1);
    assert.ok(fw.keywords.length >= 3);
    assert.equal(fw.keywords.includes('黑客松'), false, `框架 ${fw.id} 不应含截图特调词「黑客松」`);
  }

  const caseIds = new Set(BUSINESS_CASES.map((c) => c.id));
  assert.equal(caseIds.size, BUSINESS_CASES.length, '案例 id 不得重复');
  for (const cs of BUSINESS_CASES) {
    assert.equal(cs.keywords.includes('黑客松'), false, `案例 ${cs.id} 不应含截图特调词「黑客松」`);
  }

  const allKinds: InquiryKind[] = ['venture', 'equity', 'hire', 'pricing', 'strategy', 'personal', 'other'];
  for (const kind of allKinds) {
    const subset = BUSINESS_CASES.filter((c) => c.kind === kind);
    assert.ok(subset.length >= 4, `${kind} 类至少需要 4 个正反案例，实际 ${subset.length}`);
    assert.ok(subset.some((c) => c.polarity === 'positive'), `${kind} 类缺少正面案例`);
    assert.ok(subset.some((c) => c.polarity === 'negative'), `${kind} 类缺少反面案例`);
  }
});

test('核心业务场景精准命中对应经管理论框架与正反案例', () => {
  // 1) 股权激励与分红分离
  const eq = matchKnowledgeForInquiry({
    idea: '我想做AI少年黑客松俱乐部，技术合伙人要20%利润分成+课时费+偏高股份，我想用中高底薪+绩效+股份与分红权分离并设4年成熟期，这样对吗？',
    kind: 'equity',
    topK: 3,
  });
  assert.ok(eq.frameworks.length >= 2);
  assert.ok(eq.frameworks.some((f) => f.id === 'fw-vesting-cliff' || f.id === 'fw-slicing-pie'));
  assert.ok(eq.cases.some((c) => c.polarity === 'negative'));
  assert.ok(eq.cases.some((c) => c.polarity === 'positive'));
  assert.ok(eq.frameworks.every((f) => f.relevanceScore >= FRAMEWORK_RELEVANCE_THRESHOLD));
  assert.ok(eq.cases.every((c) => c.relevanceScore >= CASE_RELEVANCE_THRESHOLD));

  // 2) 渠道返佣缺增值税进项专票
  const vat = matchKnowledgeForInquiry({
    idea: '我们给B2B代理渠道 30% 现金返佣，但代理商开不出增值税进项专票，名义毛利 35% 算不算赚钱？',
    kind: 'pricing',
    topK: 3,
  });
  assert.ok(vat.frameworks.some((f) => f.id === 'fw-china-vat-rebate'), '必须命中中国增值税进项专票抵扣链框架');
  assert.ok(vat.cases.some((c) => c.id === 'case-pricing-neg-vat-rebate-inversion'), '必须命中渠道返佣缺专票反例');

  // 3) 消费品投流买量 LTV < CAC
  const ad = matchKnowledgeForInquiry({
    idea: '新消费品在抖音投流买量，客单价 89 元、毛利 45%，目前获客成本 CAC 65 元，90 天复购很低，要不要继续加预算放量？',
    kind: 'venture',
    topK: 3,
  });
  assert.ok(ad.frameworks.some((f) => f.id === 'fw-unit-economics'));
  assert.ok(ad.cases.some((c) => c.id === 'case-venture-neg-ltv-below-cac'));

  // 4) 格式化席位上下文块包含定量红线与反阿谀博弈纪律
  const brief = formatKnowledgeBriefForPrompt(vat, 'cpa');
  assert.match(brief, /内置经管理论与正反案例参考/);
  assert.match(brief, /博弈纪律/);
});

test('严格相关性阈值：无意义或极低相关文本宁缺毋滥，返回空数组绝不生搬硬套', () => {
  const noise = matchKnowledgeForInquiry({
    idea: 'zzz qqq 随便聊聊今天窗外云朵形状 12345',
    kind: 'other',
    topK: 3,
  });
  assert.equal(noise.frameworks.length, 0, '无关文本不应强行匹配框架');
  assert.equal(noise.cases.length, 0, '无关文本不应强行匹配案例');
  assert.equal(noise.debateOperators.length, 0);
  assert.equal(formatKnowledgeBriefForPrompt(noise, 'ceo'), '');
});

test('支持可选外部扩展语料 JSON 合并去重与损坏文件静默降级', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arkhe-corpus-test-'));
  try {
    const extraPath = join(dir, 'extra.json');
    writeFileSync(extraPath, JSON.stringify({
      frameworks: [
        {
          id: 'fw-bmc-9', // 重复 id 应被去重跳过
          name: '重复框架',
          academicOrigin: 'dup',
          kinds: ['venture'],
          keywords: ['重复'],
          quantitativeRule: 'dup',
          diagnosticAngle: 'dup',
        },
        {
          id: 'fw-custom-quantum-pricing',
          name: '冷链损耗动态边际核算模型',
          academicOrigin: '冷链物流实务研究 (2025)',
          kinds: ['venture'],
          keywords: ['冷链', '生鲜', '损耗率', '前置仓', '冷库'],
          quantitativeRule: '生鲜冷链综合损耗率必须 <= 4%，否则履约毛利无法覆盖冷库电费。',
          diagnosticAngle: '重点核查冷链断链损耗率与履约半径。',
        },
      ],
      cases: [
        {
          id: 'case-custom-coldchain',
          kind: 'venture',
          title: '社区生鲜前置仓因冷链损耗率高达 11% 导致履约亏损关停',
          polarity: 'negative',
          industry: '冷链生鲜',
          keywords: ['冷链', '生鲜', '损耗率', '前置仓', '冷库'],
          benchmarkMetrics: '行业盈亏线要求损耗率 <= 4%、客单价 >= 65 元',
          failureOrSuccessMechanism: '高周转未跑通导致临期报损吃掉全部毛利',
          sourceCitation: '生鲜冷链运营复盘 (2025)',
        },
        {
          id: 'case-custom-keymetrics-array',
          kind: 'venture',
          title: '区域冷链共享仓通过统一温控把损耗压到 2.8% 实现盈利',
          polarity: 'positive',
          industry: '冷链生鲜',
          triggers: ['冷链', '共享仓', '温控', '损耗率', '冷库'],
          keyMetrics: ['综合损耗率 <= 2.8%', '  ', '冷库周转天數 <= 3 天'],
          lesson: '多商户共享冷库摊薄固定电费并通过动态预警控制临期报损',
          sourceNote: '冷链物流协会实务汇编 (2025)',
        },
      ],
    }), 'utf8');

    const loaded = loadMergedKnowledgeCorpus(extraPath);
    assert.equal(loaded.extraLoaded, true);
    assert.equal(loaded.frameworks.length, BUSINESS_FRAMEWORKS.length + 1);
    assert.equal(loaded.cases.length, BUSINESS_CASES.length + 2);
    const arrayCase = loaded.cases.find((c) => c.id === 'case-custom-keymetrics-array');
    assert.ok(arrayCase, 'keyMetrics 为 string[] 的外部案例应成功加载而非静默丢弃');
    assert.equal(arrayCase.benchmarkMetrics, '综合损耗率 <= 2.8%；冷库周转天數 <= 3 天');

    // 文件未变时命中 mtimeMs 内存缓存直接复用对象引用
    const loadedCached = loadMergedKnowledgeCorpus(extraPath);
    assert.equal(loadedCached, loaded, '同一路径且 mtimeMs 未变时应命中内存缓存');

    const hit = matchKnowledgeForInquiry({
      idea: '我们要做社区生鲜冷链前置仓与共享仓温控，目前担心损耗率和冷库成本太高',
      kind: 'venture',
      extraCorpusPath: extraPath,
    });
    assert.ok(hit.frameworks.some((f) => f.id === 'fw-custom-quantum-pricing'));
    assert.ok(hit.cases.some((c) => c.id === 'case-custom-coldchain'));
    assert.ok(hit.cases.some((c) => c.id === 'case-custom-keymetrics-array'));

    // 纯 ASCII 数字词边界：'99' 绝不得误命中 'xyz999'
    const noiseWithDigits = matchKnowledgeForInquiry({
      idea: 'xyz999 随便聊聊今天窗外云朵颜色和下午茶散步路线',
      kind: 'other',
      topK: 3,
    });
    assert.equal(noiseWithDigits.frameworks.length, 0);
    assert.equal(noiseWithDigits.cases.length, 0);

    // 损坏 JSON 文件应静默降级不抛错
    const brokenPath = join(dir, 'broken.json');
    writeFileSync(brokenPath, '{not-valid-json', 'utf8');
    const fallback = loadMergedKnowledgeCorpus(brokenPath);
    assert.equal(fallback.extraLoaded, false);
    assert.equal(fallback.frameworks.length, BUSINESS_FRAMEWORKS.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
