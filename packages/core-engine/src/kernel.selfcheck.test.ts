import test from 'node:test';
import assert from 'node:assert/strict';
import { echoGate, quarterKelly, brier } from './kernel.js';

test('蓝图 §三[3] 自检断言', () => {
  assert.equal(echoGate({ seq: 2, seat: 'cto', claim: '毛利率太低，不建议做' },
    [{ id: 'u1', seq: 1, seat: 'cpa', claim: '毛利率太低，不建议做' }]).passed, false);
  assert.throws(() => echoGate({ seq: 1, seat: 'cto', claim: 'x' }, [{ id: 'u2', seq: 3, seat: 'cpa', claim: 'x' }]));
  assert.ok(Math.abs(quarterKelly(0.6, 0.6, 1, 'go') - 0.05) < 1e-12);
  assert.equal(quarterKelly(0.9, 0.9, 5, 'watch'), 0);
  assert.equal(quarterKelly(0.4, 0.5, 1, 'go'), 0);
  assert.throws(() => quarterKelly(NaN, 0.5, 1, 'go'));
  assert.ok(Math.abs(brier([
    { id: 'a', sessionId: 's', statement: '', prob: 0.8, lockedAt: 1, dueAt: 2, outcome: 1, resolvedAt: 3 },
    { id: 'b', sessionId: 's', statement: '', prob: 0.3, lockedAt: 1, dueAt: 2, outcome: 0, resolvedAt: 3 },
  ], 10).score! - 0.065) < 1e-12);
});
