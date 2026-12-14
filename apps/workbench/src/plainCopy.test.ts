import test from 'node:test';
import assert from 'node:assert/strict';
import {
  plainBlockerReason,
  plainMissingFactors,
  plainSuspendReason,
  plainThinkingHeadline,
  plainVerdictHeadline,
} from './plainCopy.js';

test('plainVerdictHeadline 转写委员会结论开头并把分数与学术术语剥离干净', () => {
  assert.equal(
    plainVerdictHeadline('委员会本轮结论为“观察”，量化分 55.3：多数席位有条件支持试点。'),
    '本轮评估建议“观察”：多数席位有条件支持试点。',
  );
  assert.equal(
    plainVerdictHeadline('委员会本轮结论是先小规模试（量化分 72.5）。'),
    '本轮评估建议先小规模试。',
  );
  assert.equal(
    plainVerdictHeadline('本轮裁决为观察，量化分 52 分。没有席位行使否决。'),
    '本轮裁决为观察。没有席位行使否决。',
  );
  assert.equal(
    plainVerdictHeadline('需求与复购证据成立，建议先把三家楼宇做成单城样板。'),
    '需求与复购证据成立，建议先把三家楼宇做成单城样板。',
  );
  // 学术术语直接剥离，且不留“参考指标”之类的占位词
  const stripped = plainVerdictHeadline('Brier 校准与 Kelly 分析都提示风险，SSR 评分偏高。');
  assert.ok(!/Brier|Kelly|SSR|参考指标|校准/.test(stripped), `术语应被剥离干净，实际：${stripped}`);
  assert.equal(
    plainVerdictHeadline('本轮评估建议“观察”（综合得分 61.5）：先跑小样本。'),
    '本轮评估建议“观察”：先跑小样本。',
  );
});

test('plainBlockerReason 转写清晰度、责任人与止损红线文案', () => {
  assert.equal(
    plainBlockerReason('当前立项前提清晰度 48%（未满 85% 准入红线，禁止启动高管圆桌）'),
    '关键信息还差一些（完整度 48%，补到 85% 才能开始）：谁付钱、成本多少、怎么交付、最多亏多少',
  );
  assert.equal(
    plainBlockerReason('禁止填“老板兼管”或空缺：必须指定脱产盯盘的一号位责任人'),
    '请填一个具体姓名：这件事由他一人全职负责，不能写“老板兼管”，也不能空着',
  );
  assert.equal(
    plainBlockerReason('必须锁定最大可承受净亏损止损金额（触线无条件停损）'),
    '请先定一个数：最多亏到多少钱就必须停手（亏到这个数就不再追加投入）',
  );
  assert.equal(plainBlockerReason('其他自定义提示'), '其他自定义提示');
});

test('plainSuspendReason 转写底层通道技术报错，保留普通原因', () => {
  const expected = '本机模型通道暂时连不上，已出的发言都保住了，恢复后可以接着跑';
  assert.equal(plainSuspendReason('claude-cli: spawn claude ENOENT; dsh: dsh: fetch failed'), expected);
  assert.equal(plainSuspendReason('cassette miss for seat cto'), expected);
  assert.equal(plainSuspendReason('dsh: timeout'), expected);
  assert.equal(plainSuspendReason('claude-cli: exit: network down'), expected);
  assert.equal(plainSuspendReason('上游维护中，请稍后恢复'), '上游维护中，请稍后恢复');
});

test('plainMissingFactors 转写缺失英文因子名', () => {
  assert.equal(
    plainMissingFactors('缺少：demand, cash_safety, kelly'),
    '部分评估数据不足，暂不算分（缺少：需求验证、现金安全度、投入比例依据）',
  );
  assert.equal(plainMissingFactors('普通提示'), '普通提示');
});

test('plainThinkingHeadline 剥离首屏综合得分与学术术语', () => {
  assert.equal(
    plainThinkingHeadline('委员会本轮结论为“观察”，量化分 55.3：先验证复购再扩店。'),
    '先验证复购再扩店。',
  );
  const stripped = plainThinkingHeadline('Van Westendorp 与 Kelly 分析提示风险');
  assert.ok(!stripped.includes('Van Westendorp'));
  assert.ok(!/Kelly|参考指标/.test(stripped), `术语不应留下占位词，实际：${stripped}`);
});
