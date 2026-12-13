import test from 'node:test';
import assert from 'node:assert/strict';
import { redact, restore } from './redact.js';

test('redact / restore 往返', () => {
  const src = '王总说联系 13812345678 或 a.b@x.com，预算 50万元，签约方是深圳星河科技有限公司';
  const { text, map } = redact(src);
  for (const raw of ['13812345678', 'a.b@x.com', '50万元', '王总']) assert.ok(!text.includes(raw), raw);
  assert.match(text, /\[PHONE_1\].*\[EMAIL_1\]/);
  assert.equal(restore(text, map), src);
});
