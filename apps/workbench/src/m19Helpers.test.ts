import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendSnippetToNote,
  distillShortTitle,
  extractStreamingGuidePreview,
  formatModelBadge,
} from './m19Helpers.js';

test('distillShortTitle 将长段原话提炼为不超过 24 字的顶栏短语', () => {
  const longIdea =
    '我想做一个AI少年黑客松+俱乐部，我在思考要制定怎样的激励制度才能绑定住我的技术合伙人团队。他们想要20%利润+课时费+低底薪+偏高股份，我想用中高底薪+绩效+股份与分红权分离，这样对吗？';
  const short = distillShortTitle(longIdea, 24);
  assert.ok([...short].length <= 24, `短标题应 ≤ 24 字，实际 ${[...short].length}：${short}`);
  assert.ok(short.includes('AI少年黑客松'), `应保留核心主题词，实际：${short}`);
  assert.equal(distillShortTitle('   '), '新思考');
});

test('extractStreamingGuidePreview 从未闭合流式 JSON 片段中增量解析 restated 与 preliminaryTake', () => {
  const partial1 = '{"kind":"equity","restated":"你真正要决定的是：给技术合伙人多少现金和股权';
  const p1 = extractStreamingGuidePreview(partial1);
  assert.equal(p1.restated, '你真正要决定的是：给技术合伙人多少现金和股权');
  assert.equal(p1.preliminaryTake, undefined);

  const partial2 = `${partial1}","preliminaryTake":"方向是对的，但中高底薪叠加高股份会放大现金流压力`;
  const p2 = extractStreamingGuidePreview(partial2);
  assert.equal(p2.restated, '你真正要决定的是：给技术合伙人多少现金和股权');
  assert.equal(p2.preliminaryTake, '方向是对的，但中高底薪叠加高股份会放大现金流压力');
});

test('formatModelBadge 诚实区分实时模型与离线回放，绝不伪装', () => {
  assert.equal(formatModelBadge('claude-opus-5-5', { isOfflineReplay: false, liveModel: true }), 'claude-opus-5-5');
  assert.equal(formatModelBadge('claude-opus-5-5', { isOfflineReplay: true }), '离线回放（claude-opus-5-5）');
  assert.equal(formatModelBadge('claude-opus-5-5', { liveModel: false }), '离线回放（claude-opus-5-5）');
});

test('appendSnippetToNote 按结构化列表追加摘录片段', () => {
  const first = appendSnippetToNote('', '法务与知识产权', '股份与分红权分离必须写入公司章程');
  assert.ok(first.includes('### 摘录与思考'));
  assert.ok(first.includes('- **法务与知识产权**：股份与分红权分离必须写入公司章程'));
  const second = appendSnippetToNote(first, '盲点 1', '早期利润为零时利润分成等于零激励');
  assert.ok(second.includes('- **盲点 1**：早期利润为零时利润分成等于零激励'));
});
