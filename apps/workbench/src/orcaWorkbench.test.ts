import test from 'node:test';
import assert from 'node:assert/strict';
import type { SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { ChatRoomReplyRecord } from './m18Types.js';
import type { ProcessItem } from './thread.js';
import {
  applyMentionCompletion,
  assembleOrcaGroupStream,
  buildMentionCandidates,
  deriveNeedsYouItems,
  detectActiveMention,
  detectActiveSlash,
  filterMentionCandidates,
  filterSlashCommands,
  parseMentionCommand,
  parseSlashCommand,
} from './orcaWorkbench.js';

const SAMPLE_SEATS: SeatSpec[] = [
  { id: 'steward', name: '大内总管' },
  { id: 'ceo', name: 'CEO 战略官' },
  { id: 'cpa', name: '财税合规官' },
  { id: 'legal_ip', name: '法务与知识产权' },
  { id: 'cto', name: 'CTO 技术官' },
  { id: 'guest:partner', name: '技术合伙人代表' },
];

test('deriveNeedsYouItems: 准确识别 suspended、grilling、pilot/blocked 待拍板项并按优先级排序', () => {
  const items = deriveNeedsYouItems(
    [
      { id: 's-go', idea: '已经通过的项目', state: 'issued', verdict: 'go', updatedAt: 500 },
      { id: 's-pilot', idea: '社区 24h 自助自习室小步试点', state: 'issued', verdict: 'pilot', updatedAt: 400 },
      { id: 's-grill-open', idea: 'AI 少年黑客松激励制度设计', state: 'grilling', mode: 'open_inquiry', verdict: null, updatedAt: 600 },
      { id: 's-grill-pitch', idea: 'B2B SaaS AI 付费包立项', state: 'grilling', mode: 'business_pitch', verdict: null, updatedAt: 550 },
      { id: 's-blocked', idea: '未拿资质直接做跨境预付费', state: 'issued', verdict: 'blocked', updatedAt: 300 },
      { id: 's-susp', idea: '通道断线中的线下门店评估', state: 'suspended', verdict: null, updatedAt: 700 },
      { id: 's-run', idea: '正在推演的渠道调整', state: 'deliberating', verdict: null, updatedAt: 800 },
    ],
    null,
    new Set(['s-ack-none']),
  );

  assert.deepEqual(
    items.map((x) => x.sessionId),
    ['s-susp', 's-blocked', 's-grill-open', 's-grill-pitch', 's-pilot'],
  );
  assert.equal(items[0].reason, '通道挂起 · 待恢复');
  assert.equal(items[1].reason, '红线叫停 · 待复核');
  assert.equal(items[2].reason, '待答追问 / 待开辩');
  assert.equal(items[3].reason, '待确认止损与负责人');
  assert.equal(items[4].reason, '小步试单 · 待拍板');

  // 已阅拍板的 pilot/blocked 不再重复出现在收件箱
  const afterAck = deriveNeedsYouItems(
    [
      { id: 's-pilot', idea: '小步试点', state: 'issued', verdict: 'pilot', updatedAt: 400 },
      { id: 's-blocked', idea: '红线叫停', state: 'issued', verdict: 'blocked', updatedAt: 300 },
    ],
    null,
    new Set(['s-pilot']),
  );
  assert.deepEqual(afterAck.map((x) => x.sessionId), ['s-blocked']);
});

test('@mention 光标词检测、补全与目标席位解析（@财税合规官 / @CEO / @全体专家）', () => {
  const candidates = buildMentionCandidates(SAMPLE_SEATS);

  // 光标正在输入 @财
  const active = detectActiveMention('我觉得 @财', 6);
  assert.deepEqual(active, { start: 4, end: 6, query: '财' });
  const filtered = filterMentionCandidates(candidates, active.query);
  assert.equal(filtered[0]?.id, 'cpa');

  // 补全为 @财税合规官 + 空格
  const completed = applyMentionCompletion('我觉得 @财', 6, '财税合规官');
  assert.equal(completed.value, '我觉得 @财税合规官 ');
  assert.equal(detectActiveMention(completed.value, completed.cursor), null);

  // 解析 @财税合规官
  const mCpa = parseMentionCommand('@财税合规官 客单价 199 元毛利能不能覆盖人工？', SAMPLE_SEATS);
  assert.equal(mCpa.isMention, true);
  assert.equal(mCpa.isAll, false);
  assert.deepEqual(mCpa.targetSeats, ['cpa']);
  assert.equal(mCpa.question, '客单价 199 元毛利能不能覆盖人工？');

  // 解析 @CEO 与多席位连续点名
  const mCeo = parseMentionCommand('@CEO @法务 股权成熟期设 4 年合不合适？', SAMPLE_SEATS);
  assert.equal(mCeo.isMention, true);
  assert.deepEqual(mCeo.targetSeats, ['ceo', 'legal_ip']);
  assert.equal(mCeo.question, '股权成熟期设 4 年合不合适？');

  // 解析 @全体专家
  const mAll = parseMentionCommand('@全体专家 如果把初始投入压到 8 万呢？', SAMPLE_SEATS);
  assert.equal(mAll.isMention, true);
  assert.equal(mAll.isAll, true);
  assert.ok(mAll.targetSeats.length >= 3);
  assert.equal(mAll.question, '如果把初始投入压到 8 万呢？');

  // 非 @ 开头不误判
  const normal = parseMentionCommand('普通消息不含点名', SAMPLE_SEATS);
  assert.equal(normal.isMention, false);
});

test('/slash 斜杠指令检测、过滤与解析（/start /ground /fork /canvas）', () => {
  const slashActive = detectActiveSlash('/gr', 3);
  assert.deepEqual(slashActive, { start: 0, end: 3, query: 'gr' });
  const hits = filterSlashCommands(slashActive.query);
  assert.deepEqual(hits.map((h) => h.id), ['ground']);

  // 已输入空格参数后不再弹出首词菜单
  assert.equal(detectActiveSlash('/fork 客单价降20%', 12), null);

  assert.deepEqual(parseSlashCommand('/start'), { id: 'start', cmd: '/start', arg: '' });
  assert.deepEqual(parseSlashCommand('/ground 社区咖啡'), { id: 'ground', cmd: '/ground', arg: '社区咖啡' });
  assert.deepEqual(parseSlashCommand('/fork 客单价降20%'), { id: 'fork', cmd: '/fork', arg: '客单价降20%' });
  assert.deepEqual(parseSlashCommand('/canvas'), { id: 'canvas', cmd: '/canvas', arg: '' });
  assert.equal(parseSlashCommand('/unknown'), null);
  assert.equal(parseSlashCommand('不是斜杠命令'), null);
});

test('assembleOrcaGroupStream: 正确组装 Round 1/2 席位气泡与 @点名互动回复分组', () => {
  const mkUtterance = (seat: SeatUtterance['seat'], round: 1 | 2): SeatUtterance => ({
    id: `${seat}@r${round}`,
    sessionId: 'sess-1',
    seq: round,
    seat,
    round,
    attempt: 1,
    stance: seat === 'cpa' ? 'oppose' : 'conditional',
    claim: `${seat} 第 ${round} 轮判断`,
    evidence: ['依据 1', '依据 2'],
    flipCondition: '拿到 30 份预付定金',
    confidence: 0.72,
    gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] },
    model: 'claude-opus-5-5',
    channel: 'claude-cli',
    createdAt: 1000,
  });

  const process: ProcessItem = {
    kind: 'process',
    id: 'process',
    status: 'done',
    state: 'issued',
    startedAt: 1000,
    endedAt: 5000,
    pausedAt: null,
    rounds: 2,
    seatsDone: 3,
    seatTotal: 4,
    current: null,
    entries: [
      { type: 'seat', id: 's:ceo@1', seat: 'ceo', round: 1, status: 'done', utterance: mkUtterance('ceo', 1), preview: null, degradedFrom: null, latencyMs: 1200 },
      { type: 'seat', id: 's:cpa@1', seat: 'cpa', round: 1, status: 'done', utterance: mkUtterance('cpa', 1), preview: null, degradedFrom: null, latencyMs: 1400 },
      { type: 'note', id: 'n:1', code: 'round2' },
      { type: 'seat', id: 's:cpa@2', seat: 'cpa', round: 2, status: 'done', utterance: mkUtterance('cpa', 2), preview: null, degradedFrom: null, latencyMs: 900 },
      { type: 'seat', id: 's:steward@2', seat: 'steward', round: 2, status: 'done', utterance: null, preview: null, degradedFrom: null, latencyMs: 500 },
    ],
  };

  const replies: ChatRoomReplyRecord[] = [
    {
      id: 'cr-1',
      sessionId: 'sess-1',
      userMessage: '@全体专家 客单价降到 199 元呢？',
      author: '你',
      seatId: 'ceo',
      seatName: 'CEO 战略官',
      stance: 'conditional',
      claim: '降价必须同步缩减履约工时，否则增收不增利。',
      evidence: ['199 元客单毛利空间下降 30%'],
      flipCondition: '标准化模板把单客交付压到 1 小时内',
      model: 'claude-opus-5-5',
      channel: 'claude-cli',
      createdAt: 6000,
    },
    {
      id: 'cr-2',
      sessionId: 'sess-1',
      userMessage: '@全体专家 客单价降到 199 元呢？',
      author: '你',
      seatId: 'cpa',
      seatName: '财税合规官',
      stance: 'oppose',
      claim: '未见新成本核算证据，我维持原判断。',
      evidence: ['固定人力成本未同步下降'],
      flipCondition: '单客边际贡献率回升至 55% 以上',
      model: 'gemini-4-neon',
      channel: 'dsh',
      blockedSycophancy: true,
      createdAt: 6500,
    },
  ];

  const stream = assembleOrcaGroupStream(process, replies);
  assert.equal(stream.rounds.length, 2);
  assert.equal(stream.rounds[0].entries.length, 2);
  assert.equal(stream.rounds[1].entries.length, 1); // 无发言体的 steward 汇总占位不渲染空白气泡
  assert.equal(stream.chatTurns.length, 1); // 同一句 @全体专家 的两条回复聚合在同一轮互动组内
  assert.equal(stream.chatTurns[0].replies.length, 2);
  assert.equal(stream.chatTurns[0].replies[1].blockedSycophancy, true);
  assert.equal(stream.totalMessages, 5);
});
