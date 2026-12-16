import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectInformationGaps,
  formatGroundingBriefForPrompt,
  groundInformationGaps,
  toGroundedEvidenceRefs,
} from './webGrounding.js';

test('detectInformationGaps：按议题类型精准识别财税、开源、定价与薪酬缺口', () => {
  const aiSaas = detectInformationGaps({
    idea: '我们要基于开源多智能体架构做一款 AI SaaS 定价 199 元/月，并招一名全职工程师，还担心渠道返佣专票税务问题',
    kind: 'pricing',
    missing: ['竞品定价', '税负结构'],
  });
  const cats = new Set(aiSaas.gaps.map((g) => g.category));
  assert.ok(cats.has('industry_benchmark'));
  assert.ok(cats.has('competitor_pricing'));
  assert.ok(cats.has('open_source_precedent'));
  assert.ok(cats.has('tax_compliance'));
  assert.ok(cats.has('talent_compensation'));
  assert.ok(aiSaas.queries.length >= 4);

  // 冷门/开放议题至少识别出 1 个外部基率缺口
  const niche = detectInformationGaps({
    idea: '下季度组织手工陶艺社群交流活动的节奏怎么定',
    kind: 'other',
  });
  assert.ok(niche.gaps.length >= 1);
  assert.ok(niche.queries.length >= 1);
});

test('groundInformationGaps：离线模式 100% 确定性返回 curated_corpus，绝不伪造 live_web 或 URL', async () => {
  const brief = await groundInformationGaps({
    sessionId: 's-offline',
    idea: '给B2B代理渠道 30% 返佣但代理开不出增值税专票，毛利 35% 能不能干？',
    kind: 'pricing',
    allowNetwork: false,
    now: 1_700_000_000_000,
  });

  assert.equal(brief.networkAttempted, false);
  assert.equal(brief.liveWebCount, 0);
  assert.ok(brief.curatedCount >= 2);
  assert.ok(brief.evidences.every((e) => e.sourceType === 'curated_corpus'));
  assert.ok(brief.evidences.every((e) => !e.urlOrCitation.startsWith('http://')));
  assert.ok(brief.evidences.some((e) => e.title.includes('增值税')));

  const refs = toGroundedEvidenceRefs(brief);
  assert.ok(refs.length >= 2);
  assert.ok(refs.every((r) => r.simulated === false && r.kind === 'public_report'));
});

test('groundInformationGaps：注入 mock fetch 验证 Wikipedia + GitHub + DuckDuckGo 多源解析与单源失败静默降级', async () => {
  const prevOffline = process.env.ARKHE_OFFLINE_GROUNDING;
  delete process.env.ARKHE_OFFLINE_GROUNDING;
  try {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('wikipedia.org')) {
        return new Response(
          JSON.stringify([
            'multi-agent',
            ['Multi-agent system', 'InvalidHttpEntry'],
            ['A multi-agent system is a computerized system composed of multiple interacting intelligent agents.', 'Bad scheme'],
            ['https://en.wikipedia.org/wiki/Multi-agent_system', 'http://insecure.example.com/bad'],
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('api.github.com')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                full_name: 'stanford-oval/storm',
                html_url: 'https://github.com/stanford-oval/storm',
                stargazers_count: 25000,
                license: { spdx_id: 'MIT' },
                description: 'An LLM-powered knowledge curation system (STORM / Co-STORM).',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('api.duckduckgo.com')) {
        // 模拟 DuckDuckGo 超时/503 故障，验证静默降级不抛异常
        return new Response('Service Unavailable', { status: 503 });
      }
      throw new Error(`unexpected url ${url}`);
    };

    const brief = await groundInformationGaps({
      sessionId: 's-live',
      idea: '我们要基于开源多智能体架构做 AI 战略决策产品，定价 199 元/月',
      kind: 'venture',
      allowNetwork: true,
      fetchImpl: mockFetch,
      timeoutMs: 2000,
      now: 1_700_000_001_000,
    });

    assert.equal(brief.networkAttempted, true);
    assert.equal(brief.liveWebCount, 2, '应过滤掉非 https 的无效条目，仅保留 2 条合法 live_web');
    assert.ok(brief.curatedCount >= 2);
    assert.equal(brief.degradedSources.length, 1);
    assert.match(brief.degradedSources[0], /duckduckgo/);

    const gh = brief.evidences.find((e) => e.provider === 'github');
    assert.ok(gh);
    assert.equal(gh.sourceType, 'live_web');
    assert.equal(gh.urlOrCitation, 'https://github.com/stanford-oval/storm');
    assert.match(gh.snippet, /商用友好许可证/);

    const wiki = brief.evidences.find((e) => e.provider === 'wikipedia');
    assert.ok(wiki);
    assert.equal(wiki.urlOrCitation, 'https://en.wikipedia.org/wiki/Multi-agent_system');

    const promptBlock = formatGroundingBriefForPrompt(brief);
    assert.match(promptBlock, /实时全网 2 条/);
    assert.match(promptBlock, /https:\/\/github\.com\/stanford-oval\/storm/);
  } finally {
    if (prevOffline !== undefined) process.env.ARKHE_OFFLINE_GROUNDING = prevOffline;
  }
});
