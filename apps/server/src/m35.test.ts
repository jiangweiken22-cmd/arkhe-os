import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Router } from '@arkhe/seat-runtime';
import type { SeatChannel } from '@arkhe/shared-contracts';
import { createApp, DEFAULT_BINDINGS } from './server.js';
import { Store } from './store.js';
import { isAllowedHostHeader, isAllowedOriginHeader, resolvePublicBaseUrl, resolveSafeBindHost } from './m33Collab.js';

const HOST_TOKEN = 'm35-host-token-secret';

function makeSpyChannel(onCall?: (req: { seat: string; system: string; prompt: string }) => string | void) {
  let calls = 0;
  const prompts: Array<{ seat: string; system: string; prompt: string }> = [];
  const channel: SeatChannel = {
    id: 'claude-cli',
    call: async (req, model) => {
      calls++;
      prompts.push({ seat: req.seat, system: req.system, prompt: req.prompt });
      const custom = onCall?.({ seat: req.seat, system: req.system, prompt: req.prompt });
      const text = custom ?? JSON.stringify({
        stance: 'conditional',
        claim: '需要先收首笔定金再推进。',
        evidence: ['已核对本地台账数字'],
        flipCondition: '拿到 3 个付费客户首笔回款',
        confidence: 0.76,
      });
      return { channel: 'claude-cli', model, text, latencyMs: 3 };
    },
  };
  return { channel, getCalls: () => calls, prompts };
}

async function bootM35(opts: {
  now?: () => number;
  localHour?: () => number;
  publicOrigin?: string;
  allowLan?: boolean;
  onLlmCall?: (req: { seat: string; system: string; prompt: string }) => string | void;
  coachCaller?: Parameters<typeof createApp>[0]['coachModelCaller'];
} = {}) {
  const store = new Store();
  const spy = makeSpyChannel(opts.onLlmCall);
  const router = new Router(new Map([[spy.channel.id, spy.channel]]), DEFAULT_BINDINGS);
  const app = createApp({
    store,
    router,
    token: HOST_TOKEN,
    now: opts.now ?? Date.now,
    ...(opts.localHour ? { localHour: opts.localHour } : {}),
    ...(opts.publicOrigin ? { publicOrigin: opts.publicOrigin } : {}),
    allowLan: opts.allowLan ?? true,
    lanIp: '192.168.1.88',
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
    return { status: res.status, body: parsed, headers: res.headers };
  };

  const api = (method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) =>
    req(method, path, body, { 'x-arkhe-token': HOST_TOKEN, ...extraHeaders });

  return {
    port,
    base,
    store,
    spy,
    req,
    api,
    close: () => new Promise<void>((r) => app.close(() => r())),
  };
}

test('M3.5 P0：新建会话自动装配匹配业态顾问团（含 solo_crossborder / spark / en-US）+ 纯 @真人 严格零 AI 抢答', async () => {
  const srv = await bootM35();
  try {
    // 1) 自动识别 solo_crossborder 并装配英文白话精锐班子，而非旧 9 人默认团
    const created = await srv.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'en-US',
      mode: 'open_inquiry',
      idea: 'I am a solo consultant serving US clients remotely with USD retainers and cross-border tax compliance',
    });
    assert.equal(created.status, 201);
    const sid = created.body.id as string;
    const snap = await srv.api('GET', `/api/sessions/${sid}`);
    assert.equal(snap.status, 200);
    assert.equal(snap.body.businessTemplateId, 'solo_crossborder');
    assert.equal(snap.body.locale, 'en-US');
    assert.ok(snap.body.seats.some((s: any) => s.id === 'intl_trade_legal'));
    assert.ok(snap.body.seats.some((s: any) => s.id === 'guest:cmo' && s.name === 'Customer Finder'));
    assert.ok(snap.body.holdBaseline?.summary.length > 0);
    assert.ok(snap.body.maturityStage);

    // 2) 创建真人邀请并加入一位合伙人，测试纯 @真人 不触发任何 AI 回复
    const inv = await srv.api('POST', `/api/sessions/${sid}/invites`, { role: 'partner' });
    assert.equal(inv.status, 201);
    const joined = await srv.req('POST', '/api/invites/redeem', { token: inv.body.token, displayName: 'Bob' });
    assert.equal(joined.status, 200);
    const bobId = joined.body.participant.id as string;

    const callsBefore = srv.spy.getCalls();
    const mentionRes = await srv.api('POST', `/api/sessions/${sid}/mention`, {
      message: '@Bob What do you think about our hourly cap next month?',
      targetHumanIds: [bobId],
      targetSeats: [],
    });
    assert.equal(mentionRes.status, 200);
    assert.ok(mentionRes.body.roomMessage?.id);
    assert.deepEqual(mentionRes.body.replies, []);
    assert.equal(srv.spy.getCalls(), callsBefore, '纯 @真人 绝不能调用任何 LLM 或 AI 总管抢答');

    // 验证人类消息确实已落库到房间消息流
    const snapAfter = await srv.api('GET', `/api/sessions/${sid}`);
    assert.equal(snapAfter.status, 200);
    assert.ok(snapAfter.body.roomMessages.some((n: any) => String(n.text).includes('@Bob')));
  } finally {
    await srv.close();
  }
});

test('M3.5 P1：本地 CSV 喂数自动预填并持久化单账本 + 注入首轮引导 prompt + 准头安全余量回灌', async () => {
  const srv = await bootM35({
    onLlmCall: (req) => {
      if (req.seat === 'steward') {
        return JSON.stringify({
          kind: 'business',
          preliminaryTake: '看到你上传的台账月收入 4500 美元、毛利 60%，现金底盘不错。',
          nextQuestion: { question: '这 4500 美元月收入里，有多少是已经签合同的老客户复购？', why: '核实留存' },
          readyToDiscuss: false,
          recommendedSeats: [{ id: 'ceo', name: '看大局的人', focus: '看留存' }],
          recommendedRoleSummary: '已挑 5 位对口顾问：看大局的人、算账的人',
        });
      }
      return undefined;
    },
  });
  try {
    const created = await srv.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: '一个人做海外独立订阅工具，准备加大投放',
    });
    const sid = created.body.id as string;

    // 1) 上传 CSV 本地账表，自动预填单账本初值
    const csvText = '指标,数值(USD)\nInitial Investment,15000\nMonthly Revenue,4500\nMonthly Cost,1800\nGross Margin,60%\n';
    const up = await srv.api('POST', `/api/sessions/${sid}/files`, {
      fileName: 'revenue-ledger.csv',
      mimeType: 'text/csv',
      contentBase64: Buffer.from(csvText, 'utf8').toString('base64'),
    });
    assert.equal(up.status, 201);
    assert.equal(up.body.ledgerState.currency, 'USD');
    assert.equal(up.body.ledgerState.initialInvest, 15000);
    assert.equal(up.body.ledgerState.monthlyRevenue, 4500);

    // 2) PUT 更新单账本多币种与工时上限，再 GET 持久化回读
    const putLedger = await srv.api('PUT', `/api/sessions/${sid}/ledger`, {
      currency: 'SGD',
      fxRate: 5.4,
      weeklyHoursCap: 35,
      stopLossAmount: 8000,
    });
    assert.equal(putLedger.status, 200);
    assert.equal(putLedger.body.ledgerState.currency, 'SGD');
    assert.equal(putLedger.body.ledgerState.weeklyHoursCap, 35);

    const getLedger = await srv.api('GET', `/api/sessions/${sid}/ledger`);
    assert.equal(getLedger.status, 200);
    assert.equal(getLedger.body.ledgerState.currency, 'SGD');
    assert.equal(getLedger.body.ledgerState.weeklyHoursCap, 35);

    // 3) 触发 /guide 首轮引导，验证上传 CSV 的数字已注入引导 prompt
    const guideRes = await srv.api('POST', `/api/sessions/${sid}/guide`, {
      message: '请结合我刚传的账表看看下一步怎么投',
    });
    assert.equal(guideRes.status, 200);
    const guidePrompts = srv.spy.prompts.filter((p) => p.seat === 'guest:guide');
    const guidePrompt = guidePrompts.at(-1)?.prompt ?? '';
    assert.ok(guidePrompt.includes('revenue-ledger.csv') || guidePrompt.includes('4500'), '已上传 dataFeed 摘要必须注入引导 prompt');
  } finally {
    await srv.close();
  }
});

test('M3.5 P1：深夜不可逆决策优先使用前端上报 clientHour + 合伙人真 LLM 蒸馏与房主 hostChoices', async () => {
  let coachCalls = 0;
  // 服务器本地时间固定为下午 14:00（非深夜），但前端上报 clientHour=1（用户本地凌晨 1 点）
  const srv = await bootM35({
    localHour: () => 14,
    coachCaller: async () => {
      coachCalls++;
      return {
        text: '顾问团提醒的是半夜仓促签长约的风险，不是否定你想做这行。\n\n现在凌晨先睡觉，明早清醒后再对照账本决定。\n\n明天上午能动的一件事：让房东先把合同电子版发你核对退租条款。',
        model: 'claude-opus-5-5',
        channel: 'claude-cli',
      };
    },
    onLlmCall: (req) => {
      if (req.prompt.includes('聊天记录') || req.system.includes('五层')) {
        return JSON.stringify({
          mentalModel: '严守现金流底线',
          heuristics: '先小试点再加仓',
          redLines: '拒绝口头赊账',
          tone: '简洁犀利',
          blindSpots: '偏谨慎',
          catchphrases: ['先见钱再干活'],
          coreValues: ['现金为王'],
          riskAppetite: 'conservative',
          decisionStyle: 'numerical',
          concessionTriggers: ['先收 30% 定金'],
          negotiationTips: ['带着试点数据谈'],
        });
      }
      return undefined;
    },
  });
  try {
    const created = await srv.api('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: '今晚立刻签约转账 50 万把店盘下来，已经押了 10 万定金不能亏',
      initiatorId: 'founder-night',
    });
    const sid = created.body.id as string;

    // 1) 上报浏览器本地凌晨 1 点 clientHour=1，应命中深夜不可逆提醒
    const evalNight = await srv.api('POST', `/api/sessions/${sid}/coach/evaluate`, {
      round: 1,
      extraUserText: '现在就转账签 3 年合同',
      clientHour: 1,
    });
    assert.equal(evalNight.status, 200);
    assert.equal(coachCalls, 1, '即使服务器是 14 点，前端 clientHour=1 也应触发深夜私密教练提醒');
    assert.ok(evalNight.body.note?.triggers.includes('late_night_irreversible'));

    // 2) 合伙人三源蒸馏走真 LLM + 手机问卷接收房主 hostChoices
    const distilled = await srv.api('POST', '/api/personas/distill', {
      name: '老周',
      roleTitle: '联合创始人',
      chatTranscript: '2026-12-01 09:00:00 老周\n先见钱再干活，找 13800138000 核实。\n2026-12-01 09:05:00 老周\n拒绝口头赊账。',
      targetSpeaker: '老周',
    });
    assert.equal(distilled.status, 201);
    assert.equal(distilled.body.negotiationProfile.verifiedFidelityPct, null);
    assert.equal(distilled.body.negotiationProfile.distilledByLlm, true);
    const partnerId = distilled.body.id as string;

    const hostChoices = {
      'ms-1': 1,
      'ms-2': 1,
      'ms-3': 0,
      'ms-4': 0,
      'ms-5': 1,
      'ms-6': 0,
    };
    const surveyLink = await srv.api('POST', `/api/personas/${partnerId}/survey-link`, {
      sessionId: sid,
      locale: 'en-US',
      hostChoices,
    });
    assert.equal(surveyLink.status, 201);
    const surveyToken = surveyLink.body.token as string;

    // 公开拉取英文版 6 题手机问卷
    const pubSurvey = await srv.req('GET', `/api/surveys/${surveyToken}`);
    assert.equal(pubSurvey.status, 200);
    assert.equal(pubSurvey.body.locale, 'en-US');
    assert.equal(pubSurvey.body.questions.length, 6);

    // 合伙人提交完全与房主一致的选择 -> 分歧应为 0%，hasHostBaseline 为 true
    const submitRes = await srv.req('POST', `/api/surveys/${surveyToken}/submit`, {
      answers: Object.entries(hostChoices).map(([questionId, choice]) => ({ questionId, choice })),
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.body.divergenceCard.hasHostBaseline, true);
    assert.equal(submitRes.body.divergenceCard.alignmentPct, 100);
    assert.equal(submitRes.body.divergenceCard.divergentCount, 0);
  } finally {
    await srv.close();
  }
});

test('M3.5 Remote：0.0.0.0 安全绑定校验 + 公网 origin / 反向代理头 + 多工作区严格隔离 + 异步盲投 + 脱敏分享 + camp-import', async () => {
  // 1) 安全绑定校验：0.0.0.0 无强口令必须拒绝，带 ≥16 字符口令允许
  assert.throws(() => resolveSafeBindHost('0.0.0.0'), /0\.0\.0\.0/);
  assert.throws(() => resolveSafeBindHost('0.0.0.0', false, { remoteAccessSecret: 'short' }), /0\.0\.0\.0/);
  assert.equal(resolveSafeBindHost('0.0.0.0', false, { remoteAccessSecret: 'strong-secret-key-123456' }), '0.0.0.0');

  // 公网 origin 与反向代理头解析
  assert.equal(
    resolvePublicBaseUrl({ headers: {} }, 3100, '192.168.1.88', 'https://arkhe.example.com/'),
    'https://arkhe.example.com',
  );
  assert.equal(
    resolvePublicBaseUrl({ headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'board.example.org' } }, 3100, '192.168.1.88'),
    'https://board.example.org',
  );
  assert.equal(isAllowedHostHeader('arkhe.example.com', 3100, true, 'https://arkhe.example.com'), true);
  assert.equal(isAllowedOriginHeader('https://arkhe.example.com', 3100, new Set(), true, 'https://arkhe.example.com'), true);

  let clock = 1_700_000_000_000;
  const srv = await bootM35({
    now: () => clock,
    publicOrigin: 'https://arkhe.example.com',
    coachCaller: async () => ({
      text: '这是高度私密的心智教练提醒，绝不能出现在公开只读简报里。\n\n换个角度：先验证需求。\n\n明天打两个客户电话。',
      model: 'claude-opus-5-5',
      channel: 'claude-cli',
    }),
  });
  try {
    // 2) 多工作区隔离认证（Workspace A vs Workspace B）
    const wsA = await srv.req('POST', '/api/workspaces/auth', {
      workspaceCode: 'alpha-team',
      passcode: 'alpha-pass-2026',
    });
    assert.equal(wsA.status, 200);
    const tokenA = wsA.body.workspaceToken as string;

    const wsB = await srv.req('POST', '/api/workspaces/auth', {
      workspaceCode: 'beta-team',
      passcode: 'beta-pass-2026',
    });
    assert.equal(wsB.status, 200);
    const tokenB = wsB.body.workspaceToken as string;

    // 错口令返回 401
    const badWsA = await srv.req('POST', '/api/workspaces/auth', {
      workspaceCode: 'alpha-team',
      passcode: 'wrong-passcode',
    });
    assert.equal(badWsA.status, 401);

    // A 建会话，B 无法在列表看到，也无法 GET 详情或看私密教练（403）
    const sessA = await srv.req('POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: 'Alpha 团队秘密方案：准备投入 ¥50万 做独立工具，已经投了 20 万不甘心停手',
    }, { 'x-arkhe-token': tokenA });
    assert.equal(sessA.status, 201);
    const sidA = sessA.body.id as string;

    // 触发一条私密教练笔记（仅 A 可见）
    const coachA = await srv.req('POST', `/api/sessions/${sidA}/coach/evaluate`, {
      round: 1,
      extraUserText: '已经投了 20 万不甘心停手',
    }, { 'x-arkhe-token': tokenA });
    assert.equal(coachA.status, 200);
    assert.ok(coachA.body.note);

    const listB = await srv.req('GET', '/api/sessions', undefined, { 'x-arkhe-token': tokenB });
    assert.equal(listB.status, 200);
    assert.equal(listB.body.some((s: any) => s.id === sidA), false, 'Workspace B 列表严禁看到 Workspace A 的会话');

    const getAbyB = await srv.req('GET', `/api/sessions/${sidA}`, undefined, { 'x-arkhe-token': tokenB });
    assert.equal(getAbyB.status, 403, 'Workspace B 越权读取 A 会话必须返回 403');

    const coachAbyB = await srv.req('POST', `/api/sessions/${sidA}/coach/evaluate`, {
      round: 2,
      extraUserText: '试图越权触发私密教练',
    }, { 'x-arkhe-token': tokenB });
    assert.equal(coachAbyB.status, 403, 'Workspace B 越权触发 A 私密教练必须返回 403');

    const dismissAbyB = await srv.req('POST', `/api/sessions/${sidA}/coach/dismiss`, {}, { 'x-arkhe-token': tokenB });
    assert.equal(dismissAbyB.status, 403, 'Workspace B 越权操作 A 私密教练必须返回 403');

    // 3) 公网 origin 邀请短链 + 跨时区异步盲投（durationSeconds: 0）
    const invA = await srv.req('POST', `/api/sessions/${sidA}/invites`, { role: 'partner' }, { 'x-arkhe-token': tokenA });
    assert.equal(invA.status, 201);
    assert.ok(String(invA.body.joinUrl).startsWith('https://arkhe.example.com/'), '远程模式邀请链接应使用 ARKHE_PUBLIC_ORIGIN');

    const joined = await srv.req('POST', '/api/invites/redeem', { token: invA.body.token, displayName: 'Remote Partner' });
    assert.equal(joined.status, 200);
    const guestToken = joined.body.participantToken as string;

    const bvStart = await srv.req('POST', `/api/sessions/${sidA}/blind-vote/start`, {
      question: '要不要下周上线海外定价？',
      durationSeconds: 0,
    }, { 'x-arkhe-token': tokenA });
    assert.equal(bvStart.status, 201);
    assert.equal(bvStart.body.round.asyncMode, true);
    const roundId = bvStart.body.round.id as string;

    // 推进 2 小时，异步盲投仍保持 open 不因倒计时过期
    clock += 2 * 3_600_000;
    const bvStillOpen = await srv.req('GET', `/api/sessions/${sidA}/blind-vote`, undefined, { 'x-arkhe-token': tokenA });
    assert.equal(bvStillOpen.body.active.status, 'open');

    // 房主与跨时区合伙人陆续投完后，全员投完自动开票
    const castHost = await srv.req('POST', `/api/sessions/${sidA}/blind-vote/${roundId}/cast`, {
      stance: 'support',
      confidence: 80,
      reason: '已有两位付费意向',
    }, { 'x-arkhe-token': tokenA });
    assert.equal(castHost.status, 200);

    const castGuest = await srv.req('POST', `/api/sessions/${sidA}/blind-vote/${roundId}/cast`, {
      stance: 'oppose',
      confidence: 70,
      reason: '先补齐退款条款',
    }, { 'x-arkhe-token': guestToken });
    assert.equal(castGuest.status, 200);
    assert.equal(castGuest.body.round.status, 'revealed', '房间全部参与者投完后异步盲投应自动揭晓');
    assert.equal(castGuest.body.round.ballots.length, 2);

    // 4) 只读脱敏简报分享：强剥私密心智教练 + 金额打码 + 过期 410
    const shareRes = await srv.req('POST', `/api/sessions/${sidA}/share-brief`, {
      maskAmounts: true,
      expiresInHours: 1,
    }, { 'x-arkhe-token': tokenA });
    assert.equal(shareRes.status, 201);
    assert.ok(String(shareRes.body.shareUrl).startsWith('https://arkhe.example.com/#share='));

    const sharedView = await srv.req('GET', `/api/shared/${shareRes.body.token}`);
    assert.equal(sharedView.status, 200);
    assert.equal(sharedView.body.maskAmounts, true);
    assert.ok(!JSON.stringify(sharedView.body).includes('高度私密的心智教练提醒'), '分享简报绝不能泄露任何私密教练内容');
    assert.ok(!JSON.stringify(sharedView.body).includes('50万'), '开启 maskAmounts 时必须脱敏金额');
    assert.ok(String(sharedView.body.idea).includes('[金额已脱敏]'));

    // 前端默认使用的 /api/share/:token 别名同样返回 200 且内容完全一致
    const shareAliasView = await srv.req('GET', `/api/share/${shareRes.body.token}`);
    assert.equal(shareAliasView.status, 200);
    assert.equal(shareAliasView.body.id, sharedView.body.id);

    // 来宾可只读访问自己所在房间的 /compare，但跨工作区/主机专用接口返回 403
    const guestCompareOwn = await srv.req('GET', `/api/m34/sessions/${sidA}/compare`, undefined, { 'x-arkhe-token': guestToken });
    assert.equal(guestCompareOwn.status, 200, '来宾应可只读查看所在房间的多方案对比表');
    const guestCalBlocked = await srv.req('GET', '/api/m34/calibration', undefined, { 'x-arkhe-token': guestToken });
    assert.equal(guestCalBlocked.status, 403, '来宾不可越权读取房主跨项目校准记录');
    const wsBCompareA = await srv.req('GET', `/api/m34/sessions/${sidA}/compare`, undefined, { 'x-arkhe-token': tokenB });
    assert.equal(wsBCompareA.status, 403, 'Workspace B 不可越权查看 Workspace A 的多方案对比表');

    // 超过 1 小时后过期返回 410
    clock += 2 * 3_600_000;
    const expiredView = await srv.req('GET', `/api/shared/${shareRes.body.token}`);
    assert.equal(expiredView.status, 410);

    // 5) ArkheCamp 跨系统接入：POST /api/bridge/camp-import
    const campRes = await srv.api('POST', '/api/bridge/camp-import', {
      projectName: '校园二手吉他寄卖小站',
      summary: '帮同学把闲置吉他调音拍照后寄卖，每把抽佣 10%，每周投入不超过 8 小时',
      edition: 'spark',
      locale: 'zh-CN',
      owner: '林小安',
      sourceStage: 'stage_5',
      assumptions: ['首月目标成交 5 把', '零库存寄卖模式'],
      cashflow: {
        currency: 'CNY',
        initialInvest: 500,
        monthlyRevenue: 1200,
        monthlyCost: 200,
        stopLossAmount: 500,
        optimistic: [-500, 800, 1200],
        base: [-500, 400, 700],
        pessimistic: [-500, -100, 100],
      },
    });
    assert.equal(campRes.status, 201);
    assert.equal(campRes.body.edition, 'spark');
    assert.equal(campRes.body.maturityStage, 'spark_0_to_01');
    assert.ok(String(campRes.body.sessionUrl).startsWith('https://arkhe.example.com/#s='));
    assert.equal(campRes.body.ledgerState.initialInvest, 500);
    assert.equal(campRes.body.holdBaseline.monthlyCashCny, 0);

    // 验证导入的会话真实可读
    const importedSnap = await srv.api('GET', `/api/sessions/${campRes.body.sessionId}`);
    assert.equal(importedSnap.status, 200);
    assert.equal(importedSnap.body.edition, 'spark');
    assert.equal(importedSnap.body.owner, '林小安');
  } finally {
    await srv.close();
  }
});
