import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROLE_QUOTA_BINDINGS, validateSeatModelBinding } from './executionAndRsi.js';

test('validateSeatModelBinding：默认绑定全过，白名单外模型和非法档位被拒', () => {
  for (const b of DEFAULT_ROLE_QUOTA_BINDINGS) assert.deepEqual(validateSeatModelBinding(b), [], b.seatId);
  assert.ok(DEFAULT_ROLE_QUOTA_BINDINGS.every((b) => b.effort === 'max'));
  assert.equal(validateSeatModelBinding({ primaryModel: 'gpt-6.2-sol', fallbackModel: 'claude-opus-5-5', effort: 'max' }).length, 1);
  assert.equal(validateSeatModelBinding({ primaryModel: 'claude-opus-5-5', fallbackModel: 'ollama-qwen3', effort: 'ultra' }).length, 2);
});
