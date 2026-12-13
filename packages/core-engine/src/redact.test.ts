import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSearchQueries, redact, restore } from './redact.js';

test('redact / restore 往返', () => {
  const src = '王总说联系 13812345678 或 a.b@x.com，预算 50万元，签约方是深圳星河科技有限公司';
  const { text, map } = redact(src);
  for (const raw of ['13812345678', 'a.b@x.com', '50万元', '王总']) assert.ok(!text.includes(raw), raw);
  assert.match(text, /\[PHONE_1\].*\[EMAIL_1\]/);
  assert.equal(restore(text, map), src);
});

test('buildSearchQueries 单向脱敏：剥离品牌词、裸金额、4 位以上裸数字、公司名、人名与 ANONPROP', () => {
  const queries = buildSearchQueries({
    industry: '现制咖啡 “星辰拿铁” 深圳星河科技有限公司 ANON-PROP-9A8B7C 500000 元 预算 50万元',
    cityTier: '一线城市 王总 13812345678',
    ageGroup: '25-35 岁白领 [ORG_1] ANONPROP123',
    year: 2026,
    reportTypes: ['统计年鉴', '行业报告'],
  });
  assert.equal(queries.length, 2);
  for (const q of queries) {
    assert.ok(q.includes('2026'));
    assert.ok(q.includes('现制咖啡'));
    assert.ok(q.includes('一线城市'));
    for (const forbidden of ['星辰拿铁', '星河科技', 'ANON', '500000', '50万', '王总', '13812345678', '[ORG_1]', '[AMOUNT_1]']) {
      assert.ok(!q.includes(forbidden), `query leaked "${forbidden}": ${q}`);
    }
  }
});
