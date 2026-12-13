import test from 'node:test';
import assert from 'node:assert/strict';
import { runGates } from './gates.js';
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
