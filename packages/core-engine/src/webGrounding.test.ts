import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearGroundingCache,
  detectInformationGaps,
  formatGroundingBriefForPrompt,
  groundInformationGaps,
  isAllowedPublicGroundingEndpoint,
  sanitizeOutboundQuery,
  toGroundedEvidenceRefs,
} from './webGrounding.js';
import { formatKnowledgeBriefForPrompt, matchKnowledgeForInquiry } from './knowledge.js';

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

  // 冷门/开放议题至少识别出 1 个外部基率缺口；随机代号 xyz999 不得误命中竞品定价
  const niche = detectInformationGaps({
    idea: 'xyz999 随便聊聊今天窗外云朵颜色和下午茶散步路线',
    kind: 'other',
  });
  assert.ok(niche.gaps.length >= 1);
  assert.equal(
    niche.gaps.some((g) => g.category === 'competitor_pricing'),
    false,
    '随机代号 xyz999 不应被 PRICING_RE 误判为 competitor_pricing',
  );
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
    const seenRedirects: Array<{ url: string; redirect?: RequestRedirect }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      seenRedirects.push({ url, redirect: init?.redirect });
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
    assert.equal(seenRedirects.length, 3, 'Wikipedia/GitHub/DuckDuckGo 三处外发检索均应被调用');
    for (const call of seenRedirects) {
      assert.equal(call.redirect, 'error', `外发检索 ${call.url} 必须设置 redirect: 'error' 防止 SSRF 30x 绕过`);
    }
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
    assert.match(promptBlock, /绝不替代用户自身实测证据/);

    // P1-2: curated_corpus 绝不借壳挂 liveSources 外链
    const refs = toGroundedEvidenceRefs(brief);
    const curatedRefs = refs.filter((r) => r.id.startsWith('curated-'));
    assert.ok(curatedRefs.length >= 1);
    assert.ok(curatedRefs.every((r) => r.sources === undefined), 'curated_corpus 绝不可伪造外链 sources');

    // P1-2: 知识块 + 外部补数块合计 <= 1000 字符
    const km = matchKnowledgeForInquiry({
      idea: '我们要基于开源多智能体架构做 AI 战略决策产品，定价 199 元/月',
      kind: 'venture',
      topK: 3,
    });
    const combinedPrompt = [formatKnowledgeBriefForPrompt(km, 'ceo'), promptBlock].join('\n');
    assert.ok([...combinedPrompt].length <= 1000, `知识与补数注入合计应 <= 1000 字符，实际 ${[...combinedPrompt].length}`);
  } finally {
    if (prevOffline !== undefined) process.env.ARKHE_OFFLINE_GROUNDING = prevOffline;
  }
});

test('P0-1 外发公网查询强制脱敏 + SSRF 白名单拦截 + DDG 低置信度与 15 分钟 TTL 缓存', async () => {
  const prevOffline = process.env.ARKHE_OFFLINE_GROUNDING;
  delete process.env.ARKHE_OFFLINE_GROUNDING;
  const seenUrls: string[] = [];

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.includes('api.duckduckgo.com')) {
      return new Response(
        JSON.stringify({
          Heading: 'SaaS Pricing',
          AbstractText: 'Public SaaS pricing benchmark summary.',
          AbstractURL: 'https://duckduckgo.com/SaaS_Pricing',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify(['saas', ['SaaS'], ['Software as a service'], ['https://en.wikipedia.org/wiki/Software_as_a_service']]),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    // 1) SSRF 白名单守卫
    assert.equal(isAllowedPublicGroundingEndpoint('https://zh.wikipedia.org/w/api.php?q=test'), true);
    assert.equal(isAllowedPublicGroundingEndpoint('https://api.github.com/search/repositories?q=test'), true);
    assert.equal(isAllowedPublicGroundingEndpoint('https://api.duckduckgo.com/?q=test'), true);
    for (const bad of [
      'http://zh.wikipedia.org/w/api.php?q=test',
      'https://127.0.0.1/admin',
      'https://localhost:8787/api/sessions',
      'https://10.0.0.1/secret',
      'https://172.16.1.1/internal',
      'https://192.168.1.10/router',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/local',
      'https://evil.example.com/exfil',
    ]) {
      assert.equal(isAllowedPublicGroundingEndpoint(bad), false, `SSRF 守卫应拒绝 ${bad}`);
    }

    // 2) 敏感商业信息/PII 强制脱敏（覆盖 idea 与自定义 queries）
    const sensitiveText = '深圳星辰科技有限公司 13800138000 test@corp.cn 800万 张总 AI SaaS 定价策略';
    const sanitized = sanitizeOutboundQuery(sensitiveText);
    for (const secret of ['深圳星辰', '星辰科技', '13800138000', 'test@corp.cn', '800万', '张总']) {
      assert.equal(sanitized.includes(secret), false, `sanitizeOutboundQuery 不得泄露 ${secret}，实际：${sanitized}`);
    }

    const brief1 = await groundInformationGaps({
      sessionId: 's-pii',
      idea: sensitiveText,
      kind: 'pricing',
      queries: [sensitiveText],
      focus: '张总 13800138000 订阅毛利',
      allowNetwork: true,
      fetchImpl: mockFetch,
      now: 1_700_000_010_000,
    });

    assert.ok(seenUrls.length >= 2, '应发起合法公网白名单检索');
    for (const rawUrl of seenUrls) {
      const decoded = decodeURIComponent(rawUrl);
      for (const secret of ['深圳星辰', '星辰科技', '13800138000', 'test@corp.cn', '800万', '张总']) {
        assert.equal(decoded.includes(secret), false, `外发 URL 绝不得包含敏感词 ${secret}：${decoded}`);
      }
    }

    // DuckDuckGo 置信度必须为 low
    const ddgRef = toGroundedEvidenceRefs(brief1).find((r) => r.id.startsWith('web-ddg-'));
    assert.ok(ddgRef?.sources?.[0]);
    assert.equal(ddgRef.sources[0].credibility, 'low');
    assert.ok(Array.isArray(brief1.items) && brief1.items.length === brief1.evidences.length);
    assert.equal(brief1.mode, 'mixed');

    // 3) 15 分钟 TTL 缓存命中：相同脱敏 query 不重复请求公网
    const callsBefore = seenUrls.length;
    const brief2 = await groundInformationGaps({
      sessionId: 's-pii-2',
      idea: sensitiveText,
      kind: 'pricing',
      queries: [sensitiveText],
      focus: '张总 13800138000 订阅毛利',
      allowNetwork: true,
      fetchImpl: mockFetch,
      now: 1_700_000_010_000 + 60_000,
    });
    assert.equal(seenUrls.length, callsBefore, '15 分钟 TTL 内同查询应命中内存缓存不重复发公网请求');
    assert.equal(brief2.liveWebCount, brief1.liveWebCount);
    clearGroundingCache(mockFetch);
  } finally {
    if (prevOffline !== undefined) process.env.ARKHE_OFFLINE_GROUNDING = prevOffline;
  }
});
