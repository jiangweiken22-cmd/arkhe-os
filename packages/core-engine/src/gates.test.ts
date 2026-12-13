import test from 'node:test';
import assert from 'node:assert/strict';
import { runGates } from './gates.js';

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
