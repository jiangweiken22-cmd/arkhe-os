import test from 'node:test';
import assert from 'node:assert/strict';
import { M34_UNCOMPUTED_LABEL, type SeatId, type SeatUtterance } from '@arkhe/shared-contracts';
import type { ProcessItem, Thread, VerdictItem } from './thread.js';
import {
  buildClientDecisionMap,
  buildLocalCompareRow,
  buildMermaidMindmap,
  buildNodeForkPremise,
  derive48hAction,
  inferDimensionFromText,
  normalizeHumanOpinion,
} from './decisionMap.js';
import { distillPersonaLocal, evaluateLocalChallenge } from './challenge.js';

function makeUtterance(
  seat: SeatId,
  stance: 'support' | 'oppose' | 'conditional',
  claim: string,
  flipCondition: string,
  extra: Partial<SeatUtterance<SeatId>> = {},
): SeatUtterance<SeatId> {
  return {
    id: `${seat}@1`,
    sessionId: 'sess-1',
    seq: 1,
    round: 1,
    seat,
    attempt: 0,
    stance,
    claim,
    evidence: [`来自 ${seat} 的一手核查记录`],
    flipCondition,
    confidence: 0.72,
    gate: { schemaOk: true, echo: { max: 0.2 }, jargonHits: [], passed: true, reasons: [] },
    channel: 'claude-cli',
    model: 'claude-opus-5-5',
    createdAt: 1700000000000,
    ...extra,
  };
}

function makeFixtureThread(): { thread: Thread; verdict: VerdictItem } {
  const ceoU = makeUtterance('ceo', 'support', '周边写字楼白领午休与夜读需求明确，已有 18 位意向月卡用户。', '首周月卡实付转化低于 10 人');
  const costU = makeUtterance('cost_analyst', 'conditional', '前期装修与设备 18 万回本需要 9 个月，租金占比偏高。', '把前 3 个月租金谈到减免 1 个月或改轻装修压到 10 万以内');
  const legalU = makeUtterance('legal_ip', 'oppose', '夜间无人值守消防与监控责任划分未明确，存在重大合规敞口。', '补齐物业夜间消防书面备案与 24h 应急联动协议');
  const hrdU = makeUtterance('hrd', 'support', '自助门禁加兼职保洁可跑通，无需全职坐班。', '兼职保洁履约率连续两周低于 90%');

  const process: ProcessItem = {
    kind: 'process',
    id: 'process',
    status: 'done',
    state: 'issued',
    startedAt: 1000,
    endedAt: 5000,
    pausedAt: null,
    rounds: 1,
    seatsDone: 4,
    seatTotal: 9,
    current: null,
    entries: [ceoU, costU, legalU, hrdU].map((u) => ({
      type: 'seat',
      id: `s:${u.seat}@1`,
      seat: u.seat,
      round: 1,
      status: 'done',
      utterance: u,
      preview: null,
      degradedFrom: null,
      latencyMs: 800,
    })),
  };

  const verdict: VerdictItem = {
    kind: 'verdict',
    id: 'verdict',
    verdict: 'pilot',
    veto: null,
    headline: '建议先小步试水，在控制初期投入的前提下验证夜读付费率。',
    reasons: [{ sentence: '写字楼周边已有真实月卡意向。', utteranceIds: ['ceo@1'] }],
    moreCount: 0,
    score: 64,
    stopLossCny: 50000,
    investPct: 20,
    investCny: 10000,
    dissents: [{ seat: 'legal_ip', claim: legalU.claim, utteranceId: legalU.id }],
    flips: [
      { seat: 'cost_analyst', condition: costU.flipCondition, utteranceId: costU.id },
      { seat: 'legal_ip', condition: legalU.flipCondition, utteranceId: legalU.id },
    ],
    owner: '林舟',
    reviewDates: { t30: '2027-01-14', t90: '2027-03-15' },
    predictionCount: 1,
    snapshotHash: 'abcdef1234567890',
    order: {
      sessionId: 'sess-1',
      verdict: 'pilot',
      quant: null,
      stopLossCny: 50000,
      owner: '林舟',
      reviewDates: { t30: '2027-01-14', t90: '2027-03-15' },
      dissents: [{ seat: 'legal_ip', claim: legalU.claim, utteranceId: legalU.id }],
      predictions: [
        {
          id: 'p1',
          sessionId: 'sess-1',
          seat: 'ceo',
          statement: '48 小时内能收到至少 10 份 99 元体验卡预付款',
          prob: 0.65,
          lockedAt: 1000,
          dueAt: 1700500000000,
        },
      ],
      snapshotHash: 'abcdef1234567890',
    },
    audit: {
      sessionId: 'sess-1',
      path: ['grilling', 'deliberating', 'issued'],
      rounds: 1,
      echoBlocks: 0,
      rewrites: 0,
      failedGates: 0,
      vetoes: [],
      flipThresholds: [
        { seat: 'cost_analyst', condition: costU.flipCondition, utteranceId: costU.id },
        { seat: 'legal_ip', condition: legalU.flipCondition, utteranceId: legalU.id },
      ],
      dissents: [{ seat: 'legal_ip', claim: legalU.claim, utteranceId: legalU.id }],
      conclusion: [
        { sentence: '建议先小步试水，在控制初期投入的前提下验证夜读付费率。', utteranceIds: ['ceo@1'] },
        { sentence: '写字楼周边已有真实月卡意向。', utteranceIds: ['ceo@1'] },
      ],
      channels: [],
    },
  };

  return {
    thread: {
      items: [process, verdict],
      composer: { mode: 'rerun' },
      autoRun: false,
      audience: null,
    },
    verdict,
  };
}

test('buildClientDecisionMap 确定性按四维度归组并识别团队真人盲投三方分歧', () => {
  const { thread } = makeFixtureThread();
  const baseMap = buildClientDecisionMap({
    idea: '开一家社区 24h 自助自习室，投 18 万',
    thread,
  });

  assert.equal(baseMap.branches.length, 4);
  const demand = baseMap.branches.find((b) => b.id === 'demand')!;
  const finance = baseMap.branches.find((b) => b.id === 'finance')!;
  const risk = baseMap.branches.find((b) => b.id === 'risk')!;
  const execution = baseMap.branches.find((b) => b.id === 'execution')!;

  assert.equal(demand.nodes.length, 1);
  assert.equal(demand.nodes[0].utteranceId, 'ceo@1');
  assert.equal(finance.nodes[0].utteranceId, 'cost_analyst@1');
  assert.equal(risk.nodes[0].utteranceId, 'legal_ip@1');
  assert.equal(execution.nodes[0].utteranceId, 'hrd@1');
  assert.equal(demand.conflict, false);

  // 团队真人投反对票后，与 AI 顾问（支持）在需求维度形成明确分歧焦点
  const withHuman = buildClientDecisionMap({
    idea: '开一家社区 24h 自助自习室，投 18 万',
    thread,
    humanOpinions: [
      {
        id: 'h1',
        author: '合伙人老周',
        stance: 'oppose',
        note: '我问了同小区 6 位邻居，大家晚上更习惯在家书房',
        dimension: 'demand',
        createdAt: 1700000001000,
      },
    ],
  });
  const demandConflict = withHuman.branches.find((b) => b.id === 'demand')!;
  assert.equal(demandConflict.conflict, true);
  assert.ok(demandConflict.conflictSummary?.includes('合伙人老周'));
  assert.ok(withHuman.conflictCount >= 1);

  const mermaid = buildMermaidMindmap(withHuman);
  assert.ok(mermaid.startsWith('```mermaid\nmindmap'));
  assert.ok(mermaid.includes('root(('));
  assert.ok(mermaid.includes('合伙人老周'));
});

test('derive48hAction 从分歧与翻转条件生成可执行 48 小时验证行动卡', () => {
  const { verdict } = makeFixtureThread();
  const card = derive48hAction(verdict);
  assert.ok(card.hypothesis.includes('看合同的人'));
  assert.ok(card.minimalTest.length > 10);
  assert.ok(card.passSignal.includes('消防'));
});

test('evaluateLocalChallenge 无新事实证据时坚决维持原判断不滑跪', () => {
  const u = makeUtterance(
    'legal_ip',
    'oppose',
    '夜间无人值守消防责任未明确。',
    '拿到物业夜间消防书面备案和 24 小时应急协议',
  );
  const resNoEv = evaluateLocalChallenge({
    utterance: u,
    question: '我觉得没那么严重，别人都在开',
    newEvidence: '',
    now: 1234,
  });
  assert.equal(resNoEv.verdict, 'maintained');
  assert.ok(resNoEv.reply.includes('维持原判断'));

  const resMatch = evaluateLocalChallenge({
    utterance: u,
    question: '我们已经签了书面协议',
    newEvidence: '昨天刚拿到物业夜间消防书面备案，并且签了 24 小时应急协议，费用 3000 元',
    now: 1235,
  });
  assert.equal(resMatch.verdict, 'revised');
  assert.equal(resMatch.revisedStance, 'conditional');
});

test('distillPersonaLocal 将队友语录提炼为五层人设卡并给出一致率估算', () => {
  const res = distillPersonaLocal(
    '销售总监老王',
    '别光听客户夸好，先看他愿不愿意当场付 200 元定金。绝不做账期超过 60 天的垫资单。说话直说痛点，别绕弯子。',
  );
  assert.equal(res.name, '销售总监老王');
  assert.ok(res.persona.redLines.includes('账期'));
  assert.ok(res.persona.heuristics.includes('定金'));
  assert.equal(res.persona.simulatedDisclaimer, true);
  assert.ok((res.fidelityPct ?? 0) >= 70);
});

test('inferDimensionFromText 按关键词自动推断队友看法的归属维度（不再需要用户选维度）', () => {
  assert.equal(inferDimensionFromText('一线客户实际客单价撑不起这个投入'), 'demand');
  assert.equal(inferDimensionFromText('毛利和回本周期都算不过来，现金流撑不住'), 'finance');
  assert.equal(inferDimensionFromText('消防和合规责任没人兜底'), 'risk');
  assert.equal(inferDimensionFromText('团队人手不够，排期交付不了'), 'execution');
  assert.equal(inferDimensionFromText('他就是觉得不对劲'), 'overall');
  assert.equal(inferDimensionFromText('   '), 'overall');
});

test('normalizeHumanOpinion 保留服务端 conditional 立场，不再一律压成先观望', () => {
  const op = normalizeHumanOpinion({
    id: 'h-2',
    authorName: '老陈',
    stance: 'conditional',
    claim: '先小步试水',
    dimension: 'finance',
    createdAt: 42,
  });
  assert.equal(op.stance, 'conditional');
  assert.equal(op.author, '老陈');
  assert.equal(op.dimension, 'finance');

  const caution = normalizeHumanOpinion({
    id: 'h-3',
    authorName: '老周',
    stance: 'caution',
    claim: '再看看',
    createdAt: 43,
  });
  assert.equal(caution.stance, 'watch');
  assert.equal(caution.dimension, 'overall');
});

test('M3.4 buildNodeForkPremise 复用既有 ForkPremise 契约，buildLocalCompareRow 缺失数字绝不编造', () => {
  const premise = buildNodeForkPremise({
    text: '如果先向老客户收 50% 定金再备货',
    kind: 'assumption',
    fromSeat: 'cost_analyst',
  });
  assert.equal(premise.kind, 'assumption');
  assert.equal(premise.fromSeat, 'cost_analyst');
  assert.equal(premise.text, '如果先向老客户收 50% 定金再备货');

  // 无账本、无结论的会话：五列必须诚实展示「这项还没算出来」，严禁前端编假数
  const emptyRow = buildLocalCompareRow({
    sessionId: 'sess-uncomputed',
    idea: '开一家社区烘焙工作室',
    isBaseline: true,
    thread: null,
    snapshot: null,
  });
  assert.equal(emptyRow.investCny, null);
  assert.equal(emptyRow.investDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(emptyRow.worstLossCny, null);
  assert.equal(emptyRow.worstLossDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(emptyRow.paybackMonths, null);
  assert.equal(emptyRow.paybackDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(emptyRow.opponentsDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(emptyRow.firstStep48h, null);
  assert.equal(emptyRow.firstStep48hDisplay, M34_UNCOMPUTED_LABEL);

  // 有结论但无现金流时：投入和回本仍显示「这项还没算出来」，48 小时第一步严格复用 derive48hAction 口径
  const { thread, verdict } = makeFixtureThread();
  const row = buildLocalCompareRow({
    sessionId: 'sess-1',
    idea: '开一家社区 24h 自助自习室，投 18 万',
    isBaseline: true,
    thread,
  });
  assert.equal(row.investCny, null);
  assert.equal(row.investDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(row.paybackDisplay, M34_UNCOMPUTED_LABEL);
  assert.equal(row.worstLossCny, 50000);
  assert.equal(row.firstStep48h, derive48hAction(verdict).minimalTest);
});
