import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { CassetteChannel, Router, type CaseFixture } from '@arkhe/seat-runtime';
import type { SeatChannel } from '@arkhe/shared-contracts';
import { createApp, DEFAULT_BINDINGS } from './server.js';
import { Store } from './store.js';
import { isAllowedHostHeader, resolveSafeBindHost } from './m33Collab.js';

const TOKEN = 'm33-host-secret-token';

function makeEchoChannel(capturedPrompts?: string[]): SeatChannel {
  return {
    id: 'claude-cli',
    call: async (req, model) => {
      capturedPrompts?.push(req.prompt);
      const reply = JSON.stringify({
        stance: 'conditional',
        claim: `针对「${req.seat}」已结合本地真实数据完成评估，建议设好止损线先试跑。`,
        evidence: ['已核对上传台账与房间讨论记录中的真实数字'],
        flipCondition: '拿到首月真实复购率超过 35% 且账期缩短到 30 天内',
        confidence: 0.78,
      });
      return { channel: 'claude-cli', model, text: reply, latencyMs: 5 };
    },
  };
}

function buildMinimalFlatePdf(lines: string[]): Buffer {
  const stream = ['BT', '/F1 12 Tf', ...lines.map((l) => `(${l}) Tj`), 'ET'].join('\n');
  const comp = deflateSync(Buffer.from(stream, 'latin1'));
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Length ${comp.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    comp,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

async function bootM33(opts: {
  now?: () => number;
  allowLan?: boolean;
  lanIp?: string;
  channel?: SeatChannel;
  coachCaller?: Parameters<typeof createApp>[0]['coachModelCaller'];
} = {}) {
  const store = new Store();
  const ch = opts.channel ?? makeEchoChannel();
  const router = new Router(new Map([[ch.id, ch]]), DEFAULT_BINDINGS);
  const app = createApp({
    store,
    router,
    token: TOKEN,
    now: opts.now ?? Date.now,
    allowLan: opts.allowLan ?? true,
    lanIp: opts.lanIp ?? '192.168.10.28',
    ...(opts.coachCaller ? { coachModelCaller: opts.coachCaller } : {}),
  });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const port = (app.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const req = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, body: parsed };
  };

  const hostApi = (method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) =>
    req(method, path, body, { 'x-arkhe-token': TOKEN, ...extraHeaders });

  const guestApi = (guestToken: string, method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) =>
    req(method, path, body, { 'x-arkhe-token': guestToken, ...extraHeaders });

  return {
    port,
    base,
    store,
    req,
    hostApi,
    guestApi,
    close: () => new Promise<void>((r) => app.close(() => r())),
  };
}

test('M3.3 安全红线：严禁绑定 0.0.0.0；一次性局域网 token 核销即作废；来宾默认只读旁听需房主放行；私密心智教练对来宾服务端永不可见', async () => {
  // 1) 严禁 0.0.0.0 / :: 裸奔绑定，仅放行私有局域网 Host
  assert.throws(() => resolveSafeBindHost('0.0.0.0'), /0\.0\.0\.0/);
  assert.throws(() => resolveSafeBindHost('::'), /0\.0\.0\.0/);
  assert.throws(() => resolveSafeBindHost('8.8.8.8'), /非局域网/);
  assert.equal(resolveSafeBindHost('192.168.1.50'), '192.168.1.50');
  assert.equal(isAllowedHostHeader('192.168.10.28:8790', 8790, true), true);
  assert.equal(isAllowedHostHeader('0.0.0.0:8790', 8790, true), false);
  assert.equal(isAllowedHostHeader('evil.example.com:8790', 8790, true), false);

  const validCoachReply =
    '被卡住的是先垫 6 个月货款这一条，不是你看中的老客户群。\n\n可以先只卖高毛利单品、收全款跑两周看真实回款。\n\n对方账期你现在改不了，48 小时内能动的是先打三个老客户电话问全款能不能接。';

  const s = await bootM33({
    coachCaller: async () => ({ text: validCoachReply, model: 'claude-opus-5-5', channel: 'claude-cli' }),
  });

  try {
    // 创建两个会话（用于测跨会话隔离）
    const s1Res = await s.hostApi('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '我们已经投了 50 万做仓库，现在不甘心停手，准备再垫资扩一倍',
      initiatorId: 'founder-alice',
    });
    assert.equal(s1Res.status, 201);
    const sid = s1Res.body.id as string;

    const s2Res = await s.hostApi('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '另一场不对外开放的机密并购讨论',
    });
    const otherSid = s2Res.body.id as string;

    // 房主触发一条私密心智教练锦囊并核实房主可见
    const coachEval = await s.hostApi(
      'POST',
      `/api/sessions/${sid}/coach/evaluate`,
      { extraUserText: '我已经投了 50 万进去，实在舍不得停手' },
      { 'x-arkhe-viewer-id': 'founder-alice' },
    );
    assert.equal(coachEval.status, 200, JSON.stringify(coachEval.body));
    assert.equal(coachEval.body.delivered, true);

    const hostSnap = await s.hostApi('GET', `/api/sessions/${sid}`, undefined, { 'x-arkhe-viewer-id': 'founder-alice' });
    assert.equal(hostSnap.status, 200);
    assert.equal(hostSnap.body.coachNotes?.length, 1, '房主本人必须能看到自己的私密心智锦囊');

    // 2) 房主生成一次性局域网入房链接（含不可猜测 UUID token + 短链 + QR SVG，默认只读旁听）
    const invRes = await s.hostApi('POST', `/api/sessions/${sid}/invites`, { label: '技术合伙人' });
    assert.equal(invRes.status, 201, JSON.stringify(invRes.body));
    assert.ok(invRes.body.token.length >= 36);
    assert.equal(invRes.body.defaultPermission, 'read_only');
    assert.ok(invRes.body.joinUrl.startsWith('http://192.168.10.28:'));
    assert.ok(invRes.body.qrSvg.startsWith('<svg '));

    // 3) 真人来宾核销一次性 token 入房（无需房主令牌）
    const redeem1 = await s.req('POST', '/api/invites/redeem', {
      token: invRes.body.token,
      displayName: '老周',
      roleTitle: '技术合伙人',
    });
    assert.equal(redeem1.status, 200, JSON.stringify(redeem1.body));
    const guestToken = redeem1.body.participantToken as string;
    const guestId = redeem1.body.participant.id as string;
    assert.equal(redeem1.body.participant.permission, 'read_only', '新入房来宾默认必须为只读旁听');

    // 同一一次性 token 再次核销必须被 410 拒绝
    const redeem2 = await s.req('POST', '/api/invites/redeem', {
      token: invRes.body.token,
      displayName: '冒充者',
    });
    assert.equal(redeem2.status, 410, '一次性入房令牌核销一次后必须立即作废');

    // 4) 核心安全真断言：私密心智教练对来宾服务端永不可见（即使来宾伪造 x-arkhe-viewer-id=founder-alice！）
    const guestSnap = await s.guestApi(
      guestToken,
      'GET',
      `/api/sessions/${sid}?viewer=founder-alice`,
      undefined,
      { 'x-arkhe-viewer-id': 'founder-alice' },
    );
    assert.equal(guestSnap.status, 200);
    assert.equal(guestSnap.body.coachNotes, undefined, '服务端必须彻底剥离来宾快照中的 coachNotes');
    assert.equal(guestSnap.body.capabilities.coach, false);
    assert.ok(!JSON.stringify(guestSnap.body).includes('48 小时内能动的是'), '来宾快照任何字段都不得泄漏心智教练正文');

    const guestEvents = await s.guestApi(
      guestToken,
      'GET',
      `/api/sessions/${sid}/events?format=json&viewer=founder-alice`,
      undefined,
      { 'x-arkhe-viewer-id': 'founder-alice' },
    );
    assert.equal(guestEvents.status, 200);
    assert.equal(
      (guestEvents.body as any[]).some((e) => e.ev?.type === 'coach.note'),
      false,
      '来宾事件流绝不得包含任何 coach.note 事件',
    );
    assert.equal((await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/coach/evaluate`, {})).status, 403);
    assert.equal((await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/coach/dismiss`, {})).status, 403);
    assert.equal((await s.guestApi(guestToken, 'GET', '/api/coach/preference')).status, 403);

    // 5) 跨会话隔离 & 默认只读拦截
    assert.equal((await s.guestApi(guestToken, 'GET', '/api/sessions')).status, 403);
    assert.equal((await s.guestApi(guestToken, 'GET', `/api/sessions/${otherSid}`)).status, 403);
    const blockedSpeak = await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/mention`, { message: '@管钱的人 看看毛利' });
    assert.equal(blockedSpeak.status, 403, '只读旁听来宾未获房主放行前禁止发言');

    // 6) 房主在界面放行来宾发言权限后，来宾方可发言
    const grantRes = await s.hostApi('POST', `/api/sessions/${sid}/participants/${guestId}/permission`, { permission: 'speak' });
    assert.equal(grantRes.status, 200);
    assert.equal(grantRes.body.participant.permission, 'speak');

    const speakOk = await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/room/message`, { message: '我刚核对完研发排期，两周可以出首版' });
    assert.equal(speakOk.status, 201);
  } finally {
    await s.close();
  }
});

test('M3.3 30 秒互不可见盲投（服务端时间窗 + 截止前互不可见 + 到点自动揭晓）与多真人+AI @混编讨论', async () => {
  let clock = 10_000;
  const capturedPrompts: string[] = [];
  const s = await bootM33({
    now: () => clock,
    channel: makeEchoChannel(capturedPrompts),
  });

  try {
    const created = await s.hostApi('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '把社区咖啡馆改成 24 小时自助模式',
    });
    const sid = created.body.id as string;

    // 拉合伙人「老周」入房并放行发言
    const inv = await s.hostApi('POST', `/api/sessions/${sid}/invites`, { label: '老周', defaultPermission: 'speak' });
    const joined = await s.req('POST', '/api/invites/redeem', { token: inv.body.token, displayName: '老周' });
    const guestToken = joined.body.participantToken as string;

    // 1) 房主发起 30 秒盲投（endsAt = 40_000）
    const startVote = await s.hostApi('POST', `/api/sessions/${sid}/blind-vote/start`, {
      question: '下周要不要先投 8 万改造第一家门店？',
      durationSec: 30,
      anonymous: false,
    });
    assert.equal(startVote.status, 201);
    const roundId = startVote.body.round.id as string;
    assert.equal(startVote.body.round.endsAt, 40_000);

    // t=15s：房主投支持，老周投反对
    clock = 15_000;
    const hostCast = await s.hostApi('POST', `/api/sessions/${sid}/blind-vote/${roundId}/cast`, {
      stance: 'support',
      reason: '房主底牌：已经有 18 位周边会员交了年卡意向金',
      confidence: 4,
    });
    assert.equal(hostCast.status, 200);

    clock = 18_000;
    const guestCast = await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/blind-vote/${roundId}/cast`, {
      stance: 'oppose',
      reason: '老周底牌：夜间无值守损耗和物业电费没算进去',
      confidence: 5,
    });
    assert.equal(guestCast.status, 200);

    // 2) 核心真断言（t=25s，截止前）：双方服务端查询均严格拿不到对方选票和理由！
    clock = 25_000;
    const hostPollEarly = await s.hostApi('GET', `/api/sessions/${sid}/blind-vote`);
    assert.equal(hostPollEarly.status, 200);
    assert.equal(hostPollEarly.body.active.status, 'open');
    assert.equal(hostPollEarly.body.active.submittedCount, 2);
    assert.equal(hostPollEarly.body.active.ballots, undefined, '截止前房主也严禁偷看他人选票');
    assert.ok(!JSON.stringify(hostPollEarly.body).includes('老周底牌'), '截止前响应严禁泄露老周的投票理由');

    const guestPollEarly = await s.guestApi(guestToken, 'GET', `/api/sessions/${sid}/blind-vote`);
    assert.equal(guestPollEarly.status, 200);
    assert.equal(guestPollEarly.body.active.status, 'open');
    assert.equal(guestPollEarly.body.active.ballots, undefined, '截止前来宾严禁偷看他人选票');
    assert.equal(guestPollEarly.body.active.myBallot?.stance, 'oppose');
    assert.ok(!JSON.stringify(guestPollEarly.body).includes('房主底牌'), '截止前响应严禁泄露房主的投票理由');

    // 3) t=40s（30 秒截止线到点）：禁止继续改票（409），查询自动揭晓全员明牌并统计真人内部分歧
    clock = 40_000;
    const lateCast = await s.guestApi(guestToken, 'POST', `/api/sessions/${sid}/blind-vote/${roundId}/cast`, {
      stance: 'support',
      reason: '迟交改票',
    });
    assert.equal(lateCast.status, 409, '超过 30 秒时间窗必须拒绝补投或改票');

    const revealed = await s.guestApi(guestToken, 'GET', `/api/sessions/${sid}/blind-vote`);
    assert.equal(revealed.status, 200);
    assert.equal(revealed.body.active.status, 'revealed');
    assert.equal(revealed.body.active.ballots.length, 2);
    assert.equal(revealed.body.active.summary.tally.support, 1);
    assert.equal(revealed.body.active.summary.tally.oppose, 1);
    assert.equal(revealed.body.active.summary.humanSplit, true);

    // 4) @ 混编：先试纯 @真人（不触发 AI 抢答），再试 @真人 + @AI顾问 同步混编
    const humanOnly = await s.hostApi('POST', `/api/sessions/${sid}/mention`, {
      message: '@老周 你算一下夜间电费和监控改造大概多少钱？',
    });
    assert.equal(humanOnly.status, 200, JSON.stringify(humanOnly.body));
    assert.equal(humanOnly.body.mentionedHumans.length, 1);
    assert.equal(humanOnly.body.mentionedHumans[0].displayName, '老周');
    assert.equal(humanOnly.body.replies.length, 0, '纯点名真人不应强行触发 AI 抢答');

    const mixedMention = await s.hostApi('POST', `/api/sessions/${sid}/mention`, {
      message: '@老周 @管钱的人 如果把预算压到 5 万，单店 6 个月能不能回本？',
    });
    assert.equal(mixedMention.status, 200, JSON.stringify(mixedMention.body));
    assert.equal(mixedMention.body.mentionedHumans[0].displayName, '老周');
    assert.equal(mixedMention.body.replies.length, 1);
    assert.equal(mixedMention.body.replies[0].seatId, 'cost_analyst');
    assert.ok(capturedPrompts.some((p) => p.includes('老周')), '混编上下文应带上同房真人讨论');
  } finally {
    await s.close();
  }
});

test('M3.3 合伙人分身三源蒸馏（聊天记录 + 手机 3 分钟二选一问卷与分歧卡 + 1v1 谈判练手可倒带）与本地喂数', async () => {
  const capturedPrompts: string[] = [];
  const s = await bootM33({ channel: makeEchoChannel(capturedPrompts) });

  try {
    // 1) 三源汇合：源 ① 导入微信聊天记录蒸馏合伙人分身
    const distillRes = await s.hostApi('POST', '/api/personas/distill', {
      name: '老周',
      roleTitle: '财务合伙人',
      chatTranscript: [
        '2026-12-01 10:01:00 老周',
        '别跟我讲大饼，先看真实复购账单和现金回流周期！',
        '2026-12-01 10:02:00 我',
        '客户承诺半年内打款。',
        '2026-12-01 10:03:00 老周',
        '半年账期绝不签，必须先收 30% 预付款，不然免谈。',
      ].join('\n'),
      targetSpeaker: '老周',
      questionnaire: [
        { questionId: 'bottom_line', value: 'cash_bleed' },
        { questionId: 'concession_trigger', value: 'cash_deposit' },
      ],
      consentConfirmed: true,
    });
    assert.equal(distillRes.status, 201, JSON.stringify(distillRes.body));
    const personaId = distillRes.body.id as string;
    assert.ok(!JSON.stringify(distillRes.body).includes('"predicted"'));
    assert.equal(distillRes.body.negotiationProfile.sources.chatHistory.imported, true);
    const f1 = distillRes.body.negotiationProfile.estimatedFidelityPct as number;

    // 2) 源 ② 生成 3 分钟手机二选一问卷链接 -> 合伙人免房主令牌填写 -> 融合回同一分身并生成团队分歧对照卡
    const linkRes = await s.hostApi('POST', `/api/personas/${personaId}/survey-link`, {
      teamChoices: { 'ms-1': 0, 'ms-2': 0, 'ms-3': 0, 'ms-4': 0, 'ms-5': 0, 'ms-6': 0 },
    });
    assert.equal(linkRes.status, 201, JSON.stringify(linkRes.body));
    assert.ok(linkRes.body.surveyUrl.includes('#survey='));
    assert.ok(linkRes.body.qrSvg.startsWith('<svg '));
    const surveyToken = linkRes.body.token as string;

    const getSurvey = await s.req('GET', `/api/surveys/${surveyToken}`);
    assert.equal(getSurvey.status, 200);
    assert.equal(getSurvey.body.questions.length, 6);

    const submitSurvey = await s.req('POST', `/api/surveys/${surveyToken}/submit`, {
      answers: [
        { questionId: 'ms-1', choice: 1 },
        { questionId: 'ms-2', choice: 0 },
        { questionId: 'ms-3', choice: 0 },
        { questionId: 'ms-4', choice: 1 },
        { questionId: 'ms-5', choice: 0 },
        { questionId: 'ms-6', choice: 0 },
      ],
    });
    assert.equal(submitSurvey.status, 200, JSON.stringify(submitSurvey.body));
    assert.equal(submitSurvey.body.divergenceCard.divergentCount, 2);
    assert.equal(submitSurvey.body.divergenceCard.alignedCount, 4);
    assert.ok(submitSurvey.body.estimatedFidelityPct >= f1);

    // 重复提交应返回 410
    assert.equal((await s.req('POST', `/api/surveys/${surveyToken}/submit`, { answers: [{ questionId: 'ms-1', choice: 0 }] })).status, 410);

    // 3) 源 ③ 1v1 谈判练手模式：开局 -> 第 2 轮 -> 倒带回第 1 轮换话术重来 -> 出上桌备忘卡
    const startNeg = await s.hostApi('POST', '/api/negotiations', {
      personaId,
      topic: '大客户 90 天账期能否接单',
      myGoal: '说服对方先收 30% 预付款小批试单',
      myBottomLine: '最多垫资 15 万',
      openingOffer: '我们全垫资 120天 接下这个大单吧',
    });
    assert.equal(startNeg.status, 201, JSON.stringify(startNeg.body));
    const negId = startNeg.body.rehearsal.id as string;
    assert.equal(startNeg.body.twinTurn.stance, 'walkaway');

    const turn2 = await s.hostApi('POST', `/api/negotiations/${negId}/turn`, {
      message: '再考虑下嘛，对方是大品牌',
    });
    assert.equal(turn2.status, 200);
    assert.equal(turn2.body.rehearsal.turns.length, 4);

    // 倒带到第 1 轮（准备换更好的话术重来）
    const rewind = await s.hostApi('POST', `/api/negotiations/${negId}/rewind`, { toRound: 1 });
    assert.equal(rewind.status, 200);
    assert.equal(rewind.body.rehearsal.turns.length, 2);
    assert.equal(rewind.body.rehearsal.rewindCount, 1);

    // 换上带硬数据与交换条件的话术重来第 2 轮
    const retry2 = await s.hostApi('POST', `/api/negotiations/${negId}/turn`, {
      message: '我方把首单缩小到 10 万试单，客户先打 40% 预付款并签 30 天回款条款',
      concession: '如果首单 30 天按期回款，第二单再放宽到 45 天账期',
      evidence: '已拿到客户盖章的 10 万首单预付款确认函和 42% 毛利测算表',
    });
    assert.equal(retry2.status, 200);
    assert.notEqual(retry2.body.twinTurn.stance, 'walkaway');

    const sumRes = await s.hostApi('POST', `/api/negotiations/${negId}/summary`, {});
    assert.equal(sumRes.status, 200);
    assert.ok(sumRes.body.summary.recommendedScript.length > 10);

    // 校验三源全部汇合到同一个合伙人分身上
    const personaFinal = await s.hostApi('GET', `/api/personas/${personaId}`);
    assert.equal(personaFinal.status, 200);
    const srcs = personaFinal.body.negotiationProfile.sources;
    assert.equal(srcs.chatHistory.imported, true);
    assert.equal(srcs.mobileSurvey.completed, true);
    assert.equal(srcs.negotiationRehearsal.practiced, true);
    assert.equal(srcs.negotiationRehearsal.rewindCount, 1);

    // 4) 本地 PDF / CSV 喂数：成功提取硬数字并注入顾问团；损坏文件明确报 422 不编造
    const sessRes = await s.hostApi('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      idea: '结合真实财报评估扩店可行性',
    });
    const sid = sessRes.body.id as string;

    const csvUpload = await s.hostApi('POST', `/api/sessions/${sid}/files`, {
      fileName: '门店Q4台账.csv',
      contentBase64: Buffer.from('月份,营收,净利,联系人\n10月,210000,48000,13800138000\n11月,245000,61000,13900139000', 'utf8').toString('base64'),
    });
    assert.equal(csvUpload.status, 201, JSON.stringify(csvUpload.body));
    assert.ok(csvUpload.body.attachment.summary.includes('45.50万'));
    assert.ok(!csvUpload.body.attachment.redactedExcerpt.includes('13800138000'));

    const pdfUpload = await s.hostApi('POST', `/api/sessions/${sid}/files`, {
      fileName: 'audit-report.pdf',
      contentBase64: buildMinimalFlatePdf(['Annual Revenue 1280000 CNY', 'Net Margin 24%']).toString('base64'),
    });
    assert.equal(pdfUpload.status, 201, JSON.stringify(pdfUpload.body));
    assert.ok(pdfUpload.body.attachment.rawTextPreview.includes('1280000'));

    // 损坏 PDF 必须明确返回 422，绝不静默吞掉或编造数字
    const badPdf = await s.hostApi('POST', `/api/sessions/${sid}/files`, {
      fileName: 'corrupted.pdf',
      contentBase64: Buffer.from('this-is-corrupted-binary').toString('base64'),
    });
    assert.equal(badPdf.status, 422);
    assert.ok(String(badPdf.body.error).includes('PDF'));

    // 验证顾问 @点名 实际收到了喂入的台账文件与真实数字（外发通道会先按隐私规则将「万」金额占位并在回复时还原）
    const askRes = await s.hostApi('POST', `/api/sessions/${sid}/mention`, {
      message: '@管钱的人 看看刚上传的 Q4 台账数据行不行？',
    });
    assert.equal(askRes.status, 200);
    assert.ok(
      capturedPrompts.some((p) => p.includes('门店Q4台账.csv') && (p.includes('45.50万') || p.includes('[AMOUNT_'))),
      '顾问上下文必须包含上传台账及提取出的数值指标',
    );
  } finally {
    await s.close();
  }
});
