import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROLE_QUOTA_BINDINGS, validateSeatModelBinding } from './executionAndRsi.js';

test('validateSeatModelBinding：M3.2 解除 5 模型白名单后允许本机全生态模型，但仍拒绝空值/注入字符与非法档位', () => {
  for (const b of DEFAULT_ROLE_QUOTA_BINDINGS) assert.deepEqual(validateSeatModelBinding(b), [], b.seatId);
  assert.ok(DEFAULT_ROLE_QUOTA_BINDINGS.every((b) => b.effort === 'max'));
  // 解除 5 模型白名单限制：允许本机 Ollama / Codex / Orca Bot / 任意安全模型标识
  assert.deepEqual(validateSeatModelBinding({ primaryModel: 'ollama/qwen3:8b', fallbackModel: 'codex/gpt-5', effort: 'max' }), []);
  assert.deepEqual(validateSeatModelBinding({ primaryModel: 'orca-bot:architect', fallbackModel: 'claude-opus-5-5', effort: 'high' }), []);
  // 空值、非法字符与非法档位仍被拒
  assert.equal(validateSeatModelBinding({ primaryModel: '', fallbackModel: 'claude-opus-5-5', effort: 'max' }).length, 1);
  assert.equal(validateSeatModelBinding({ primaryModel: 'bad model; rm -rf /', fallbackModel: 'ollama/qwen3', effort: 'ultra' }).length, 2);
});
