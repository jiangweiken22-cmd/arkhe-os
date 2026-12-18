import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, deflateSync } from 'node:zlib';
import {
  buildBlindVoteView,
  buildFallbackNegotiationReply,
  buildNegotiationSummary,
  buildTeamDivergenceCard,
  distillPartnerTwinProfile,
  encodeQrMatrix,
  estimatePartnerFidelityPct,
  formatDataFeedsForPrompt,
  mergeMobileSurveyIntoPartner,
  parseChatHistory,
  parseLocalDataFeed,
  PARTNER_MOBILE_SURVEY_QUESTIONS,
  PARTNER_QUESTIONNAIRE_3MIN,
  renderQrSvg,
  rewindNegotiationTurns,
} from './index.js';
import type { BlindVoteBallot, SeatId, SeatUtterance } from '@arkhe/shared-contracts';

/** 构造真实可解压的最小 ZIP / XLSX 二进制缓冲区（DEFLATE 压缩），零外部依赖验证 */
function buildMinimalZip(files: Array<{ name: string; data: Uint8Array }>): Buffer {
  const localChunks: Buffer[] = [];
  const cdChunks: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const comp = deflateRawSync(Buffer.from(f.data));

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8); // DEFLATE
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localChunks.push(lh, nameBuf, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    cdChunks.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, cdBuf, eocd]);
}

function buildMinimalXlsx(): Buffer {
  const wbXml = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="月度流水" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
</Relationships>`;
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>月份</t></si>
  <si><t>营收</t></si>
  <si><t>毛利</t></si>
  <si><t>2026-09</t></si>
  <si><t>2026-10</t></si>
  <si><t>2026-11</t></si>
</sst>`;
  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
    <row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>120000</v></c><c r="C2"><v>48000</v></c></row>
    <row r="3"><c r="A3" t="s"><v>4</v></c><c r="B3"><v>150000</v></c><c r="C3"><v>63000</v></c></row>
    <row r="4"><c r="A4" t="s"><v>5</v></c><c r="B4"><v>180000</v></c><c r="C4"><v>79000</v></c></row>
  </sheetData>
</worksheet>`;

  return buildMinimalZip([
    { name: 'xl/workbook.xml', data: Buffer.from(wbXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(relsXml, 'utf8') },
    { name: 'xl/sharedStrings.xml', data: Buffer.from(sharedStringsXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet1Xml, 'utf8') },
  ]);
}

function buildMinimalFlatePdf(lines: string[]): Buffer {
  const streamContent = [
    'BT',
    '/F1 12 Tf',
    ...lines.map((line) => `(${line.replace(/([()\\])/g, '\\$1')}) Tj`),
    'ET',
  ].join('\n');
  const compressed = deflateSync(Buffer.from(streamContent, 'latin1'));
  const head = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Length '
      + compressed.length
      + ' /Filter /FlateDecode >>\nstream\n',
    'latin1',
  );
  const tail = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  return Buffer.concat([head, compressed, tail]);
}

test('M3.3 本地喂数：真实 CSV / XLSX / FlateDecode PDF 精准提取硬数字，解析失败绝不静默吞掉或编造', () => {
  // 1) CSV（带逗号、中文、手机号隐私脱敏）
  const csvText = [
    '月份,营收,毛利率,复购率,联系人',
    '2026-09,85000,42%,31%,13800138000',
    '2026-10,112000,45%,36%,13900139000',
    '2026-11,138000,48%,41%,13700137000',
  ].join('\n');
  const csvFeed = parseLocalDataFeed({
    id: 'f-csv',
    sessionId: 's-1',
    fileName: 'Q4流水.csv',
    buffer: Buffer.from(csvText, 'utf8'),
    uploadedBy: '张总',
    uploadedAt: 1000,
  });
  assert.equal(csvFeed.fileType, 'csv');
  assert.equal(csvFeed.sheets?.length, 1);
  assert.equal(csvFeed.sheets![0].rowCount, 3);
  const revStat = csvFeed.sheets![0].numericStats.find((s) => s.column === '营收');
  assert.ok(revStat);
  assert.equal(revStat.sum, 335000);
  assert.equal(revStat.min, 85000);
  assert.equal(revStat.max, 138000);
  assert.ok(!csvFeed.redactedExcerpt.includes('13800138000'), '本地喂数摘录必须隐去手机号');

  // 2) 真实压缩 XLSX（OOXML ZIP + sharedStrings + worksheet）
  const xlsxFeed = parseLocalDataFeed({
    id: 'f-xlsx',
    sessionId: 's-1',
    fileName: '经营台账.xlsx',
    buffer: buildMinimalXlsx(),
    uploadedBy: '财务',
    uploadedAt: 2000,
  });
  assert.equal(xlsxFeed.fileType, 'xlsx');
  assert.equal(xlsxFeed.sheets?.[0]?.name, '月度流水');
  assert.equal(xlsxFeed.sheets?.[0]?.rowCount, 3);
  const xlsxRev = xlsxFeed.sheets![0].numericStats.find((s) => s.column === '营收');
  assert.equal(xlsxRev?.sum, 450000);
  const xlsxMargin = xlsxFeed.sheets![0].numericStats.find((s) => s.column === '毛利');
  assert.equal(xlsxMargin?.sum, 190000);

  // 3) 真实 FlateDecode PDF
  const pdfFeed = parseLocalDataFeed({
    id: 'f-pdf',
    sessionId: 's-1',
    fileName: 'Q4-summary.pdf',
    buffer: buildMinimalFlatePdf(['Q4 Revenue 450000 CNY', 'Gross Margin 42%', 'Churn Rate 6.5%']),
    uploadedBy: 'CEO',
    uploadedAt: 3000,
  });
  assert.equal(pdfFeed.fileType, 'pdf');
  assert.equal(pdfFeed.pageCount, 1);
  assert.ok(pdfFeed.rawTextPreview.includes('450000'));
  assert.ok(pdfFeed.rawTextPreview.includes('42%'));

  // 注入提示词格式化
  const promptBlock = formatDataFeedsForPrompt([csvFeed, xlsxFeed, pdfFeed]);
  assert.ok(promptBlock.includes('经营台账.xlsx'));
  assert.ok(promptBlock.includes('Q4流水.csv'));

  // 4) 解析失败必须显式报错，绝不静默吞掉或编造数字
  assert.throws(
    () => parseLocalDataFeed({ id: 'bad-pdf', sessionId: 's-1', fileName: 'broken.pdf', buffer: Buffer.from('not a pdf'), uploadedBy: 'u', uploadedAt: 1 }),
    /不是有效的 PDF/,
  );
  assert.throws(
    () => parseLocalDataFeed({ id: 'bad-xlsx', sessionId: 's-1', fileName: 'broken.xlsx', buffer: Buffer.from('PK\x03\x04corrupt'), uploadedBy: 'u', uploadedAt: 1 }),
    /不是有效的 ZIP|解析失败/,
  );
  assert.throws(
    () => parseLocalDataFeed({ id: 'empty-csv', sessionId: 's-1', fileName: 'empty.csv', buffer: Buffer.from('   \n  '), uploadedBy: 'u', uploadedAt: 1 }),
    /没有读到有效/,
  );
  assert.throws(
    () => parseLocalDataFeed({ id: 'bad-ext', sessionId: 's-1', fileName: 'photo.png', buffer: Buffer.from([1, 2, 3]), uploadedBy: 'u', uploadedAt: 1 }),
    /目前支持/,
  );
});

test('M3.3 合伙人分身三源蒸馏（聊天记录 + 3 分钟手机二选一问卷与分歧卡 + 1v1 谈判练手可倒带）', () => {
  assert.equal(PARTNER_QUESTIONNAIRE_3MIN.length, 6);
  assert.equal(PARTNER_MOBILE_SURVEY_QUESTIONS.length, 6);

  // 源 1：解析微信聊天记录
  const wechatLog = [
    '2026-12-01 09:12:03 老周',
    '先别谈宏大愿景，这个账期 90 天会把我们现金流拖死，我绝不垫资超过 20 万。',
    '2026-12-01 09:13:11 我',
    '对方说愿意先签年度框架协议。',
    '2026-12-01 09:14:22 老周',
    '框架协议不算数！要嘛先打 40% 预付款，要嘛先做两周小试点看复购率。联系 13811112222 核实客户信用。',
  ].join('\n');
  const parsed = parseChatHistory(wechatLog);
  assert.equal(parsed.detectedFormat, 'wechat');
  assert.equal(parsed.speakers[0].name, '老周');
  assert.equal(parsed.speakers[0].count, 2);

  const distilled = distillPartnerTwinProfile({
    name: '老周',
    roleTitle: '联合创始人',
    chatTranscript: wechatLog,
    targetSpeaker: '老周',
    questionnaire: [
      { questionId: 'bottom_line', value: 'cash_bleed' },
      { questionId: 'negotiation_posture', value: 'conditional_swap' },
      { questionId: 'concession_trigger', value: 'cash_deposit' },
    ],
  });
  assert.equal(distilled.negotiationProfile.sources?.chatHistory.imported, true);
  assert.equal(distilled.negotiationProfile.sources?.chatHistory.messageCount, 2);
  assert.ok(!JSON.stringify(distilled.card).includes('13811112222'), '蒸馏卡必须隐去聊天记录中的手机号');
  const baseCoverage = distilled.negotiationProfile.materialCoveragePct!;
  assert.ok(baseCoverage >= 15 && baseCoverage <= 60, '未做 10 题盲测前素材覆盖度应诚实反映样本量，不虚标 92%');
  assert.equal(distilled.negotiationProfile.verifiedFidelityPct, null, '未通过盲测/本人核验前 verifiedFidelityPct 必须为 null');
  assert.equal(distilled.negotiationProfile.estimatedFidelityPct, baseCoverage);

  // 源 2：3 分钟手机二选一问卷 + 团队分歧对照卡融合回同一分身
  const surveyAnswers = PARTNER_MOBILE_SURVEY_QUESTIONS.map((q, idx) => ({
    questionId: q.id,
    choice: (idx < 2 ? 1 : 0) as 0 | 1, // 前 2 题与团队基线 0 分歧，后 4 题一致
  }));
  const merged = mergeMobileSurveyIntoPartner({
    partnerName: '老周',
    card: distilled.card,
    profile: distilled.negotiationProfile,
    answers: surveyAnswers,
    now: 5000,
  });
  assert.equal(merged.divergenceCard.totalQuestions, 6);
  assert.equal(merged.divergenceCard.alignedCount, 4);
  assert.equal(merged.divergenceCard.divergentCount, 2);
  assert.equal(merged.divergenceCard.alignmentPct, 67);
  assert.equal(merged.negotiationProfile.sources?.mobileSurvey.completed, true);
  assert.ok(merged.estimatedFidelityPct > baseCoverage, '补齐手机问卷后素材覆盖度应诚实提升');
  assert.equal(
    estimatePartnerFidelityPct({ quoteCount: 4, mobileSurveyCount: 6, rehearsalRounds: 2 }),
    Math.min(100, 20 + 25 + 6),
  );

  // 源 3：1v1 谈判练手 + 倒带换话术重来 + 上桌备忘卡
  const r1 = buildFallbackNegotiationReply({
    personaName: '老周',
    card: merged.card,
    profile: merged.negotiationProfile,
    rehearsal: { topic: '大客户 90 天账期要不要接', myGoal: '缩短账期至 30 天', myBottomLine: '最多垫资 15 万', difficulty: 'realistic', turns: [] },
    userMessage: '先接了吧，全垫资 120天 也没关系，口头说好就行',
    round: 1,
  });
  assert.equal(r1.stance, 'walkaway', '触碰全垫资/120天红线应触发离场警示');

  const turns = [
    { id: 'u1', round: 1, speaker: 'user' as const, message: '原方案', createdAt: 1 },
    { id: 'p1', round: 1, speaker: 'partner_twin' as const, message: r1.reply, stance: r1.stance, dealProbability: r1.dealProbability, unspokenConcern: r1.unspokenConcern, concessionCondition: r1.concessionCondition, createdAt: 2 },
    { id: 'u2', round: 2, speaker: 'user' as const, message: '第二轮试探', createdAt: 3 },
    { id: 'p2', round: 2, speaker: 'partner_twin' as const, message: '继续追问', stance: 'probing' as const, dealProbability: 40, createdAt: 4 },
  ];
  const rewound = rewindNegotiationTurns(turns, 1);
  assert.equal(rewound.length, 2, '倒带到第 1 轮应精确截断第 2 轮以便换话术重来');
  assert.equal(rewound.at(-1)?.round, 1);

  const summary = buildNegotiationSummary(
    { personaName: '老周', topic: '账期谈判', myGoal: '30天回款', myBottomLine: '垫资不超15万', turns },
    merged.negotiationProfile,
    9000,
  );
  assert.ok(summary.disclaimer.includes('模拟预演'));
  assert.ok(summary.recommendedScript.includes('30天回款'));
  assert.ok(buildTeamDivergenceCard({ partnerName: '老周', answers: surveyAnswers }).items.length === 6);
});

test('M3.3 30 秒盲投：截止前严格互不可见，到点自动揭晓并检测人机分歧与真人内部分歧', () => {
  const round = {
    id: 'bv-1',
    sessionId: 's-1',
    question: '是否启动社区门店试点？',
    durationSec: 30,
    anonymous: false,
    status: 'open' as const,
    startedAt: 10_000,
    endsAt: 40_000,
    revealedAt: null,
    createdBy: 'host-1',
  };
  const ballots: BlindVoteBallot[] = [
    { voterId: 'host-1', voterName: '创始人', stance: 'support', reason: '首批已经有 12 个定金客户', confidence: 4, submittedAt: 12_000 },
    { voterId: 'guest-2', voterName: '老周', stance: 'oppose', reason: '房租押三付一太占现金流', confidence: 5, submittedAt: 15_000 },
  ];

  // t=20s（未到 30 秒截止线）：guest-2 只能看见自己选票，绝不能看到 host-1 的 stance/reason
  const beforeReveal = buildBlindVoteView(round, ballots, 'guest-2', 20_000);
  assert.equal(beforeReveal.status, 'open');
  assert.equal(beforeReveal.submittedCount, 2);
  assert.equal(beforeReveal.ballots, undefined, '截止前严禁下发他人选票列表');
  assert.equal(beforeReveal.summary, undefined);
  assert.equal(beforeReveal.myBallot?.voterId, 'guest-2');
  assert.equal(beforeReveal.myBallot?.stance, 'oppose');

  // t=40s（刚好到 30 秒截止线）：自动揭晓并输出分歧摘要
  const aiOppose = [
    { id: 'u1', sessionId: 's-1', seq: 1, round: 1, seat: 'cpa', attempt: 0, stance: 'oppose', claim: '现金吃紧', evidence: ['1'], flipCondition: 'x', confidence: 0.8, gate: { schemaOk: true, echo: { max: 0 }, jargonHits: [], passed: true, reasons: [] }, channel: 'dsh', model: 'm', createdAt: 1 },
  ] as unknown as SeatUtterance<SeatId>[];
  const afterDeadline = buildBlindVoteView(round, ballots, 'guest-2', 40_000, aiOppose);
  assert.equal(afterDeadline.status, 'revealed');
  assert.equal(afterDeadline.ballots?.length, 2);
  assert.equal(afterDeadline.summary?.tally.support, 1);
  assert.equal(afterDeadline.summary?.tally.oppose, 1);
  assert.equal(afterDeadline.summary?.humanSplit, true);
});

test('M3.3 零依赖自包含 QR 编码器：合法矩阵、定位符与 SVG 输出', () => {
  const url = 'http://192.168.1.24:8790/#j=abc12345';
  const qr = encodeQrMatrix(url);
  assert.ok(qr.version >= 2 && qr.version <= 6);
  assert.equal(qr.size, qr.modules.length);
  assert.equal(qr.size, qr.modules[0].length);
  // 左上角 7x7 定位符中心 3x3 必须全黑，外框必须全黑
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[3][3], true);
  assert.equal(qr.modules[1][1], false);
  // 定时图案（第 6 行交替）
  assert.equal(qr.modules[6][8], true);
  assert.equal(qr.modules[6][9], false);
  // SVG 输出有效
  const svg = renderQrSvg(url);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});
