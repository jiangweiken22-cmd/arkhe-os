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
