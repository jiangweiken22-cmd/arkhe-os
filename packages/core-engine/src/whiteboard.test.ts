import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWhiteboardInput, formatWhiteboardForPrompt } from './whiteboard.js';

test('M4.0 whiteboard redaction: strips phone, email, ID, amount, org, person from textElements, noteSummary and question', () => {
  const out = analyzeWhiteboardInput({
    sessionId: 'sess-wb-1',
    textElements: [
      '联系王总 13812345678 确认深圳星河科技有限公司 50万元 报价',
      '邮箱 boss@example.com，身份证 110101199001011234',
      '  联系王总 13812345678 确认深圳星河科技有限公司 50万元 报价  ', // duplicate should be deduped
      '核心渠道：先签 3 家标杆客户',
    ],
    noteSummary: '李经理建议先拿 20万元 定金再启动研发',
    question: '请问顾问团，找张总监谈 13900001111 这个单子值不值？',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    locale: 'zh-CN',
    updatedBy: '老周',
    now: 1700000000000,
  });

  assert.equal(out.extractedPoints.length, 3);
  assert.ok(out.redactedCount >= 8, `expected >= 8 redactions, got ${out.redactedCount}`);
  const combined = [
    ...out.extractedPoints,
    out.redactedSummary ?? '',
    out.redactedQuestion ?? '',
    out.roomMessageText,
    out.promptEvidence,
  ].join('\n');

  for (const leak of ['13812345678', '13900001111', 'boss@example.com', '110101199001011234', '50万元', '20万元', '深圳星河科技有限公司', '王总', '李经理', '张总监']) {
    assert.ok(!combined.includes(leak), `must not leak raw sensitive token: ${leak}`);
  }
  assert.ok(combined.includes('[PHONE_1]'));
  assert.ok(combined.includes('[EMAIL_1]'));
  assert.ok(combined.includes('[ID_1]'));
  assert.ok(combined.includes('[AMOUNT_1]'));
  assert.ok(combined.includes('[ORG_1]'));
  assert.ok(combined.includes('[PERSON_1]'));
  assert.equal(out.snapshot.hasImage, true);
  assert.equal(out.snapshot.updatedBy, '老周');

  const enPrompt = formatWhiteboardForPrompt(out.snapshot, 1200, 'en-US');
  assert.ok(enPrompt.includes('[Collaborative Whiteboard Snapshot (with diagram)]'));
});
