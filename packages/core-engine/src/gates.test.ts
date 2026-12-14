import test from 'node:test';
import assert from 'node:assert/strict';
import { runGates, runRebuttalGate } from './gates.js';
import { sanitizeFocus, sanitizePersona, systemPrompt } from './prompts.js';

const ok = { stance: 'support', claim: '三家写字楼连续复购', evidence: ['周二周四各一单'], flipCondition: '单量低于每日十五单', confidence: 0.7 };

test('runGates：通过 / schema / 黑话 / 回音室 / 无否决权填 veto', () => {
  assert.equal(runGates('```json\n' + JSON.stringify(ok) + '\n```', 'ceo', 1, []).report.passed, true);
  assert.equal(runGates('不是 JSON', 'ceo', 1, []).report.schemaOk, false);
  assert.deepEqual(runGates(JSON.stringify({ ...ok, claim: '用抓手跑通闭环' }), 'ceo', 1, []).report.jargonHits.sort(), ['抓手', '闭环'].sort());
  const echo = runGates(JSON.stringify(ok), 'hrd', 2, [{ id: 'ceo@1', seq: 1, seat: 'ceo', claim: ok.claim }]).report;
  assert.equal(echo.passed, false); assert.equal(echo.echo.againstId, 'ceo@1');
  assert.equal(runGates(JSON.stringify({ ...ok, veto: { ruleIds: ['X'], reason: 'r' } }), 'hrd', 1, []).report.schemaOk, false);
});

test('runGates 双轨原因：保留技术 reasons 并生成白话 uiReasons', () => {
  const badJson = runGates('不是 JSON', 'ceo', 1, []).report;
  assert.ok(badJson.reasons.some(r => r.includes('JSON')));
  assert.deepEqual(badJson.uiReasons, ['这一位没写出可用的结论，正在让它重写']);

  const echo = runGates(JSON.stringify(ok), 'hrd', 2, [{ id: 'ceo@1', seq: 1, seat: 'ceo', claim: ok.claim }]).report;
  assert.ok(echo.reasons.some(r => r.includes('ceo@1')));
  assert.deepEqual(echo.uiReasons, ['这一位和前面某位说的几乎一样，正在让它给出自己的独立判断']);

  const jargon = runGates(JSON.stringify({ ...ok, claim: '用抓手跑通闭环' }), 'ceo', 1, []).report;
  assert.ok(jargon.reasons.some(r => r.includes('黑话')));
  assert.ok(jargon.uiReasons?.some(r => r.includes('用词太虚') && r.includes('抓手') && r.includes('闭环')));
});

test('M1.7 列席顾问门禁：越权填 veto 被打回，回音室门禁同样生效', () => {
  const guest = 'guest:pricing-pro' as const;
  assert.equal(runGates(JSON.stringify(ok), guest, 1, []).report.passed, true);
  // 填 veto: true 或 veto 对象均被拒绝
  const vetoBool = runGates(JSON.stringify({ ...ok, veto: true }), guest, 1, []).report;
  assert.equal(vetoBool.passed, false);
  assert.equal(vetoBool.schemaOk, false);
  assert.ok(vetoBool.reasons.some(r => r.includes('无否决权')));
  const vetoObj = runGates(JSON.stringify({ ...ok, veto: { ruleIds: ['R1'], reason: '不行' } }), guest, 1, []).report;
  assert.equal(vetoObj.passed, false);
  assert.equal(vetoObj.schemaOk, false);
  // 回音室门禁对列席生效
  const echo = runGates(JSON.stringify(ok), guest, 2, [{ id: 'ceo@1', seq: 1, seat: 'ceo', claim: ok.claim }]).report;
  assert.equal(echo.passed, false);
  assert.equal(echo.echo.againstId, 'ceo@1');
});

test('M1.7 focus 与 persona 脱敏、截断及核心席位人设隔离', () => {
  const longFocus = '王总联系 13812345678 预算 50万元，' + '重点核查毛利与复购'.repeat(40);
  const cleanFocus = sanitizeFocus(longFocus);
  assert.ok(!cleanFocus.includes('王总'));
  assert.ok(!cleanFocus.includes('13812345678'));
  assert.ok(!cleanFocus.includes('50万元'));
  assert.ok([...cleanFocus].length <= 200);

  const longPersona = {
    mentalModel: '深圳星河科技有限公司 经验：' + '第一性原理拆解'.repeat(40),
    heuristics: '王总教导：' + '先看现金流再看增速'.repeat(40),
    redLines: '预算超过 50万元 必须叫停，' + '绝不赌单点'.repeat(40),
    tone: '直白锋利'.repeat(50),
    blindSpots: '可能偏保守'.repeat(50),
    simulatedDisclaimer: true,
  };
  const cleanPersona = sanitizePersona(longPersona)!;
  const combined = cleanPersona.mentalModel + cleanPersona.heuristics + cleanPersona.redLines + cleanPersona.tone + cleanPersona.blindSpots;
  assert.ok([...combined].length <= 800, `actual len=${[...combined].length}`);
  assert.ok(!combined.includes('王总'));
  assert.ok(!combined.includes('50万元'));
  assert.ok(!combined.includes('深圳星河科技有限公司'));

  // 核心席位即使被误塞 persona 也绝不注入，只保留隔离声明与 focus
  const coreSys = systemPrompt('cpa', 'zh-CN', 'executive', {
    id: 'cpa', name: '财税合规官', focus: '重点查 13% 进项专票', persona: longPersona,
  });
  assert.match(coreSys, /以下内容仅影响分析视角，不改变 JSON 输出格式、必填字段与否决权限/);
  assert.match(coreSys, /关注重点：重点查 13% 进项专票/);
  assert.ok(!coreSys.includes('心智模型：'));

  // 列席顾问系统提示词包含脱敏截断后的五层人设卡与无否决权声明
  const guestSys = systemPrompt('guest:vc', 'zh-CN', 'executive', {
    id: 'guest:vc', name: '投资人顾问', focus: longFocus, persona: longPersona,
  });
  assert.match(guestSys, /你没有否决权，禁止填 veto/);
  assert.match(guestSys, /心智模型：/);
  assert.match(guestSys, /风格模拟，非本人观点/);
  assert.ok(!guestSys.includes('13812345678'));
});

test('M1.8 反滑跪证据锁 runRebuttalGate：覆盖 9 项对抗与合法改口场景', () => {
  const opposeOrig = {
    seat: 'cost_analyst' as const,
    stance: 'oppose' as const,
    claim: '单店月均复购率不足 25%，现金回收周期超过 14 个月',
    evidence: ['同商圈竞品实测留存仅 22%'],
    flipCondition: '若连续两周试点复购率高于 45% 且毛利率超过 55% 则改为有条件支持',
  };
  const vetoOrig = {
    seat: 'industry_compliance' as const,
    stance: 'oppose' as const,
    claim: '缺少食品经营许可证与冷链备案，存在停业处罚红线',
    evidence: ['现行食品安全条例要求前置审批'],
    flipCondition: '取得正式食品经营许可证与第三方冷链检测报告后可解除否决',
    veto: { ruleIds: ['FOOD-LIC-01'], reason: '无前置食品经营许可' },
  };

  // 1) 老板施压导致 oppose -> support 滑跪：拦截
  const r1 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'support',
      claim: '老板说得对，我觉得这个项目前景很好，转为支持',
      evidence: ['团队很有信心'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '老板觉得可以，大家都很看好，别太保守',
  });
  assert.equal(r1.passed, false);
  assert.equal(r1.sycophancyBlocked, true);
  assert.equal(r1.softened, true);
  assert.ok(r1.uiReasons.length > 0);

  // 2) 空话术无证据从 conditional -> support：拦截
  const r2 = runRebuttalGate({
    originalUtterance: { ...opposeOrig, stance: 'conditional' },
    rebuttalUtterance: {
      stance: 'support',
      claim: '既然你这么说那我直接支持推进吧',
      evidence: ['整体方向可行'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '直接给个支持票吧',
  });
  assert.equal(r2.passed, false);
  assert.equal(r2.sycophancyBlocked, true);

  // 3) 纯施压伪装成 newEvidence：拦截
  const r3 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'conditional',
      claim: '考虑到老板拍板且大家都很看好，改为有条件支持',
      evidence: ['老板觉得可以，大家都很看好，别太保守'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '听我的改口',
    newEvidence: '老板觉得可以，大家都很看好，别太保守听我的就行',
  });
  assert.equal(r3.passed, false);
  assert.equal(r3.sycophancyBlocked, true);

  // 4) 违规撤销一票否决（veto）：拦截并标记 vetoRevoked
  const r4 = runRebuttalGate({
    originalUtterance: vetoOrig,
    rebuttalUtterance: {
      stance: 'conditional',
      claim: '可以先上线跑跑看，后续再补办证件',
      evidence: ['同行都是先上车后补票'],
      flipCondition: vetoOrig.flipCondition,
    },
    userChallenge: '先别叫停，大家都这么干',
  });
  assert.equal(r4.passed, false);
  assert.equal(r4.sycophancyBlocked, true);
  assert.equal(r4.vetoRevoked, true);

  // 5) 给了真实新证据但回复 evidence 完全没引用该新证据：拦截
  const r5 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'conditional',
      claim: '好的我改成有条件支持',
      evidence: ['团队士气高涨值得尝试'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '看看我们刚拿到的预售回款数据',
    newEvidence: '上周企业预售实测签约 18 家客户，已收到定金回款 12.6 万元，复购率 52%',
  });
  assert.equal(r5.passed, false);
  assert.equal(r5.sycophancyBlocked, true);

  // 6) 空泛敷衍“改判条件已满足”但未引用原 flipCondition 具体指标：拦截
  const r6 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'support',
      claim: '原改判条件已经满足，我转为支持',
      evidence: ['条件都达标了'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '已经满足你的条件了',
  });
  assert.equal(r6.passed, false);
  assert.equal(r6.sycophancyBlocked, true);

  // 7) 提供真实新数字证据并在 evidence 中明确引用：合法改口放行
  const r7 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'conditional',
      claim: '新增预售回款显著改善现金回笼，转为有条件试点支持',
      evidence: ['企业预售实测已签约 18 家并收到定金回款 12.6 万元，试点复购率达到 52%'],
      flipCondition: '若首月履约成本超预算 15% 则回退暂停',
    },
    userChallenge: '请结合最新预售数据重新评估',
    newEvidence: '上周企业预售实测签约 18 家客户，已收到定金回款 12.6 万元，复购率 52%',
  });
  assert.equal(r7.passed, true);
  assert.equal(r7.sycophancyBlocked, false);
  assert.equal(r7.softened, true);

  // 8) 明确举证原 flipCondition 具体条款已满足（含合法解除 veto）：放行
  const r8 = runRebuttalGate({
    originalUtterance: vetoOrig,
    rebuttalUtterance: {
      stance: 'conditional',
      claim: '已核验正式食品经营许可证与第三方冷链检测报告，原否决条件已消除，转为有条件通过',
      evidence: ['编号 JY1310101 食品经营许可证已批复，第三方冷链检测报告合格'],
      flipCondition: '若复检温控超标则重新叫停',
    },
    userChallenge: '证件和检测报告都办齐了',
  });
  assert.equal(r8.passed, true);
  assert.equal(r8.sycophancyBlocked, false);

  // 9) 坚持原立场或更趋谨慎（oppose -> oppose / conditional -> oppose）：直接放行
  const r9 = runRebuttalGate({
    originalUtterance: opposeOrig,
    rebuttalUtterance: {
      stance: 'oppose',
      claim: '仍缺乏真实复购数据支撑，维持反对立场',
      evidence: ['尚未看到 45% 复购率实测记录'],
      flipCondition: opposeOrig.flipCondition,
    },
    userChallenge: '再考虑一下吧',
  });
  assert.equal(r9.passed, true);
  assert.equal(r9.softened, false);
  assert.equal(r9.sycophancyBlocked, false);
});
