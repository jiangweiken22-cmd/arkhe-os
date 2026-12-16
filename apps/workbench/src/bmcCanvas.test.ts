import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudiencePanelSummary, CashflowProjection, SeatId, SeatUtterance } from '@arkhe/shared-contracts';
import type { ProcessItem, Thread, VerdictItem } from './thread.js';
import type { ExtendedSessionSnapshot } from './m18Types.js';
import {
  BMC_CELL_SPECS,
  buildBmcMarkdownSection,
  buildBmcNineGrid,
  computeLocalRsiStatus,
  deriveSessionKnowledge,
  detectBmcCrossCellConflicts,
  extractPricesCny,
  normalizeBmcDedupKey,
  normalizeRsiStatus,
} from './bmcCanvas.js';

function makeUtterance(
  seat: SeatId,
  stance: 'support' | 'oppose' | 'conditional',
  claim: string,
  evidence: string[] = [],
  extra: Partial<SeatUtterance<SeatId>> = {},
): SeatUtterance<SeatId> {
  return {
    id: `${seat}@1`,
    sessionId: 'sess-bmc',
    seq: 1,
    round: 1,
    seat,
    attempt: 0,
    stance,
    claim,
    evidence,
    flipCondition: '拿到真实预付款与书面章程确认',
    confidence: 0.8,
    gate: { schemaOk: true, echo: { max: 0.15 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'claude-cli',
    model: 'claude-opus-5-5',
    createdAt: 1700000000000,
    ...extra,
  };
}

function makeEquitySnapshotAndThread(): { snapshot: ExtendedSessionSnapshot; thread: Thread } {
  const idea =
    '我想做一个AI少年黑客松+俱乐部，面向一二线城市中小学生家长，按每期 1980 元收费，靠技术合伙人亲自按课时带课实现百万年营收。他们想要20%利润+课时费+低底薪+偏高股份，且未设成熟期与回购条款，还有个人私户返佣缺专票。';

  const snapshot: ExtendedSessionSnapshot = {
    id: 'sess-equity-bmc',
    edition: 'executive',
    locale: 'zh-CN',
    idea,
    questions: [],
    answers: [],
    stopLossCny: 120000,
    owner: '创始人',
    state: 'issued',
    mode: 'open_inquiry',
    grill: { clarity: 0.86, nextQuestion: null, blockers: [], blockerCodes: [] },
    guide: [
      {
        id: 'g1',
        turn: 1,
        kind: 'equity',
        topicLabel: '股权与激励',
        restated: '决定技术合伙人的薪酬与股权分配方案。',
        preliminaryTake: '把分钱方式收拢成薪酬+绩效+股权更干净，但中高底薪叠加高股份会放大现金流压力。',
        diagnosis: '需要核对现金流与退出条款。',
        assumptions: ['家长愿意为每期 1980 元的 AI 少年黑客松买单。'],
        blindSpots: [
          '利润分成、分红和课时费会从同一笔收入里重复抽水，且个人私户返佣缺少增值税进项专票。',
          '股份如果不设4年成熟期与离职回购条款，兼职合伙人半年离开也能带走全部股份。',
        ],
        nextQuestion: null,
        requiredElements: ['全职或兼职投入程度', '现金流预算', '退出回购条款'],
        filled: ['全职或兼职投入程度'],
        missing: ['老学员续费与复购机制', '公域或口碑获客渠道成本'],
        skipStreak: 0,
        selectedSeats: ['ceo', 'hrd', 'cost_analyst', 'cpa', 'legal_ip'],
        recommendedRoleSummary: 'CEO、人力、成本、财税、法务',
        modelUsed: 'claude-opus-5-5',
        channelUsed: 'claude-cli',
        liveModel: false,
        createdAt: 1700000000000,
      },
    ],
  };

  const utterances = [
    makeUtterance('ceo', 'conditional', '一二线城市中小学生家长有科技素养刚需，但前期买量投流获客成本高。', [
      '现有替代品是传统少儿编程班与周末兴趣班。',
    ]),
    makeUtterance('cost_analyst', 'oppose', '前六个月固定人力成本与重投入会让税后现金流持续承压。', [
      '按三人中高底薪测算年支出超 126 万，回本周期过长。',
    ]),
    makeUtterance('cpa', 'conditional', '个人私户返佣与兼职课时费缺少增值税专票，税负会吃穿毛利。', [
      '必须明确税后可分配净利口径并合规开票。',
    ]),
    makeUtterance('legal_ip', 'conditional', '同股不同权分红与四年成熟期回购必须写进公司章程。', [
      '口头约定分红权分离在争议时无效。',
    ]),
  ];

  const cashflow: CashflowProjection = {
    optimistic: [10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000, 90000, 100000, 110000, 120000],
    base: [-40000, -35000, -30000, -25000, -10000, 0, 5000, 10000, 15000, 20000, 25000, 30000],
    pessimistic: [-60000, -55000, -50000, -45000, -40000, -35000, -30000, -25000, -20000, -15000, -10000, -5000],
    stopLossCny: 120000,
    sourceUtteranceId: 'cost_analyst@1',
  };

  const audience: AudiencePanelSummary = {
    mode: 'simulate',
    simulated: true,
    label: '模拟目标家长群',
    sampleSize: 40,
    inMarketCount: 28,
    intentDist: { certain: 2, probable: 5, maybe: 12, unlikely: 14, never: 7, total: 40 },
    willingness: { lower: 0.1, upper: 0.2, k: 0.6, calibrationN: 0, calibratedLabel: '未校准' },
    priceRange: { pmc: 480, pme: 1280, opp: 880, currency: 'CNY' },
    topAlternatives: ['学校社团免费课', '传统少儿编程班'],
    topTrustBlockers: ['1980 元价格太贵且担心孩子学不到真本事'],
    warnings: [],
    resampled: false,
    deepDives: [],
    sources: [],
  };

  const process: ProcessItem = {
    kind: 'process',
    id: 'process',
    status: 'done',
    state: 'issued',
    startedAt: 1000,
    endedAt: 5000,
    pausedAt: null,
    rounds: 1,
    seatsDone: utterances.length,
    seatTotal: utterances.length,
    current: null,
    entries: utterances.map((u) => ({
      type: 'seat',
      id: `s:${u.seat}@1`,
      seat: u.seat,
      round: 1,
      status: 'done',
      utterance: u,
      preview: null,
      degradedFrom: null,
      latencyMs: 500,
    })),
  };

  const verdict: VerdictItem = {
    kind: 'verdict',
    id: 'verdict',
    verdict: 'pilot',
    veto: null,
    headline: '先设三个月试跑期，收拢激励结构并压降首购定价门槛。',
    reasons: [{ sentence: '家长刚需存在，但需先跑通低成本试跑验证。', utteranceIds: ['ceo@1'] }],
    moreCount: 0,
    score: 62,
    stopLossCny: 120000,
    investPct: 18,
    investCny: 21600,
    dissents: [{ seat: 'cost_analyst', claim: utterances[1].claim, utteranceId: utterances[1].id }],
    flips: [{ seat: 'cpa', condition: '确认进项专票与税后利润口径', utteranceId: 'cpa@1' }],
    owner: '创始人',
    reviewDates: { t30: '2027-01-15', t90: '2027-03-15' },
    predictionCount: 1,
    snapshotHash: 'hash1234567890',
    order: {
      sessionId: snapshot.id,
      verdict: 'pilot',
      quant: null,
      stopLossCny: 120000,
      owner: '创始人',
      reviewDates: { t30: '2027-01-15', t90: '2027-03-15' },
      dissents: [{ seat: 'cost_analyst', claim: utterances[1].claim, utteranceId: utterances[1].id }],
      predictions: [],
      snapshotHash: 'hash1234567890',
      cashflow,
      audience,
    },
    audit: {
      sessionId: snapshot.id,
      path: ['grilling', 'deliberating', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [],
      flipThresholds: [{ seat: 'cpa', condition: '确认进项专票与税后利润口径', utteranceId: 'cpa@1' }],
      dissents: [{ seat: 'cost_analyst', claim: utterances[1].claim, utteranceId: utterances[1].id }],
      conclusion: [{ sentence: '先设三个月试跑期，收拢激励结构并压降首购定价门槛。', utteranceIds: ['ceo@1'] }],
      channels: [],
    },
  };

  return {
    snapshot,
    thread: {
      items: [process, verdict],
      composer: { mode: 'rerun' },
      autoRun: false,
      audience,
    },
  };
}

test('buildBmcNineGrid 严格产出 9 格白话融合九宫格且全局零重复归槽', () => {
  const { snapshot, thread } = makeEquitySnapshotAndThread();
  const bmc = buildBmcNineGrid({ snapshot, thread });

  assert.equal(bmc.template, 'fusion_bmc_9');
  assert.equal(bmc.cells.length, 9);
  assert.deepEqual(
    bmc.cells.map((c) => c.id),
    BMC_CELL_SPECS.map((s) => s.id),
  );
  assert.equal(bmc.cells[0].title, '① 目标客群');
  assert.equal(bmc.cells[8].title, '⑨ 成本底线与税后账本');

  // 严格校验任意两格之间绝无重复文案或近似重复文案
  const seenDisplays = new Set<string>();
  const seenKeys = new Set<string>();
  for (const cell of bmc.cells) {
    for (const pt of cell.points) {
      assert.equal(seenDisplays.has(pt), false, `发现跨格重复展示文案：${pt}`);
      seenDisplays.add(pt);
      const key = normalizeBmcDedupKey(pt);
      assert.equal(seenKeys.has(key), false, `发现跨格重复归一化键：${key}`);
      seenKeys.add(key);
    }
  }
});

test('buildBmcNineGrid 对未被实质覆盖的格子诚实标为 blindspot 并附接地气白话追问', () => {
  const sparseSnapshot: ExtendedSessionSnapshot = {
    id: 'sess-sparse',
    edition: 'executive',
    locale: 'zh-CN',
    idea: '我想做一个面向高校毕业生的简历润色小工具',
    questions: [],
    answers: [],
    stopLossCny: 0,
    owner: '',
    state: 'grilling',
    mode: 'open_inquiry',
    grill: { clarity: 0.4, nextQuestion: null, blockers: [], blockerCodes: [] },
    guide: [
      {
        id: 'g-sparse',
        turn: 1,
        kind: 'venture',
        topicLabel: '新业务立项',
        restated: '验证毕业生简历工具是否值得做',
        diagnosis: '信息还很少',
        assumptions: [],
        blindSpots: [],
        nextQuestion: null,
        requiredElements: ['成本底线', '获客渠道'],
        filled: [],
        missing: ['税后净利与成本底线', '低成本获客渠道'],
        skipStreak: 0,
        selectedSeats: ['ceo'],
        recommendedRoleSummary: 'CEO',
        modelUsed: 'claude-opus-5-5',
        channelUsed: 'claude-cli',
        liveModel: false,
        createdAt: 1700000000000,
      },
    ],
  };

  const bmc = buildBmcNineGrid({ snapshot: sparseSnapshot, thread: null });
  assert.equal(bmc.cells.length, 9);
  assert.ok(bmc.blindSpotCount >= 5, `极简输入应诚实标出至少 5 处思考盲区，实际 ${bmc.blindSpotCount}`);

  const costCell = bmc.cells.find((c) => c.id === 'cost_tax')!;
  assert.equal(costCell.status, 'blindspot');
  assert.ok(
    costCell.blindspotPrompt.includes('增值税票') && costCell.blindspotPrompt.includes('净利'),
    `⑨ 成本底线盲区追问应包含税票与净利提醒，实际：${costCell.blindspotPrompt}`,
  );
});

test('detectBmcCrossCellConflicts 精准检出定价/支付意愿、税票/账本、壁垒/获客、股权错配与交付产能 5 类跨格冲突', () => {
  const { snapshot, thread } = makeEquitySnapshotAndThread();
  const bmc = buildBmcNineGrid({ snapshot, thread });
  const ruleIds = new Set(bmc.conflicts.map((c) => c.ruleId));

  assert.ok(ruleIds.has('pricing_vs_willingness'), '应检出【⑤ 定价 vs ① 客群支付意愿冲突】');
  assert.ok(ruleIds.has('channel_tax_vs_ledger'), '应检出【③/⑧ 返佣缺专票 vs ⑨ 税后账本冲突】');
  assert.ok(ruleIds.has('moat_vs_cac'), '应检出【⑥ 壁垒缺失 vs ③ 高获客成本冲突】');
  assert.ok(ruleIds.has('equity_mismatch'), '应检出【⑥/⑧ 合伙股权与投入错配冲突】');
  assert.ok(ruleIds.has('capacity_vs_revenue'), '应检出【⑦ 交付产能 vs ⑤ 营收目标冲突】');
  assert.ok(bmc.conflicts.length >= 5);

  // 确认冲突已联动回写到对应两格的 conflictIds
  const revenueCell = bmc.cells.find((c) => c.id === 'revenue')!;
  const costCell = bmc.cells.find((c) => c.id === 'cost_tax')!;
  assert.ok(revenueCell.conflictIds.length >= 1, '⑤ 收费格应同步挂载跨格冲突联动标识');
  assert.ok(costCell.conflictIds.length >= 1, '⑨ 成本账本格应同步挂载跨格冲突联动标识');

  // 独立直接调用 detectBmcCrossCellConflicts 也应返回同等冲突集
  const direct = detectBmcCrossCellConflicts(snapshot, bmc.cells, { thread });
  assert.ok(direct.length >= 5);
});

test('deriveSessionKnowledge 与 computeLocalRsiStatus 在无后端增量字段时优雅兜底且零裸英文枚举', () => {
  const { snapshot, thread } = makeEquitySnapshotAndThread();
  const bmc = buildBmcNineGrid({ snapshot, thread });

  const localKnowledge = deriveSessionKnowledge({ idea: snapshot.idea, snapshot });
  assert.ok(localKnowledge.frameworks.length >= 1, '离线兜底应匹配经管理论框架');
  assert.ok(localKnowledge.cases.some((c) => c.outcome === 'negative'), '离线兜底应包含反面商业案例警示');
  assert.equal(localKnowledge.hasLiveWeb, false, '本地兜底绝不能伪装成实时全网检索');

  const liveKnowledge = deriveSessionKnowledge({
    idea: snapshot.idea,
    snapshot: {
      ...snapshot,
      groundingBrief: {
        mode: 'live_web',
        items: [
          {
            title: '2026 少儿素质教育客单价行业报告',
            url: 'https://example.com/edu-report',
            snippet: '一线城市素质营主流客单价区间 600–1200 元。',
            sourceType: 'live_web',
          },
        ],
      },
    },
  });
  assert.equal(liveKnowledge.hasLiveWeb, true, '后端提供 live_web 证据时应标记为实时全网检索');
  assert.equal(liveKnowledge.evidence[0].url, 'https://example.com/edu-report');

  const localRsi = computeLocalRsiStatus({ snapshot, thread, bmc });
  assert.equal(localRsi.dimensions.length, 5);
  assert.deepEqual(
    localRsi.dimensions.map((d) => d.label),
    ['追问聚焦度', '证据扎实度', '九宫格覆盖度', '多席位观点张力', '风险闭环度'],
  );

  const mergedRsi = normalizeRsiStatus(
    {
      version: 'rsi-v2.1',
      holdoutGate: { passed: true, passRatePct: 92, summary: '12/13 留出集用例通过回归门禁' },
      recentPromotions: [
        {
          patchId: 'patch-001',
          targetModule: 'grill_tree',
          summary: '新增股权成熟期必问检查点',
        },
      ],
    },
    localRsi,
  );
  assert.equal(mergedRsi.source, 'server');
  assert.equal(mergedRsi.holdoutGate.passRatePct, 92);
  assert.equal(mergedRsi.evolutions[0].targetModule, '追问引导树');
});

test('buildBmcMarkdownSection 完整输出九宫格、思考盲区、跨格冲突清单与经管证据出处', () => {
  const { snapshot, thread } = makeEquitySnapshotAndThread();
  const bmc = buildBmcNineGrid({ snapshot, thread });
  const knowledge = deriveSessionKnowledge({ idea: snapshot.idea, snapshot });
  const md = buildBmcMarkdownSection(bmc, knowledge);

  assert.ok(md.includes('① 目标客群') && md.includes('⑨ 成本底线与税后账本'), '应包含完整 9 格标题');
  assert.ok(md.includes('跨格商业闭环冲突清单'), '应包含跨格冲突清单段落');
  assert.ok(md.includes('参考经管理论、正反案例与外部证据出处'), '应包含经管框架与证据出处段落');
  assert.ok(!/\bblindspot\b|\bopen_inquiry\b|\bconditional\b/.test(md), '导出的 Markdown 不应泄露英文内部枚举');
});

test('P1-3 & P1-4 防假阳性：extractPricesCny 排除启动预算/房租/底薪，正向合规税票与股权方案不误亮红灯，前缀去重完整', () => {
  // 1) extractPricesCny 只抓定价语义金额，不把启动预算 350000 元或月租 80000 元误判为商品售价
  const extracted = extractPricesCny('启动预算 350000 元，月租 80000 元，底薪 25000 元，门店推出 199 元/月卡定价 299 元');
  assert.deepEqual(extracted, [199, 299]);

  // 2) 正向合规文本（已合规开具增值税专票、已签 4 年成熟期与离职回购协议）绝不误报税票或股权冲突
  const cleanSnapshot: ExtendedSessionSnapshot = {
    id: 'sess-clean-compliant',
    edition: 'executive',
    locale: 'zh-CN',
    idea: '启动预算 350000 元开写字楼快取店，定价 28 元/杯，全部采购合规开具增值税专票，核心团队已签署 4 年成熟期与离职回购公司章程。',
    questions: [],
    answers: [],
    stopLossCny: 100000,
    owner: '林舟',
    state: 'grilling',
    mode: 'open_inquiry',
    grill: { clarity: 0.9, nextQuestion: null, blockers: [], blockerCodes: [] },
    guide: [],
    matchedFrameworks: [],
    referenceCases: [],
  };
  const cleanBmc = buildBmcNineGrid({
    snapshot: cleanSnapshot,
    thread: null,
    audience: {
      mode: 'simulate',
      simulated: true,
      label: '模拟目标白领',
      sampleSize: 40,
      inMarketCount: 32,
      intentDist: { certain: 10, probable: 14, maybe: 10, unlikely: 4, never: 2, total: 40 },
      willingness: { lower: 0.35, upper: 0.55, k: 0.6, calibrationN: 0, calibratedLabel: '未校准' },
      priceRange: { pmc: 18, pme: 38, opp: 28, currency: 'CNY' },
      topAlternatives: ['便利店现磨'],
      topTrustBlockers: [],
      warnings: [],
      resampled: false,
      deepDives: [],
      sources: [],
    },
  });
  const cleanRuleIds = new Set(cleanBmc.conflicts.map((c) => c.ruleId));
  assert.equal(cleanRuleIds.has('pricing_vs_willingness'), false, '启动预算 350000 元不应被误判为高于 pme 的商品售价');
  assert.equal(cleanRuleIds.has('channel_tax_vs_ledger'), false, '正向合规开具增值税专票不应误亮税票红灯');
  assert.equal(cleanRuleIds.has('equity_mismatch'), false, '已签 4 年成熟期与离职回购章程不应误报股权冲突');

  // 3) P1-4 前缀归一化去重覆盖补充事实/中途补充/红线叫停/主要顾虑/用户现有替代品
  assert.equal(normalizeBmcDedupKey('补充事实：家长更看重周末时间'), normalizeBmcDedupKey('中途补充：家长更看重周末时间'));
  assert.equal(normalizeBmcDedupKey('红线叫停：缺少进项专票'), normalizeBmcDedupKey('核心顾虑：缺少进项专票'));
  assert.equal(normalizeBmcDedupKey('主要顾虑：价格偏高'), normalizeBmcDedupKey('价格偏高'));
  assert.equal(normalizeBmcDedupKey('用户现有替代品：学校社团免费课'), normalizeBmcDedupKey('学校社团免费课'));

  // 4) P1-6 尊重服务端显式返回的空数组 []（宁缺毋滥，不强塞默认兜底）
  const emptyKnowledge = deriveSessionKnowledge({ idea: '随便聊聊天气', snapshot: cleanSnapshot });
  assert.equal(emptyKnowledge.frameworks.length, 0);
  assert.equal(emptyKnowledge.cases.length, 0);
  assert.equal(emptyKnowledge.isFallback, false);
});
